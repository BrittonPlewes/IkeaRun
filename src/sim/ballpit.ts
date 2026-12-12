import { resolveCircleVsGrid } from './collision';
import { KIND_TUNING, type Body } from './entities';
import { inBounds, isSolid, tileAt, Tile, type Grid } from './grid';
import { nextFloat } from './rng';
import { callStaff } from './staff';
import { vec, type Vec2 } from './vec';
import type { World } from './world';

/**
 * The ball pit: your kid's in there somewhere, under the balls, along with
 * everyone else's. Nobody can see them, only the balls heaving as they swim
 * about. Wade in (slowly), grab one and see. Yours: carry them to the exit.
 * Someone else's: their parent gets cross, and a parent who's been crossed
 * twice calls the staff on you.
 *
 * The kiosk helps: kids can smell meatballs (from afar) and cinnamon buns (up
 * close), and swim over. Whoever they are. Grab them before they eat it.
 */
export const PIT_TUNING = {
  /** Walking speed up to your chest in balls, as a fraction of normal (kids aren't slowed at all). */
  wade: 0.3,
  /** Staff wade too. */
  staffWade: 0.3,
  /** Speed with your kid over your head, on top of that. */
  carry: 0.8,
  kidRadius: 0.2,
  kidAccel: 9,
  /** Chance per second of a kid lying low (the balls go still), and for how long. */
  hideChance: 0.16,
  hideTime: [1.3, 2.4] as const,
  /**
   * Once the balls over them have settled (this long after stopping), they're
   * somewhere else: this far off, at least, and not right by you.
   */
  slipAfter: 0.9,
  slipDistance: 6,
  slipClear: 3,
  /** They pick somewhere this far away and swim there. */
  hop: [3, 10] as const,
  /** Their track snakes: size (radians) and speed (rad/s). */
  snake: 0.5,
  snakeRate: 4,
  /** How far you can reach under the balls, between centres. */
  reach: 0.95,
  /** Once you go for it you stretch this much further, so a kid who was in reach as you decided still is. */
  lunge: 0.25,
  /** Slower than this (tiles/s), a kid hardly stirs the balls. */
  stirSpeed: 0.5,
  /** Seconds between grabs, so you can't just rake the whole pit. */
  grabCooldown: 0.6,
  /** The wrong kid: held up this long, then they dive and dash off at this many times their speed. */
  heldUp: 1.1,
  dashTime: 1.2,
  dashSpeed: 1.5,
  /** How far from you the kids start, at least. */
  startClear: 5,
  /** A kid you've held up won't fall for food for a while. */
  shyTime: 8,
  /** Seconds at the counter before you're handed something. */
  serveTime: 0.4,
  /** How close a lured kid comes before helping themselves. */
  nibbleGap: 0.5,
} as const;

/**
 * What the kiosk sells. smell: how far off kids notice it (tiles). eatTime:
 * seconds a kid needs within arm's reach of you before it's gone.
 */
export const TREATS = {
  meatballs: { smell: 9, eatTime: 0.75 },
  bun: { smell: 4.5, eatTime: 1.4 },
} as const;
export type Treat = keyof typeof TREATS;

