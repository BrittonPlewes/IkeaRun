import { PENALTY_TUNING, createBreakables, resolveBreakables, type Breakable, type BreakableDef } from './breakables';
import { resolveCircleVsGrid } from './collision';
import { solveContacts } from './contacts';
import { removeExitedNpcs, spawnCrowd, steerCrowd, type NpcGroupDef } from './crowd';
import { PLAYER_TUNING, type Npc, type NpcGroup, type Player, type Shelf } from './entities';
import type { SimEvent } from './events';
import { Tile, tileAt, zoneAt, type Grid } from './grid';
import type { InputFrame } from './input';
import { computeExitFlow } from './navigation';
import { createRng, type Rng } from './rng';
import { extraItems, isStillNeeded, missingItems } from './shopping';
import { SpatialHash } from './spatial';
import { copyVec, vec, type Vec2 } from './vec';

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export type Phase = 'ready' | 'running' | 'finished';

export interface WorldInit {
  grid: Grid;
  playerSpawn: Vec2;
  shelves?: readonly Shelf[];
  shoppingList?: readonly string[];
  npcGroups?: readonly NpcGroupDef[];
  breakables?: readonly BreakableDef[];
  /** Precomputed exit flow field (shared between runs); computed if omitted. */
  exitFlow?: Float32Array;
  seed?: number;
}

export interface World {
  tick: number;
  grid: Grid;
  player: Player;
  rng: Rng;
  /** 'ready' until the player first moves; the clock (and the crowd) start then. */
  phase: Phase;
  startTick: number;
  endTick: number;
  currentZone: string | undefined;
  shoppingList: readonly string[];
  basket: string[];
  shelves: Shelf[];
  /** Per tile: index into shelves, or -1. */
  shelfIndex: Int16Array;
  /**
   * Shelves the player touched last step, with how long they've been touching
   * (seconds), or -1 once this touch has already taken an item.
   */
  touchingShelves: Map<number, number>;
  breakables: Breakable[];
  /** Time added to the clock: breakages as they happen, extras at checkout. */
  penalties: Penalty[];
  onExit: boolean;
  /** Decoy tile index the player is currently pressed against, or -1. */
  touchingDecoy: number;
  npcs: Npc[];
  groups: NpcGroup[];
  /** Where shoppers re-enter the store. */
  entrance: Vec2;
  exitFlow: Float32Array;
  hash: SpatialHash;
  /** Events produced by the most recent step only. */
  events: SimEvent[];
}

export interface Penalty {
  reason: 'broke' | 'extra';
  /** What was broken, or the extra item's id. */
  what: string;
  seconds: number;
}

export function createWorld(init: WorldInit): World {
  const p = init.playerSpawn;
  const shelves = (init.shelves ?? []).map((s) => ({ col: s.col, row: s.row, stock: [...s.stock], initial: [...(s.initial ?? s.stock)] }));
  const shelfIndex = new Int16Array(init.grid.width * init.grid.height).fill(-1);
  shelves.forEach((s, i) => (shelfIndex[s.row * init.grid.width + s.col] = i));

  const world: World = {
    tick: 0,
    grid: init.grid,
    player: {
      pos: copyVec(p),
      prevPos: copyVec(p),
      vel: vec(),
      facing: 0,
      radius: PLAYER_TUNING.radius,
      mass: PLAYER_TUNING.mass,
      stagger: 0,
    },
    rng: createRng(init.seed ?? 1),
    phase: 'ready',
    startTick: 0,
    endTick: 0,
    currentZone: undefined,
    shoppingList: init.shoppingList ?? [],
    basket: [],
    shelves,
    shelfIndex,
    touchingShelves: new Map(),
    breakables: createBreakables(init.breakables ?? []),
    penalties: [],
    onExit: false,
    touchingDecoy: -1,
    npcs: [],
    groups: [],
    entrance: copyVec(p),
    exitFlow: init.exitFlow ?? computeExitFlow(init.grid),
    hash: new SpatialHash(),
    events: [],
  };
  spawnCrowd(world, init.npcGroups ?? []);
  return world;
}

/** Seconds on the run clock. */
export function elapsedSeconds(world: World): number {
  if (world.phase === 'ready') return 0;
  const end = world.phase === 'finished' ? world.endTick : world.tick;
  return (end - world.startTick) * SIM_DT;
}

