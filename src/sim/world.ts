import { CATALOG, isBulky } from '../level/catalog';
import {
  CART_TUNING, applyProxies, cartCircles, cartProxies, createCarts, grabOrRelease, handItems, heldCart, integrateCart,
  itemsWithYou, removeFromPlayer, resolveRigVsGrid, rigMass, rigOf, rollParkedCart, steerHeldCart, syncHeldCart,
  type Cart, type CartDef, type CartProxy,
} from './cart';
import { createPit, grabKid, pitSpeedFactor, updateKids, updateKiosk, updatePitExit, type Pit, type PitRules } from './ballpit';
import { LOT_TUNING, createLot, looseCargo, pressFob, updateAtCar, updateLot, type Lot, type LotRules } from './parking';
import { updateTraffic } from './traffic';
import { resolveCircleVsGrid } from './collision';
import { solveContacts } from './contacts';
import { blocksShopper, removeExitedNpcs, spawnCrowd, steerCrowd, type NpcGroupDef } from './crowd';
import { syncPushedCarts, updateNpcCarts } from './npc-carts';
import { SALE_TUNING, priceIn, shoppersGrab, updateSaleClock, type SaleRules } from './sale';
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
  carts?: readonly CartDef[];
  /** Precomputed exit flow field (shared between runs); computed if omitted. */
  exitFlow?: Float32Array;
  seed?: number;
  /** Kronor you may spend. Unlimited if omitted. */
  budget?: number;
  /** Spare carts shoppers leave in each department, so there's always one for you. Default 1. */
  cartReserve?: number;
  /** Sale day (no list, a countdown, everything discounted). See sale.ts. */
  sale?: SaleRules;
  /** The ball pit (no list: find your kid and bring them out). See ballpit.ts. */
  ballpit?: PitRules;
  /** The parking lot (no list: find your car without losing the load). See parking.ts. */
  parking?: LotRules;
}

export interface World {
  tick: number;
  grid: Grid;
  player: Player;
  rng: Rng;
  /** 'ready' until the player first moves; the clock (and the crowd) start then. */
  phase: Phase;
  /**
   * How a finished run ended: through the checkout, or escorted out by staff;
   * on sale day, past the finish line when time ran out (sale), or not (missed);
   * from the ball pit, out of the door with your kid (collected);
   * from the parking lot, at your car (home).
   */
  outcome: 'checkout' | 'caught' | 'sale' | 'missed' | 'collected' | 'home' | undefined;
  /** Sale day rules, if this is one. */
  sale: SaleRules | undefined;
  /** The ball pit and who's in it, if this store has one. */
  pit: Pit | undefined;
  /** The parking lot, your car and what's on your cart, if that's where you are. */
  lot: Lot | undefined;
  startTick: number;
  endTick: number;
  currentZone: string | undefined;
  shoppingList: readonly string[];
  /** Everything you've bought (what's with you, plus what's in carts you've left behind). */
  basket: string[];
  /** Kronor you may spend; everything in the basket counts against it. */
  budget: number;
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
  /** Shopping carts, parked or pushed. */
  carts: Cart[];
  /** Spare (empty, parked) carts shoppers must leave in each department. */
  cartReserve: number;
  /** Floor items smashed with a cart (charged at checkout). */
  broken: string[];
  /** Time added to the clock (breakages, at checkout). */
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
  /** broken: smashed with a cart; left: lying in the parking lot. */
  reason: 'broken' | 'left';
  /** The item's id. */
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
    sale: init.sale,
    pit: undefined,
    lot: undefined,
    startTick: 0,
    endTick: 0,
    currentZone: undefined,
    shoppingList: init.shoppingList ?? [],
    basket: [],
    budget: init.budget ?? Infinity,
    shelves,
    shelfIndex,
    touchingShelves: new Map(),
    floorItems: createFloorItems(init.floorItems ?? []),
    touchingFloor: new Map(),
    carts: createCarts(init.carts ?? []),
    cartReserve: init.cartReserve ?? 1,
    broken: [],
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
  if (init.ballpit) world.pit = createPit(world, init.ballpit);
  if (init.parking) world.lot = createLot(world, init.parking);
  return world;
}