/** One end of the kiosk counter: solid tiles you walk up to. */
export interface Counter {
  treat: Treat;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Default number of times you can cross the same parent before they complain. */
export const ANGER_LIMIT = 2;

/** Your kid, in every store. */
export const YOUR_KID = 'Bjorn';
/** Everybody else's. */
export const KID_NAMES = ['Alva', 'Nils', 'Ebba', 'Olle', 'Saga', 'Sixten', 'Maja', 'Viggo', 'Tuva', 'Lukas', 'Freja', 'Elsa', 'Axel', 'Signe'] as const;

/** From the level file. */
export interface PitRules {
  /** Per tile: 1 where it's filled with balls. */
  balls: Uint8Array;
  angerLimit: number;
  counters: readonly Counter[];
}

export interface PitKid extends Body {
  name: string;
  /** Whose: index into families, or -1 for yours. */
  family: number;
  /** swim: under the balls. up: held up by you, not yours. mine: found, and held over your head. */
  state: 'swim' | 'up' | 'mine';
  /** Seconds left held up. */
  timer: number;
  speed: number;
  target: Vec2;
  /** Seconds left lying low / dashing away. */
  hide: number;
  /** Seconds spent lying low so far. */
  still: number;
  dash: number;
  /** Seconds without getting anywhere. */
  stuck: number;
  /** Seconds within arm's reach of your food. */
  nibble: number;
  /** Seconds left of not falling for food. */
  shy: number;
  phase: number;
  /** Appearance seed (same as their parent's). */
  look: number;
}

/** A waiting parent (or two) and how cross they are. */
export interface PitFamily {
  group: number;
  kid: number;
  anger: number;
}

export interface Pit extends PitRules {
  kids: PitKid[];
  families: PitFamily[];
  /** Index of your kid. */
  mine: number;
  cooldown: number;
  /** What you're holding, if anything. */
  treat: Treat | null;
  /** At the counter: being served what, and for how long so far. */
  serving: Treat | null;
  served: number;
}

const range = (world: World, [lo, hi]: readonly [number, number]) => lo + (hi - lo) * nextFloat(world.rng);

export function inBalls(grid: Grid, pit: PitRules, x: number, y: number): boolean {
  const c = Math.floor(x);
  const r = Math.floor(y);
  return inBounds(grid, c, r) && pit.balls[r * grid.width + c] === 1;
}

/** One kid per group of waiting parents, plus yours, spread out under the balls. */
export function createPit(world: World, rules: PitRules): Pit {
  const g = world.grid;
  const pit: Pit = { ...rules, kids: [], families: [], mine: 0, cooldown: 0, treat: null, serving: null, served: 0 };
  const tiles: number[] = [];
  rules.balls.forEach((b, i) => b && tiles.push(i));
  const names: string[] = [...KID_NAMES];
  const start = world.player.pos;

  const addKid = (family: number, look: number, called?: string) => {
    // Best of a few random spots: away from you and from each other.
    let best = tiles[0];
    let bestGap = -1;
    for (let k = 0; k < 12; k++) {
      const i = tiles[Math.floor(nextFloat(world.rng) * tiles.length)];
      const x = (i % g.width) + 0.5;
      const y = Math.floor(i / g.width) + 0.5;
      let gap = Math.hypot(x - start.x, y - start.y) < PIT_TUNING.startClear ? 0 : 99;
      for (const o of pit.kids) gap = Math.min(gap, Math.hypot(x - o.pos.x, y - o.pos.y));
      if (gap > bestGap) {
        bestGap = gap;
        best = i;
      }
    }
    const x = (best % g.width) + 0.5;
    const y = Math.floor(best / g.width) + 0.5;
    const name = called ?? names.splice(Math.floor(nextFloat(world.rng) * names.length), 1)[0] ?? `Kid ${pit.kids.length + 1}`;
    pit.kids.push({
      pos: vec(x, y), prevPos: vec(x, y), vel: vec(), radius: PIT_TUNING.kidRadius, mass: 0.5, facing: nextFloat(world.rng) * Math.PI * 2,
      name, family, state: 'swim', timer: 0, speed: range(world, KIND_TUNING.child.speed), target: vec(x, y),
      hide: 0, still: 0, dash: 0, stuck: 0, nibble: 0, shy: 0, phase: nextFloat(world.rng) * Math.PI * 2, look,
    });
    return pit.kids.length - 1;
  };

  pit.mine = addKid(-1, Math.floor(nextFloat(world.rng) * 1e6), YOUR_KID);
  world.groups.forEach((group, gi) => {
    if (!group.watch) return;
    pit.families.push({ group: gi, kid: pit.kids.length, anger: 0 });
    addKid(pit.families.length - 1, world.npcs[group.members[0]].look);
  });
  return pit;
}

/** Are you carrying your kid? */
export const hasKid = (world: World): boolean => world.pit !== undefined && world.pit.kids[world.pit.mine].state === 'mine';

/** The most any parent has been crossed. */
export const worstAnger = (pit: Pit): number => pit.families.reduce((n, f) => Math.max(n, f.anger), 0);

/** Speed multiplier where the player is: wading, and/or carrying a kid. */
export function pitSpeedFactor(world: World): number {
  if (!world.pit) return 1;
  const p = world.player.pos;
  return (inBalls(world.grid, world.pit, p.x, p.y) ? PIT_TUNING.wade : 1) * (hasKid(world) ? PIT_TUNING.carry : 1);
}

/** In (or right at the edge of) the balls with your hands free: you can have a feel about. */
export function canGrabKid(world: World): boolean {
  const pit = world.pit;
  if (!pit || world.phase !== 'running' || hasKid(world)) return false;
  const { x, y } = world.player.pos;
  const e = 0.6;
  return [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]].some(([dx, dy]) => inBalls(world.grid, pit, x + dx, y + dy));
}

