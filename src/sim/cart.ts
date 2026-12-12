import { CATALOG } from '../level/catalog';
import { PLAYER_TUNING, type Body } from './entities';
import { Tile, isSolid, tileAt, type Grid } from './grid';
import type { InputFrame } from './input';
import { missingItems } from './shopping';
import { vec, type Vec2 } from './vec';
import type { World } from './world';

/**
 * Shopping carts. A cart is a rigid body made of two circles (front and back
 * of the basket). Parked, it rolls and spins freely when shoved. Pushed, the
 * cart and the player move as one rig pivoting about the player at the handle:
 * it builds speed slowly, turns gradually, and slides wide at speed.
 * Shoppers push carts too (see npc-carts.ts): the same rig, pivoting about them.
 * Carts don't fit through secret passages.
 */
export const CART_TUNING = {
  /** Each of the two circles that make up the basket. */
  radius: 0.3,
  /** Circle centres sit this far either side of the cart's centre, along its heading. */
  halfSpan: 0.27,
  /** Player centre to cart centre while pushing. */
  handle: 0.9,
  mass: 1.4,
  /** Each bulky box adds this much: a loaded cart is harder to stop. */
  massPerBulky: 0.5,
  /** Tiles/s flat out (on foot: 5.5): slower than walking, so it stays controllable on a phone. */
  maxSpeed: 4.1,
  /** Fraction of top speed when pulling backwards. */
  reverseSpeed: 0.35,
  /** tiles/s² of push with an empty cart. */
  accel: 4,
  /** Pulling against the direction of travel. */
  brake: 10,
  /** Coasting slowdown, tiles/s². */
  rolling: 1.5,
  /** Sideways slip decays at this rate (per second) at a crawl... */
  gripSlow: 9,
  /** ...and this at top speed: carts slide wide on fast turns. */
  gripFast: 2.2,
  /** Turn rate (rad/s) at a standstill, and at top speed. */
  turnRate: 3.4,
  turnRateFast: 2,
  /** How quickly a turn builds (rad/s²)... */
  spinAccel: 16,
  /** ...and how quickly it stops once you let go of left/right, so it doesn't overshoot much. */
  spinStop: 40,
  /** The overloaded cart in the parking lot: turns, swings round and brakes at this fraction of the usual. */
  heavy: { turn: 0.65, spinAccel: 0.35, brake: 0.75 },
  /**
   * Steering toward a direction (the touch stick, bots): turn strength per radian off course,
   * the error ignored so a wobbly thumb doesn't weave, and the throttle curve (>1: gentle tilts
   * crawl, full tilt still flies).
   */
  steerGain: 0.9,
  steerSlack: 0.15,
  throttleCurve: 1.6,
  /** A free-rolling cart slows by this fraction per second (and its spin by the other). */
  parkedFriction: 1.6,
  parkedSpinFriction: 4,
  wallBounce: 0.25,
  /** Hitting a wall faster than this is a crash (clang!). */
  crashSpeed: 2.2,
  /** How close (gap between bodies) you need to be to grab a cart. */
  grabReach: 0.45,
  /** A cart hitting a floor item harder than this smashes it. */
  breakSpeed: 1.8,
  /** Radius of gyration², as a fraction of mass: how hard it is to spin. */
  inertia: 0.3,
} as const;

export interface Cart {
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  /** Radians, sim plane; the way the basket's front points. */
  heading: number;
  prevHeading: number;
  /** rad/s */
  spin: number;
  /** Pushed by the player. */
  held: boolean;
  /** Index of the shopper pushing it, or -1. */
  pusher: number;
  /** Where it was parked at the start: shoppers' carts go back here when they leave. */
  home: { x: number; y: number; heading: number };
  /** What's in the basket (a sub-multiset of world.basket). */
  contents: string[];
  /** Piled so high that it handles like a barge. */
  heavy?: boolean;
}

export interface CartDef {
  pos: Vec2;
  heading: number;
}

export function createCarts(defs: readonly CartDef[]): Cart[] {
  return defs.map((d) => ({
    pos: vec(d.pos.x, d.pos.y),
    prevPos: vec(d.pos.x, d.pos.y),
    vel: vec(),
    heading: d.heading,
    prevHeading: d.heading,
    spin: 0,
    held: false,
    pusher: -1,
    home: { x: d.pos.x, y: d.pos.y, heading: d.heading },
    contents: [],
  }));
}

