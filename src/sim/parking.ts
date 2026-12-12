import { CART_TUNING, cartCircles, createCarts, heldCart, type Cart } from './cart';
import { KID_NAMES } from './ballpit';
import { resolveCircleVsGrid } from './collision';
import { nextFloat } from './rng';
import { createTraffic, type TrafficCar, type TrafficRules } from './traffic';
import { vec, type Vec2 } from './vec';
import type { World } from './world';

/**
 * The parking lot: you push a heavy, overloaded cart with your kid sitting on
 * top, and have no idea where you parked. The key fob makes your car's lights
 * blink. Everything on top is held by friction only: accelerate, brake or turn
 * harder than it grips and it slides, and past the edge it falls off.
 */
export const LOT_TUNING = {
  /**
   * Sideways or lengthways acceleration (tiles/s²) things on top can take before they slide, one per
   * spot on the load, so they go one at a time. Setting off never does it; hard braking always does.
   */
  grip: [3.4, 3.7, 4.0, 3.8],
  /** The kid holds on a bit better. */
  kidGrip: 4.2,
  /** How much of the cart's swing as it turns reaches the load, as a distance ahead of you (tiles). */
  swing: 0.4,
  /** A crash jolts the load by at most this much (tiles/s), so it costs you a thing or two rather than the lot. */
  maxJolt: 2.2,
  /** Something this far from the middle of the load (along, across) falls off. */
  edgeX: 0.6,
  edgeY: 0.42,
  /** Pushed gently, the load shuffles back into place at this speed (tiles/s). */
  settle: 0.14,
  /** How far toward the edge (0..1) something has slid when it's about to go. */
  teeterAt: 0.5,
  /** What fell off: slows to a stop at this rate, and can't be picked up until it has landed. */
  looseFriction: 6,
  looseRadius: 0.2,
  landTime: 0.7,
  /** Roll up this close (gap) and this slowly, for this long, and it goes back on top. */
  reloadReach: 0.4,
  reloadSpeed: 2.4,
  reloadTime: 0.3,
  /** One press of the fob: how long the lights blink, and one blink (on, then off). */
  fobTime: 2.2,
  fobPeriod: 0.44,
  fobOn: 0.28,
  /** Seconds before it works again. */
  fobCooldown: 0.8,
  /** Gap between you (or the cart) and your car that counts as there. */
  carReach: 0.35,
  /** Added to your time for each thing you leave lying in the lot. */
  leftBehind: 10,
  /** Hit by a car: everything flies off at this speed (min, max), with this much of the car's own. */
  scatter: [1.5, 3.5],
  scatterCarried: 0.4,
} as const;

/** Where things sit on the load, in the cart's frame (x forward, y to the right). The kid's in the middle. */
const SPOTS: readonly (readonly [number, number])[] = [[0.31, -0.14], [-0.31, 0.14], [0.31, 0.14], [-0.31, -0.14]];
export const MAX_CARGO = SPOTS.length;
/** Closest your car can be to the doors, unless the level says. */
export const MIN_CAR_DISTANCE = 22;

/** A parked car's footprint, in tiles. heading: the way its nose points (radians). */
export interface ParkedCar {
  x: number;
  y: number;
  w: number;
  h: number;
  heading: number;
}

/** From the level file. */
export interface LotRules {
  cars: readonly ParkedCar[];
  /** Flat-packs in the basket: wedged in, they never fall. */
  load: readonly string[];
  /** What's balanced on top of them. */
  cargo: readonly string[];
  minDistance: number;
  /** Cars driving about, if any. */
  traffic?: TrafficRules;
}

/** Something balanced on the cart, or lying in the lot. */
export interface Cargo {
  /** Catalog id, or undefined for the kid. */
  itemId: string | undefined;
  name: string;
  grip: number;
  /** Where it belongs and where it has slid to, and its sliding speed: cart frame. */
  home: Vec2;
  off: Vec2;
  slide: Vec2;
  state: 'aboard' | 'loose';
  /** On the ground. */
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  /** Seconds since it fell. */
  age: number;
  /** Seconds you've been close enough to put it back. */
  reach: number;
  /** Already warned that it's about to go. */
  teetering: boolean;
}

export interface Lot {
  cars: readonly ParkedCar[];
  /** Which one is yours: somewhere else every time. */
  mine: number;
  /** The kid is last. */
  cargo: Cargo[];
  /** Seconds of blinking left, and before the fob works again. */
  blink: number;
  cooldown: number;
  /** The load's velocity last step. */
  lastVel: Vec2;
  atCar: boolean;
  /** Cars on the move, and the lanes they use. */
  traffic: TrafficCar[];
  lanes: TrafficRules | undefined;
}

export const kidOf = (lot: Lot): Cargo => lot.cargo[lot.cargo.length - 1];
export const looseCargo = (lot: Lot): Cargo[] => lot.cargo.filter((c) => c.state === 'loose');
/** Are your car's lights on right now (mid-blink)? */
export const fobLit = (lot: Lot): boolean => lot.blink > 0 && (LOT_TUNING.fobTime - lot.blink) % LOT_TUNING.fobPeriod < LOT_TUNING.fobOn;
export const carCentre = (c: ParkedCar): Vec2 => vec(c.x + c.w / 2, c.y + c.h / 2);

