import { heldCart, rigOf, shoveRig, type Shove } from './cart';
import { knockEverythingOff } from './parking';
import { nextFloat } from './rng';
import { vec, type Vec2 } from './vec';
import type { World } from './world';

/**
 * Drivers looking for a space: they roam the lanes of the parking lot, speeding up, crawling,
 * swerving, stopping dead and backing up for no reason at all. Nobody gets hurt: shoppers skip
 * out of the way. But they don't see a cart until they've hit it, and then everything comes off.
 */
export const TRAFFIC_TUNING = {
  length: 2.7,
  width: 1.55,
  /** Cruising speeds (tiles/s); you manage 4.1 with the cart. */
  speed: [1.4, 4.8],
  accel: 4,
  brake: 9,
  reverseSpeed: 1.6,
  /** Tightest turn, in tiles, and how far ahead they steer for. */
  turnRadius: 1,
  lookAhead: 1.7,
  /** How far off the middle of the lane they swerve, and the side they keep to when another car's coming. */
  swerve: 1,
  keepRight: 0.95,
  /** Within this far of a junction they line up with the middle of it, and then turn this far out. */
  lineUp: 5,
  turnAt: 1,
  /** Seconds between changes of mind. */
  whim: [0.7, 2.2],
  stopChance: 0.2,
  stopTime: [0.4, 1.2],
  backChance: 0.12,
  backTime: [0.6, 1.2],
  /** Slow down for people this far ahead, who hop aside at this speed. */
  peopleAhead: 2.8,
  peopleSpeed: 1.8,
  hopSpeed: 1.4,
  /** A moving car at least this fast empties the cart. Slower than that, it just stops. */
  hitSpeed: 0.6,
  /** Fraction of the car's speed a hit gives you. */
  shove: 0.5,
  /** Afterwards they sit there for a moment, and mind you for a good while. */
  shockTime: 1.5,
  mindTime: 7,
  /** Stuck this long: back up to the last junction and go another way. */
  patience: 3.5,
  /** They honk at you from this far off, at most this often. */
  honkAt: 6,
  honkGap: 2.5,
  /** None start closer to you than this. */
  startClear: 14,
} as const;

/** From the level file: lanes run the length of the lot at these x and y (their middles), and cross. */
export interface TrafficRules {
  cars: number;
  x: readonly number[];
  y: readonly number[];
}

/** Half a lane's width, in tiles. */
export const LANE_HALF = 2;

export interface TrafficCar {
  pos: Vec2;
  prevPos: Vec2;
  heading: number;
  prevHeading: number;
  /** Along the heading; negative: backing up. */
  speed: number;
  /** Junctions it's driving between. */
  from: Vec2;
  to: Vec2;
  /** The whim of the moment: cruising speed and how far right of the middle. */
  cruise: number;
  side: number;
  whim: number;
  /** Seconds left standing still, or backing up. */
  stopped: number;
  backing: number;
  /** Backing all the way to the last junction. */
  retreat: boolean;
  stuck: number;
  /** Seconds left of taking care around you. */
  minding: number;
  honk: number;
}

const range = (world: World, [lo, hi]: readonly [number, number]) => lo + (hi - lo) * nextFloat(world.rng);

export function createTraffic(world: World, rules: TrafficRules | undefined): TrafficCar[] {
  if (!rules) return [];
  const p = world.player.pos;
  const out: TrafficCar[] = [];
  for (let tries = 0; out.length < rules.cars && tries < 400; tries++) {
    const from = vec(rules.x[Math.floor(nextFloat(world.rng) * rules.x.length)], rules.y[Math.floor(nextFloat(world.rng) * rules.y.length)]);
    const exits = junctionsFrom(rules, from);
    const to = exits[Math.floor(nextFloat(world.rng) * exits.length)];
    if (Math.hypot(from.x - p.x, from.y - p.y) < TRAFFIC_TUNING.startClear) continue;
    if (out.some((c) => Math.hypot(c.pos.x - from.x, c.pos.y - from.y) < 6)) continue;
    const heading = Math.atan2(to.y - from.y, to.x - from.x);
    out.push({
      pos: vec(from.x, from.y), prevPos: vec(from.x, from.y), heading, prevHeading: heading, speed: 0, from, to,
      cruise: 2.5, side: 0, whim: range(world, TRAFFIC_TUNING.whim), stopped: 0, backing: 0, retreat: false, stuck: 0, minding: 0, honk: 0,
    });
  }
  return out;
}

/** The next junction along each lane that meets at `at`. */
function junctionsFrom(rules: TrafficRules, at: Vec2): Vec2[] {
  const xi = rules.x.indexOf(at.x);
  const yi = rules.y.indexOf(at.y);
  return [[xi - 1, yi], [xi + 1, yi], [xi, yi - 1], [xi, yi + 1]]
    .filter(([i, j]) => rules.x[i] !== undefined && rules.y[j] !== undefined)
    .map(([i, j]) => vec(rules.x[i], rules.y[j]));
}