/** The cart the player is pushing, if any. */
export const heldCart = (world: World): Cart | undefined => world.carts.find((c) => c.held);

/** Basket items not in any cart: what's in the player's arms. */
export const handItems = (world: World): string[] => missingItems(world.basket, world.carts.flatMap((c) => c.contents));

/** What the player has with them: in their arms, plus the cart they're pushing. */
export function itemsWithYou(world: World): string[] {
  const held = heldCart(world);
  return held ? [...handItems(world), ...held.contents] : handItems(world);
}

/** Take one of `id` out of what the player has with them (arms first, then the cart). */
export function removeFromPlayer(world: World, id: string): void {
  const held = heldCart(world);
  if (!handItems(world).includes(id) && held) held.contents.splice(held.contents.lastIndexOf(id), 1);
  world.basket.splice(world.basket.lastIndexOf(id), 1);
}

const cartMass = (c: Cart) => CART_TUNING.mass + c.contents.reduce((n, id) => n + (CATALOG[id]?.size === 'bulky' ? CART_TUNING.massPerBulky : 0), 0);

/** Mass of whatever the player is moving as: themselves, or themselves plus their cart. */
export function rigMass(world: World): number {
  const held = heldCart(world);
  return held ? PLAYER_TUNING.mass + cartMass(held) : PLAYER_TUNING.mass;
}

/** The parked cart the player could grab right now, if any. */
export function grabbableCart(world: World): number {
  if (heldCart(world)) return -1;
  const p = world.player;
  const t = CART_TUNING;
  let best = -1;
  let bestGap: number = t.grabReach;
  world.carts.forEach((c, i) => {
    if (c.pusher >= 0) return; // someone else's
    for (const s of [-1, 1]) {
      const x = c.pos.x + Math.cos(c.heading) * t.halfSpan * s;
      const y = c.pos.y + Math.sin(c.heading) * t.halfSpan * s;
      const gap = Math.hypot(x - p.pos.x, y - p.pos.y) - t.radius - p.radius;
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    }
  });
  return best;
}

/** Space: grab the nearest cart (turning it to face away from you), or let go of the one you're pushing. */
export function grabOrRelease(world: World): void {
  const p = world.player;
  const t = CART_TUNING;
  const held = heldCart(world);
  if (held) {
    held.held = false;
    // Let go at speed and it keeps rolling.
    const ox = held.pos.x - p.pos.x;
    const oy = held.pos.y - p.pos.y;
    held.vel.x = p.vel.x - held.spin * oy;
    held.vel.y = p.vel.y + held.spin * ox;
    world.events.push({ type: 'cartReleased', cart: world.carts.indexOf(held) });
    return;
  }
  const i = grabbableCart(world);
  if (i < 0) return;
  const c = world.carts[i];
  // Whatever you were carrying goes in the basket.
  c.contents.push(...handItems(world));
  c.held = true;
  c.heading = Math.atan2(c.pos.y - p.pos.y, c.pos.x - p.pos.x);
  c.prevHeading = c.heading;
  c.spin = 0;
  p.pos.x = c.pos.x - Math.cos(c.heading) * t.handle;
  p.pos.y = c.pos.y - Math.sin(c.heading) * t.handle;
  p.vel.x = c.vel.x;
  p.vel.y = c.vel.y;
  p.facing = c.heading;
  world.events.push({ type: 'cartGrabbed', cart: i });
}

const shortest = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/**
 * Pushing, in cart-space: forward pushes, back brakes and then reverses,
 * left/right swing the heading. Speed builds slowly; it slides wide at speed.
 */