/**
 * Can you see there's a kid within reach, and are you ready to grab? One lying
 * low doesn't count: the balls are still, so you'd have to guess.
 */
export function kidInReach(world: World): boolean {
  const pit = world.pit;
  if (!pit || pit.cooldown > 0 || !canGrabKid(world)) return false;
  const p = world.player.pos;
  return pit.kids.some((k) => k.state === 'swim' && (Math.hypot(k.vel.x, k.vel.y) > PIT_TUNING.stirSpeed || k.nibble > 0) && Math.hypot(k.pos.x - p.x, k.pos.y - p.y) <= PIT_TUNING.reach);
}

/** Reach under the balls and pull up the nearest kid. */
export function grabKid(world: World): void {
  const pit = world.pit;
  if (!pit || !canGrabKid(world) || pit.cooldown > 0) return;
  pit.cooldown = PIT_TUNING.grabCooldown;
  const p = world.player.pos;
  let best: PitKid | undefined;
  let bestD: number = PIT_TUNING.reach + PIT_TUNING.lunge;
  for (const k of pit.kids) {
    const d = Math.hypot(k.pos.x - p.x, k.pos.y - p.y);
    if (k.state !== 'swim' || d > bestD) continue;
    best = k;
    bestD = d;
  }
  if (!best) {
    world.events.push({ type: 'grabMissed', x: p.x, y: p.y });
    return;
  }
  best.vel.x = best.vel.y = 0;
  best.hide = best.dash = best.nibble = 0;
  const yours = best.family < 0;
  world.events.push({ type: 'kidGrabbed', kid: pit.kids.indexOf(best), name: best.name, yours, x: best.pos.x, y: best.pos.y });
  if (yours) {
    best.state = 'mine';
    pit.treat = null; // theirs now
    return;
  }
  best.state = 'up';
  best.timer = PIT_TUNING.heldUp;
  best.shy = PIT_TUNING.heldUp + PIT_TUNING.shyTime;
  crossParent(world, best.family);
}

/** You grabbed their kid. Often enough, and they call the staff. */
export function crossParent(world: World, family: number): void {
  const pit = world.pit!;
  const f = pit.families[family];
  f.anger++;
  const npc = world.groups[f.group].members[0];
  world.events.push({ type: 'parentAngry', npc, family, name: pit.kids[f.kid].name, anger: f.anger, limit: pit.angerLimit });
  if (f.anger % pit.angerLimit === 0) callStaff(world);
}

/** Standing at the counter with your hands free of kids: you get what's at that end of it (swapping what you had). */
export function updateKiosk(world: World, dt: number): void {
  const pit = world.pit!;
  const p = world.player;
  let at: Treat | null = null;
  let gap = p.radius + 0.12;
  // Not over the back of it, from in among the balls.
  if (!hasKid(world) && !inBalls(world.grid, pit, p.pos.x, p.pos.y)) {
    for (const c of pit.counters) {
      const d = Math.hypot(p.pos.x - Math.max(c.x, Math.min(p.pos.x, c.x + c.w)), p.pos.y - Math.max(c.y, Math.min(p.pos.y, c.y + c.h)));
      if (d >= gap) continue;
      gap = d;
      at = c.treat;
    }
  }
  if (at !== pit.serving) pit.served = 0;
  pit.serving = at;
  if (at === null || at === pit.treat) return;
  pit.served += dt;
  if (pit.served < PIT_TUNING.serveTime) return;
  pit.treat = at;
  world.events.push({ type: 'treatTaken', treat: at });
}

/** Steps from each ball tile to the ball tile nearest you, round the climbing frames (-1: can't get there). */
function scentField(world: World, pit: Pit): Int16Array {
  const { width, height } = world.grid;
  const p = world.player.pos;
  const field = new Int16Array(width * height).fill(-1);
  let from = -1;
  let gap = Infinity;
  pit.balls.forEach((b, i) => {
    if (!b) return;
    const d = Math.hypot((i % width) + 0.5 - p.x, Math.floor(i / width) + 0.5 - p.y);
    if (d >= gap) return;
    gap = d;
    from = i;
  });
  if (from < 0) return field;
  field[from] = 0;
  const queue = [from];
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    for (const n of [i - 1, i + 1, i - width, i + width]) {
      if (!pit.balls[n] || field[n] >= 0) continue;
      field[n] = field[i] + 1;
      queue.push(n);
    }
  }
  return field;
}

