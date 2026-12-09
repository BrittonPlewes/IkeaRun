/**
 * Every product in the store. Names are invented and mean nothing.
 * Pure data: shape/color are hints for the renderer.
 */
export type ItemShape =
  | 'box' | 'cylinder' | 'cone' | 'sphere' | 'plant' | 'lamp' | 'cushion' | 'candle'
  | 'armchair' | 'sidetable' | 'floorplant' | 'rugroll' | 'pouf'
  | 'floorvase' | 'floorlamp' | 'platestack' | 'glasstower';

/** Small things go in bins; large things stand on the floor. */
export type ItemSize = 'small' | 'medium' | 'large';

export interface ItemDef {
  /** What it roughly is, shown next to the name on the shopping list. */
  kind: string;
  shape: ItemShape;
  color: number;
  size: ItemSize;
  /** Collision radius when it stands loose on the floor. Defaults by size. */
  footprint?: number;
}

export const CATALOG: Record<string, ItemDef> = {
  // Small: bins, shelves or pedestals.
  SKRÅLLA: { kind: 'mug', shape: 'cylinder', color: 0x118ab2, size: 'small' },
  SNÖRGEL: { kind: 'whisk', shape: 'cone', color: 0xc0c0c0, size: 'small' },
  FNÜGGEL: { kind: 'cushion', shape: 'cushion', color: 0xef476f, size: 'small' },
  PIPPLA: { kind: 'candle', shape: 'candle', color: 0xfdfcf8, size: 'small' },
  // Medium: shelves or pedestals.
  BLÖRKA: { kind: 'lamp', shape: 'lamp', color: 0xffd23f, size: 'medium' },
  GLUMPA: { kind: 'plant', shape: 'plant', color: 0x06d6a0, size: 'medium' },
  TRÖNDEL: { kind: 'storage box', shape: 'box', color: 0xf4a259, size: 'medium' },
  KNÄBBIG: { kind: 'vase', shape: 'cone', color: 0x9b5de5, size: 'medium' },
  DUNKLA: { kind: 'clock', shape: 'sphere', color: 0x2b2d42, size: 'medium' },
  // Large: out on the floor.
  PLÖMF: { kind: 'pouf', shape: 'pouf', color: 0xf15bb5, size: 'large' },
  VÄRPSO: { kind: 'rug', shape: 'rugroll', color: 0x8d99ae, size: 'large' },
  FLUMSA: { kind: 'armchair', shape: 'armchair', color: 0x3a86ff, size: 'large' },
  KRÅMPIG: { kind: 'side table', shape: 'sidetable', color: 0xe9c46a, size: 'large' },
  BLOMSTRUT: { kind: 'floor plant', shape: 'floorplant', color: 0x2a9d8f, size: 'large' },
  // Set dressing that's for sale too: stands loose on the floor by walls and corners.
  VOLMÅ: { kind: 'floor vase', shape: 'floorvase', color: 0x118ab2, size: 'medium', footprint: 0.2 },
  SKIMLA: { kind: 'floor lamp', shape: 'floorlamp', color: 0xffd166, size: 'large', footprint: 0.18 },
  PLINKA: { kind: 'stack of plates', shape: 'platestack', color: 0x8ecae6, size: 'medium', footprint: 0.24 },
  GLÖTTA: { kind: 'glassware', shape: 'glasstower', color: 0xa8dadc, size: 'medium', footprint: 0.3 },
};

const DEFAULT_FOOTPRINT: Record<ItemSize, number> = { small: 0.15, medium: 0.2, large: 0.35 };
/** How much floor an item takes up when it stands loose. */
export const footprintOf = (id: string): number => CATALOG[id]?.footprint ?? DEFAULT_FOOTPRINT[CATALOG[id]?.size ?? 'medium'];

export const isKnownItem = (id: string): boolean => Object.hasOwn(CATALOG, id);

/** How a stocked tile presents its goods. */
export type DisplayStyle = 'pedestal' | 'shelf' | 'bin' | 'floor';
export const DISPLAY_STYLES: readonly DisplayStyle[] = ['pedestal', 'shelf', 'bin', 'floor'];

export const DISPLAY_RULES: Record<DisplayStyle, { fits: readonly ItemSize[]; capacity: number }> = {
  pedestal: { fits: ['small', 'medium'], capacity: 4 },
  shelf: { fits: ['small', 'medium'], capacity: 9 },
  bin: { fits: ['small'], capacity: 12 },
  floor: { fits: ['large'], capacity: 2 },
};

/** The display a stock list gets when the level doesn't say. */
export function defaultDisplay(stock: readonly string[]): DisplayStyle {
  const sizes = stock.map((id) => CATALOG[id]?.size);
  if (sizes.includes('large')) return 'floor';
  if (sizes.includes('medium')) return 'pedestal';
  return 'bin';
}
