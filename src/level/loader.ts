import { ANGER_LIMIT, KID_NAMES, ballTiles, type Counter, type PitRules } from '../sim/ballpit';
import { MAX_CARGO, MIN_CAR_DISTANCE, carCentre, type LotRules, type ParkedCar } from '../sim/parking';
import { LANE_HALF } from '../sim/traffic';
import { computeAisleField } from '../sim/aisle';
import { isNpcKind, type NpcGroupDef } from '../sim/crowd';
import { CART_TUNING, type CartDef } from '../sim/cart';
import type { FloorItemDef } from '../sim/floor-items';
import type { Shelf } from '../sim/entities';
import { computeExitDistance, computeExitFlow } from '../sim/navigation';
import { SALE_STEPS, salePrice, type SaleRules } from '../sim/sale';
import { createGrid, Dir, Tile, isSolid, tileAt, zoneAt, type DirKind, type Grid, type TileKind } from '../sim/grid';
import { vec, type Vec2 } from '../sim/vec';
import { CATALOG, DISPLAY_RULES, DISPLAY_STYLES, defaultDisplay, footprintOf, isBulky, isKnownItem, priceOf, suggestedBudget, totalPrice, type DisplayStyle } from './catalog';
import { DISGUISE_LOOKS, FACINGS, PROP_KINDS, PROP_RULES, type DisguiseLook, type Facing, type PropKind } from './props';
import { DEPT_ICONS, OBJECT_TYPES, PALETTES, TILE_LEGEND, type LevelData } from './schema';

/** A stocked tile plus how it's presented (rendering only; the sim just sees a Shelf). */
export interface StockedDisplay extends Shelf {
  display: DisplayStyle;
  /** Rack location sign, e.g. "A4". */
  label?: string;
}

export interface PlacedProp {
  col: number;
  row: number;
  w: number;
  h: number;
  kind: PropKind;
  facing: Facing;
}

/** A secret passage or decoy and what it's dressed as. */
export interface Disguise {
  col: number;
  row: number;
  look: DisguiseLook;
}

export interface ParsedLevel {
  data: LevelData;
  grid: Grid;
  playerSpawn: Vec2;
  /** Stocked displays (initial stock; the world copies it per run). */
  shelves: StockedDisplay[];
  npcGroups: NpcGroupDef[];
  floorItems: FloorItemDef[];
  /** Parked shopping carts. */
  carts: CartDef[];
  props: PlacedProp[];
  disguises: Disguise[];
  /** Shoppers' route to the exit; shared by every run of this level. */
  exitFlow: Float32Array;
  /** "N" tiles: wall with the (closed) doors you came in by drawn on it. */
  entrances: { col: number; row: number }[];
  /** Kronor you may spend this run. */
  budget: number;
  /** Spare carts shoppers leave in each department. */
  cartReserve: number;
  /** Sale day rules (with every stocked item's discount filled in), if it is one. */
  sale?: SaleRules;
  /** The ball pit, if there is one. */
  ballpit?: PitRules;
  /** Parking bays, with a car in them or free. */
  bays: Bay[];
  /** The parking lot, if this is it. */
  parking?: LotRules;
}

export interface Bay extends ParkedCar {
  car: boolean;
}

export class LevelError extends Error {
  readonly problems: string[];
  constructor(id: string, problems: string[]) {
    super(`Level "${id}" is invalid:\n  - ${problems.join('\n  - ')}`);
    this.name = 'LevelError';
    this.problems = problems;
  }
}

const CHAR_TO_TILE: Record<string, { tile: TileKind; flow: DirKind }> = {
  '#': { tile: Tile.Wall, flow: Dir.None },
  '.': { tile: Tile.Floor, flow: Dir.None },
  '=': { tile: Tile.Shelf, flow: Dir.None },
  '>': { tile: Tile.Floor, flow: Dir.E },
  '<': { tile: Tile.Floor, flow: Dir.W },
  '^': { tile: Tile.Floor, flow: Dir.N },
  v: { tile: Tile.Floor, flow: Dir.S },
  s: { tile: Tile.Secret, flow: Dir.None },
  d: { tile: Tile.Decoy, flow: Dir.None },
  P: { tile: Tile.Floor, flow: Dir.None },
  E: { tile: Tile.Exit, flow: Dir.None },
  N: { tile: Tile.Wall, flow: Dir.None },
};