/** How close to falling off: 0 in place, 1 at the edge. */
export function slip(c: Cargo): number {
  const along = (o: number, home: number, edge: number) => (o === home ? 0 : Math.abs(o - home) / (edge - Math.sign(o - home) * home));
  return Math.max(along(c.off.x, c.home.x, LOT_TUNING.edgeX), along(c.off.y, c.home.y, LOT_TUNING.edgeY));
}

/** Put the loaded cart in the player's hands and lose the car. */
export function createLot(world: World, rules: LotRules): Lot {
  const p = world.player;
  // Out of the doors and into the lot: up the map.
  const heading = -Math.PI / 2;
  const [cart] = createCarts([{ pos: vec(p.pos.x, p.pos.y - CART_TUNING.handle), heading }]);
  cart.held = cart.heavy = true;
  cart.contents = [...rules.load];
  world.basket.push(...rules.load);
  world.carts.push(cart);
  p.facing = heading;

  const far = rules.cars.flatMap((c, i) => {
    const m = carCentre(c);
    return Math.hypot(m.x - p.pos.x, m.y - p.pos.y) >= rules.minDistance ? [i] : [];
  });
  const pick = (n: number) => Math.floor(nextFloat(world.rng) * n);
  const item = (itemId: string | undefined, name: string, grip: number, [x, y]: readonly [number, number]): Cargo => ({
    itemId, name, grip, home: vec(x, y), off: vec(x, y), slide: vec(), state: 'aboard',
    pos: vec(), prevPos: vec(), vel: vec(), age: 0, reach: 0, teetering: false,
  });
  return {
    cars: rules.cars,
    mine: far[pick(far.length)],
    cargo: [...rules.cargo.map((id, i) => item(id, id, LOT_TUNING.grip[i], SPOTS[i])), item(undefined, KID_NAMES[pick(KID_NAMES.length)], LOT_TUNING.kidGrip, [0, 0])],
    blink: 0,
    cooldown: 0,
    lastVel: vec(),
    atCar: false,
    traffic: createTraffic(world, rules.traffic),
    lanes: rules.traffic,
  };
}

/** Press the key fob. */
export function pressFob(world: World): void {
  const lot = world.lot;
  if (!lot || lot.cooldown > 0) return;
  lot.blink = LOT_TUNING.fobTime;
  lot.cooldown = LOT_TUNING.fobCooldown;
  const m = carCentre(lot.cars[lot.mine]);
  world.events.push({ type: 'fob', distance: Math.hypot(m.x - world.player.pos.x, m.y - world.player.pos.y) });
}

/** One step of the balancing act. Call once the cart has moved. */
export function updateLot(world: World, dt: number): void {
  const lot = world.lot!;
  lot.blink = Math.max(0, lot.blink - dt);
  lot.cooldown = Math.max(0, lot.cooldown - dt);
  const cart = heldCart(world);
  if (!cart) return;
  const ux = Math.cos(cart.heading);
  const uy = Math.sin(cart.heading);
  const vx = world.player.vel.x - cart.spin * uy * LOT_TUNING.swing;
  const vy = world.player.vel.y + cart.spin * ux * LOT_TUNING.swing;
  let dvx = vx - lot.lastVel.x;
  let dvy = vy - lot.lastVel.y;
  const jolt = Math.hypot(dvx, dvy);
  if (jolt > LOT_TUNING.maxJolt) {
    dvx *= LOT_TUNING.maxJolt / jolt;
    dvy *= LOT_TUNING.maxJolt / jolt;
  }
  lot.lastVel.x = vx;
  lot.lastVel.y = vy;
  for (const c of lot.cargo) {
    // What the cart did, seen from on top of it: everything lurches the other way.
    if (c.state === 'aboard') balance(world, cart, c, -(dvx * ux + dvy * uy), -(-dvx * uy + dvy * ux), dt);
    else lieAbout(world, cart, c, dt);
  }
}

function balance(world: World, cart: Cart, c: Cargo, lurchX: number, lurchY: number, dt: number): void {
  const t = LOT_TUNING;
  c.slide.x += lurchX;
  c.slide.y += lurchY;
  const speed = Math.hypot(c.slide.x, c.slide.y);
  const held = c.grip * dt;
  if (speed <= held) {
    // Friction holds it. It shuffles back into place.
    c.slide.x = c.slide.y = 0;
    const dx = c.home.x - c.off.x;
    const dy = c.home.y - c.off.y;
    const k = Math.min(1, (t.settle * dt) / Math.max(1e-9, Math.hypot(dx, dy)));
    c.off.x += dx * k;
    c.off.y += dy * k;
  } else {
    c.slide.x -= (c.slide.x / speed) * held;
    c.slide.y -= (c.slide.y / speed) * held;
    c.off.x += c.slide.x * dt;
    c.off.y += c.slide.y * dt;
  }

  const s = slip(c);
  if (s >= 1) {
    fall(world, cart, c);
  } else if (s > t.teeterAt && !c.teetering) {
    c.teetering = true;
    world.events.push({ type: 'cargoTeeter', name: c.name, kid: c.itemId === undefined });
  } else if (s < t.teeterAt / 2) {
    c.teetering = false;
  }
}