/** Seconds on the run clock. */
export function elapsedSeconds(world: World): number {
  if (world.phase === 'ready') return 0;
  const end = world.phase === 'finished' ? world.endTick : world.tick;
  return (end - world.startTick) * SIM_DT;
}

export const penaltySeconds = (world: World): number => world.penalties.reduce((sum, p) => sum + p.seconds, 0);

/** What checkout would add right now: anything you've smashed. */
export const pendingPenalty = (world: World): number => world.broken.length * PENALTY_TUNING.broken;

/** Kronor spent so far: everything you've bought, wherever it is. */
export const moneySpent = (world: World): number => world.basket.reduce((sum, id) => sum + priceIn(world, id), 0);

/** Kronor left to spend. */
export const moneyLeft = (world: World): number => world.budget - moneySpent(world);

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
  for (const k of world.pit?.kids ?? []) savePrev(k.pos, k.prevPos);
  for (const c of world.carts) {
    savePrev(c.pos, c.prevPos);
    c.prevHeading = c.heading;
  }
  const playing = world.phase !== 'finished';
  if (playing && input.grab) {
    if (world.pit) grabKid(world);
    else if (world.lot) pressFob(world);
    else grabOrRelease(world);
  }
  const held = heldCart(world);
  const control = p.stagger > 0 ? PLAYER_TUNING.staggerControl : 1;
  if (held) {
    p.stagger = Math.max(0, p.stagger - dt);
    steerHeldCart(world, held, playing ? input : { moveX: 0, moveY: 0 }, control, dt);
  } else {
    steerPlayer(world, playing ? input : { moveX: 0, moveY: 0 }, dt);
  }
  for (const c of world.carts) if (!c.held && c.pusher < 0) rollParkedCart(c, dt);
  if (crowdActive) steerCrowd(world, dt);
  if (world.phase === 'running') steerStaff(world, dt);
  else for (const s of world.staff) s.vel.x = s.vel.y = 0;

  // 2. Integrate.
  integrate(p.pos, p.vel, dt);
  for (const c of world.carts) integrateCart(c, dt);
  syncHeldCart(world);
  if (crowdActive) for (const n of world.npcs) if (n.active) integrate(n.pos, n.vel, dt);
  syncPushedCarts(world);
  for (const s of world.staff) integrate(s.pos, s.vel, dt);

  // 3. Bodies push each other, then walls push everyone. Carts take part through stand-in bodies.
  const proxies = cartProxies(world);
  p.mass = rigMass(world);
  solveContacts(world, proxies, crowdActive);
  p.mass = PLAYER_TUNING.mass;
  const bodies = crowdActive ? [p, ...world.npcs.filter((n) => n.active), ...world.staff, ...proxies] : [p, ...proxies];
  resolveFloorItems(world.floorItems, bodies, dt, (f, _i, body, closing) => smash(world, f, body, closing));
  applyProxies(world, proxies);
  if (world.lot && crowdActive) updateTraffic(world, dt);
  for (const c of world.carts) {
    const impact = resolveRigVsGrid(world.grid, rigOf(world, c));
    if (c.held && impact > CART_TUNING.crashSpeed) world.events.push({ type: 'cartCrash', strength: impact, x: c.pos.x, y: c.pos.y });
  }
  syncHeldCart(world);
  if (!heldCart(world)) resolveCircleVsGrid(world.grid, p.pos, p.vel, p.radius);
  if (crowdActive) for (const n of world.npcs) if (n.active) resolveCircleVsGrid(world.grid, n.pos, n.vel, n.radius, blocksShopper);
  syncPushedCarts(world);
  for (const s of world.staff) resolveCircleVsGrid(world.grid, s.pos, s.vel, s.radius);

  if (world.pit && crowdActive) updateKids(world, dt);
  if (world.lot && playing && crowdActive) updateLot(world, dt);

  // 4. Game rules.
  updateDecoyThud(world, input);
  updateZone(world);
  if (crowdActive) {
    removeExitedNpcs(world);
    updateNpcCarts(world, dt);
  }
  if (world.phase === 'running') {
    updatePickups(world, dt);
    if (world.pit) {
      updateKiosk(world, dt);
      if (updatePitExit(world)) collected(world);
    } else if (world.lot) {
      if (updateAtCar(world)) home(world);
    } else if (!world.sale) updateCheckout(world);
  }
  if (world.sale) {
    shoppersGrab(world, dt);
    updateSaleClock(world);
  }
  if (world.phase === 'running' && staffCaughtPlayer(world)) {
    world.phase = 'finished';
    world.outcome = 'caught';
    world.endTick = world.tick;
    world.events.push({ type: 'caught', seconds: elapsedSeconds(world) });
  }
}

