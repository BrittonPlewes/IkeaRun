import { resolveCircleVsGrid } from './collision';
import { KIND_TUNING, NPC_KINDS, NPC_TUNING, type Npc, type NpcGroup, type NpcKind } from './entities';
import { Tile, blocksShopper, tileAt, type Grid } from './grid';
import { sampleFlow } from './navigation';
import { cartPusher, onShopperLeft, steerPushedCart } from './npc-carts';
import { SALE_TUNING, doneShopping } from './sale';
import { nextFloat, type Rng } from './rng';
import { vec, type Vec2 } from './vec';
import type { World } from './world';

export interface NpcGroupDef {
  x: number;
  y: number;
  count: number;
  /** Fixed walking speed for every member (disables wandering). Mostly for tests. */
  speed?: number;
  /** Exact make-up of the group; random mix if omitted. */
  kinds?: NpcKind[];
  /** One of them pushes a cart: they pick up a spare from a cart bay they pass. */
  cart?: boolean;
  /** Waiting by the ball pit: they stay where they are and watch. Each such group has a kid in there. */
  watch?: boolean;
}

export { blocksShopper };

const range = (rng: Rng, [lo, hi]: readonly [number, number]) => lo + (hi - lo) * nextFloat(rng);

function pickKind(rng: Rng, index: number): NpcKind {
  if (index === 0) return 'adult';
  const r = nextFloat(rng);
  if (r < NPC_TUNING.childChance) return 'child';
  if (r < NPC_TUNING.childChance + NPC_TUNING.elderChance) return 'elder';
  return 'adult';
}

/** Create shoppers for each group definition, clustered around its tile. */
export function spawnCrowd(world: World, defs: readonly NpcGroupDef[]): void {
  defs.forEach((def, g) => {
    const group: NpcGroup = {
      members: [], state: 'walk', target: null, timer: range(world.rng, NPC_TUNING.walkTime), swarm: 0, reentry: 0, scripted: def.speed !== undefined,
      wantsCart: def.cart === true, cart: -1, fetch: -1, fetchTime: 0, cartCooldown: 0, stuck: 0, grabs: 0, watch: def.watch === true,
    };
    // Sale day: everyone's in a hurry and leaning in.
    const rush = world.sale ? SALE_TUNING : undefined;
    world.groups.push(group);
    for (let k = 0; k < def.count; k++) {
      const kind = def.kinds?.[k] ?? (def.watch ? 'adult' : pickKind(world.rng, k));
      const kt = KIND_TUNING[kind];
      const radius = range(world.rng, kt.radius);
      const npc: Npc = {
        pos: vec(),
        prevPos: vec(),
        vel: vec(),
        radius,
        mass: (0.7 + (radius - 0.22) * 6) * (rush?.crowdMass ?? 1),
        facing: 0,
        group: g,
        active: true,
        speed: (def.speed ?? range(world.rng, kt.speed)) * (rush?.crowdSpeed ?? 1),
        stumble: 0,
        kind,
        stray: 0,
        wander: 0,
        pause: 0,
        pace: 1,
        strayDir: null,
        look: Math.floor(nextFloat(world.rng) * 1e6),
        grabWait: 0,
        home: vec(),
      };
      group.members.push(world.npcs.length);
      world.npcs.push(npc);
    }
    placeGroup(world, group, def.x + 0.5, def.y + 0.5);
  });
}

export const isNpcKind = (k: unknown): k is NpcKind => NPC_KINDS.includes(k as NpcKind);

function placeGroup(world: World, group: NpcGroup, cx: number, cy: number): void {
  group.members.forEach((id, k) => {
    const npc = world.npcs[id];
    const a = nextFloat(world.rng) * Math.PI * 2;
    const r = k === 0 ? 0 : 0.3 + 0.4 * nextFloat(world.rng);
    let x = cx + Math.cos(a) * r;
    let y = cy + Math.sin(a) * r;
    if (blocksShopper(world.grid, Math.floor(x), Math.floor(y))) {
      x = cx + (nextFloat(world.rng) - 0.5) * 0.2;
      y = cy + (nextFloat(world.rng) - 0.5) * 0.2;
    }
    npc.pos.x = x;
    npc.pos.y = y;
    npc.vel.x = npc.vel.y = 0;
    resolveCircleVsGrid(world.grid, npc.pos, npc.vel, npc.radius, blocksShopper);
    npc.prevPos.x = npc.home.x = npc.pos.x;
    npc.prevPos.y = npc.home.y = npc.pos.y;
    npc.stumble = 0;
    npc.stray = 0;
    npc.wander = 0;
    npc.pause = 0;
    npc.pace = 1;
    npc.strayDir = null;
    npc.active = true;
  });
}

