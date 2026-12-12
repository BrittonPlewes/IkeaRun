import { PIT_TUNING, crossParent, familyOf, inBalls } from './ballpit';
import type { Body } from './entities';
import { canSee } from './explore';
import { Tile, isSolid, tileAt, type Grid } from './grid';
import { EIGHT, computeDistanceField, computeExitDistance } from './navigation';
import { nextFloat } from './rng';
import { vec, type Vec2 } from './vec';
import type { World } from './world';

/**
 * Bump into too many shoppers and somebody complains; store staff come to
 * show you out. They're slower than you, too polite to shove shoppers (a
 * crowd stops them cold), but they see down aisles and know the store,
 * except for the secret passages.
 */
export const STAFF_TUNING = {
  /** Strikes (hard bumps) before the first complaint. */
  strikesForComplaint: 6,
  /** After that, every this many more strikes calls another staff member... */
  strikesPerExtraStaff: 3,
  /** ...up to this many. */
  maxStaff: 3,
  /** The same shopper only complains once per this many seconds. */
  personCooldown: 3,
  /** Strikes closer together than this count as one (ploughing into a group is one incident... mostly). */
  strikeGap: 0.35,
  /** Seconds from a complaint to staff arriving on the floor. */
  arriveDelay: 1.5,
  /** Walking distance from the player at which staff appear (out of sight if possible). */
  spawnDistance: [8, 14] as const,
  radius: 0.3,
  /** Lighter than most shoppers: they get pushed around in a crowd rather than through it. */
  mass: 0.8,
  /** Tiles/s while chasing or heading for a sighting (the player sprints at 5.5). */
  runSpeed: 3.6,
  /** Tiles/s while looking around. */
  searchSpeed: 2,
  /** Low: they lumber round corners and overshoot when you juke. */
  accel: 7,
  /** Speed multiplier while squeezing past shoppers ("excuse me, sorry..."). */
  crowdSlow: 0.3,
  /** Seconds that slowdown lingers after the last shopper they touched. */
  crowdHold: 0.5,
  /** How far they can see down a clear aisle. */
  sightRadius: 7,
  /** After losing sight, they keep after you this long (they heard where you went). */
  trackTime: 0.6,
  /** Gap beyond touching that counts as caught. */
  catchReach: 0.05,
  /** While searching: spots picked within this radius of the last sighting... */
  searchRadius: 6,
  /** ...and abandoned after this many seconds if they can't get there. */
  searchHop: 5,
  /** Seconds between path refreshes. */
  repath: 0.25,
  /** How many path steps ahead they look for a straight line (smooths corners). */
  lookahead: 6,
} as const;

export type StaffState = 'search' | 'chase';

export interface Staff extends Body {
  state: StaffState;
  /** Where they think the player is: last sighting, or radioed in. */
  lastSeen: Vec2;
  /** Seconds since they last saw the player (while chasing). */
  lostFor: number;
  /** Searching: where they're walking to now. */
  goal: Vec2;
  goalTimer: number;
  /** Searching: true once they've checked the last sighting and are looking around it. */
  combing: boolean;
  /** Walking distance to the current path target, per tile. */
  field: Float64Array;
  fieldTile: number;
  repath: number;
  /** Seconds left of being slowed by shoppers they're squeezing past. */
  jostled: number;
}

export interface Complaints {
  strikes: number;
  /** Tick each shopper last counted (per-person cooldown). */
  lastByNpc: Map<number, number>;
  lastTick: number;
  /** Staff called so far (arrived or on their way). */
  called: number;
  /** Seconds until each staff member still on their way arrives. */
  pending: number[];
}

export const createComplaints = (): Complaints => ({ strikes: 0, lastByNpc: new Map(), lastTick: -1e9, called: 0, pending: [] });