const same = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where a point is as seen from the driver's seat: ahead of the car's middle, and to its right. */
function seenFrom(c: TrafficCar, at: Vec2): { ahead: number; right: number } {
  const ux = Math.cos(c.heading);
  const uy = Math.sin(c.heading);
  const dx = at.x - c.pos.x;
  const dy = at.y - c.pos.y;
  return { ahead: dx * ux + dy * uy, right: -dx * uy + dy * ux };
}

/** Is a circle touching the car? Which way out, and how deep. */
export function carContact(c: TrafficCar, x: number, y: number, r: number): Shove | undefined {
  const hl = TRAFFIC_TUNING.length / 2;
  const hw = TRAFFIC_TUNING.width / 2;
  const { ahead, right } = seenFrom(c, { x, y });
  const ux = Math.cos(c.heading);
  const uy = Math.sin(c.heading);
  let na = ahead - Math.max(-hl, Math.min(hl, ahead));
  let nr = right - Math.max(-hw, Math.min(hw, right));
  const d = Math.hypot(na, nr);
  if (d >= r) return undefined;
  let depth = r - d;
  if (d > 1e-9) {
    na /= d;
    nr /= d;
  } else if (hl - Math.abs(ahead) < hw - Math.abs(right)) {
    // Right inside: out by the nearest side.
    [na, nr, depth] = [Math.sign(ahead) || 1, 0, hl - Math.abs(ahead) + r];
  } else {
    [na, nr, depth] = [0, Math.sign(right) || 1, hw - Math.abs(right) + r];
  }
  return { nx: na * ux - nr * uy, ny: na * uy + nr * ux, depth, vx: ux * c.speed, vy: uy * c.speed };
}

/** Everybody drives, and whoever's in the way gets out of it. Call before bodies are pushed out of walls. */
export function updateTraffic(world: World, dt: number): void {
  const lot = world.lot!;
  for (const c of lot.traffic) {
    c.prevPos.x = c.pos.x;
    c.prevPos.y = c.pos.y;
    c.prevHeading = c.heading;
    drive(world, c, dt);
    bump(world, c);
  }
}

function drive(world: World, c: TrafficCar, dt: number): void {
  const t = TRAFFIC_TUNING;
  const lot = world.lot!;
  const lane = Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y);
  const lx = (c.to.x - c.from.x) / lane;
  const ly = (c.to.y - c.from.y) / lane;
  const along = (c.pos.x - c.from.x) * lx + (c.pos.y - c.from.y) * ly;
  for (const k of ['stopped', 'backing', 'minding', 'honk'] as const) c[k] = Math.max(0, c[k] - dt);

  // A new idea every second or two.
  c.whim -= dt;
  if (c.whim <= 0) {
    c.whim = range(world, t.whim);
    c.cruise = range(world, t.speed);
    c.side = (nextFloat(world.rng) * 2 - 1) * t.swerve;
    const r = nextFloat(world.rng);
    if (r < t.stopChance) c.stopped = range(world, t.stopTime);
    else if (r < t.stopChance + t.backChance && along > t.lineUp) c.backing = range(world, t.backTime);
  }

  // What's in the way?
  let want: number = c.cruise;
  let side = c.side;
  let blocked = false;
  const reverse = c.backing > 0 || c.retreat;
  const way = reverse ? -1 : 1;
  lot.traffic.forEach((o) => {
    if (o === c) return;
    const s = seenFrom(c, o.pos);
    const gap = Math.hypot(s.ahead, s.right);
    if (gap > 9) return;
    const oncoming = Math.cos(o.heading - c.heading) < -0.7;
    if (oncoming && s.ahead > 0) side = t.keepRight;
    const inLane = Math.abs(s.right) < t.width + (Math.abs(Math.cos(o.heading - c.heading)) < 0.7 ? 1.2 : 0);
    if (s.ahead * way > 0 && s.ahead * way < t.length + 1.4 && inLane) blocked = true;
  });
  const you = seenFrom(c, world.player.pos);
  const cart = heldCart(world);
  const load = cart ? seenFrom(c, cart.pos) : you;
  for (const s of [you, load]) {
    const near = s.ahead * way;
    if (near <= 0 || Math.abs(s.right) > t.width / 2 + 0.6) continue;
    if (near < t.honkAt && c.speed > 1 && c.honk === 0) {
      c.honk = t.honkGap;
      world.events.push({ type: 'honk', x: c.pos.x, y: c.pos.y });
    }
    // Once they've noticed you, they wait. (Backing up, they look over their shoulder.)
    if ((c.minding > 0 || reverse || world.phase === 'finished') && near < t.length / 2 + 1.8) blocked = true;
  }
  const people: { pos: Vec2; vel: Vec2 }[] = world.npcs.filter((n) => n.active);
  for (const o of lot.cargo) if (o.state === 'loose') people.push(o);
  for (const n of people) {
    const s = seenFrom(c, n.pos);
    if (s.ahead * way < 0 || s.ahead * way > t.length / 2 + t.peopleAhead || Math.abs(s.right) > t.width / 2 + 0.4) continue;
    want = Math.min(want, t.peopleSpeed);
    if (Math.abs(c.speed) < 0.3) continue;
    const hop = (s.right < 0 ? -1 : 1) * t.hopSpeed;
    n.vel.x = -Math.sin(c.heading) * hop;
    n.vel.y = Math.cos(c.heading) * hop;
  }

  // Waited long enough: back to the last junction, and try another way.
  c.stuck = blocked ? c.stuck + dt : 0;
  if (c.stuck > t.patience) {
    c.retreat = !c.retreat;
    c.backing = 0;
    c.stuck = 0;
  }
  if (c.stopped > 0 || blocked) want = 0;
  else if (reverse) want = -t.reverseSpeed;
  const dv = want - c.speed;
  const rate = (Math.abs(want) < Math.abs(c.speed) || want * c.speed < 0 ? t.brake : t.accel) * dt;
  c.speed += Math.max(-rate, Math.min(rate, dv));

  // Junctions: pick any way but back.
  if (!reverse && lane - along < t.turnAt) turnOff(world, c, c.to, c.from);
  else if (c.retreat && along <= 0.2) {
    turnOff(world, c, c.from, c.to);
    c.retreat = false;
  } else if (along < 0.5) c.backing = 0;

  steer(c, reverse, side, dt);
  c.pos.x += Math.cos(c.heading) * c.speed * dt;
  c.pos.y += Math.sin(c.heading) * c.speed * dt;
}

