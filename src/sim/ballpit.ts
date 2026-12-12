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
 * about. Wade in (slowly), grab one and see. Yours: drag them to the exit.
 * Someone else's: their parent gets cross, and a parent who's been crossed
 * three times calls the staff on you.
 */
export const PIT_TUNING = {
  /** Walking speed up to your chest in balls, as a fraction of normal (kids aren't slowed at all). */
  wade: 0.3,
  /** Staff wade too. */
  staffWade: 0.3,
  /** Speed with a kid in tow, on top of that. */
  drag: 0.8,
  kidRadius: 0.2,
  kidAccel: 9,
  /** Chance per second of a kid lying low (the balls go still), and for how long. */
  hideChance: 0.16,
  hideTime: [0.6, 2] as const,
  /** They pick somewhere this far away and swim there. */
  hop: [3, 10] as const,
  /** Their track snakes: size (radians) and speed (rad/s). */
  snake: 0.5,
  snakeRate: 4,
  /** How far you can reach under the balls, between centres. */
  reach: 0.95,
  /** Seconds between grabs, so you can't just rake the whole pit. */
  grabCooldown: 0.6,
  /** The wrong kid: held up this long, then they dive and dash off at this many times their speed. */
  heldUp: 1.1,
  dashTime: 1.2,
  dashSpeed: 1.5,
  /** Your kid trails this far behind you. */
  leash: 0.55,
  /** How far from you the kids start, at least. */
  startClear: 5,
} as const;

/** Default number of times you can cross the same parent before they complain. */
export const ANGER_LIMIT = 3;

export const KID_NAMES = ['Alva', 'Nils', 'Ebba', 'Olle', 'Saga', 'Sixten', 'Maja', 'Viggo', 'Tuva', 'Lukas', 'Freja', 'Elsa', 'Axel', 'Signe'] as const;

/** From the level file. */
export interface PitRules {
  /** Per tile: 1 where it's filled with balls. */
  balls: Uint8Array;
  angerLimit: number;
}

export interface PitKid extends Body {
  name: string;
  /** Whose: index into families, or -1 for yours. */
  family: number;
  /** swim: under the balls. up: held up by you, not yours. mine: found, and being dragged along. */
  state: 'swim' | 'up' | 'mine';
  /** Seconds left held up. */
  timer: number;
  speed: number;
  target: Vec2;
  /** Seconds left lying low / dashing away. */
  hide: number;
  dash: number;
  /** Seconds without getting anywhere. */
  stuck: number;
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
  const pit: Pit = { ...rules, kids: [], families: [], mine: 0, cooldown: 0 };
  const tiles: number[] = [];
  rules.balls.forEach((b, i) => b && tiles.push(i));
  const names: string[] = [...KID_NAMES];
  const start = world.player.pos;

  const addKid = (family: number, look: number) => {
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
    const name = names.splice(Math.floor(nextFloat(world.rng) * names.length), 1)[0] ?? `Kid ${pit.kids.length + 1}`;
    pit.kids.push({
      pos: vec(x, y), prevPos: vec(x, y), vel: vec(), radius: PIT_TUNING.kidRadius, mass: 0.5, facing: nextFloat(world.rng) * Math.PI * 2,
      name, family, state: 'swim', timer: 0, speed: range(world, KIND_TUNING.child.speed), target: vec(x, y),
      hide: 0, dash: 0, stuck: 0, phase: nextFloat(world.rng) * Math.PI * 2, look,
    });
    return pit.kids.length - 1;
  };

  pit.mine = addKid(-1, Math.floor(nextFloat(world.rng) * 1e6));
  world.groups.forEach((group, gi) => {
    if (!group.watch) return;
    pit.families.push({ group: gi, kid: pit.kids.length, anger: 0 });
    addKid(pit.families.length - 1, world.npcs[group.members[0]].look);
  });
  return pit;
}

/** Are you dragging your kid along? */
export const hasKid = (world: World): boolean => world.pit !== undefined && world.pit.kids[world.pit.mine].state === 'mine';

/** The most any parent has been crossed. */
export const worstAnger = (pit: Pit): number => pit.families.reduce((n, f) => Math.max(n, f.anger), 0);

