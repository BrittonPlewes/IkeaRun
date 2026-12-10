/**
 * Every product in the store. Names are invented and mean nothing.
 * Pure data: shape/color are hints for the renderer.
 */
export type ItemShape =
  | 'box' | 'cylinder' | 'cone' | 'sphere' | 'plant' | 'lamp' | 'cushion' | 'candle'
  | 'mug' | 'whisk' | 'vase' | 'clock'
  | 'armchair' | 'sidetable' | 'floorplant' | 'rugroll' | 'pouf'
  | 'floorvase' | 'floorlamp' | 'platestack' | 'glasstower'
  | 'flatpack';

/** Small things go in bins; large things stand on the floor; bulky flat-packs need a cart. */
export type ItemSize = 'small' | 'medium' | 'large' | 'bulky';

export interface ItemDef {
  /** What it roughly is, shown next to the name on the shopping list. */
  kind: string;
  shape: ItemShape;
  color: number;
  /** Second colour for details (handle, lid, pot, stripes). */
  accent?: number;
  size: ItemSize;
  /** Collision radius when it stands loose on the floor. Defaults by size. */
  footprint?: number;
  /** Flat-pack box size (width, height, depth), in tiles. */
  box?: readonly [number, number, number];
}

export const CATALOG: Record<string, ItemDef> = {
  // Small: bins, shelves or pedestals.
  SKRÅLLA: { kind: 'mug', shape: 'mug', color: 0x2ec4b6, accent: 0xfffaf2, size: 'small' },
  SNÖRGEL: { kind: 'whisk', shape: 'whisk', color: 0xc9d1d9, accent: 0xff6b6b, size: 'small' },
  FNÜGGEL: { kind: 'cushion', shape: 'cushion', color: 0xef476f, accent: 0xffd166, size: 'small' },
  PIPPLA: { kind: 'candle', shape: 'candle', color: 0xfdfcf8, accent: 0x3a86ff, size: 'small' },
  // Medium: shelves or pedestals.
  BLÖRKA: { kind: 'lamp', shape: 'lamp', color: 0xffd23f, accent: 0x2b2d42, size: 'medium' },
  GLUMPA: { kind: 'plant', shape: 'plant', color: 0x06d6a0, accent: 0xe07a5f, size: 'medium' },
  TRÖNDEL: { kind: 'storage box', shape: 'box', color: 0xf4a259, accent: 0x3d5a80, size: 'medium' },
  KNÄBBIG: { kind: 'vase', shape: 'vase', color: 0x9b5de5, accent: 0xffd166, size: 'medium' },
  DUNKLA: { kind: 'clock', shape: 'clock', color: 0xe63946, accent: 0xfffaf2, size: 'medium' },
  // Large: out on the floor.
  PLÖMF: { kind: 'pouf', shape: 'pouf', color: 0xf15bb5, accent: 0xfffaf2, size: 'large' },
  VÄRPSO: { kind: 'rug', shape: 'rugroll', color: 0x5e60ce, accent: 0xffd166, size: 'large' },
  FLUMSA: { kind: 'armchair', shape: 'armchair', color: 0x3a86ff, accent: 0xffd166, size: 'large' },
  KRÅMPIG: { kind: 'side table', shape: 'sidetable', color: 0xe9c46a, accent: 0x2b2d42, size: 'large' },
  BLOMSTRUT: { kind: 'floor plant', shape: 'floorplant', color: 0x2a9d8f, accent: 0xfffaf2, size: 'large' },
  // Set dressing that's for sale too: stands loose on the floor by walls and corners.
  VOLMÅ: { kind: 'floor vase', shape: 'floorvase', color: 0x118ab2, size: 'medium', footprint: 0.2 },
  SKIMLA: { kind: 'floor lamp', shape: 'floorlamp', color: 0xffd166, size: 'large', footprint: 0.18 },
  PLINKA: { kind: 'stack of plates', shape: 'platestack', color: 0x8ecae6, size: 'medium', footprint: 0.24 },
  GLÖTTA: { kind: 'glassware', shape: 'glasstower', color: 0xa8dadc, size: 'medium', footprint: 0.3 },
  // Bulky: flat-pack boxes on warehouse racks and showroom pallets. Too big to carry: they need a cart.
  HYLLSKRUV: { kind: 'flat-pack bookcase', shape: 'flatpack', color: 0x3a86ff, size: 'bulky', box: [0.95, 0.16, 0.36] },
  BÄDDLOPP: { kind: 'flat-pack bed', shape: 'flatpack', color: 0x9b5de5, size: 'bulky', box: [0.95, 0.22, 0.55] },
  SOFFMULL: { kind: 'flat-pack sofa', shape: 'flatpack', color: 0xef476f, size: 'bulky', box: [0.9, 0.3, 0.5] },
  SKÅPDUNK: { kind: 'flat-pack wardrobe', shape: 'flatpack', color: 0x06d6a0, size: 'bulky', box: [0.95, 0.2, 0.45] },
  BORDKLINT: { kind: 'flat-pack table', shape: 'flatpack', color: 0xffd166, size: 'bulky', box: [0.85, 0.12, 0.6] },
  STOLPIG: { kind: 'flat-pack chairs', shape: 'flatpack', color: 0xf15bb5, size: 'bulky', box: [0.6, 0.26, 0.5] },
};

const DEFAULT_FOOTPRINT: Record<ItemSize, number> = { small: 0.15, medium: 0.2, large: 0.35, bulky: 0.45 };
/** How much floor an item takes up when it stands loose. */
export const footprintOf = (id: string): number => CATALOG[id]?.footprint ?? DEFAULT_FOOTPRINT[CATALOG[id]?.size ?? 'medium'];

export const isKnownItem = (id: string): boolean => Object.hasOwn(CATALOG, id);

/** Too big to carry: only goes in a cart. */
export const isBulky = (id: string): boolean => CATALOG[id]?.size === 'bulky';

/** How a stocked tile presents its goods. rack: warehouse racking; pallet: flat-packs out in a showroom. */
export type DisplayStyle = 'pedestal' | 'shelf' | 'bin' | 'floor' | 'rack' | 'pallet';
export const DISPLAY_STYLES: readonly DisplayStyle[] = ['pedestal', 'shelf', 'bin', 'floor', 'rack', 'pallet'];

export const DISPLAY_RULES: Record<DisplayStyle, { fits: readonly ItemSize[]; capacity: number }> = {
  pedestal: { fits: ['small', 'medium'], capacity: 4 },
  shelf: { fits: ['small', 'medium'], capacity: 9 },
  bin: { fits: ['small'], capacity: 12 },
  floor: { fits: ['large'], capacity: 2 },
  rack: { fits: ['bulky'], capacity: 3 },
  pallet: { fits: ['bulky'], capacity: 3 },
};

/** The display a stock list gets when the level doesn't say. */
export function defaultDisplay(stock: readonly string[]): DisplayStyle {
  const sizes = stock.map((id) => CATALOG[id]?.size);
  if (sizes.includes('bulky')) return 'rack';
  if (sizes.includes('large')) return 'floor';
  if (sizes.includes('medium')) return 'pedestal';
  return 'bin';
}