/** A hard bump on shopper `npc`. Counts as a strike unless it's too soon after the last one. */
export function recordBump(world: World, npc: number): void {
  // Sale day: everyone's shoving, nobody complains.
  if (world.phase !== 'running' || world.sale) return;
  const c = world.complaints;
  const t = STAFF_TUNING;
  const ticks = (s: number) => Math.round(s * 60);
  const last = c.lastByNpc.get(npc);
  if (last !== undefined && world.tick - last < ticks(t.personCooldown)) return;
  if (world.tick - c.lastTick < ticks(t.strikeGap)) return;
  c.lastByNpc.set(npc, world.tick);
  c.lastTick = world.tick;
  if (world.pit) {
    // By the ball pit, it's between you and that parent.
    const family = familyOf(world.pit, world.npcs[npc].group);
    if (family >= 0) crossParent(world, family, 'bump');
    return;
  }
  c.strikes++;
  world.events.push({ type: 'strike', npc, strikes: c.strikes, limit: t.strikesForComplaint });

  const over = c.strikes - t.strikesForComplaint;
  if (over === 0 || (over > 0 && over % t.strikesPerExtraStaff === 0 && c.called < t.maxStaff)) {
    c.called++;
    c.pending.push(t.arriveDelay);
    world.events.push({ type: 'complaint', staff: c.called });
  }
  // Every complaint after the first is radioed through: staff know where you are.
  if (over >= 0) for (const s of world.staff) heardAt(s, world.player.pos);
}

/** Somebody's complained: another staff member's on the way (if there are any left), and the rest hear where you are. */
export function callStaff(world: World): void {
  const c = world.complaints;
  if (c.called < STAFF_TUNING.maxStaff) {
    c.called++;
    c.pending.push(STAFF_TUNING.arriveDelay);
    world.events.push({ type: 'complaint', staff: c.called });
  }
  for (const s of world.staff) heardAt(s, world.player.pos);
}

function heardAt(s: Staff, p: Vec2): void {
  s.lastSeen.x = p.x;
  s.lastSeen.y = p.y;
  if (s.state === 'search') {
    s.combing = false;
    s.goal.x = p.x;
    s.goal.y = p.y;
    s.goalTimer = STAFF_TUNING.searchHop * 2;
  }
}

/** Arrivals, perception and steering (sets velocities; the world integrates). */
export function steerStaff(world: World, dt: number): void {
  const c = world.complaints;
  for (let i = c.pending.length - 1; i >= 0; i--) {
    c.pending[i] -= dt;
    if (c.pending[i] <= 0) {
      c.pending.splice(i, 1);
      spawnStaff(world);
    }
  }

  const t = STAFF_TUNING;
  const p = world.player.pos;
  world.staff.forEach((s, index) => {
    const d = Math.hypot(p.x - s.pos.x, p.y - s.pos.y);
    const sees = d <= t.sightRadius && canSee(world.grid, s.pos.x, s.pos.y, p.x, p.y);
    if (sees) {
      s.lostFor = 0;
      if (s.state !== 'chase') world.events.push({ type: 'staffSpotted', index });
      s.state = 'chase';
    } else if (s.state === 'chase') {
      s.lostFor += dt;
      if (s.lostFor > t.trackTime) {
        s.state = 'search';
        s.combing = false;
        s.goal.x = s.lastSeen.x;
        s.goal.y = s.lastSeen.y;
        s.goalTimer = t.searchHop * 2;
        world.events.push({ type: 'staffLost', index });
      }
    }
    if (s.state === 'chase') {
      // While they can see (or just heard) you, they know exactly where you are.
      s.lastSeen.x = p.x;
      s.lastSeen.y = p.y;
    }

    let target: Vec2;
    let speed: number;
    if (s.state === 'chase') {
      target = p;
      speed = t.runSpeed;
    } else {
      s.goalTimer -= dt;
      const arrived = Math.hypot(s.goal.x - s.pos.x, s.goal.y - s.pos.y) < 0.6;
      if (arrived || s.goalTimer <= 0 || !reachable(world.grid, s, s.goal)) {
        s.combing = true; // checked the sighting (or gave up on it): now look around
        pickSearchSpot(world, s);
      }
      target = s.goal;
      speed = s.combing ? t.searchSpeed : t.runSpeed;
    }
    if (s.jostled > 0) {
      s.jostled -= dt;
      speed *= t.crowdSlow;
    }

    if (world.pit && inBalls(world.grid, world.pit, s.pos.x, s.pos.y)) speed *= PIT_TUNING.staffWade;

    const dir = pathDirection(world.grid, s, target, dt);
    const tx = dir.x * speed;
    const ty = dir.y * speed;
    let dvx = tx - s.vel.x;
    let dvy = ty - s.vel.y;
    const dv = Math.hypot(dvx, dvy);
    const max = t.accel * dt;
    if (dv > max) {
      dvx *= max / dv;
      dvy *= max / dv;
    }
    s.vel.x += dvx;
    s.vel.y += dvy;
    if (Math.hypot(s.vel.x, s.vel.y) > 0.3) s.facing = Math.atan2(s.vel.y, s.vel.x);
  });
}