const flowTmp = vec();
const neighbors: number[] = [];
const centroids: Vec2[] = [];

/** Set each active shopper's velocity for this step. Positions are integrated by the world. */
export function steerCrowd(world: World, dt: number): void {
  const t = NPC_TUNING;
  updateGroups(world, dt);

  world.hash.clear();
  world.npcs.forEach((n, i) => n.active && world.hash.insert(i, n.pos.x, n.pos.y));
  const player = world.player.pos;
  // Pushed carts only turn while their shopper steers them.
  for (const c of world.carts) if (c.pusher >= 0) c.spin = 0;

  for (let i = 0; i < world.npcs.length; i++) {
    const npc = world.npcs[i];
    if (!npc.active) continue;
    const kt = KIND_TUNING[npc.kind];

    if (npc.stumble > 0) {
      npc.stumble = Math.max(0, npc.stumble - dt);
      applyFriction(npc.vel, t.friction * dt);
      continue;
    }

    const group = world.groups[npc.group];
    const fixedSpeed = group.scripted;
    const swarming = group.swarm > 0;
    const cart = group.cart >= 0 && world.carts[group.cart].pusher === i ? world.carts[group.cart] : undefined;
    const fetching = group.fetch >= 0 ? cartPusher(world, group) === i : false;
    const waiting = group.fetch >= 0 && !fetching;
    let dx = 0;
    let dy = 0;
    let accel: number = t.accel * (world.sale ? SALE_TUNING.crowdAccel : 1);
    let space: number = t.personalSpace;

    if (swarming) {
      // Crowd around the player who knocked into their kid.
      const px = player.x - npc.pos.x;
      const py = player.y - npc.pos.y;
      const d = Math.hypot(px, py);
      const speed = Math.max(t.swarmMinSpeed, npc.speed * t.swarmSpeedFactor);
      const want = Math.min(speed, Math.max(0.3, (d - npc.radius - world.player.radius) * 3));
      if (d > 1e-6) {
        dx = (px / d) * want;
        dy = (py / d) * want;
      }
      accel = t.swarmAccel;
      space = t.swarmPersonalSpace;
      npc.stray = 0;
    } else if (group.watch) {
      // Keeping an eye on the pit: shuffle back to their spot if they've been shoved off it.
      const hx = npc.home.x - npc.pos.x;
      const hy = npc.home.y - npc.pos.y;
      const hd = Math.hypot(hx, hy);
      if (hd > 0.15) {
        const speed = Math.min(npc.speed, hd * 2);
        dx = (hx / hd) * speed;
        dy = (hy / hd) * speed;
      }
      space = 0;
    } else {
      if (!fixedSpeed) jitterShopper(world, npc, dt, (group.state === 'walk' || world.sale !== undefined) && !waiting);
      // Whoever has the cart (or is off to get one) sticks to it.
      if (cart || fetching) {
        npc.stray = 0;
        npc.strayDir = null;
      }
      const straying = npc.stray > 0;
      const paused = (npc.pause > 0 && !straying && !fetching) || waiting;

      let speed = 0;
      let wobble = true;
      if (fetching) {
        // Off to grab a spare cart.
        const c = world.carts[group.fetch];
        const tx = c.pos.x - npc.pos.x;
        const ty = c.pos.y - npc.pos.y;
        const td = Math.hypot(tx, ty);
        flowTmp.x = td > 1e-6 ? tx / td : 0;
        flowTmp.y = td > 1e-6 ? ty / td : 0;
        speed = npc.speed;
        wobble = false;
      } else if (paused) {
        speed = 0;
      } else if (straying && npc.strayDir !== null) {
        // Off in a direction of their own; turn away from walls (and curtains: they don't know).
        const look = 0.45 + npc.radius;
        if (blocksShopper(world.grid, Math.floor(npc.pos.x + Math.cos(npc.strayDir) * look), Math.floor(npc.pos.y + Math.sin(npc.strayDir) * look))) {
          npc.strayDir += Math.PI * (0.5 + nextFloat(world.rng));
        }
        flowTmp.x = Math.cos(npc.strayDir);
        flowTmp.y = Math.sin(npc.strayDir);
        speed = npc.speed * npc.pace;
      } else if (group.state === 'walk' || straying) {
        // With a cart, follow the route from where the cart is: it gets to the corners first.
        sampleFlow(world.grid, world.exitFlow, cart?.pos.x ?? npc.pos.x, cart?.pos.y ?? npc.pos.y, flowTmp);
        if (cart && flowTmp.x === 0 && flowTmp.y === 0) sampleFlow(world.grid, world.exitFlow, npc.pos.x, npc.pos.y, flowTmp);
        speed = npc.speed * npc.pace;
        if (cart) wobble = false;
      } else if (group.state === 'backtrack') {
        // Forgot something: back up the route, against the arrows.
        sampleFlow(world.grid, world.exitFlow, npc.pos.x, npc.pos.y, flowTmp);
        flowTmp.x = -flowTmp.x;
        flowTmp.y = -flowTmp.y;
        speed = npc.speed * npc.pace * 0.9;
      } else {
        const tg = group.target;
        const tx = tg ? tg.x - npc.pos.x : 0;
        const ty = tg ? tg.y - npc.pos.y : 0;
        const td = Math.hypot(tx, ty);
        if (tg && td > 0.35 + npc.radius) {
          // Cutting across the aisle to look at a display.
          flowTmp.x = tx / td;
          flowTmp.y = ty / td;
          speed = npc.speed * Math.min(1, td);
          wobble = false;
        } else if (kt.browseFidget > 0) {
          // Kids don't stand still while the grown-ups browse.
          flowTmp.x = Math.cos(npc.facing);
          flowTmp.y = Math.sin(npc.facing);
          speed = npc.speed * kt.browseFidget;
        }
      }
      if (speed > 0) {
        const c = wobble ? Math.cos(npc.wander) : 1;
        const s = wobble ? Math.sin(npc.wander) : 0;
        dx = (flowTmp.x * c - flowTmp.y * s) * speed;
        dy = (flowTmp.x * s + flowTmp.y * c) * speed;
      }

      // Cohesion: drift back toward the group, unless off on their own or stopped dead.
      // (The one with the cart leads; the rest keep up.)
      if (!straying && !paused && !cart && !fetching) {
        const cen = centroids[npc.group];
        const cxd = cen.x - npc.pos.x;
        const cyd = cen.y - npc.pos.y;
        const cd = Math.hypot(cxd, cyd);
        if (cd > t.cohesionRadius) {
          const k = (t.cohesionStrength * Math.min(1, cd - t.cohesionRadius)) / cd;
          dx += cxd * k;
          dy += cyd * k;
        }
      }
    }

    // Separation from other shoppers (never from the player: they're oblivious).
    neighbors.length = 0;
    world.hash.query(npc.pos.x, npc.pos.y, neighbors);
    for (const j of neighbors) {
      if (j === i) continue;
      const o = world.npcs[j];
      const ox = npc.pos.x - o.pos.x;
      const oy = npc.pos.y - o.pos.y;
      const d = Math.hypot(ox, oy);
      const reach = npc.radius + o.radius + space;
      if (d >= reach || d < 1e-6) continue;
      const k = (t.separationStrength * (reach - d)) / reach / d;
      dx += ox * k;
      dy += oy * k;
    }

    if (cart) {
      // A cart goes where it points: swing it round, and only then push.
      const d = steerPushedCart(cart, dx, dy);
      dx = d.x;
      dy = d.y;
    }

    // Accelerate (slowly, unless swarming) toward the desired velocity.
    let ax = dx - npc.vel.x;
    let ay = dy - npc.vel.y;
    const al = Math.hypot(ax, ay);
    const maxDv = accel * dt;
    if (al > maxDv) {
      ax = (ax / al) * maxDv;
      ay = (ay / al) * maxDv;
    }
    npc.vel.x += ax;
    npc.vel.y += ay;
    if (cart) npc.facing = cart.heading;
    else if (group.watch && Math.hypot(npc.vel.x, npc.vel.y) <= 0.5) npc.facing = watchFacing(world, npc);
    else if (Math.hypot(npc.vel.x, npc.vel.y) > 0.2) npc.facing = Math.atan2(npc.vel.y, npc.vel.x);
  }
}