function turnOff(world: World, c: TrafficCar, at: Vec2, notTo: Vec2): void {
  const ways = junctionsFrom(world.lot!.lanes!, at).filter((j) => !same(j, notTo));
  c.from = at;
  c.to = ways[Math.floor(nextFloat(world.rng) * ways.length)];
}

/** Steer for a spot a little way along the lane, swerve and all. */
function steer(c: TrafficCar, reverse: boolean, side: number, dt: number): void {
  const t = TRAFFIC_TUNING;
  const lane = Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y);
  const lx = (c.to.x - c.from.x) / lane;
  const ly = (c.to.y - c.from.y) / lane;
  const along = (c.pos.x - c.from.x) * lx + (c.pos.y - c.from.y) * ly;
  const off = Math.min(along, lane - along) < t.lineUp ? 0 : side;
  const ahead = along + (reverse ? -t.lookAhead : t.lookAhead);
  const gx = c.from.x + lx * ahead - ly * off;
  const gy = c.from.y + ly * ahead + lx * off;
  const goal = Math.atan2(gy - c.pos.y, gx - c.pos.x) + (reverse ? Math.PI : 0);
  const max = (Math.abs(c.speed) / t.turnRadius) * dt;
  c.heading += Math.max(-max, Math.min(max, wrap(goal - c.heading)));
}

/** Bodies can't share space with a car. Hitting your cart at any speed worth the name empties it. */
function bump(world: World, c: TrafficCar): void {
  const t = TRAFFIC_TUNING;
  const lot = world.lot!;
  for (const n of world.npcs) {
    if (!n.active) continue;
    const s = carContact(c, n.pos.x, n.pos.y, n.radius);
    if (!s) continue;
    n.pos.x += s.nx * s.depth;
    n.pos.y += s.ny * s.depth;
  }
  for (const o of lot.cargo) {
    if (o.state !== 'loose') continue;
    const s = carContact(c, o.pos.x, o.pos.y, 0.2);
    if (!s) continue;
    o.pos.x += s.nx * s.depth;
    o.pos.y += s.ny * s.depth;
  }
  for (const cart of world.carts) {
    const rig = rigOf(world, cart);
    let hit = false;
    shoveRig(rig, (x, y, r, isCart) => {
      const s = carContact(c, x, y, r);
      // Is the car driving into it (rather than you into the car)?
      if (s && isCart && s.vx * s.nx + s.vy * s.ny > t.hitSpeed) hit = true;
      return s;
    });
    if (!cart.held || !hit || world.phase !== 'running') continue;
    const vx = Math.cos(c.heading) * c.speed;
    const vy = Math.sin(c.heading) * c.speed;
    world.player.vel.x += vx * t.shove;
    world.player.vel.y += vy * t.shove;
    c.speed = 0;
    c.stopped = t.shockTime;
    c.minding = t.mindTime;
    world.events.push({ type: 'carHit', strength: Math.hypot(vx, vy), x: cart.pos.x, y: cart.pos.y });
    knockEverythingOff(world, cart, vx, vy);
  }
}