export function steerHeldCart(world: World, cart: Cart, input: InputFrame, control: number, dt: number): void {
  const t = CART_TUNING;
  const p = world.player;
  const mass = cartMass(cart);
  const heft = Math.sqrt(t.mass / mass); // loaded carts are sluggish
  const ux = Math.cos(cart.heading);
  const uy = Math.sin(cart.heading);
  let vf = p.vel.x * ux + p.vel.y * uy;
  let vl = -p.vel.x * uy + p.vel.y * ux;
  const speed01 = Math.min(1, Math.abs(vf) / t.maxSpeed);

  const { forward, turn } = input.drive ?? driveToward(cart.heading, input);
  const heavy = cart.heavy ? t.heavy : { turn: 1, spinAccel: 1, brake: 1 };
  const turnMax = (t.turnRate + (t.turnRateFast - t.turnRate) * speed01) * heavy.turn;
  const desiredSpin = Math.max(-1, Math.min(1, turn)) * turnMax;
  let thrust = 0;
  if (forward > 0.01) thrust = t.accel * heft * Math.min(1, forward);
  else if (forward < -0.01) thrust = vf > 0.05 ? t.brake * heavy.brake * Math.max(-1, forward) : t.accel * heft * 0.5 * Math.max(-1, forward);
  thrust *= control;
  const ds = desiredSpin * control - cart.spin;
  const settling = Math.abs(desiredSpin) < Math.abs(cart.spin) || desiredSpin * cart.spin < 0;
  const maxDs = (settling ? t.spinStop : t.spinAccel) * heavy.spinAccel * heft * dt;
  cart.spin += Math.max(-maxDs, Math.min(maxDs, ds));

  if (thrust !== 0) vf += thrust * dt;
  else vf -= Math.sign(vf) * Math.min(Math.abs(vf), t.rolling * dt);
  vf = Math.max(-t.maxSpeed * t.reverseSpeed, Math.min(t.maxSpeed, vf));
  const grip = t.gripSlow + (t.gripFast - t.gripSlow) * speed01;
  vl *= Math.exp(-grip * dt);

  p.vel.x = ux * vf - uy * vl;
  p.vel.y = uy * vf + ux * vl;
  p.facing = cart.heading;
}

/**
 * No raw keys (the touch stick, tests, bots): steer toward the world-space move direction,
 * like walking. Pulling straight back brakes, then backs the cart up that way.
 */
function driveToward(heading: number, input: InputFrame): { forward: number; turn: number } {
  const t = CART_TUNING;
  const len = Math.min(1, Math.hypot(input.moveX, input.moveY));
  if (len < 0.01) return { forward: 0, turn: 0 };
  const throttle = len ** t.throttleCurve;
  const delta = shortest(heading, Math.atan2(input.moveY, input.moveX));
  if (Math.abs(delta) > 2.4) return { forward: -throttle, turn: 0 }; // pulling back
  const off = Math.max(0, Math.abs(delta) - t.steerSlack);
  // A light thumb turns gently too.
  const turn = Math.sign(delta) * Math.min(1, off * t.steerGain) * (0.5 + 0.5 * len);
  return { forward: throttle * Math.max(0, Math.cos(delta)), turn };
}

/** Free-rolling carts coast to a stop. */
export function rollParkedCart(cart: Cart, dt: number): void {
  const t = CART_TUNING;
  const k = Math.exp(-t.parkedFriction * dt);
  cart.vel.x *= k;
  cart.vel.y *= k;
  if (Math.hypot(cart.vel.x, cart.vel.y) < 0.02) cart.vel.x = cart.vel.y = 0;
  cart.spin *= Math.exp(-t.parkedSpinFriction * dt);
}

/**
 * A cart as a rigid body. Pushed, the pivot is the player (the cart hangs off
 * them at the handle); parked, it's the cart's centre. Points are circle
 * offsets along the heading from the pivot.
 */
export interface Rig {
  cart: Cart;
  pivot: Vec2;
  vel: Vec2;
  mass: number;
  points: { off: number; radius: number }[];
}

export function rigOf(world: World, cart: Cart): Rig {
  const t = CART_TUNING;
  const p = world.player;
  const mass = cartMass(cart);
  const by = cart.held ? p : cart.pusher >= 0 ? world.npcs[cart.pusher] : undefined;
  if (by) {
    return {
      cart,
      pivot: by.pos,
      vel: by.vel,
      mass: mass + by.mass,
      points: [{ off: 0, radius: by.radius }, { off: t.handle - t.halfSpan, radius: t.radius }, { off: t.handle + t.halfSpan, radius: t.radius }],
    };
  }
  return { cart, pivot: cart.pos, vel: cart.vel, mass, points: [{ off: -t.halfSpan, radius: t.radius }, { off: t.halfSpan, radius: t.radius }] };
}

