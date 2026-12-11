import { CART_TUNING, cartCircles, itemsWithYou } from './cart';
import { isBulky, priceOf } from '../level/catalog';
import { zoneAt } from './grid';
import { nextFloat } from './rng';
import { SIM_DT, type World } from './world';

/**
 * Sale day (Black Friday): no shopping list and a clock that counts down.
 * Everything is 50-90% off; grab the best deals, then be past the finish line
 * when time runs out. What you have with you then is what you bought, and the
 * score is how much you saved. Shoppers are out for the deals too: they rush
 * for the carts, shove harder, and clear the displays.
 */
export interface SaleRules {
  /** Seconds on the clock. */
  timeLimit: number;
  /** Percent off, per item id (every item stocked in the store). */
  discounts: Readonly<Record<string, number>>;
  /** Dollars saved for one, two and three stars. */
  stars: readonly [number, number, number];
  /** Zones past the finish line. */
  finishZones: readonly string[];
}

export const SALE_TUNING = {
  /** Shoppers walk this much faster, get going this much quicker, and weigh this much more. */
  crowdSpeed: 1.6,
  crowdAccel: 2,
  crowdMass: 1.3,
  /** They hardly ever stop dead in the aisle. */
  pauseScale: 0.15,
  /** How far they'll go for the next display, and how long they linger there. */
  dealRadius: 9,
  linger: [0.6, 1.6] as const,
  /** Seconds between a shopper's grabs, and how close to a display they need to be. */
  grabEvery: [2.5, 5] as const,
  grabReach: 0.15,
  /** A group heads for the finish after this many grabs per member (plus two)... */
  grabsPerMember: 6,
  /** ...or when the clock is down to this many seconds (or this share of a short sale's clock). */
  rushTime: 35,
  rushShare: 0.35,
  /** They'll cross the floor for a cart. */
  cartRadius: 12,
  /** Holding an item against its display this long puts it back (so brushing past in the crush doesn't). */
  returnHold: 0.5,
} as const;

/** The discounts a store's items get unless its level file says otherwise. */
export const SALE_STEPS = [50, 60, 70, 80, 90] as const;

export const salePrice = (listPrice: number, percentOff: number): number => Math.max(1, Math.round((listPrice * (100 - percentOff)) / 100));

/** What an item costs in this store: its sale price on sale day, else the list price. */
export function priceIn(world: World, id: string): number {
  const off = world.sale?.discounts[id];
  return off === undefined ? priceOf(id) : salePrice(priceOf(id), off);
}

/** Dollars saved on these items, against their list prices. */
export const savedOn = (world: World, ids: readonly string[]): number => ids.reduce((sum, id) => sum + priceOf(id) - priceIn(world, id), 0);

/** Seconds left on a sale's clock (the full time before "go"). */
export function timeLeft(world: World): number {
  if (!world.sale) return Infinity;
  if (world.phase === 'ready') return world.sale.timeLimit;
  const end = world.phase === 'finished' ? world.endTick : world.tick;
  return Math.max(0, world.sale.timeLimit - (end - world.startTick) * SIM_DT);
}

/** Is the player past the finish line? */
export function pastFinish(world: World): boolean {
  if (!world.sale) return false;
  const p = world.player.pos;
  return world.sale.finishZones.includes(zoneAt(world.grid, Math.floor(p.x), Math.floor(p.y)) ?? '');
}

export function starsForSaving(saved: number, stars: readonly [number, number, number]): 0 | 1 | 2 | 3 {
  return saved >= stars[2] ? 3 : saved >= stars[1] ? 2 : saved >= stars[0] ? 1 : 0;
}

/** Time's up: whatever you have past the finish line is yours. */
export function updateSaleClock(world: World): void {
  if (!world.sale || world.phase !== 'running' || timeLeft(world) > 0) return;
  world.phase = 'finished';
  world.endTick = world.tick;
  const madeIt = pastFinish(world);
  world.outcome = madeIt ? 'sale' : 'missed';
  const items = madeIt ? itemsWithYou(world) : [];
  const spent = items.reduce((sum, id) => sum + priceIn(world, id), 0);
  world.events.push({ type: 'saleOver', madeIt, items, spent, saved: savedOn(world, items), budget: world.budget });
}

/** Shoppers grab stock off any display they (or their cart) are up against, every few seconds. */
export function shoppersGrab(world: World, dt: number): void {
  if (!world.sale || world.phase !== 'running') return;
  const t = SALE_TUNING;
  const { grid } = world;
  world.npcs.forEach((n, i) => {
    if (!n.active || n.kind === 'child') return;
    n.grabWait = Math.max(0, n.grabWait - dt);
    if (n.grabWait > 0) return;
    const g = world.groups[n.group];
    const cart = g.cart >= 0 && world.carts[g.cart].pusher === i ? world.carts[g.cart] : undefined;
    const touchers = [{ x: n.pos.x, y: n.pos.y, r: n.radius + t.grabReach }];
    if (cart) for (const c of cartCircles(cart)) touchers.push({ x: c.x, y: c.y, r: CART_TUNING.radius + t.grabReach });
    for (const { x, y, r } of touchers) {
      for (let row = Math.floor(y - r); row <= Math.floor(y + r); row++) {
        for (let col = Math.floor(x - r); col <= Math.floor(x + r); col++) {
          if (col < 0 || row < 0 || col >= grid.width || row >= grid.height) continue;
          const s = world.shelfIndex[row * grid.width + col];
          if (s < 0) continue;
          const dx = x - Math.max(col, Math.min(x, col + 1));
          const dy = y - Math.max(row, Math.min(y, row + 1));
          if (dx * dx + dy * dy > r * r) continue;
          const shelf = world.shelves[s];
          const itemId = shelf.stock[shelf.stock.length - 1];
          if (itemId === undefined || (isBulky(itemId) && !cart)) continue;
          shelf.stock.pop();
          g.grabs++;
          n.grabWait = t.grabEvery[0] + (t.grabEvery[1] - t.grabEvery[0]) * nextFloat(world.rng);
          world.events.push({ type: 'shopperGrabbed', npc: i, itemId, shelf: s, x: col + 0.5, y: row + 0.5 });
          return;
        }
      }
    }
  });
}

/** Has this group bought all it came for (or is the clock nearly out)? Then it heads for the finish. */
export function doneShopping(world: World, groupIndex: number): boolean {
  const g = world.groups[groupIndex];
  return timeLeft(world) < Math.min(SALE_TUNING.rushTime, (world.sale?.timeLimit ?? Infinity) * SALE_TUNING.rushShare) || g.grabs >= g.members.length * SALE_TUNING.grabsPerMember + 2;
}