/** Waiting parents look out over the pit; once you've crossed them, they glare at you. */
function watchFacing(world: World, npc: Npc): number {
  const pit = world.pit;
  if (!pit) return npc.facing;
  const f = pit.families.find((x) => x.group === npc.group);
  const at = f ? (f.anger > 0 ? world.player.pos : pit.kids[f.kid].pos) : undefined;
  return at ? Math.atan2(at.y - npc.pos.y, at.x - npc.pos.x) : npc.facing;
}

function updateGroups(world: World, dt: number): void {
  const t = NPC_TUNING;
  const player = world.player.pos;
  world.groups.forEach((g, gi) => {
    // Centre of the active members, for cohesion and swarm give-up.
    const c = (centroids[gi] ??= vec());
    c.x = c.y = 0;
    let n = 0;
    for (const id of g.members) {
      const m = world.npcs[id];
      if (!m.active) continue;
      c.x += m.pos.x;
      c.y += m.pos.y;
      n++;
    }

    if (n === 0) {
      g.reentry -= dt;
      const sp = world.entrance;
      if (g.reentry <= 0 && Math.hypot(player.x - sp.x, player.y - sp.y) > t.reentryClearance) {
        placeGroup(world, g, sp.x, sp.y);
        g.fetch = -1;
        g.state = 'walk';
        g.target = null;
        g.timer = range(world.rng, t.walkTime);
        g.swarm = 0;
      }
      return;
    }
    c.x /= n;
    c.y /= n;

    if (g.swarm > 0) {
      g.swarm = Math.max(0, g.swarm - dt);
      if (Math.hypot(player.x - c.x, player.y - c.y) > t.swarmGiveUpDistance) g.swarm = 0;
    }
    if (g.watch) return;
    if (world.sale) {
      saleGroup(world, g, gi, c, dt);
      return;
    }
    g.timer -= dt;
    if (g.timer <= 0) {
      const erratic = !g.scripted && g.cart < 0 && g.fetch < 0;
      g.target = null;
      if (g.state !== 'walk') {
        g.state = 'walk';
        g.timer = range(world.rng, t.walkTime);
      } else if (erratic && nextFloat(world.rng) < t.backtrackChance) {
        g.state = 'backtrack';
        g.timer = range(world.rng, t.backtrackTime);
      } else {
        g.state = 'browse';
        g.timer = range(world.rng, t.browseTime);
        if (erratic && nextFloat(world.rng) < t.detourChance) {
          g.target = pickDisplaySpot(world, c.x, c.y);
          // Walking over there takes a while too.
          if (g.target) g.timer += Math.hypot(g.target.x - c.x, g.target.y - c.y) / 0.8;
        }
      }
    }
  });
}