/** Validate raw level JSON and build the runtime grid. Throws LevelError listing every problem. */
export function parseLevel(raw: unknown): ParsedLevel {
  const data = raw as LevelData;
  const id = typeof data?.id === 'string' ? data.id : '<unknown>';
  const problems: string[] = [];

  if (!isStringArray(data?.tiles) || data.tiles.length === 0) problems.push('"tiles" must be a non-empty array of strings');
  if (!isStringArray(data?.zones)) problems.push('"zones" must be an array of strings');
  if (typeof data?.zoneDefs !== 'object' || data.zoneDefs === null) problems.push('"zoneDefs" must be an object');
  if (problems.length) throw new LevelError(id, problems);

  const height = data.tiles.length;
  const width = data.tiles[0].length;
  const zoneKeys = Object.keys(data.zoneDefs);

  for (const [key, def] of Object.entries(data.zoneDefs)) {
    if ([...key].length !== 1) problems.push(`zone key "${key}" must be a single character`);
    if (!PALETTES.includes(def.palette)) problems.push(`zone "${key}" has unknown palette "${def.palette}"`);
    if (def.singleAisle !== undefined && typeof def.singleAisle !== 'boolean' && !['n', 's', 'e', 'w'].includes(def.singleAisle)) {
      problems.push(`zone "${key}" singleAisle must be true, false, or a direction (n, s, e, w)`);
    }
    if (def.shelving !== undefined && def.shelving !== 'shelf' && def.shelving !== 'rack') problems.push(`zone "${key}" has unknown shelving "${def.shelving}" (shelf, rack)`);
    if (def.icon !== undefined && !DEPT_ICONS.includes(def.icon)) problems.push(`zone "${key}" has unknown icon "${def.icon}" (${DEPT_ICONS.join(', ')})`);
    for (const flag of ['start', 'finish', 'balls'] as const) if (def[flag] !== undefined && typeof def[flag] !== 'boolean') problems.push(`zone "${key}" ${flag} must be true or false`);
    if (def.start && def.finish) problems.push(`zone "${key}" can't be both the start and the finish`);
    if (def.disguise !== undefined && !DISGUISE_LOOKS.includes(def.disguise)) problems.push(`zone "${key}" has unknown disguise "${def.disguise}" (${DISGUISE_LOOKS.join(', ')})`);
  }

  data.tiles.forEach((row, r) => {
    if (row.length !== width) problems.push(`tiles row ${r} has length ${row.length}, expected ${width}`);
  });
  if (data.zones.length !== height) problems.push(`zones has ${data.zones.length} rows, expected ${height}`);
  data.zones.forEach((row, r) => {
    if (row.length !== width) problems.push(`zones row ${r} has length ${row.length}, expected ${width}`);
  });

  const grid = createGrid(width, height, zoneKeys);
  const spawns: Vec2[] = [];
  const entrances: { col: number; row: number }[] = [];
  let exits = 0;

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const i = r * width + c;

      // Missing cells in short rows are already reported as length errors.
      const z = data.zones[r]?.[c];
      if (z !== undefined) {
        const zi = zoneKeys.indexOf(z);
        if (zi < 0) problems.push(`zone "${z}" at (${c}, ${r}) is not defined in zoneDefs`);
        else grid.zones[i] = zi;
      }

      const ch = data.tiles[r][c] ?? '#';
      const def = CHAR_TO_TILE[ch];
      if (!def) {
        problems.push(`unknown tile "${ch}" at (${c}, ${r}); legend is "${TILE_LEGEND}"`);
        continue;
      }
      grid.tiles[i] = def.tile;
      grid.flow[i] = def.flow;
      if (ch === 'P') spawns.push(vec(c + 0.5, r + 0.5));
      if (ch === 'E') exits++;
      if (ch === 'N') entrances.push({ col: c, row: r });
    }
  }

  if (spawns.length !== 1) problems.push(`expected exactly one player spawn "P", found ${spawns.length}`);
  if (exits === 0 && !data.sale) problems.push('expected at least one exit "E"');
  if (!data.sale && !(typeof data.parTime === 'number' && data.parTime > 0)) problems.push('"parTime" must be a number of seconds');

  (data.objects ?? []).forEach((o, i) => {
    if (!OBJECT_TYPES.includes(o.type)) problems.push(`object ${i} has unknown type "${o.type}"`);
    if (!(o.x >= 0 && o.x < width && o.y >= 0 && o.y < height)) problems.push(`object ${i} (${o.type}) is out of bounds`);
  });
  if (data.cartReserve !== undefined && !(Number.isInteger(data.cartReserve) && data.cartReserve >= 0)) problems.push('"cartReserve" must be a whole number, 0 or more');
  if (!isStringArray(data.shoppingList)) problems.push('"shoppingList" must be an array of item ids');
  else if (data.budget !== undefined) {
    const need = totalPrice(data.shoppingList);
    if (!(typeof data.budget === 'number' && data.budget >= need)) problems.push(`"budget" must be a number that covers the shopping list ($${need})`);
  }

  if (problems.length) throw new LevelError(id, problems);

  // The grid is structurally valid; now check that the level is playable.
  const shelves = parseShelves(data, grid, problems);
  const floorItems = parseFloorItems(data, grid, spawns[0], problems);
  const carts = parseCarts(data, grid, problems);
  const finishTiles = tilesOfZones(data, grid, 'finish');
  checkPlayable(data, grid, spawns[0], shelves, floorItems, problems, finishTiles);
  checkCartable(data, grid, shelves, carts, problems);
  const sale = data.sale ? parseSale(data, grid, spawns[0], shelves, floorItems, carts, finishTiles, problems) : undefined;
  // Shoppers head for the exit; on sale day, for the finish line.
  const exitDistance = computeExitDistance(grid, finishTiles);
  const npcGroups = parseNpcGroups(data, grid, exitDistance, problems);
  const ballpit = data.ballpit ? parseBallpit(data, grid, spawns[0], npcGroups, problems) : undefined;
  if (!ballpit && npcGroups.some((g) => g.watch)) problems.push('npcGroup "watch" is for levels with a "ballpit"');
  const bays = parseBays(data, grid, problems);
  const parking = data.parking ? parseParking(data, grid, spawns[0], bays, problems) : undefined;
  const props = parseProps(data, grid, shelves, problems);
  const disguises = parseDisguises(data, grid, problems);
  if (problems.length) throw new LevelError(id, problems);

  grid.aisle.set(computeAisleField(grid)); // before the exit flow, which uses it
  const budget = data.budget ?? (data.ballpit || data.parking ? Infinity : suggestedBudget(data.shoppingList));
  const cartReserve = data.cartReserve ?? 1;
  return { data, grid, playerSpawn: spawns[0], shelves, npcGroups, floorItems, carts, props, disguises, budget, cartReserve, sale, ballpit, bays, parking, exitFlow: computeExitFlow(grid, exitDistance), entrances };
}

