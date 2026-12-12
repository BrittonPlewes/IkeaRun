import type { Vec2 } from './vec';

/** Anything that moves and bumps: the player and shoppers. */
export interface Body {
  pos: Vec2;
  /** Position at the start of the last step, for render interpolation. */
  prevPos: Vec2;
  vel: Vec2;
  radius: number;
  mass: number;
  /** Radians; 0 = facing +x (east). */
  facing: number;
}

export interface Player extends Body {
  /** Seconds of reduced control left after a hard bump. */
  stagger: number;
}

export const PLAYER_TUNING = {
  radius: 0.3,
  mass: 1,
  maxSpeed: 5.5,
  accel: 45,
  decel: 35,
  /** Fraction of control while staggered. */
  staggerControl: 0.25,
  /** Extra distance beyond the body at which touching a shelf picks from it. */
  pickupReach: 0.1,
  /** Each large item you carry takes this fraction off your top speed... */
  carrySlowPerLarge: 0.06,
  /** ...down to this. */
  carrySlowMin: 0.82,
} as const;

/** A stocked shelf tile. Items are taken from (and returned to) the end of `stock`. */
export interface Shelf {
  col: number;
  row: number;
  stock: string[];
  /** What it held at the start of the run; decides what it takes back. Defaults to `stock`. */
  initial?: readonly string[];
}

export interface Npc extends Body {
  group: number;
  /** False once they've left through the exit (until their group re-enters). */
  active: boolean;
  /** Preferred walking speed, tiles/s. */
  speed: number;
  /** Seconds left of stumbling: no steering, just sliding. */
  stumble: number;
  kind: NpcKind;
  /** Seconds left of wandering off on their own (ignores the group). */
  stray: number;
  /** Current random heading offset (radians), drifts over time. */
  wander: number;
  /** Seconds left standing still (stopped dead to look at something). */
  pause: number;
  /** Speed multiplier that drifts over time: ambling, then hurrying. */
  pace: number;
  /** While straying: a heading of their own (radians), or null to keep following the route. */
  strayDir: number | null;
  /** Appearance seed for the renderer. */
  look: number;
  /** Sale day: seconds before they grab something else. */
  grabWait: number;
  /** Waiting by the ball pit: the spot they keep to. */
  home: Vec2;
}

export type NpcKind = 'child' | 'adult' | 'elder';
export const NPC_KINDS: readonly NpcKind[] = ['child', 'adult', 'elder'];

export interface NpcGroup {
  members: number[];
  /** walk: follow the route; browse: stand about (or head to `target` first); backtrack: walk back against the arrows. */
  state: 'walk' | 'browse' | 'backtrack';
  /** Where the group is heading to browse (a spot by a display), if anywhere. */
  target: { x: number; y: number } | null;
  /** Seconds until the state flips. */
  timer: number;
  /** Seconds left crowding around the player after they bumped one of the group's kids. */
  swarm: number;
  /** Seconds until re-entering the store, once every member has left. */
  reentry: number;
  /** Fixed speed from the level file: no wobble or wandering off (predictable, mostly for tests). */
  scripted: boolean;
  /** Picks up a spare cart when passing one. */
  wantsCart: boolean;
  /** The cart one of them is pushing, or -1. */
  cart: number;
  /** The spare cart one of them is walking over to grab, or -1; and for how long so far. */
  fetch: number;
  fetchTime: number;
  /** Seconds before they'll look for a cart again (after giving up on one). */
  cartCooldown: number;
  /** Seconds the cart has been wedged (barely moving while they try to walk). */
  stuck: number;
  /** Sale day: how many things they've grabbed between them. */
  grabs: number;
  /** Stays put and watches the ball pit (and has a kid in it). */
  watch: boolean;
}