/**
 * Sale day: no ambling. Dash from display to display grabbing deals; once the
 * group has what it came for (or the clock's nearly out), head for the finish.
 */
function saleGroup(world: World, g: NpcGroup, gi: number, c: Vec2, dt: number): void {
  const t = SALE_TUNING;
  if (doneShopping(world, gi)) {
    g.state = 'walk';
    g.target = null;
    return;
  }
  g.timer -= dt;
  // Got there and it's empty (someone beat them to it): move on.
  const there = g.target && Math.hypot(g.target.x - c.x, g.target.y - c.y) < 1.2;
  if (g.timer > 0 && !(there && !stockedNear(world, g.target!.x, g.target!.y))) return;
  g.target = pickDisplaySpot(world, c.x, c.y, t.dealRadius, true);
  if (g.target) {
    g.state = 'browse';
    g.timer = Math.hypot(g.target.x - c.x, g.target.y - c.y) / 1.2 + range(world.rng, t.linger);
  } else {
    // Nothing in sight: press on toward the finish for a bit, then look again.
    g.state = 'walk';
    g.timer = range(world.rng, [1.5, 3]);
  }
}

/** Is there anything left on the displays next to this floor spot? */
function stockedNear(world: World, x: number, y: number): boolean {
  const c = Math.floor(x);
  const r = Math.floor(y);
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
    const s = world.shelfIndex[(r + dy) * world.grid.width + c + dx];
    return s !== undefined && s >= 0 && world.shelves[s].stock.length > 0;
  });
}

/** Called when the player bumps a shopper. Bumping a child sets their whole group on you. */
export function onPlayerBumpedNpc(world: World, npcId: number, speed: number): void {
  const npc = world.npcs[npcId];
  if (npc.kind !== 'child' || speed < NPC_TUNING.swarmTriggerSpeed) return;
  const g = world.groups[npc.group];
  if (g.swarm <= 0) world.events.push({ type: 'swarm', group: npc.group });
  g.swarm = NPC_TUNING.swarmTime;
}