/** Open tiles in zones flagged `flag`. */
function tilesOfZones(data: LevelData, grid: Grid, flag: 'start' | 'finish'): number[] {
  const out: number[] = [];
  for (let i = 0; i < grid.tiles.length; i++) {
    const zone = data.zoneDefs[grid.zoneIds[grid.zones[i]]];
    if (zone?.[flag] && !isSolid(grid, i % grid.width, Math.floor(i / grid.width))) out.push(i);
  }
  return out;
}

/** Same every time for a given store and item: a cheap string hash. */
function hashOf(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return h >>> 0;
}

/**
 * Sale day: everyone starts in the pen behind the starting line (carts are out
 * on the floor, first come first served), there's a finish line to get past,
 * no list, and a budget. Fills in every stocked item's discount.
 */
function parseSale(
  data: LevelData, grid: Grid, spawn: Vec2, shelves: StockedDisplay[], floorItems: FloorItemDef[], carts: CartDef[], finishTiles: number[], problems: string[],
): SaleRules {
  const def = data.sale!;
  if (!(typeof def.timeLimit === 'number' && def.timeLimit >= 10 && def.timeLimit <= 900)) problems.push('sale timeLimit must be 10 to 900 seconds');
  if (isStringArray(data.shoppingList) && data.shoppingList.length > 0) problems.push('a sale has no shopping list: "shoppingList" must be empty');
  if (!(typeof data.budget === 'number' && data.budget > 0)) problems.push('a sale needs a "budget"');
  if (finishTiles.length === 0) problems.push('a sale needs a zone with "finish": true (past the finish line)');
  const startZones = Object.entries(data.zoneDefs).filter(([, z]) => z.start).map(([k]) => k);
  if (startZones.length === 0) problems.push('a sale needs a zone with "start": true (the pen behind the starting line)');
  const inStart = (x: number, y: number) => startZones.includes(zoneAt(grid, Math.floor(x), Math.floor(y)) ?? '');
  if (!inStart(spawn.x, spawn.y)) problems.push('the player spawn "P" must be behind the starting line (in a start zone)');
  data.objects.forEach((o, i) => {
    if (o.type === 'npcGroup' && !inStart(o.x, o.y)) problems.push(`npcGroup object ${i} at (${o.x}, ${o.y}) must start behind the starting line`);
  });
  carts.forEach((c) => inStart(c.pos.x, c.pos.y) && problems.push(`cart at (${Math.floor(c.pos.x)}, ${Math.floor(c.pos.y)}) must be past the starting line (first come, first served)`));

  const stocked = [...new Set([...shelves.flatMap((s) => s.stock), ...floorItems.map((f) => f.itemId)])];
  const discounts: Record<string, number> = {};
  for (const id of stocked) discounts[id] = SALE_STEPS[hashOf(`${data.id}:${id}`) % SALE_STEPS.length];
  for (const [id, off] of Object.entries(def.discounts ?? {})) {
    if (!isKnownItem(id)) problems.push(`sale discount for unknown item "${id}"`);
    else if (!(Number.isInteger(off) && off >= 1 && off <= 99)) problems.push(`sale discount for ${id} must be a whole percentage, 1 to 99`);
    else discounts[id] = off;
  }

  let stars = def.stars;
  if (stars !== undefined) {
    if (!(Array.isArray(stars) && stars.length === 3 && stars.every((s, k) => typeof s === 'number' && s > 0 && (k === 0 || s > stars![k - 1])))) {
      problems.push('sale stars must be three increasing dollar amounts');
    }
  } else {
    // From the best haul the budget allows (roughly: biggest saving per dollar first).
    const budget = typeof data.budget === 'number' ? data.budget : 0;
    const byValue = stocked
      .map((id) => ({ cost: salePrice(priceOf(id), discounts[id]), saved: priceOf(id) - salePrice(priceOf(id), discounts[id]) }))
      .sort((a, b) => b.saved / b.cost - a.saved / a.cost);
    let left = budget;
    let best = 0;
    for (const { cost, saved } of byValue) {
      if (cost > left) continue;
      left -= cost;
      best += saved;
    }
    const tidy = (f: number) => Math.max(10, Math.round((best * f) / 10) * 10);
    stars = [tidy(0.3), tidy(0.55), tidy(0.8)];
  }
  const finishZones = Object.entries(data.zoneDefs).filter(([, z]) => z.finish).map(([k]) => k);
  return { timeLimit: def.timeLimit, discounts, stars: [stars[0], stars[1], stars[2]], finishZones };
}

