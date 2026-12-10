import { CART_TUNING, type Cart } from './cart';
import type { NpcGroup } from './entities';
import { blocksShopper, zoneAt, type Grid } from './grid';
import { SALE_TUNING } from './sale';
import type { World } from './world';

/**
 * Shoppers with carts. Groups flagged `cart` send a grown-up over to grab a
 * spare cart when they pass one (cart bays at the entrance, in the warehouse),
 * but always leave `world.cartReserve` spares in each department for the
 * player. The cart and its pusher are one rig, like the player's (see
 * rigOf): it swings round slowly and goes where it points. A cart that gets
 * wedged is abandoned where it stands; a cart that leaves through the
 * checkout goes back to its bay.
 */
export const NPC_CART_TUNING = {
  /** How far (tiles) a shopper will walk over to a spare cart. */
  fetchRadius: 4.5,
  /** Give up walking to a cart after this long. */
  fetchTimeout: 8,
  /** Gap between the shopper and the cart at which they take hold of it. */
  grabReach: 0.2,
  /** Swinging the cart round: rad/s per radian off course, up to this many rad/s. */
  turnGain: 3,
  turnRate: 1.8,
  /** Fraction of walking speed kept while the cart points well off course (so it turns on the spot). */
  crawl: 0.25,
  /** Wedged this long (barely moving while trying to walk) and they let go of the cart. */
  stuckTime: 6,
  stuckSpeed: 0.1,
  /** After giving up on a cart (or letting go of one), wait this long before looking for another. */
  cooldown: 15,
} as const;

/** The grown-up who pushes the group's cart: its first active non-child, or -1. */
export function cartPusher(world: World, group: NpcGroup): number {
  for (const id of group.members) {
    const n = world.npcs[id];
    if (n.active && n.kind !== 'child') return id;
  }
  return -1;
}

/** Empty, parked, still, and nobody's on their way to take it. */
function isSpare(world: World, k: number): boolean {
  const c = world.carts[k];
  return !c.held && c.pusher < 0 && c.contents.length === 0 && Math.hypot(c.vel.x, c.vel.y) < 0.2 && !world.groups.some((g) => g.fetch === k);
}

const zoneOf = (world: World, c: Cart) => zoneAt(world.grid, Math.floor(c.pos.x), Math.floor(c.pos.y));

/** Spare carts in a department. */
export function sparesIn(world: World, zone: string | undefined): number {
  let n = 0;
  world.carts.forEach((c, k) => isSpare(world, k) && zoneOf(world, c) === zone && n++);
  return n;
}

/** Could a shopper take this cart without leaving the department short? */
function mayTake(world: World, k: number): boolean {
  return isSpare(world, k) && sparesIn(world, zoneOf(world, world.carts[k])) > world.cartReserve;
}

function clearLine(grid: Grid, x0: number, y0: number, x1: number, y1: number): boolean {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.2);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    if (blocksShopper(grid, Math.floor(x0 + (x1 - x0) * f), Math.floor(y0 + (y1 - y0) * f))) return false;
  }
  return true;
}

const shortest = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

const steered = { x: 0, y: 0 };
/**
 * The pusher wants to go (dx, dy): swing the cart toward that, and push only
 * as much as it already points that way. Sets the cart's spin; returns the
 * velocity to aim for.
 */
export function steerPushedCart(cart: Cart, dx: number, dy: number): { x: number; y: number } {
  const t = NPC_CART_TUNING;
  const want = Math.hypot(dx, dy);
  let along = 0;
  if (want > 0.05) {
    const off = shortest(cart.heading, Math.atan2(dy, dx));
    cart.spin = Math.max(-t.turnRate, Math.min(t.turnRate, off * t.turnGain));
    along = want * Math.max(t.crawl, Math.cos(off));
  }
  steered.x = Math.cos(cart.heading) * along;
  steered.y = Math.sin(cart.heading) * along;
  return steered;
}

/** A pushed cart sits at the handle's length in front of its shopper. */
export function syncPushedCarts(world: World): void {
  const h = CART_TUNING.handle;
  for (const c of world.carts) {
    if (c.pusher < 0) continue;
    const n = world.npcs[c.pusher];
    const ux = Math.cos(c.heading);
    const uy = Math.sin(c.heading);
    c.pos.x = n.pos.x + ux * h;
    c.pos.y = n.pos.y + uy * h;
    c.vel.x = n.vel.x - c.spin * uy * h;
    c.vel.y = n.vel.y + c.spin * ux * h;
  }
}

