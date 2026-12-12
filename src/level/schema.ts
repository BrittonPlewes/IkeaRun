/** Raw level file format (JSON). See levels/*.json. */

import type { DisguiseLook } from './props';

export type ZonePalette = 'warm' | 'cool' | 'fresh' | 'sunny' | 'neutral' | 'asphalt';

export interface ZoneDef {
  name: string;
  palette: ZonePalette;
  /** How secret passages and decoys in this zone are dressed. Default: curtain. */
  disguise?: DisguiseLook;
  /** How plain (unstocked) shelving looks here: showroom shelves, or warehouse racking. Default: shelf. */
  shelving?: 'shelf' | 'rack';
  /**
   * Treat the whole zone as one aisle for the camera: it faces one way
   * throughout and doesn't turn between rows (e.g. a warehouse of parallel
   * racks). true: the overall direction of the one-way path through the zone;
   * n | s | e | w: that way.
   */
  singleAisle?: boolean | 'n' | 's' | 'e' | 'w';
  /** Pictogram next to the department's name on its signs: sofa, bed, pot, boxes, price tag. */
  icon?: DeptIcon;
  /** Sale day: the pen everyone starts in, behind the starting line. */
  start?: boolean;
  /** Sale day: past the finish line. Be in here when the clock runs out. */
  finish?: boolean;
  /** Filled with balls, waist deep: slow going, and kids swim about underneath. */
  balls?: boolean;
}

export type DeptIcon = 'living' | 'bedroom' | 'kitchen' | 'warehouse' | 'sale' | 'play' | 'cafe';
export const DEPT_ICONS: readonly DeptIcon[] = ['living', 'bedroom', 'kitchen', 'warehouse', 'sale', 'play', 'cafe'];

/**
 * Sale day (Black Friday): no shopping list, a clock counting down, everything
 * discounted. Start zones hold everyone behind the starting line until "go";
 * finish zones are past the finish line. The score is how much you saved.
 */
export interface SaleDef {
  /** Seconds on the clock. */
  timeLimit: number;
  /** Percent off for particular items (1-99). The rest get 50-90%, fixed per store and item. */
  discounts?: Record<string, number>;
  /** Dollars saved for one, two and three stars. Default: from the best haul the budget allows. */
  stars?: [number, number, number];
}

/**
 * The ball pit: no shopping list. Your kid is under the balls (zones flagged
 * `balls`) with one kid for every npcGroup flagged `watch`. Find yours and get
 * them to the exit. A `kiosk` prop sells meatballs (one end) and cinnamon
 * buns (the other) to lure kids with.
 */
export interface BallpitDef {
  /** A parent you've crossed this many times calls the staff. Default 2. */
  angerLimit?: number;
}

/**
 * The parking lot: no shopping list. The player starts at the store's doors
 * pushing a loaded cart (with their kid on top) and has to find their own car:
 * a random one of the `car` objects, at least minDistance tiles away.
 */
export interface ParkingDef {
  /** Flat-packs wedged in the basket: they make it heavy, and never fall off. */
  load: string[];
  /** Up to four things balanced on top. They slide off if you drive like a maniac (so does the kid). */
  cargo: string[];
  /** Default 22. */
  minDistance?: number;
  /**
   * Cars driving about. x, y: the middles of the lanes, which run right across between the outermost
   * ones and have to be clear 2 tiles either side.
   */
  traffic?: { cars: number; x: number[]; y: number[] };
}

export type LevelObject =
  /**
   * A stocked display on a shelving tile "=". display: pedestal | shelf | bin | floor;
   * defaults by item size (bulky → rack, large → floor, medium → pedestal, small → bin).
   * rack | pallet hold bulky flat-packs. label: a rack's location sign ("A4"), shown on the
   * shopping list for what it stocks.
   */
  | { type: 'shelf'; x: number; y: number; stock: string[]; display?: string; label?: string }
  /** A parked shopping cart on open floor. facing: the way its front points (default e). */
  | { type: 'cart'; x: number; y: number; facing?: string }
  /**
   * Shoppers. cart: one of them picks up a spare cart from a bay they pass, and pushes it.
   * watch: parents who stay put by the ball pit, with one kid (per group) in it.
   */
  | { type: 'npcGroup'; x: number; y: number; count: number; speed?: number; kinds?: ('child' | 'adult' | 'elder')[]; cart?: boolean; watch?: boolean }
  /** One product standing loose on the floor; tucks itself against an adjacent wall or shelf. */
  | { type: 'floorItem'; x: number; y: number; item: string }
  /**
   * Room furniture covering w×h tiles from (x, y). Solid kinds go on shelving tiles "=",
   * flat ones (rugs) on floor. facing: the side that faces the aisle (default s).
   */
  | { type: 'prop'; x: number; y: number; kind: string; w?: number; h?: number; facing?: string }
  /**
   * A parking bay, 2 wide and 3 long from (x, y) (the other way round facing e or w). facing: the way the nose points.
   * car: someone's parked in it, on shelving tiles "="; bay: it's free, on open floor.
   */
  | { type: 'car' | 'bay'; x: number; y: number; facing?: string }
  /** Override the zone's disguise for one secret "s" or decoy "d" tile. */
  | { type: 'disguise'; x: number; y: number; look: string };

export interface LevelData {
  id: string;
  name: string;
  /** Structure layer, one character per tile. See TILE_LEGEND. */
  tiles: string[];
  /** Zone layer, same size as tiles. Each character is a key in zoneDefs. */
  zones: string[];
  zoneDefs: Record<string, ZoneDef>;
  objects: LevelObject[];
  shoppingList: string[];
  /** Seconds. Required, except on sale day (which has a time limit instead). */
  parTime?: number;
  /** Dollars to spend. Default: twice the list's total (see suggestedBudget). Must cover the list. */
  budget?: number;
  /** Id of the store the exit leads to (signposted over the exit; offered after checkout). */
  next?: string;
  /** Spare carts shoppers must leave in each department (zone), so the player can always get one. Default 1. */
  cartReserve?: number;
  /** Makes this a sale day. shoppingList must then be empty and budget set. */
  sale?: SaleDef;
  /** Makes this the ball pit. shoppingList must then be empty. */
  ballpit?: BallpitDef;
  /** Makes this the parking lot. shoppingList must then be empty. */
  parking?: ParkingDef;
}

/**
 *   #  wall          .  floor         =  shelving / furniture (solid)
 *   >  <  ^  v       one-way floor arrow (walkable)
 *   s  secret passage (walkable, disguised)
 *   d  decoy: looks exactly like a secret passage, but solid
 *   P  player spawn  E  exit (make it two tiles wide: double doors)
 *   N  entrance doors: solid wall with closed double doors on its face, by the spawn
 */
export const TILE_LEGEND = '#.=><^vsdPEN';
export const PALETTES: readonly ZonePalette[] = ['warm', 'cool', 'fresh', 'sunny', 'neutral', 'asphalt'];
export const OBJECT_TYPES: readonly LevelObject['type'][] = ['shelf', 'npcGroup', 'floorItem', 'prop', 'disguise', 'cart', 'car', 'bay'];