/** The ball pit: balls you can wade into, parents waiting on dry land, and no shopping. */
function parseBallpit(data: LevelData, grid: Grid, spawn: Vec2, npcGroups: NpcGroupDef[], problems: string[]): PitRules {
  const limit = data.ballpit!.angerLimit ?? ANGER_LIMIT;
  if (!(Number.isInteger(limit) && limit >= 1)) problems.push('ballpit angerLimit must be a whole number, 1 or more');
  if (data.sale) problems.push('a store can\'t have both a "sale" and a "ballpit"');
  if (data.shoppingList.length > 0) problems.push('the ball pit has no shopping list: "shoppingList" must be empty');
  if (data.objects.some((o) => o.type === 'cart')) problems.push('the ball pit has no carts');

  const balls = ballTiles(grid, (z) => data.zoneDefs[z]?.balls === true);
  const families = npcGroups.filter((g) => g.watch);
  if (families.length === 0) problems.push('the ball pit needs at least one npcGroup with "watch": true (waiting parents, one kid each)');
  if (families.length >= KID_NAMES.length) problems.push(`the ball pit has at most ${KID_NAMES.length - 1} waiting families`);
  for (const g of npcGroups) if (balls[g.y * grid.width + g.x]) problems.push(`npcGroup at (${g.x}, ${g.y}) must wait outside the balls`);
  if (balls[Math.floor(spawn.y) * grid.width + Math.floor(spawn.x)]) problems.push('the player spawn "P" must be outside the balls');
  const room = balls.reduce((n, b) => n + b, 0);
  if (room < (families.length + 1) * 4) problems.push(`the ball pit is too small for ${families.length + 1} kids: needs a zone with "balls": true of at least ${(families.length + 1) * 4} open tiles`);
  const reachable = floodFrom(grid, Math.floor(spawn.x), Math.floor(spawn.y), true);
  const cut = balls.findIndex((b, i) => b === 1 && !reachable[i]);
  if (cut >= 0) problems.push(`balls at (${cut % grid.width}, ${Math.floor(cut / grid.width)}) can't be reached from the player spawn`);
  // Each kiosk: meatballs at one end of the counter, buns at the other (matching how it's drawn).
  const counters: Counter[] = data.objects.flatMap((o): Counter[] => {
    if (o.type !== 'prop' || o.kind !== 'kiosk') return [];
    const { x, y, w = 1, h = 1, facing = 's' } = o;
    const across = facing === 'n' || facing === 's';
    const first = { x, y, w: across ? w / 2 : w, h: across ? h : h / 2 };
    const second = { ...first, x: across ? x + w / 2 : x, y: across ? y : y + h / 2 };
    const flip = facing === 'n' || facing === 'e';
    return [{ treat: 'meatballs', ...(flip ? second : first) }, { treat: 'bun', ...(flip ? first : second) }];
  });
  return { balls, angerLimit: limit, counters };
}

/** Parking bays: cars are solid (on shelving tiles), free bays are open floor. */
function parseBays(data: LevelData, grid: Grid, problems: string[]): Bay[] {
  const out: Bay[] = [];
  const taken = new Set<number>();
  data.objects.forEach((o, i) => {
    if (o.type !== 'car' && o.type !== 'bay') return;
    const where = `${o.type} object ${i} at (${o.x}, ${o.y})`;
    const facing = o.facing ?? 'n';
    if (!(facing in FACING_ANGLE)) {
      problems.push(`${where} has unknown facing "${facing}" (n, s, e, w)`);
      return;
    }
    const car = o.type === 'car';
    const [w, h] = facing === 'n' || facing === 's' ? [2, 3] : [3, 2];
    for (let r = o.y; r < o.y + h; r++) {
      for (let c = o.x; c < o.x + w; c++) {
        if (car ? tileAt(grid, c, r) !== Tile.Shelf : isSolid(grid, c, r)) {
          problems.push(`${where} covers (${c}, ${r}), which must be ${car ? 'a shelving tile "="' : 'open floor'}`);
          return;
        }
        if (taken.has(r * grid.width + c)) {
          problems.push(`${where} overlaps another bay at (${c}, ${r})`);
          return;
        }
        taken.add(r * grid.width + c);
      }
    }
    out.push({ x: o.x, y: o.y, w, h, heading: FACING_ANGLE[facing], car });
  });
  return out;
}