/** Where a kid who's smelled your food swims next: straight to you if the way's clear, else tile by tile. */
function followScent(world: World, pit: Pit, k: PitKid, field: Int16Array): void {
  const { width } = world.grid;
  const p = world.player.pos;
  const d = Math.hypot(p.x - k.pos.x, p.y - k.pos.y);
  let open = true;
  for (let s = 0.25; s < d - 0.6 && open; s += 0.25) open = inBalls(world.grid, pit, k.pos.x + ((p.x - k.pos.x) * s) / d, k.pos.y + ((p.y - k.pos.y) * s) / d);
  const here = Math.floor(k.pos.y) * width + Math.floor(k.pos.x);
  k.target.x = p.x;
  k.target.y = p.y;
  if (open || field[here] <= 0) return;
  const next = [here - 1, here + 1, here - width, here + width].find((n) => field[n] >= 0 && field[n] < field[here]);
  if (next === undefined) return;
  k.target.x = (next % width) + 0.5;
  k.target.y = Math.floor(next / width) + 0.5;
}

/** Kids swim about, get held up, or ride over your head. Runs after the player has moved. */
export function updateKids(world: World, dt: number): void {
  const pit = world.pit!;
  const t = PIT_TUNING;
  const grid = world.grid;
  pit.cooldown = Math.max(0, pit.cooldown - dt);
  const field = pit.treat ? scentField(world, pit) : undefined;
  const you = world.player.pos;
  const outside = (_: Grid, c: number, r: number) => !inBalls(grid, pit, c + 0.5, r + 0.5);

  for (const k of pit.kids) {
    if (k.state === 'mine') {
      carry(world, k);
      continue;
    }
    if (k.state === 'up') {
      k.timer -= dt;
      if (k.timer > 0) continue;
      k.state = 'swim';
      k.dash = t.dashTime;
      pickTarget(world, pit, k, true);
    }

    k.hide = Math.max(0, k.hide - dt);
    k.dash = Math.max(0, k.dash - dt);
    k.phase += t.snakeRate * dt;
    k.shy = Math.max(0, k.shy - dt);
    const gap = Math.hypot(you.x - k.pos.x, you.y - k.pos.y);
    const lured = pit.treat !== null && k.shy === 0 && k.dash === 0 && gap < TREATS[pit.treat].smell;
    k.nibble = lured && gap < t.reach ? k.nibble + dt : 0;
    if (lured && pit.treat && k.nibble >= TREATS[pit.treat].eatTime) {
      // Gone, and so are they.
      world.events.push({ type: 'treatStolen', treat: pit.treat, x: k.pos.x, y: k.pos.y });
      pit.treat = null;
      k.nibble = 0;
      k.dash = t.dashTime;
      pickTarget(world, pit, k, true);
    } else if (lured && field) {
      k.hide = 0; // can't resist
      k.stuck = 0;
      followScent(world, pit, k, field);
    }
    if (!lured && k.hide === 0 && k.dash === 0 && nextFloat(world.rng) < t.hideChance * dt) k.hide = range(world, t.hideTime);
    const still = k.still;
    k.still = k.hide > 0 ? still + dt : 0;
    if (still < t.slipAfter && k.still >= t.slipAfter) slipAway(world, pit, k);
    if (!lured && (Math.hypot(k.target.x - k.pos.x, k.target.y - k.pos.y) < 0.4 || k.stuck > 0.5)) pickTarget(world, pit, k, false);

    let vx = 0;
    let vy = 0;
    if (k.hide === 0 && !(lured && gap < t.nibbleGap)) {
      const a = Math.atan2(k.target.y - k.pos.y, k.target.x - k.pos.x) + Math.sin(k.phase) * t.snake * (lured ? 0.5 : 1);
      const speed = k.speed * (k.dash > 0 ? t.dashSpeed : 1);
      vx = Math.cos(a) * speed;
      vy = Math.sin(a) * speed;
    }
    // Two kids don't share a spot.
    for (const o of pit.kids) {
      if (o === k) continue;
      const dx = k.pos.x - o.pos.x;
      const dy = k.pos.y - o.pos.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.8 || d < 1e-6) continue;
      vx += (dx / d) * (0.8 - d) * 3;
      vy += (dy / d) * (0.8 - d) * 3;
    }
    const ax = vx - k.vel.x;
    const ay = vy - k.vel.y;
    const f = Math.min(1, (t.kidAccel * dt) / Math.max(1e-6, Math.hypot(ax, ay)));
    k.vel.x += ax * f;
    k.vel.y += ay * f;
    k.pos.x += k.vel.x * dt;
    k.pos.y += k.vel.y * dt;
    resolveCircleVsGrid(grid, k.pos, k.vel, k.radius, outside);
    const speed = Math.hypot(k.vel.x, k.vel.y);
    if (speed > 0.2) k.facing = Math.atan2(k.vel.y, k.vel.x);
    k.stuck = k.hide === 0 && speed < 0.4 ? k.stuck + dt : 0;
  }
}