/** Move the rig so that the point at offset (ox, oy) from the pivot moves `depth` along n, by translating and turning it. */
function pushRig(rig: Rig, ox: number, oy: number, nx: number, ny: number, depth: number): void {
  const invM = 1 / rig.mass;
  const invI = 1 / (rig.mass * CART_TUNING.inertia);
  const rn = ox * ny - oy * nx;
  const k = invM + rn * rn * invI;
  const P = depth / k;
  rig.pivot.x += nx * P * invM;
  rig.pivot.y += ny * P * invM;
  rig.cart.heading += rn * P * invI;
}

/** Change the velocity of the point at (ox, oy) by (dvx, dvy), as a single impulse there. */
function kickRig(rig: Rig, ox: number, oy: number, dvx: number, dvy: number): void {
  const len = Math.hypot(dvx, dvy);
  if (len < 1e-9) return;
  const nx = dvx / len;
  const ny = dvy / len;
  const invM = 1 / rig.mass;
  const invI = 1 / (rig.mass * CART_TUNING.inertia);
  const rn = ox * ny - oy * nx;
  const J = len / (invM + rn * rn * invI);
  rig.vel.x += nx * J * invM;
  rig.vel.y += ny * J * invM;
  rig.cart.spin += rn * J * invI;
}

const pointOffset = (rig: Rig, off: number): [number, number] => [Math.cos(rig.cart.heading) * off, Math.sin(rig.cart.heading) * off];

/** Carts can't squeeze through secret passages (and nor can you, while pushing one). */
const blocksCart = (grid: Grid, col: number, row: number) => isSolid(grid, col, row) || tileAt(grid, col, row) === Tile.Secret;

/** Push the rig out of walls. Returns the hardest impact speed. */
export function resolveRigVsGrid(grid: Grid, rig: Rig): number {
  let impact = 0;
  for (let iter = 0; iter < 4; iter++) {
    let pushed = false;
    for (const pt of rig.points) {
      const [ox, oy] = pointOffset(rig, pt.off);
      const x = rig.pivot.x + ox;
      const y = rig.pivot.y + oy;
      const r = pt.radius;
      let best = 0;
      let bnx = 0;
      let bny = 0;
      for (let row = Math.floor(y - r); row <= Math.floor(y + r); row++) {
        for (let col = Math.floor(x - r); col <= Math.floor(x + r); col++) {
          if (!blocksCart(grid, col, row)) continue;
          const cx = Math.max(col, Math.min(x, col + 1));
          const cy = Math.max(row, Math.min(y, row + 1));
          let nx = x - cx;
          let ny = y - cy;
          const d = Math.hypot(nx, ny);
          let depth: number;
          if (d > 1e-9) {
            if (d >= r) continue;
            nx /= d;
            ny /= d;
            depth = r - d;
          } else {
            const left = x - col;
            const right = col + 1 - x;
            const top = y - row;
            const bottom = row + 1 - y;
            const m = Math.min(left, right, top, bottom);
            [nx, ny] = m === left ? [-1, 0] : m === right ? [1, 0] : m === top ? [0, -1] : [0, 1];
            depth = m + r;
          }
          if (depth > best) {
            best = depth;
            bnx = nx;
            bny = ny;
          }
        }
      }
      if (best <= 0) continue;
      pushed = true;
      pushRig(rig, ox, oy, bnx, bny, best);
      const [px, py] = pointOffset(rig, pt.off);
      const vn = (rig.vel.x - rig.cart.spin * py) * bnx + (rig.vel.y + rig.cart.spin * px) * bny;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        const dv = -vn * (1 + (iter === 0 ? CART_TUNING.wallBounce : 0));
        kickRig(rig, px, py, bnx * dv, bny * dv);
      }
    }
    if (!pushed) break;
  }
  return impact;
}

/** Something solid pushing on a circle: which way out, how deep, and how fast it's moving. */
export interface Shove {
  nx: number;
  ny: number;
  depth: number;
  vx: number;
  vy: number;
}