/** The parking lot: room for the cart at the doors, a loaded cart, and cars far enough away that any could be yours. */
function parseParking(data: LevelData, grid: Grid, spawn: Vec2, bays: Bay[], problems: string[]): LotRules {
  const { load, cargo, minDistance = MIN_CAR_DISTANCE, traffic } = data.parking!;
  if (data.sale || data.ballpit) problems.push('the parking lot can\'t also be a "sale" or a "ballpit"');
  if (data.shoppingList.length > 0) problems.push('the parking lot has no shopping list: "shoppingList" must be empty');
  if (!isStringArray(load) || !load.every(isBulky)) problems.push('parking "load" must be a list of bulky items');
  if (!isStringArray(cargo) || cargo.length > MAX_CARGO) problems.push(`parking "cargo" must be a list of at most ${MAX_CARGO} items`);
  else for (const id of cargo) if (!isKnownItem(id) || isBulky(id) || CATALOG[id].size === 'large') problems.push(`parking cargo "${id}" must be a small or medium item`);
  for (let k = 1; k <= 2; k++) if (isSolid(grid, Math.floor(spawn.x), Math.floor(spawn.y) - k)) problems.push('the parking lot needs open floor north of the player spawn "P" for the cart');

  const reachable = floodFrom(grid, Math.floor(spawn.x), Math.floor(spawn.y), true);
  const cars = bays.filter((b) => b.car);
  for (const c of cars) {
    let ok = false;
    for (let r = c.y - 1; r <= c.y + c.h; r++) for (let x = c.x - 1; x <= c.x + c.w; x++) if (reachable[r * grid.width + x]) ok = true;
    if (!ok) problems.push(`car at (${c.x}, ${c.y}) can't be reached from the player spawn`);
  }
  const far = cars.some((c) => Math.hypot(carCentre(c).x - spawn.x, carCentre(c).y - spawn.y) >= minDistance);
  if (!far) problems.push(`the parking lot needs at least one car ${minDistance} or more tiles from the player spawn`);
  if (traffic) {
    const { x, y } = traffic;
    const rising = (v: number[]) => Array.isArray(v) && v.length >= 2 && v.every((n, i) => Number.isInteger(n) && (i === 0 || n > v[i - 1]));
    if (!(Number.isInteger(traffic.cars) && traffic.cars >= 0)) problems.push('parking traffic "cars" must be a whole number, 0 or more');
    if (!rising(x) || !rising(y)) problems.push('parking traffic needs at least two lanes each way: "x" and "y" must be increasing whole numbers');
    else {
      const clear = (c0: number, c1: number, r0: number, r1: number) => {
        for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) if (isSolid(grid, c, r)) return false;
        return true;
      };
      const h = LANE_HALF;
      for (const c of x) if (!clear(c - h, c + h, y[0] - h, y[y.length - 1] + h)) problems.push(`parking traffic lane x = ${c} isn't clear`);
      for (const r of y) if (!clear(x[0] - h, x[x.length - 1] + h, r - h, r + h)) problems.push(`parking traffic lane y = ${r} isn't clear`);
    }
  }
  return { cars, load, cargo, minDistance, traffic };
}

function parseNpcGroups(data: LevelData, grid: Grid, exitDistance: Float64Array, problems: string[]): NpcGroupDef[] {
  const groups: NpcGroupDef[] = [];
  data.objects.forEach((o, i) => {
    if (o.type !== 'npcGroup') return;
    const where = `npcGroup object ${i} at (${o.x}, ${o.y})`;
    const t = tileAt(grid, o.x, o.y);
    if (isSolid(grid, o.x, o.y) || t === Tile.Secret) problems.push(`${where} must be on open floor`);
    else if (!Number.isFinite(exitDistance[o.y * grid.width + o.x])) problems.push(`${where} has no route to an exit`);
    if (!Number.isInteger(o.count) || o.count < 1 || o.count > 12) problems.push(`${where} count must be a whole number from 1 to 12`);
    if (o.speed !== undefined && !(o.speed >= 0.3 && o.speed <= 3)) problems.push(`${where} speed must be between 0.3 and 3`);
    if (o.kinds !== undefined) {
      if (!Array.isArray(o.kinds) || o.kinds.length !== o.count) problems.push(`${where} kinds must list exactly ${o.count} entries`);
      else o.kinds.forEach((k) => isNpcKind(k) || problems.push(`${where} has unknown kind "${k}" (child, adult or elder)`));
    }
    if (o.cart !== undefined && typeof o.cart !== 'boolean') problems.push(`${where} cart must be true or false`);
    if (o.cart && o.kinds?.every((k) => k === 'child')) problems.push(`${where} needs a grown-up to push the cart`);
    if (o.watch !== undefined && typeof o.watch !== 'boolean') problems.push(`${where} watch must be true or false`);
    if (o.watch && o.kinds?.includes('child')) problems.push(`${where} is waiting for a kid, so it can't include one`);
    groups.push({ x: o.x, y: o.y, count: o.count, speed: o.speed, kinds: o.kinds, cart: o.cart, watch: o.watch });
  });
  return groups;
}