/** Caught if any staff member is touching the player. */
export function staffCaughtPlayer(world: World): boolean {
  const p = world.player;
  return world.staff.some((s) => Math.hypot(s.pos.x - p.pos.x, s.pos.y - p.pos.y) < s.radius + p.radius + STAFF_TUNING.catchReach);
}

const tileIndex = (grid: Grid, v: Vec2) => Math.floor(v.y) * grid.width + Math.floor(v.x);

function reachable(grid: Grid, s: Staff, goal: Vec2): boolean {
  const gi = tileIndex(grid, goal);
  if (gi !== s.fieldTile) return true; // not routed yet; assume so until we know
  return Number.isFinite(s.field[tileIndex(grid, s.pos)]);
}

/** Somewhere new to look: a random open tile near the last sighting that they can actually walk to. */
function pickSearchSpot(world: World, s: Staff): void {
  const g = world.grid;
  const R = STAFF_TUNING.searchRadius;
  const fromHere = computeDistanceField(g, [tileIndex(g, s.pos)], Infinity);
  for (let attempt = 0; attempt < 40; attempt++) {
    // Look near the sighting first, then anywhere around themselves.
    const near = attempt < 30 ? s.lastSeen : s.pos;
    const c = Math.floor(near.x + (nextFloat(world.rng) * 2 - 1) * R);
    const r = Math.floor(near.y + (nextFloat(world.rng) * 2 - 1) * R);
    if (tileAt(g, c, r) !== Tile.Floor || !Number.isFinite(fromHere[r * g.width + c])) continue;
    s.goal.x = c + 0.5;
    s.goal.y = r + 0.5;
    s.goalTimer = STAFF_TUNING.searchHop;
    return;
  }
  s.goal.x = s.pos.x;
  s.goal.y = s.pos.y;
  s.goalTimer = STAFF_TUNING.searchHop;
}

const aim = vec();

/**
 * Unit direction toward `target` along walkable tiles, never through secret
 * passages. Walks straight when nothing's in the way; otherwise follows the
 * distance field and cuts to the furthest path tile it can walk straight to.
 */
function pathDirection(grid: Grid, s: Staff, target: Vec2, dt: number): Vec2 {
  const t = STAFF_TUNING;
  const goalTile = tileIndex(grid, target);
  s.repath -= dt;
  if (goalTile !== s.fieldTile && s.repath <= 0) {
    computeDistanceField(grid, [goalTile], Infinity, s.field);
    s.fieldTile = goalTile;
    s.repath = t.repath;
  }

  const fromHere = s.fieldTile === goalTile ? s.field[tileIndex(grid, s.pos)] : 0;
  if (!Number.isFinite(fromHere)) {
    // No way there (it's across a secret passage): stand and fume.
    aim.x = aim.y = 0;
    return aim;
  }
  if (walkable(grid, s.pos.x, s.pos.y, target.x, target.y, s.radius)) {
    aim.x = target.x;
    aim.y = target.y;
  } else {
    let col = Math.floor(s.pos.x);
    let row = Math.floor(s.pos.y);
    aim.x = target.x;
    aim.y = target.y;
    let first = true;
    for (let step = 0; step < t.lookahead; step++) {
      const here = s.field[row * grid.width + col];
      if (!Number.isFinite(here) || here === 0) break;
      let best = here;
      let bc = -1;
      let br = -1;
      for (const [dx, dy] of EIGHT) {
        const c = col + dx;
        const r = row + dy;
        if (isSolid(grid, c, r) || tileAt(grid, c, r) === Tile.Secret) continue;
        if (dx !== 0 && dy !== 0 && (isSolid(grid, col + dx, row) || isSolid(grid, col, row + dy))) continue;
        const v = s.field[r * grid.width + c];
        if (v < best) {
          best = v;
          bc = c;
          br = r;
        }
      }
      if (bc < 0) break;
      col = bc;
      row = br;
      if (first || walkable(grid, s.pos.x, s.pos.y, col + 0.5, row + 0.5, s.radius)) {
        aim.x = col + 0.5;
        aim.y = row + 0.5;
        first = false;
      } else break;
    }
  }
  const dx = aim.x - s.pos.x;
  const dy = aim.y - s.pos.y;
  const len = Math.hypot(dx, dy);
  aim.x = len > 1e-3 ? dx / len : 0;
  aim.y = len > 1e-3 ? dy / len : 0;
  return aim;
}