/** Speed multiplier where the player is: wading, and/or dragging a kid. */
export function pitSpeedFactor(world: World): number {
  if (!world.pit) return 1;
  const p = world.player.pos;
  return (inBalls(world.grid, world.pit, p.x, p.y) ? PIT_TUNING.wade : 1) * (hasKid(world) ? PIT_TUNING.drag : 1);
}

/** In (or right at the edge of) the balls with your hands free: you can have a feel about. */
export function canGrabKid(world: World): boolean {
  const pit = world.pit;
  if (!pit || world.phase !== 'running' || hasKid(world)) return false;
  const { x, y } = world.player.pos;
  const e = 0.6;
  return [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]].some(([dx, dy]) => inBalls(world.grid, pit, x + dx, y + dy));
}

/** Reach under the balls and pull up the nearest kid. */
export function grabKid(world: World): void {
  const pit = world.pit;
  if (!pit || !canGrabKid(world) || pit.cooldown > 0) return;
  pit.cooldown = PIT_TUNING.grabCooldown;
  const p = world.player.pos;
  let best: PitKid | undefined;
  let bestD: number = PIT_TUNING.reach;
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
  best.hide = best.dash = 0;
  const yours = best.family < 0;
  world.events.push({ type: 'kidGrabbed', kid: pit.kids.indexOf(best), name: best.name, yours, x: best.pos.x, y: best.pos.y });
  if (yours) {
    best.state = 'mine';
    return;
  }
  best.state = 'up';
  best.timer = PIT_TUNING.heldUp;
  crossParent(world, best.family, 'grab');
}

/** You grabbed their kid (or barged into them). Often enough, and they call the staff. */
export function crossParent(world: World, family: number, cause: 'grab' | 'bump'): void {
  const pit = world.pit!;
  const f = pit.families[family];
  f.anger++;
  const npc = world.groups[f.group].members[0];
  world.events.push({ type: 'parentAngry', npc, family, name: pit.kids[f.kid].name, anger: f.anger, limit: pit.angerLimit, cause });
  if (f.anger % pit.angerLimit === 0) callStaff(world);
}

/** Which family a shopper is waiting with, or -1. */
export const familyOf = (pit: Pit, group: number): number => pit.families.findIndex((f) => f.group === group);

/** Kids swim about, get held up, or trail along behind you. Runs after the player has moved. */
export function updateKids(world: World, dt: number): void {
  const pit = world.pit!;
  const t = PIT_TUNING;
  const grid = world.grid;
  pit.cooldown = Math.max(0, pit.cooldown - dt);
  const outside = (_: Grid, c: number, r: number) => !inBalls(grid, pit, c + 0.5, r + 0.5);

  for (const k of pit.kids) {
    if (k.state === 'mine') {
      trail(world, k, dt);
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
    if (k.hide === 0 && k.dash === 0 && nextFloat(world.rng) < t.hideChance * dt) k.hide = range(world, t.hideTime);
    if (Math.hypot(k.target.x - k.pos.x, k.target.y - k.pos.y) < 0.4 || k.stuck > 0.5) pickTarget(world, pit, k, false);

    let vx = 0;
    let vy = 0;
    if (k.hide === 0) {
      const a = Math.atan2(k.target.y - k.pos.y, k.target.x - k.pos.x) + Math.sin(k.phase) * t.snake;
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

/** Dragged by the hand: keeps within arm's length behind you, round corners too. */
function trail(world: World, k: PitKid, dt: number): void {
  const p = world.player.pos;
  const dx = p.x - k.pos.x;
  const dy = p.y - k.pos.y;
  const d = Math.hypot(dx, dy);
  if (d > PIT_TUNING.leash) {
    k.pos.x += (dx / d) * (d - PIT_TUNING.leash);
    k.pos.y += (dy / d) * (d - PIT_TUNING.leash);
    k.facing = Math.atan2(dy, dx);
  }
  resolveCircleVsGrid(world.grid, k.pos, k.vel, k.radius);
  k.vel.x = (k.pos.x - k.prevPos.x) / dt;
  k.vel.y = (k.pos.y - k.prevPos.y) / dt;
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