/**
 * Floor items sit on open floor, snug against whatever wall or shelf is next to
 * them, so they line aisle edges rather than blocking them. Not allowed in
 * one-tile corridors, where they'd plug the way through.
 */
function parseFloorItems(data: LevelData, grid: Grid, spawn: Vec2, problems: string[]): FloorItemDef[] {
  const out: FloorItemDef[] = [];
  const seen = new Set<number>();
  data.objects.forEach((o, i) => {
    if (o.type !== 'floorItem') return;
    const where = `floorItem object ${i} at (${o.x}, ${o.y})`;
    if (!isKnownItem(o.item)) {
      problems.push(`${where} has unknown item "${o.item}"`);
      return;
    }
    if (!Number.isInteger(o.x) || !Number.isInteger(o.y)) problems.push(`${where} must be on whole tile coordinates`);
    else if (tileAt(grid, o.x, o.y) !== Tile.Floor) problems.push(`${where} must be on plain floor (not a wall, shelf, secret or exit)`);
    else if (Math.floor(spawn.x) === o.x && Math.floor(spawn.y) === o.y) problems.push(`${where} is on the player spawn`);
    else if (seen.has(o.y * grid.width + o.x)) problems.push(`${where} shares a tile with another floor item`);
    else {
      const solid = (dc: number, dr: number) => isSolid(grid, o.x + dc, o.y + dr);
      if ((solid(-1, 0) && solid(1, 0)) || (solid(0, -1) && solid(0, 1))) problems.push(`${where} would block a one-tile corridor`);
      // Tuck against an adjacent solid tile on each axis.
      const radius = footprintOf(o.item);
      const snug = Math.max(0, 0.5 - radius - 0.03);
      const dx = solid(-1, 0) ? -snug : solid(1, 0) ? snug : 0;
      const dy = solid(0, -1) ? -snug : solid(0, 1) ? snug : 0;
      out.push({ pos: vec(o.x + 0.5 + dx, o.y + 0.5 + dy), itemId: o.item, radius });
    }
    seen.add(o.y * grid.width + o.x);
  });
  return out;
}

const FACING_ANGLE: Record<string, number> = { e: 0, s: Math.PI / 2, w: Math.PI, n: -Math.PI / 2 };

/** Parked carts stand on open floor, clear of walls. */
function parseCarts(data: LevelData, grid: Grid, problems: string[]): CartDef[] {
  const out: CartDef[] = [];
  data.objects.forEach((o, i) => {
    if (o.type !== 'cart') return;
    const where = `cart object ${i} at (${o.x}, ${o.y})`;
    const facing = o.facing ?? 'e';
    if (!(facing in FACING_ANGLE)) {
      problems.push(`${where} has unknown facing "${facing}" (n, s, e, w)`);
      return;
    }
    const heading = FACING_ANGLE[facing];
    const pos = vec(o.x + 0.5, o.y + 0.5);
    const t = CART_TUNING;
    for (const s of [-1, 1]) {
      const cx = pos.x + Math.cos(heading) * t.halfSpan * s;
      const cy = pos.y + Math.sin(heading) * t.halfSpan * s;
      const r = t.radius;
      for (let row = Math.floor(cy - r); row <= Math.floor(cy + r); row++) {
        for (let col = Math.floor(cx - r); col <= Math.floor(cx + r); col++) {
          const tile = tileAt(grid, col, row);
          if (!isSolid(grid, col, row) && tile !== Tile.Secret) continue;
          const dx = cx - Math.max(col, Math.min(cx, col + 1));
          const dy = cy - Math.max(row, Math.min(cy, row + 1));
          if (dx * dx + dy * dy < r * r - 1e-9) {
            problems.push(`${where} overlaps the wall or shelf at (${col}, ${row})`);
            return;
          }
        }
      }
    }
    out.push({ pos, heading });
  });
  return out;
}

/**
 * Bulky list items need a cart: some cart has to be able to roll (no secret
 * passages) to each of them and on to the exit.
 */
function checkCartable(data: LevelData, grid: Grid, shelves: StockedDisplay[], carts: CartDef[], problems: string[]): void {
  const bulky = [...new Set(data.shoppingList.filter(isBulky))];
  if (bulky.length === 0) return;
  if (carts.length === 0) {
    problems.push(`shopping list has bulky items (${bulky.join(', ')}) but the level has no carts`);
    return;
  }
  const rolls = new Uint8Array(grid.width * grid.height);
  for (const c of carts) {
    const seen = floodFrom(grid, Math.floor(c.pos.x), Math.floor(c.pos.y), true);
    seen.forEach((v, i) => (rolls[i] ||= v));
  }
  const can = (c: number, r: number) => c >= 0 && r >= 0 && c < grid.width && r < grid.height && rolls[r * grid.width + c] === 1;
  let exit = false;
  for (let i = 0; i < grid.tiles.length; i++) if (grid.tiles[i] === Tile.Exit && rolls[i]) exit = true;
  if (!exit) problems.push('no cart can roll to an exit "E" (carts do not fit through secret passages)');
  for (const id of bulky) {
    const ok = shelves.some((s) => s.stock.includes(id) && (can(s.col - 1, s.row) || can(s.col + 1, s.row) || can(s.col, s.row - 1) || can(s.col, s.row + 1)));
    if (!ok) problems.push(`bulky list item ${id} isn't stocked anywhere a cart can reach`);
  }
}