/** Push a rig out of something else that's solid (a car). touching: called for each of its circles; cart: it's part of the basket. */
export function shoveRig(rig: Rig, touching: (x: number, y: number, r: number, cart: boolean) => Shove | undefined): void {
  for (const pt of rig.points) {
    const [ox, oy] = pointOffset(rig, pt.off);
    const s = touching(rig.pivot.x + ox, rig.pivot.y + oy, pt.radius, rig.points.length < 3 || pt.off !== 0);
    if (!s) continue;
    pushRig(rig, ox, oy, s.nx, s.ny, s.depth);
    const [px, py] = pointOffset(rig, pt.off);
    const vn = (rig.vel.x - rig.cart.spin * py - s.vx) * s.nx + (rig.vel.y + rig.cart.spin * px - s.vy) * s.ny;
    if (vn < 0) kickRig(rig, px, py, -vn * s.nx, -vn * s.ny);
  }
}

/** A cart's circle, standing in as an ordinary body for contacts and floor items. */
export interface CartProxy extends Body {
  cart: number;
  /** Pushed by the player. */
  held: boolean;
  /** Pushed by this shopper, or -1. */
  pusher: number;
  /** Offset along the heading from the rig's pivot. */
  off: number;
  x0: number;
  y0: number;
  vx0: number;
  vy0: number;
}

/** The cart circles as plain bodies (the player stands in for themselves). */
export function cartProxies(world: World): CartProxy[] {
  const out: CartProxy[] = [];
  world.carts.forEach((cart, i) => {
    const rig = rigOf(world, cart);
    for (const pt of rig.points) {
      if ((cart.held || cart.pusher >= 0) && pt.off === 0) continue; // the pusher is a body already
      const [ox, oy] = pointOffset(rig, pt.off);
      const x = rig.pivot.x + ox;
      const y = rig.pivot.y + oy;
      const vx = rig.vel.x - cart.spin * oy;
      const vy = rig.vel.y + cart.spin * ox;
      out.push({
        pos: vec(x, y), prevPos: vec(x, y), vel: vec(vx, vy), radius: pt.radius, mass: rig.mass, facing: cart.heading,
        cart: i, held: cart.held, pusher: cart.pusher, off: pt.off, x0: x, y0: y, vx0: vx, vy0: vy,
      });
    }
  });
  return out;
}

/** Feed what happened to the proxies (shoves, bounces) back into their carts. */
export function applyProxies(world: World, proxies: readonly CartProxy[]): void {
  for (const pr of proxies) {
    const rig = rigOf(world, world.carts[pr.cart]);
    const [ox, oy] = pointOffset(rig, pr.off);
    const dx = pr.pos.x - pr.x0;
    const dy = pr.pos.y - pr.y0;
    const d = Math.hypot(dx, dy);
    if (d > 1e-9) pushRig(rig, ox, oy, dx / d, dy / d, d);
    kickRig(rig, ox, oy, pr.vel.x - pr.vx0, pr.vel.y - pr.vy0);
  }
}

/** Integrate a parked cart (a pushed one moves with whoever is pushing it). */
export function integrateCart(cart: Cart, dt: number): void {
  cart.heading += cart.spin * dt;
  if (cart.held || cart.pusher >= 0) return;
  cart.pos.x += cart.vel.x * dt;
  cart.pos.y += cart.vel.y * dt;
}

/** A pushed cart sits at the handle's length in front of the player. */
export function syncHeldCart(world: World): void {
  const cart = heldCart(world);
  if (!cart) return;
  const p = world.player;
  const ux = Math.cos(cart.heading);
  const uy = Math.sin(cart.heading);
  const h = CART_TUNING.handle;
  cart.pos.x = p.pos.x + ux * h;
  cart.pos.y = p.pos.y + uy * h;
  cart.vel.x = p.vel.x - cart.spin * uy * h;
  cart.vel.y = p.vel.y + cart.spin * ux * h;
}

/** World positions of a cart's circles. */
export function cartCircles(cart: Cart): [Vec2, Vec2] {
  const t = CART_TUNING;
  const ux = Math.cos(cart.heading) * t.halfSpan;
  const uy = Math.sin(cart.heading) * t.halfSpan;
  return [vec(cart.pos.x - ux, cart.pos.y - uy), vec(cart.pos.x + ux, cart.pos.y + uy)];
}