export const penaltySeconds = (world: World): number => world.penalties.reduce((sum, p) => sum + p.seconds, 0);

export function stepWorld(world: World, input: InputFrame, dt: number = SIM_DT): void {
  world.events.length = 0;
  world.tick++;

  const moving = Math.hypot(input.moveX, input.moveY) > 0.01;
  if (world.phase === 'ready' && moving) {
    world.phase = 'running';
    world.startTick = world.tick - 1;
    world.events.push({ type: 'runStarted' });
  }
  const crowdActive = world.phase !== 'ready';

  // 1. Steering: everyone decides on a velocity.
  const p = world.player;
  savePrev(p.pos, p.prevPos);
  for (const n of world.npcs) savePrev(n.pos, n.prevPos);
  steerPlayer(world, world.phase === 'finished' ? { moveX: 0, moveY: 0 } : input, dt);
  if (crowdActive) steerCrowd(world, dt);

  // 2. Integrate.
  integrate(p.pos, p.vel, dt);
  if (crowdActive) for (const n of world.npcs) if (n.active) integrate(n.pos, n.vel, dt);

  // 3. Bodies push each other, then walls push everyone.
  if (crowdActive) solveContacts(world);
  resolveBreakables(world, dt);
  resolveCircleVsGrid(world.grid, p.pos, p.vel, p.radius);
  if (crowdActive) for (const n of world.npcs) if (n.active) resolveCircleVsGrid(world.grid, n.pos, n.vel, n.radius);

  // 4. Game rules.
  updateDecoyThud(world, input);
  updateZone(world);
  if (crowdActive) removeExitedNpcs(world);
  if (world.phase === 'running') {
    updatePickups(world, dt);
    updateCheckout(world);
  }
}

const savePrev = (pos: Vec2, prev: Vec2) => {
  prev.x = pos.x;
  prev.y = pos.y;
};
const integrate = (pos: Vec2, vel: Vec2, dt: number) => {
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
};

function steerPlayer(world: World, input: InputFrame, dt: number): void {
  const p = world.player;
  let ix = input.moveX;
  let iy = input.moveY;
  const len = Math.hypot(ix, iy);
  if (len > 1) {
    ix /= len;
    iy /= len;
  }

  // Accelerate toward the target velocity, capped per step. Staggering dulls control.
  const control = p.stagger > 0 ? PLAYER_TUNING.staggerControl : 1;
  p.stagger = Math.max(0, p.stagger - dt);
  const tx = ix * PLAYER_TUNING.maxSpeed;
  const ty = iy * PLAYER_TUNING.maxSpeed;
  let dvx = tx - p.vel.x;
  let dvy = ty - p.vel.y;
  const dvLen = Math.hypot(dvx, dvy);
  const maxDv = (len > 0.01 ? PLAYER_TUNING.accel : PLAYER_TUNING.decel) * control * dt;
  if (dvLen > maxDv) {
    dvx = (dvx / dvLen) * maxDv;
    dvy = (dvy / dvLen) * maxDv;
  }
  p.vel.x += dvx;
  p.vel.y += dvy;

  if (len > 0.01) p.facing = Math.atan2(iy, ix);
}

/** Pushing into a decoy goes "thud" once per contact (the renderer rattles it). */
function updateDecoyThud(world: World, input: InputFrame): void {
  const { pos, radius } = world.player;
  const g = world.grid;
  let touching = -1;
  for (let row = Math.floor(pos.y - radius - 0.05); row <= Math.floor(pos.y + radius + 0.05); row++) {
    for (let col = Math.floor(pos.x - radius - 0.05); col <= Math.floor(pos.x + radius + 0.05); col++) {
      if (tileAt(g, col, row) !== Tile.Decoy) continue;
      const cx = Math.max(col, Math.min(pos.x, col + 1));
      const cy = Math.max(row, Math.min(pos.y, row + 1));
      const dx = cx - pos.x;
      const dy = cy - pos.y;
      const d = Math.hypot(dx, dy);
      if (d > radius + 0.05) continue;
      // Only counts if you're actually pushing toward it.
      if (d > 1e-6 && (input.moveX * dx + input.moveY * dy) / d > 0.5) touching = row * g.width + col;
    }
  }
  if (touching >= 0 && touching !== world.touchingDecoy) {
    world.events.push({ type: 'thud', col: touching % g.width, row: Math.floor(touching / g.width) });
  }
  world.touchingDecoy = touching;
}