function parseProps(data: LevelData, grid: Grid, shelves: StockedDisplay[], problems: string[]): PlacedProp[] {
  const out: PlacedProp[] = [];
  const taken = new Set(shelves.map((s) => s.row * grid.width + s.col));
  data.objects.forEach((o, i) => {
    if (o.type !== 'prop') return;
    const where = `prop object ${i} (${o.kind}) at (${o.x}, ${o.y})`;
    if (!PROP_KINDS.includes(o.kind as PropKind)) {
      problems.push(`${where} has unknown kind; known: ${PROP_KINDS.join(', ')}`);
      return;
    }
    const kind = o.kind as PropKind;
    const w = o.w ?? 1;
    const h = o.h ?? 1;
    const facing = (o.facing ?? 's') as Facing;
    if (!FACINGS.includes(facing)) problems.push(`${where} has unknown facing "${o.facing}" (n, s, e, w)`);
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) {
      problems.push(`${where} needs whole-number w and h of at least 1`);
      return;
    }
    const flat = PROP_RULES[kind].flat;
    for (let r = o.y; r < o.y + h; r++) {
      for (let c = o.x; c < o.x + w; c++) {
        const t = tileAt(grid, c, r);
        if (flat ? t !== Tile.Floor : t !== Tile.Shelf) {
          problems.push(`${where} covers (${c}, ${r}), which must be ${flat ? 'floor' : 'a shelving tile "="'}`);
          return;
        }
        if (!flat) {
          if (taken.has(r * grid.width + c)) {
            problems.push(`${where} overlaps a display or another prop at (${c}, ${r})`);
            return;
          }
          taken.add(r * grid.width + c);
        }
      }
    }
    out.push({ col: o.x, row: o.y, w, h, kind, facing });
  });
  return out;
}

/** Every secret and decoy gets a look: per-tile override, else its zone's, else a curtain. */
function parseDisguises(data: LevelData, grid: Grid, problems: string[]): Disguise[] {
  const overrides = new Map<number, DisguiseLook>();
  data.objects.forEach((o, i) => {
    if (o.type !== 'disguise') return;
    const where = `disguise object ${i} at (${o.x}, ${o.y})`;
    const t = tileAt(grid, o.x, o.y);
    if (t !== Tile.Secret && t !== Tile.Decoy) problems.push(`${where} must be on a secret "s" or decoy "d" tile`);
    if (!DISGUISE_LOOKS.includes(o.look as DisguiseLook)) problems.push(`${where} has unknown look "${o.look}" (${DISGUISE_LOOKS.join(', ')})`);
    else overrides.set(o.y * grid.width + o.x, o.look as DisguiseLook);
  });

  const out: Disguise[] = [];
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      const t = tileAt(grid, c, r);
      if (t !== Tile.Secret && t !== Tile.Decoy) continue;
      const i = r * grid.width + c;
      const zone = data.zoneDefs[grid.zoneIds[grid.zones[i]]];
      out.push({ col: c, row: r, look: overrides.get(i) ?? zone?.disguise ?? 'curtain' });
    }
  }
  return out;
}

function parseShelves(data: LevelData, grid: Grid, problems: string[]): StockedDisplay[] {
  const shelves: StockedDisplay[] = [];
  const seen = new Set<number>();
  data.objects.forEach((o, i) => {
    if (o.type !== 'shelf') return;
    const where = `shelf object ${i} at (${o.x}, ${o.y})`;
    if (tileAt(grid, o.x, o.y) !== Tile.Shelf) problems.push(`${where} is not on a shelving tile "="`);
    if (seen.has(o.y * grid.width + o.x)) problems.push(`${where} duplicates another shelf object`);
    seen.add(o.y * grid.width + o.x);
    const stock = [...(o.stock ?? [])];
    for (const id of stock) if (!isKnownItem(id)) problems.push(`${where} stocks unknown item "${id}"`);

    const display = (o.display ?? defaultDisplay(stock)) as DisplayStyle;
    if (!DISPLAY_STYLES.includes(display)) {
      problems.push(`${where} has unknown display "${o.display}" (${DISPLAY_STYLES.join(', ')})`);
    } else {
      const rule = DISPLAY_RULES[display];
      if (stock.length > rule.capacity) problems.push(`${where} holds at most ${rule.capacity} items as a ${display}, got ${stock.length}`);
      for (const id of new Set(stock)) {
        const size = CATALOG[id]?.size;
        if (size && !rule.fits.includes(size)) problems.push(`${where}: ${id} is ${size} and doesn't fit a ${display} (fits ${rule.fits.join(', ')})`);
      }
    }
    if (o.label !== undefined && (typeof o.label !== 'string' || o.label.length < 1 || o.label.length > 4)) {
      problems.push(`${where} label must be 1 to 4 characters`);
    }
    shelves.push({ col: o.x, row: o.y, stock, display, label: o.label });
  });
  return shelves;
}

