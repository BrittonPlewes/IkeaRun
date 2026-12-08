/**
 * Every product in the store. Names are invented and mean nothing.
 * Pure data: shape/color are hints for the renderer.
 */
export type ItemShape =
  | 'box' | 'cylinder' | 'cone' | 'sphere' | 'plant' | 'lamp' | 'cushion' | 'candle'
  | 'armchair' | 'sidetable' | 'floorplant' | 'rugroll' | 'pouf';

/** Small things go in bins; large things stand on the floor. */
export type ItemSize = 'small' | 'medium' | 'large';

export interface ItemDef {
  /** What it roughly is, shown next to the name on the shopping list. */
  kind: string;
  shape: ItemShape;
  color: number;
  size: ItemSize;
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
};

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