/** Shoppers standing on an exit tile leave the store. */
export function removeExitedNpcs(world: World): void {
  for (const npc of world.npcs) {
    if (!npc.active || tileAt(world.grid, Math.floor(npc.pos.x), Math.floor(npc.pos.y)) !== Tile.Exit) continue;
    npc.active = false;
    onShopperLeft(world, world.npcs.indexOf(npc));
    const g = world.groups[npc.group];
    if (g.members.every((id) => !world.npcs[id].active)) g.reentry = NPC_TUNING.reentryDelay;
  }
}

function applyFriction(v: Vec2, amount: number): void {
  const s = Math.hypot(v.x, v.y);
  if (s <= amount) {
    v.x = v.y = 0;
  } else {
    v.x -= (v.x / s) * amount;
    v.y -= (v.y / s) * amount;
  }
}

/** Per-shopper unpredictability: wandering off, wobble, sudden swerves, pace changes, stopping dead. */
function jitterShopper(world: World, npc: Npc, dt: number, walking: boolean): void {
  const kt = KIND_TUNING[npc.kind];
  const rng = world.rng;
  // Wander off now and then (kids much more often), often in a direction of their own.
  if (npc.stray > 0) {
    npc.stray = Math.max(0, npc.stray - dt);
    if (npc.stray === 0) npc.strayDir = null;
  } else if (nextFloat(rng) < kt.strayChance * dt) {
    npc.stray = range(rng, kt.strayTime);
    npc.strayDir = nextFloat(rng) < kt.strayOffRoute ? nextFloat(rng) * Math.PI * 2 : null;
    npc.pause = 0;
  }
  // Heading wobble: a mean-reverting random walk; strays wobble more.
  const jitter = kt.wanderJitter * (npc.stray > 0 ? 1.5 : 1);
  npc.wander += ((nextFloat(rng) - 0.5) * 2 * jitter - npc.wander * 1.5) * dt;
  // Sudden swerves: a sharp kick to the heading that wears off.
  if (nextFloat(rng) < kt.swerveChance * dt) npc.wander += (nextFloat(rng) < 0.5 ? -1 : 1) * kt.swerveSize * (0.6 + 0.4 * nextFloat(rng));
  const limit = Math.max(kt.wanderMax, kt.swerveSize);
  npc.wander = Math.max(-limit, Math.min(limit, npc.wander));
  // Pace drifts between ambling and hurrying.
  npc.pace += ((nextFloat(rng) - 0.5) * 2 * NPC_TUNING.paceDrift - (npc.pace - 1) * 0.8) * dt;
  npc.pace = Math.max(1 - kt.paceSwing, Math.min(1 + kt.paceSwing, npc.pace));
  // Stopping dead in the aisle (hardly ever on sale day).
  const pauseChance = kt.pauseChance * (world.sale ? SALE_TUNING.pauseScale : 1);
  if (npc.pause > 0) npc.pause = Math.max(0, npc.pause - dt);
  else if (walking && npc.stray === 0 && nextFloat(rng) < pauseChance * dt) npc.pause = range(rng, kt.pauseTime);
}

const spots: { x: number; y: number }[] = [];
/** A random floor spot beside a display (with stock left, if `stocked`), within R and in plain sight of (x, y); null if none. */
function pickDisplaySpot(world: World, x: number, y: number, R: number = NPC_TUNING.detourRadius, stocked = false): { x: number; y: number } | null {
  const grid = world.grid;
  spots.length = 0;
  for (let r = Math.floor(y - R); r <= Math.floor(y + R); r++) {
    for (let c = Math.floor(x - R); c <= Math.floor(x + R); c++) {
      if (blocksShopper(grid, c, r) || tileAt(grid, c, r) === Tile.Exit) continue;
      const sx = c + 0.5;
      const sy = r + 0.5;
      const d = Math.hypot(sx - x, sy - y);
      if (d > R || d < 1) continue;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(grid, c + dx, r + dy) === Tile.Shelf)) continue;
      if (stocked && !stockedNear(world, sx, sy)) continue;
      if (!clearLine(grid, x, y, sx, sy)) continue;
      spots.push({ x: sx, y: sy });
    }
  }
  if (spots.length === 0) return null;
  return { ...spots[Math.floor(nextFloat(world.rng) * spots.length)] };
}

function clearLine(grid: Grid, x0: number, y0: number, x1: number, y1: number): boolean {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.2);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    if (blocksShopper(grid, Math.floor(x0 + (x1 - x0) * f), Math.floor(y0 + (y1 - y0) * f))) return false;
  }
  return true;
}