/** Per-age behaviour. Children: small, fast, erratic, easily distracted. Elders: slow and steady. */
export const KIND_TUNING: Record<NpcKind, {
  radius: readonly [number, number];
  speed: readonly [number, number];
  /** How hard the heading wobbles (rad/s of random drift) and how far it may stray from the route. */
  wanderJitter: number;
  wanderMax: number;
  /** Chance per second of wandering off from the group, and for how long. */
  strayChance: number;
  strayTime: readonly [number, number];
  /** Fraction of walking speed they keep moving at while the group browses. */
  browseFidget: number;
  /** Chance per second of stopping dead, and for how long. */
  pauseChance: number;
  pauseTime: readonly [number, number];
  /** Chance per second of a sudden swerve, and its size (radians). */
  swerveChance: number;
  swerveSize: number;
  /** How far the pace may drift from normal, as a fraction (0.4: 60%..140%). */
  paceSwing: number;
  /** Chance that wandering off means heading off in a direction of their own, not along the route. */
  strayOffRoute: number;
  /** Visual height relative to width. */
  height: number;
}> = {
  child: { radius: [0.17, 0.22], speed: [1.5, 2.5], wanderJitter: 7, wanderMax: 1.6, strayChance: 0.25, strayTime: [1.5, 4], browseFidget: 0.45, pauseChance: 0.06, pauseTime: [0.3, 1], swerveChance: 0.5, swerveSize: 1.2, paceSwing: 0.45, strayOffRoute: 0.8, height: 0.8 },
  adult: { radius: [0.26, 0.34], speed: [0.8, 1.5], wanderJitter: 1.8, wanderMax: 0.75, strayChance: 0.045, strayTime: [2, 5], browseFidget: 0, pauseChance: 0.1, pauseTime: [0.6, 2.2], swerveChance: 0.18, swerveSize: 0.8, paceSwing: 0.4, strayOffRoute: 0.6, height: 1.05 },
  elder: { radius: [0.25, 0.31], speed: [0.4, 0.75], wanderJitter: 0.9, wanderMax: 0.45, strayChance: 0.02, strayTime: [2, 4], browseFidget: 0, pauseChance: 0.12, pauseTime: [1, 3], swerveChance: 0.08, swerveSize: 0.6, paceSwing: 0.25, strayOffRoute: 0.4, height: 0.95 },
};

export const NPC_TUNING = {
  /** Chance of each non-leader member being a child / an elder (the rest are adults). The first member is always an adult. */
  childChance: 0.4,
  elderChance: 0.15,
  /** Slow to get going: this is what makes them feel heavy and oblivious. */
  accel: 3.5,
  /** Deceleration while stumbling, tiles/s². */
  friction: 5,
  /** Personal space; they drift apart inside this gap but do NOT avoid the player. */
  personalSpace: 0.2,
  separationStrength: 1.2,
  /** Members further than this from their group's centre drift back toward it. */
  cohesionRadius: 1.1,
  cohesionStrength: 0.6,
  walkTime: [3, 9] as const,
  browseTime: [1.5, 4] as const,
  /** When a walk ends: chance the group turns back against the arrows for a bit ("forgot something"), and for how long. */
  backtrackChance: 0.2,
  backtrackTime: [1.5, 4] as const,
  /** When a group stops to browse: chance it first crosses over to a display within this many tiles. */
  detourChance: 0.6,
  detourRadius: 3.5,
  /** How fast each shopper's pace drifts (per second). */
  paceDrift: 1.2,
  reentryDelay: 4,
  /** Don't re-enter while the player is this close to the entrance. */
  reentryClearance: 4,
  /** Bumping a child: the whole group crowds around the player for this long... */
  swarmTime: 4,
  /** ...unless the player gets this far from them. */
  swarmGiveUpDistance: 6,
  /** Impact speed on a child that counts as "bumped". */
  swarmTriggerSpeed: 0.5,
  swarmSpeedFactor: 1.6,
  swarmMinSpeed: 1.6,
  swarmAccel: 7,
  /** Personal space while crowding in: they pack tightly around the player. */
  swarmPersonalSpace: 0.05,
  /** Swarming shoppers are braced: impacts must be this many times harder to make them stumble. */
  swarmBrace: 2,
} as const;

export const CONTACT_TUNING = {
  /** Bounciness grows with impact speed: gentle nudges are soft, sprints send people flying. */
  restitutionBase: 0.1,
  restitutionPerSpeed: 0.13,
  restitutionMax: 0.95,
  /** Impact speeds (tiles/s) above this make a shopper stumble. */
  stumbleThreshold: 1.6,
  stumbleBase: 0.25,
  stumblePerSpeed: 0.15,
  stumbleMax: 1.4,
  /** Random sideways kick, as a fraction of impact speed, so crowds scatter rather than move as one. */
  scatterSpread: 0.6,
  playerStaggerThreshold: 2.5,
  playerStaggerPerSpeed: 0.06,
  playerStaggerMax: 0.45,
  bumpEventThreshold: 1.6,
} as const;