function checkPlayable(data: LevelData, grid: Grid, spawn: Vec2, shelves: Shelf[], floorItems: FloorItemDef[], problems: string[], finishTiles: number[] = []): void {
  // Secret passages must connect two walkable tiles on opposite sides.
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      if (tileAt(grid, c, r) !== Tile.Secret) continue;
      const ew = !isSolid(grid, c - 1, r) && !isSolid(grid, c + 1, r);
      const ns = !isSolid(grid, c, r - 1) && !isSolid(grid, c, r + 1);
      if (!ew && !ns) problems.push(`secret passage at (${c}, ${r}) does not lead anywhere (needs open tiles on two opposite sides)`);
    }
  }

  // Decoys must be somewhere you can try them, and there must be enough of
  // them that a disguise alone doesn't give a shortcut away.
  let secrets = 0;
  let decoys = 0;
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      const t = tileAt(grid, c, r);
      if (t === Tile.Secret) secrets++;
      if (t !== Tile.Decoy) continue;
      decoys++;
      const open = (dc: number, dr: number) => !isSolid(grid, c + dc, r + dr);
      if (!open(1, 0) && !open(-1, 0) && !open(0, 1) && !open(0, -1)) problems.push(`decoy at (${c}, ${r}) can't be reached from any side`);
    }
  }
  if (decoys < secrets * DECOYS_PER_SECRET) {
    problems.push(`${secrets} secret passage(s) need at least ${secrets * DECOYS_PER_SECRET} decoys "d" so they aren't obvious; found ${decoys}`);
  }

  const reachable = floodFrom(grid, Math.floor(spawn.x), Math.floor(spawn.y));
  const canReach = (c: number, r: number) => c >= 0 && r >= 0 && c < grid.width && r < grid.height && reachable[r * grid.width + c] === 1;

  let exitReachable = false;
  for (let i = 0; i < grid.tiles.length; i++) if (grid.tiles[i] === Tile.Exit && reachable[i]) exitReachable = true;
  if (finishTiles.some((i) => reachable[i])) exitReachable = true;
  if (!exitReachable) problems.push(data.sale ? 'the finish line can\'t be reached from the player spawn' : 'no exit "E" is reachable from the player spawn');

  const available = new Map<string, number>();
  for (const s of shelves) {
    const touchable = canReach(s.col - 1, s.row) || canReach(s.col + 1, s.row) || canReach(s.col, s.row - 1) || canReach(s.col, s.row + 1);
    if (!touchable) {
      problems.push(`shelf at (${s.col}, ${s.row}) cannot be reached by the player`);
      continue;
    }
    for (const id of s.stock) available.set(id, (available.get(id) ?? 0) + 1);
  }
  for (const f of floorItems) {
    if (canReach(Math.floor(f.pos.x), Math.floor(f.pos.y))) available.set(f.itemId, (available.get(f.itemId) ?? 0) + 1);
  }

  const needed = new Map<string, number>();
  for (const id of data.shoppingList) {
    if (!isKnownItem(id)) problems.push(`shopping list has unknown item "${id}"`);
    if (needed.has(id)) problems.push(`shopping list has ${id} more than once (you can only carry one of each)`);
    needed.set(id, (needed.get(id) ?? 0) + 1);
  }
  for (const [id, n] of needed) {
    const have = available.get(id) ?? 0;
    if (isKnownItem(id) && have < n) problems.push(`shopping list needs ${n}× ${id} but only ${have} are stocked where the player can reach them`);
  }
}

/**
 * Floor items with no display selling them anywhere. Extras only go back on a display,
 * so a store level should have none (tests check the shipped ones; tiny test maps may).
 */
export function floorItemsWithoutDisplay(level: ParsedLevel): string[] {
  const sold = new Set(level.shelves.flatMap((s) => s.stock));
  return [...new Set(level.floorItems.map((f) => f.itemId).filter((id) => !sold.has(id)))];
}

/** Open tiles reachable on foot (or, for a cart, without secret passages). */
function floodFrom(grid: Grid, col: number, row: number, cart = false): Uint8Array {
  const seen = new Uint8Array(grid.width * grid.height);
  const stack: [number, number][] = [[col, row]];
  while (stack.length) {
    const [c, r] = stack.pop()!;
    if (c < 0 || r < 0 || c >= grid.width || r >= grid.height || isSolid(grid, c, r)) continue;
    if (cart && tileAt(grid, c, r) === Tile.Secret) continue;
    const i = r * grid.width + c;
    if (seen[i]) continue;
    seen[i] = 1;
    stack.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
  }
  return seen;
}

/** Minimum decoys per real secret passage. */
export const DECOYS_PER_SECRET = 1;

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');