/** Unseen, to a random spot elsewhere in the pit; they surface there when they start moving again. */
function slipAway(world: World, pit: Pit, k: PitKid): void {
  const { width } = world.grid;
  const p = world.player.pos;
  for (let tries = 0; tries < 60; tries++) {
    const i = Math.floor(nextFloat(world.rng) * pit.balls.length);
    if (!pit.balls[i]) continue;
    const x = (i % width) + 0.5;
    const y = Math.floor(i / width) + 0.5;
    if (Math.hypot(x - k.pos.x, y - k.pos.y) < PIT_TUNING.slipDistance || Math.hypot(x - p.x, y - p.y) < PIT_TUNING.slipClear) continue;
    if (pit.kids.some((o) => o !== k && Math.hypot(x - o.pos.x, y - o.pos.y) < 1.5)) continue;
    k.pos.x = k.prevPos.x = x;
    k.pos.y = k.prevPos.y = y;
    k.vel.x = k.vel.y = 0;
    pickTarget(world, pit, k, false);
    return;
  }
}

/** Held over your head: goes where you go. */
function carry(world: World, k: PitKid): void {
  const p = world.player;
  k.pos.x = p.pos.x;
  k.pos.y = p.pos.y;
  k.vel.x = p.vel.x;
  k.vel.y = p.vel.y;
  k.facing = p.facing;
}

/** Somewhere else in the pit they can swim straight to; away from you if they're fleeing. */
function pickTarget(world: World, pit: Pit, k: PitKid, flee: boolean): void {
  const p = world.player.pos;
  let best = -Infinity;
  k.stuck = 0;
  for (let i = 0; i < 16; i++) {
    const a = nextFloat(world.rng) * Math.PI * 2;
    const reach = range(world, PIT_TUNING.hop);
    // Swim that way as far as the balls go.
    let far = 0;
    while (far < reach && clear(world.grid, pit, k.pos.x + Math.cos(a) * (far + 0.25), k.pos.y + Math.sin(a) * (far + 0.25), k.radius)) far += 0.25;
    const x = k.pos.x + Math.cos(a) * far;
    const y = k.pos.y + Math.sin(a) * far;
    const score = flee ? Math.hypot(x - p.x, y - p.y) : far >= PIT_TUNING.hop[0] ? 100 : far;
    if (score <= best) continue;
    best = score;
    k.target.x = x;
    k.target.y = y;
    if (score === 100) return;
  }
}

const clear = (grid: Grid, pit: Pit, x: number, y: number, r: number): boolean =>
  inBalls(grid, pit, x - r, y - r) && inBalls(grid, pit, x + r, y - r) && inBalls(grid, pit, x - r, y + r) && inBalls(grid, pit, x + r, y + r);

/** Out of the exit with your kid: done. Without: not going anywhere. Returns true once you've left together. */
export function updatePitExit(world: World): boolean {
  const { x, y } = world.player.pos;
  const onExit = tileAt(world.grid, Math.floor(x), Math.floor(y)) === Tile.Exit;
  const fresh = onExit && !world.onExit;
  world.onExit = onExit;
  if (!fresh) return false;
  if (hasKid(world)) return true;
  world.events.push({ type: 'noKid', name: world.pit!.kids[world.pit!.mine].name });
  return false;
}

/** Tiles in ball zones that aren't taken up by climbing frames. */
export function ballTiles(grid: Grid, isBallZone: (zone: string) => boolean): Uint8Array {
  return Uint8Array.from(grid.tiles, (_, i) => (!isSolid(grid, i % grid.width, Math.floor(i / grid.width)) && isBallZone(grid.zoneIds[grid.zones[i]]) ? 1 : 0));
}