/** Can a body of this radius walk straight from a to b without touching anything solid (or a secret)? */
function walkable(grid: Grid, ax: number, ay: number, bx: number, by: number, radius: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return true;
  const nx = (-dy / len) * radius;
  const ny = (dx / len) * radius;
  const steps = Math.ceil(len / 0.2);
  const blocked = (x: number, y: number) => {
    const c = Math.floor(x);
    const r = Math.floor(y);
    return isSolid(grid, c, r) || tileAt(grid, c, r) === Tile.Secret;
  };
  for (let i = 0; i <= steps; i++) {
    const x = ax + (dx * i) / steps;
    const y = ay + (dy * i) / steps;
    if (blocked(x, y) || blocked(x + nx, y + ny) || blocked(x - nx, y - ny)) return false;
  }
  return true;
}

const exitDistanceCache = new WeakMap<Grid, Float64Array>();

/**
 * A new staff member steps onto the floor: a walk of 8–14 tiles from the
 * player, out of sight if possible, ahead of them (nearer the exit) if possible.
 */
function spawnStaff(world: World): void {
  const g = world.grid;
  const p = world.player.pos;
  const t = STAFF_TUNING;
  const fromPlayer = computeDistanceField(g, [tileIndex(g, p)], Infinity);
  let exitDist = exitDistanceCache.get(g);
  if (!exitDist) exitDistanceCache.set(g, (exitDist = computeExitDistance(g)));
  const here = exitDist[tileIndex(g, p)];

  if (world.pit) {
    // They come in by the door, not up through the balls.
    let door = -1;
    for (let i = 0; i < fromPlayer.length; i++) {
      if (g.tiles[i] !== Tile.Floor || world.pit.balls[i] || !(fromPlayer[i] >= 5) || !Number.isFinite(fromPlayer[i])) continue;
      if (world.staff.some((s) => Math.hypot(s.pos.x - (i % g.width) - 0.5, s.pos.y - Math.floor(i / g.width) - 0.5) < 1)) continue;
      if (door < 0 || exitDist[i] < exitDist[door]) door = i;
    }
    if (door >= 0) {
      addStaff(world, (door % g.width) + 0.5, Math.floor(door / g.width) + 0.5);
      return;
    }
  }

  const tiers: number[][] = [[], [], [], []]; // hidden+ahead, hidden, ahead, any
  for (let i = 0; i < fromPlayer.length; i++) {
    const d = fromPlayer[i];
    if (!(d >= t.spawnDistance[0] && d <= t.spawnDistance[1]) || g.tiles[i] !== Tile.Floor) continue;
    const x = (i % g.width) + 0.5;
    const y = Math.floor(i / g.width) + 0.5;
    if (world.staff.some((s) => Math.hypot(s.pos.x - x, s.pos.y - y) < 2)) continue;
    const hidden = !canSee(g, p.x, p.y, x, y);
    const ahead = exitDist[i] < here;
    tiers[hidden && ahead ? 0 : hidden ? 1 : ahead ? 2 : 3].push(i);
  }
  let pool = tiers.find((tier) => tier.length > 0);
  if (!pool) {
    // A tiny store: anywhere reachable will do.
    pool = [];
    for (let i = 0; i < fromPlayer.length; i++) if (Number.isFinite(fromPlayer[i]) && fromPlayer[i] >= 2 && g.tiles[i] === Tile.Floor) pool.push(i);
  }
  if (!pool.length) return;
  const i = pool[Math.floor(nextFloat(world.rng) * pool.length)];
  addStaff(world, (i % g.width) + 0.5, Math.floor(i / g.width) + 0.5);
}

/** Put a staff member on the floor at (x, y), heading for where the player is now. */
export function addStaff(world: World, x: number, y: number): Staff {
  const g = world.grid;
  const p = world.player.pos;
  const t = STAFF_TUNING;
  const s: Staff = {
    pos: vec(x, y),
    prevPos: vec(x, y),
    vel: vec(),
    radius: t.radius,
    mass: t.mass,
    facing: Math.atan2(p.y - y, p.x - x),
    state: 'search',
    lastSeen: vec(p.x, p.y),
    lostFor: 0,
    goal: vec(p.x, p.y),
    goalTimer: t.searchHop * 2,
    combing: false,
    field: new Float64Array(g.width * g.height),
    fieldTile: -1,
    repath: 0,
    jostled: 0,
  };
  world.staff.push(s);
  world.events.push({ type: 'staffArrived', index: world.staff.length - 1, x, y });
  return s;
}
