import { CATALOG } from '../level/catalog';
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
import { createComplaints, staffCaughtPlayer, steerStaff, type Complaints, type Staff } from './staff';
import { createFloorItems, resolveFloorItems, type FloorItem, type FloorItemDef } from './floor-items';
import { PENALTY_TUNING } from './penalties';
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
  floorItems?: readonly FloorItemDef[];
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
  /** How a finished run ended: through the checkout, or escorted out by staff. */
  outcome: 'checkout' | 'caught' | undefined;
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
  /** Loose products standing on the floor. */
  floorItems: FloorItem[];
  /** Same as touchingShelves, for floor items. */
  touchingFloor: Map<number, number>;
  /** Time added to the clock (extras, at checkout). */
  penalties: Penalty[];
  onExit: boolean;
  /** Decoy tile index the player is currently pressed against, or -1. */
  touchingDecoy: number;
  npcs: Npc[];
  groups: NpcGroup[];
  /** Hard bumps so far, and the staff they've brought down on you. */
  complaints: Complaints;
  staff: Staff[];
  /** Where shoppers re-enter the store. */
  entrance: Vec2;
  exitFlow: Float32Array;
  hash: SpatialHash;
  /** Events produced by the most recent step only. */
  events: SimEvent[];
}

export interface Penalty {
  reason: 'extra';
  /** The extra item's id. */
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
    outcome: undefined,
    startTick: 0,
    endTick: 0,
    currentZone: undefined,
    shoppingList: init.shoppingList ?? [],
    basket: [],
    shelves,
    shelfIndex,
    touchingShelves: new Map(),
    floorItems: createFloorItems(init.floorItems ?? []),
    touchingFloor: new Map(),
    penalties: [],
    onExit: false,
    touchingDecoy: -1,
    npcs: [],
    groups: [],
    complaints: createComplaints(),
    staff: [],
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

/** Start the clock (and the crowd). Moving also starts it, if nothing else has. */
export function startRun(world: World): void {
  if (world.phase !== 'ready') return;
  world.phase = 'running';
  world.startTick = world.tick;
  world.events.push({ type: 'runStarted' });
}

export function stepWorld(world: World, input: InputFrame, dt: number = SIM_DT): void {
  world.events.length = 0;
  if (world.phase === 'ready' && Math.hypot(input.moveX, input.moveY) > 0.01) startRun(world);
  world.tick++;
  const crowdActive = world.phase !== 'ready';

  // 1. Steering: everyone decides on a velocity.
  const p = world.player;
  savePrev(p.pos, p.prevPos);
  for (const n of world.npcs) savePrev(n.pos, n.prevPos);
  for (const s of world.staff) savePrev(s.pos, s.prevPos);
  steerPlayer(world, world.phase === 'finished' ? { moveX: 0, moveY: 0 } : input, dt);
  if (crowdActive) steerCrowd(world, dt);
  if (world.phase === 'running') steerStaff(world, dt);
  else for (const s of world.staff) s.vel.x = s.vel.y = 0;

  // 2. Integrate.
  integrate(p.pos, p.vel, dt);
  if (crowdActive) for (const n of world.npcs) if (n.active) integrate(n.pos, n.vel, dt);
  for (const s of world.staff) integrate(s.pos, s.vel, dt);

  // 3. Bodies push each other, then walls push everyone.
  if (crowdActive) solveContacts(world);
  resolveFloorItems(world.floorItems, crowdActive ? [p, ...world.npcs.filter((n) => n.active), ...world.staff] : [p], dt);
  resolveCircleVsGrid(world.grid, p.pos, p.vel, p.radius);
  if (crowdActive) for (const n of world.npcs) if (n.active) resolveCircleVsGrid(world.grid, n.pos, n.vel, n.radius);
  for (const s of world.staff) resolveCircleVsGrid(world.grid, s.pos, s.vel, s.radius);

  // 4. Game rules.
  updateDecoyThud(world, input);
  updateZone(world);
  if (crowdActive) removeExitedNpcs(world);
  if (world.phase === 'running') {
    updatePickups(world, dt);
    updateCheckout(world);
  }
  if (world.phase === 'running' && staffCaughtPlayer(world)) {
    world.phase = 'finished';
    world.outcome = 'caught';
    world.endTick = world.tick;
    world.events.push({ type: 'caught', seconds: elapsedSeconds(world) });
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
  const top = PLAYER_TUNING.maxSpeed * carrySpeedFactor(world.basket);
  const tx = ix * top;
  const ty = iy * top;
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

/** Big things are awkward to carry: each one slows you down a little. */
export function carrySpeedFactor(basket: readonly string[]): number {
  const large = basket.reduce((n, id) => n + (CATALOG[id]?.size === 'large' ? 1 : 0), 0);
  return Math.max(PLAYER_TUNING.carrySlowMin, 1 - large * PLAYER_TUNING.carrySlowPerLarge);
}

/**
 * Touching a stocked display (or a floor item) takes one item; you have to let
 * go and touch again for another. Items you still need come instantly;
 * anything else only after a brief, continuous touch, so glancing off a shelf
 * doesn't buy you a lamp.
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

      const touched = world.touchingShelves.get(s) ?? 0;
      const shelf = world.shelves[s];
      const x = col + 0.5;
      const y = row + 0.5;
      // A fresh touch on a display that keeps several of an extra you're carrying puts it back.
      if (touched === 0) {
        const back = returnableExtra(world, shelf);
        if (back !== undefined) {
          world.basket.splice(world.basket.lastIndexOf(back), 1);
          shelf.stock.push(back);
          world.events.push({ type: 'itemReturned', itemId: back, shelf: s, x, y });
          now.set(s, -1);
          continue;
        }
      }
      const itemId = shelf.stock[shelf.stock.length - 1];
      now.set(s, touchToTake(world, touched, dt, itemId, () => {
        shelf.stock.pop();
        return { from: 'shelf', index: s, x, y };
      }));
    }
  }
  world.touchingShelves = now;

  const nowFloor = new Map<number, number>();
  world.floorItems.forEach((f, i) => {
    if (f.taken) return;
    const r = reach + f.radius;
    if ((pos.x - f.pos.x) ** 2 + (pos.y - f.pos.y) ** 2 > r * r) return;
    nowFloor.set(i, touchToTake(world, world.touchingFloor.get(i) ?? 0, dt, f.itemId, () => {
      f.taken = true;
      return { from: 'floor', index: i, x: f.pos.x, y: f.pos.y };
    }));
  });
  world.touchingFloor = nowFloor;
}

/**
 * One step of touching something that offers `itemId` (undefined: nothing left).
 * Returns the new touch time, or -1 once this touch has taken something.
 */
function touchToTake(
  world: World,
  touched: number,
  dt: number,
  itemId: string | undefined,
  take: () => { from: 'shelf' | 'floor'; index: number; x: number; y: number },
): number {
  if (touched < 0 || itemId === undefined) return touched;
  const t = touched + dt;
  const onList = isStillNeeded(world.shoppingList, world.basket, itemId);
  if (!onList && t < PENALTY_TUNING.extraGrace - 1e-9) return t;
  const where = take();
  world.basket.push(itemId);
  world.events.push({ type: 'itemPicked', itemId, onList, ...where });
  return -1;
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
      world.outcome = 'checkout';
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