/** Over the edge: it leaves with the cart's speed plus its own. */
function fall(world: World, cart: Cart, c: Cargo): void {
  const ux = Math.cos(cart.heading);
  const uy = Math.sin(cart.heading);
  c.state = 'loose';
  c.age = c.reach = 0;
  c.teetering = false;
  c.pos.x = c.prevPos.x = cart.pos.x + ux * c.off.x - uy * c.off.y;
  c.pos.y = c.prevPos.y = cart.pos.y + uy * c.off.x + ux * c.off.y;
  c.vel.x = cart.vel.x + ux * c.slide.x - uy * c.slide.y;
  c.vel.y = cart.vel.y + uy * c.slide.x + ux * c.slide.y;
  world.events.push({ type: 'cargoFell', name: c.name, kid: c.itemId === undefined, x: c.pos.x, y: c.pos.y });
}

/** A car drove into the cart: off it all comes, every which way. */
export function knockEverythingOff(world: World, cart: Cart, vx: number, vy: number): void {
  const t = LOT_TUNING;
  const aboard = world.lot!.cargo.filter((c) => c.state === 'aboard');
  const start = nextFloat(world.rng) * Math.PI * 2;
  aboard.forEach((c, i) => {
    fall(world, cart, c);
    const a = start + ((i + nextFloat(world.rng) * 0.6) / aboard.length) * Math.PI * 2;
    const s = t.scatter[0] + (t.scatter[1] - t.scatter[0]) * nextFloat(world.rng);
    c.vel.x = Math.cos(a) * s + vx * t.scatterCarried;
    c.vel.y = Math.sin(a) * s + vy * t.scatterCarried;
  });
}

/** On the ground: skids to a stop, gets shoved along by the cart, and goes back on top if you draw up beside it gently. */
function lieAbout(world: World, cart: Cart, c: Cargo, dt: number): void {
  const t = LOT_TUNING;
  const p = world.player;
  c.age += dt;
  c.prevPos.x = c.pos.x;
  c.prevPos.y = c.pos.y;
  const v = Math.hypot(c.vel.x, c.vel.y);
  const k = v > 0 ? Math.max(0, v - t.looseFriction * dt) / v : 0;
  c.vel.x *= k;
  c.vel.y *= k;
  c.pos.x += c.vel.x * dt;
  c.pos.y += c.vel.y * dt;

  let gap = Infinity;
  const bodies = [{ at: p.pos, vel: p.vel, r: p.radius }, ...cartCircles(cart).map((at) => ({ at, vel: cart.vel, r: CART_TUNING.radius as number }))];
  for (const b of bodies) {
    const dx = c.pos.x - b.at.x;
    const dy = c.pos.y - b.at.y;
    const d = Math.hypot(dx, dy);
    gap = Math.min(gap, d - b.r - t.looseRadius);
    const overlap = b.r + t.looseRadius - d;
    if (overlap <= 0 || d < 1e-6 || c.age < t.landTime) continue;
    c.pos.x += (dx / d) * overlap;
    c.pos.y += (dy / d) * overlap;
    c.vel.x = b.vel.x;
    c.vel.y = b.vel.y;
  }
  resolveCircleVsGrid(world.grid, c.pos, c.vel, t.looseRadius);

  if (c.age < t.landTime || gap > t.reloadReach || Math.hypot(p.vel.x, p.vel.y) > t.reloadSpeed) {
    c.reach = 0;
    return;
  }
  c.reach += dt;
  if (c.reach < t.reloadTime) return;
  c.state = 'aboard';
  c.off.x = c.home.x;
  c.off.y = c.home.y;
  c.slide.x = c.slide.y = 0;
  world.events.push({ type: 'cargoReloaded', name: c.name, kid: c.itemId === undefined });
}

/** True once you're at your own car with the kid aboard. Arriving without them gets a reminder. */
export function updateAtCar(world: World): boolean {
  const lot = world.lot!;
  const cart = heldCart(world);
  const car = lot.cars[lot.mine];
  const near = (at: Vec2, r: number) =>
    Math.hypot(at.x - Math.max(car.x, Math.min(at.x, car.x + car.w)), at.y - Math.max(car.y, Math.min(at.y, car.y + car.h))) - r <= LOT_TUNING.carReach;
  const there = near(world.player.pos, world.player.radius) || (cart !== undefined && cartCircles(cart).some((c) => near(c, CART_TUNING.radius)));
  const arrived = there && !lot.atCar;
  lot.atCar = there;
  const kid = kidOf(lot);
  if (there && kid.state === 'aboard') return true;
  if (arrived) world.events.push({ type: 'noKid', name: kid.name });
  return false;
}