function takeHold(world: World, group: NpcGroup, who: number, k: number): void {
  const c = world.carts[k];
  const n = world.npcs[who];
  c.pusher = who;
  c.heading = Math.atan2(c.pos.y - n.pos.y, c.pos.x - n.pos.x);
  c.prevHeading = c.heading;
  c.spin = 0;
  n.pos.x = c.pos.x - Math.cos(c.heading) * CART_TUNING.handle;
  n.pos.y = c.pos.y - Math.sin(c.heading) * CART_TUNING.handle;
  n.facing = c.heading;
  group.cart = k;
  group.fetch = -1;
  group.stuck = 0;
}

/** Leave the cart where it stands. */
export function letGo(world: World, group: NpcGroup): void {
  if (group.cart < 0) return;
  const c = world.carts[group.cart];
  c.pusher = -1;
  c.spin = 0;
  group.cart = -1;
  group.stuck = 0;
  group.cartCooldown = NPC_CART_TUNING.cooldown;
}

/** A shopper went through the checkout: their cart goes back to its bay. */
export function onShopperLeft(world: World, npcId: number): void {
  const group = world.groups[world.npcs[npcId].group];
  if (group.fetch >= 0 && cartPusher(world, group) < 0) group.fetch = -1;
  if (group.cart < 0 || world.carts[group.cart].pusher !== npcId) return;
  const c = world.carts[group.cart];
  letGo(world, group);
  group.cartCooldown = 0;
  c.pos.x = c.prevPos.x = c.home.x;
  c.pos.y = c.prevPos.y = c.home.y;
  c.heading = c.prevHeading = c.home.heading;
  c.vel.x = c.vel.y = 0;
}

/** After the step: grab carts that have been reached, look for spares, give up on wedged carts. */
export function updateNpcCarts(world: World, dt: number): void {
  const t = NPC_CART_TUNING;
  world.groups.forEach((g) => {
    g.cartCooldown = Math.max(0, g.cartCooldown - dt);

    if (g.cart >= 0) {
      const n = world.npcs[world.carts[g.cart].pusher];
      const moved = Math.hypot(n.pos.x - n.prevPos.x, n.pos.y - n.prevPos.y) / dt;
      // Standing where they're headed (the finish, on sale day) isn't being stuck.
      const i = Math.floor(n.pos.y) * world.grid.width + Math.floor(n.pos.x);
      const arrived = world.exitFlow[i * 2] === 0 && world.exitFlow[i * 2 + 1] === 0;
      const trying = g.state === 'walk' && g.swarm === 0 && n.pause === 0 && n.stumble === 0 && !arrived;
      g.stuck = trying && moved < t.stuckSpeed ? g.stuck + dt : Math.max(0, g.stuck - dt * 0.5);
      if (g.stuck > t.stuckTime) letGo(world, g);
      return;
    }

    const who = cartPusher(world, g);
    if (g.fetch >= 0) {
      const c = world.carts[g.fetch];
      g.fetchTime += dt;
      if (who < 0 || c.held || c.pusher >= 0 || c.contents.length > 0 || g.swarm > 0 || g.fetchTime > t.fetchTimeout) {
        g.fetch = -1;
        g.cartCooldown = t.cooldown;
        return;
      }
      const n = world.npcs[who];
      const reach = n.radius + CART_TUNING.radius + t.grabReach;
      const hx = Math.cos(c.heading) * CART_TUNING.halfSpan;
      const hy = Math.sin(c.heading) * CART_TUNING.halfSpan;
      const near = Math.min(Math.hypot(c.pos.x + hx - n.pos.x, c.pos.y + hy - n.pos.y), Math.hypot(c.pos.x - hx - n.pos.x, c.pos.y - hy - n.pos.y));
      if (near <= reach) takeHold(world, g, who, g.fetch);
      return;
    }

    if (!g.wantsCart || g.cartCooldown > 0 || g.swarm > 0 || (g.state !== 'walk' && !world.sale) || who < 0) return;
    const n = world.npcs[who];
    let best = -1;
    let bestD: number = world.sale ? SALE_TUNING.cartRadius : t.fetchRadius;
    world.carts.forEach((c, k) => {
      const d = Math.hypot(c.pos.x - n.pos.x, c.pos.y - n.pos.y);
      if (d < bestD && mayTake(world, k) && clearLine(world.grid, n.pos.x, n.pos.y, c.pos.x, c.pos.y)) {
        best = k;
        bestD = d;
      }
    });
    if (best >= 0) {
      g.fetch = best;
      g.fetchTime = 0;
    }
  });
}