/** Out of the door with your kid. */
function collected(world: World): void {
  world.phase = 'finished';
  world.outcome = 'collected';
  world.endTick = world.tick;
  const seconds = elapsedSeconds(world);
  world.events.push({ type: 'runFinished', seconds, penalty: 0, total: seconds, spent: 0, budget: world.budget });
}

/** At your car with your kid. Anything still lying in the lot costs you. */
function home(world: World): void {
  world.phase = 'finished';
  world.outcome = 'home';
  world.endTick = world.tick;
  for (const c of looseCargo(world.lot!)) world.penalties.push({ reason: 'left', what: c.name, seconds: LOT_TUNING.leftBehind });
  const seconds = elapsedSeconds(world);
  const penalty = penaltySeconds(world);
  world.events.push({ type: 'runFinished', seconds, penalty, total: seconds + penalty, spent: 0, budget: world.budget });
}

/** A cart hitting a floor item hard enough smashes it, unless it's something you still need (then it just goes in the cart). */
function smash(world: World, f: FloorItem, body: object, closing: number): boolean {
  if (!('cart' in body) || world.phase !== 'running' || closing < CART_TUNING.breakSpeed) return false;
  if ((body as CartProxy).pusher >= 0) return false; // a shopper's cart: not your problem
  if (isStillNeeded(world.shoppingList, world.basket, f.itemId)) return false;
  world.broken.push(f.itemId);
  f.smashed = true;
  world.events.push({ type: 'broke', itemId: f.itemId, x: f.pos.x, y: f.pos.y });
  return true;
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
  const top = PLAYER_TUNING.maxSpeed * carrySpeedFactor(handItems(world)) * pitSpeedFactor(world);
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
 * doesn't buy you a lamp. While pushing a cart, the cart touches things too
 * (and what it picks up goes in it).
 */
function updatePickups(world: World, dt: number): void {
  const p = world.player;
  const held = heldCart(world);
  const reachBeyond = PLAYER_TUNING.pickupReach;
  const touchers: { x: number; y: number; reach: number }[] = [{ x: p.pos.x, y: p.pos.y, reach: p.radius + reachBeyond }];
  if (held) for (const c of cartCircles(held)) touchers.push({ x: c.x, y: c.y, reach: CART_TUNING.radius + reachBeyond });

  const touchedShelves = new Map<number, [number, number]>();
  for (const { x, y, reach } of touchers) {
    for (let row = Math.floor(y - reach); row <= Math.floor(y + reach); row++) {
      for (let col = Math.floor(x - reach); col <= Math.floor(x + reach); col++) {
        if (col < 0 || row < 0 || col >= world.grid.width || row >= world.grid.height) continue;
        const s = world.shelfIndex[row * world.grid.width + col];
        if (s < 0) continue;
        const dx = x - Math.max(col, Math.min(x, col + 1));
        const dy = y - Math.max(row, Math.min(y, row + 1));
        if (dx * dx + dy * dy <= reach * reach) touchedShelves.set(s, [col + 0.5, row + 0.5]);
      }
    }
  }

  const now = new Map<number, number>();
  for (const [s, [x, y]] of touchedShelves) {
    const touched = world.touchingShelves.get(s) ?? 0;
    const shelf = world.shelves[s];
    // Sale day: hold it against the display a moment to put it back (brushing past in the crush doesn't).
    if (world.sale && touched >= 0) {
      const back = returnableExtra(world, shelf);
      if (back !== undefined) {
        const held = touched + dt;
        if (held < SALE_TUNING.returnHold - 1e-9) {
          now.set(s, held);
          continue;
        }
        removeFromPlayer(world, back);
        shelf.stock.push(back);
        world.events.push({ type: 'itemReturned', itemId: back, shelf: s, x, y });
        now.set(s, -1);
        continue;
      }
    }
    // A fresh touch on a display that sells an extra you're carrying puts it back.
    if (touched === 0 && !world.sale) {
      const back = returnableExtra(world, shelf);
      if (back !== undefined) {
        removeFromPlayer(world, back);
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
  world.touchingShelves = now;

  const nowFloor = new Map<number, number>();
  world.floorItems.forEach((f, i) => {
    if (f.smashed) return;
    const touching = touchers.some(({ x, y, reach }) => (x - f.pos.x) ** 2 + (y - f.pos.y) ** 2 <= (reach + f.radius) ** 2);
    if (!touching) return;
    if (f.taken) return; // extras go back on a display, not on the floor
    nowFloor.set(i, touchToTake(world, world.touchingFloor.get(i) ?? 0, dt, f.itemId, () => {
      f.taken = true;
      return { from: 'floor', index: i, x: f.pos.x, y: f.pos.y };
    }));
  });
  world.touchingFloor = nowFloor;
}

/**
 * One step of touching something that offers `itemId` (undefined: nothing left).
 * Returns the new touch time, or -1 once this touch has taken something
 * (or been told it needs a cart).
 */
function touchToTake(
  world: World,
  touched: number,
  dt: number,
  itemId: string | undefined,
  take: () => { from: 'shelf' | 'floor'; index: number; x: number; y: number },
): number {
  if (touched < 0 || itemId === undefined) return touched;
  // One of each: you never get a second of something you already own.
  if (world.basket.includes(itemId)) return -1;
  const held = heldCart(world);
  if (isBulky(itemId) && !held) {
    world.events.push({ type: 'needsCart', itemId });
    return -1;
  }
  const t = touched + dt;
  // Sale day: no list, everything's fair game.
  const onList = world.sale !== undefined || isStillNeeded(world.shoppingList, world.basket, itemId);
  if (!onList && t < PENALTY_TUNING.extraGrace - 1e-9) return t;
  const price = priceIn(world, itemId);
  const left = moneyLeft(world);
  if (price > left) {
    // Can't afford it: it stays put until you put an extra back.
    world.events.push({ type: 'overBudget', itemId, price, left, onList });
    return -1;
  }
  const where = take();
  world.basket.push(itemId);
  held?.contents.push(itemId);
  world.events.push({ type: 'itemPicked', itemId, onList, ...where });
  return -1;
}


/** An extra in the basket this display would take back, if any. */
export function returnableExtra(world: World, shelf: Shelf): string | undefined {
  // Any display that sells it takes it back, even a full one (say, one you found on the floor).
  const sells = new Set(shelf.initial ?? []);
  return extraItems(world.shoppingList, itemsWithYou(world)).find((id) => sells.has(id));
}

function updateCheckout(world: World): void {
  const g = world.grid;
  const onTile = (v: Vec2) => tileAt(g, Math.floor(v.x), Math.floor(v.y)) === Tile.Exit;
  const held = heldCart(world);
  // Pushing a cart, its front gets to the till first.
  const onExit = onTile(world.player.pos) || (held !== undefined && cartCircles(held).some(onTile));
  if (onExit && !world.onExit) {
    const withYou = itemsWithYou(world);
    const missing = missingItems(world.shoppingList, withYou);
    if (missing.length === 0) {
      world.phase = 'finished';
      world.outcome = 'checkout';
      world.endTick = world.tick;
      for (const id of world.broken) world.penalties.push({ reason: 'broken', what: id, seconds: PENALTY_TUNING.broken });
      const seconds = elapsedSeconds(world);
      const penalty = penaltySeconds(world);
      world.events.push({ type: 'runFinished', seconds, penalty, total: seconds + penalty, spent: withYou.reduce((sum, id) => sum + priceIn(world, id), 0), budget: world.budget });
    } else {
      const leftInCart = missingItems(world.shoppingList, world.basket).length < missing.length;
      world.events.push({ type: 'checkoutBlocked', missing, leftInCart });
    }
  }
  world.onExit = onExit;
}