function updateZone(world: World): void {
  const zone = zoneAt(world.grid, Math.floor(world.player.pos.x), Math.floor(world.player.pos.y));
  if (zone !== undefined && zone !== world.currentZone) {
    world.currentZone = zone;
    world.events.push({ type: 'zoneEntered', zoneId: zone });
  }
}

/**
 * Touching a stocked shelf takes one item; you have to let go and touch again
 * for another. Items you still need come instantly; anything else only after
 * a brief, continuous touch, so glancing off a shelf doesn't buy you a lamp.
 */
function updatePickups(world: World, dt: number): void {
  const { pos } = world.player;
  const reach = world.player.radius + PLAYER_TUNING.pickupReach;
  const now = new Map<number, number>();

  for (let row = Math.floor(pos.y - reach); row <= Math.floor(pos.y + reach); row++) {
    for (let col = Math.floor(pos.x - reach); col <= Math.floor(pos.x + reach); col++) {
      if (col < 0 || row < 0 || col >= world.grid.width || row >= world.grid.height) continue;
      const s = world.shelfIndex[row * world.grid.width + col];
      if (s < 0) continue;
      const dx = pos.x - Math.max(col, Math.min(pos.x, col + 1));
      const dy = pos.y - Math.max(row, Math.min(pos.y, row + 1));
      if (dx * dx + dy * dy > reach * reach) continue;

      let touched = world.touchingShelves.get(s) ?? 0;
      const shelf = world.shelves[s];
      // A fresh touch on a display that keeps several of an extra you're carrying puts it back.
      if (touched === 0) {
        const back = returnableExtra(world, shelf);
        if (back !== undefined) {
          world.basket.splice(world.basket.lastIndexOf(back), 1);
          shelf.stock.push(back);
          world.events.push({ type: 'itemReturned', itemId: back, shelf: s });
          now.set(s, -1);
          continue;
        }
      }
      if (touched >= 0 && shelf.stock.length > 0) {
        touched += dt;
        const itemId = shelf.stock[shelf.stock.length - 1];
        const onList = isStillNeeded(world.shoppingList, world.basket, itemId);
        if (onList || touched >= PENALTY_TUNING.extraGrace - 1e-9) {
          shelf.stock.pop();
          world.basket.push(itemId);
          world.events.push({ type: 'itemPicked', itemId, shelf: s, onList });
          touched = -1;
        }
      }
      now.set(s, touched);
    }
  }
  world.touchingShelves = now;
}

const countOf = (ids: readonly string[], id: string) => ids.reduce((n, x) => n + (x === id ? 1 : 0), 0);

/** An extra in the basket this display would take back, if any. */
export function returnableExtra(world: World, shelf: Shelf): string | undefined {
  const initial = shelf.initial ?? [];
  for (const id of new Set(extraItems(world.shoppingList, world.basket))) {
    const kept = countOf(initial, id);
    if (kept >= PENALTY_TUNING.returnMinStock && countOf(shelf.stock, id) < kept) return id;
  }
  return undefined;
}

function updateCheckout(world: World): void {
  const onExit = tileAt(world.grid, Math.floor(world.player.pos.x), Math.floor(world.player.pos.y)) === Tile.Exit;
  if (onExit && !world.onExit) {
    const missing = missingItems(world.shoppingList, world.basket);
    if (missing.length === 0) {
      world.phase = 'finished';
      world.endTick = world.tick;
      for (const id of extraItems(world.shoppingList, world.basket)) {
        world.penalties.push({ reason: 'extra', what: id, seconds: PENALTY_TUNING.extra });
      }
      const seconds = elapsedSeconds(world);
      const penalty = penaltySeconds(world);
      world.events.push({ type: 'runFinished', seconds, penalty, total: seconds + penalty });
    } else {
      world.events.push({ type: 'checkoutBlocked', missing });
    }
  }
  world.onExit = onExit;
}
