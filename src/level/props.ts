/**
 * Room-set furniture: pure set dressing that makes a department read as a
 * living room, bedroom or kitchen. Not for sale.
 */
export type PropKind =
  | 'sofa' | 'coffeetable' | 'bookcase' | 'tvbench'
  | 'bed' | 'nightstand' | 'wardrobe' | 'dresser'
  | 'counter' | 'fridge' | 'island' | 'dining'
  | 'rug'
  // The play place.
  | 'climbtower' | 'climbnet' | 'playtunnel' | 'railing' | 'bench' | 'kiosk' | 'kiosksign'
  // Out in the parking lot.
  | 'hedge' | 'lamppost';

/** flat: lies on the floor and can be walked over. Otherwise it stands on shelving tiles "=" and is solid. */
export const PROP_RULES: Record<PropKind, { flat: boolean }> = {
  sofa: { flat: false },
  coffeetable: { flat: false },
  bookcase: { flat: false },
  tvbench: { flat: false },
  bed: { flat: false },
  nightstand: { flat: false },
  wardrobe: { flat: false },
  dresser: { flat: false },
  counter: { flat: false },
  fridge: { flat: false },
  island: { flat: false },
  dining: { flat: false },
  rug: { flat: true },
  climbtower: { flat: false },
  climbnet: { flat: false },
  playtunnel: { flat: false },
  railing: { flat: false },
  bench: { flat: false },
  kiosk: { flat: false },
  /** Signpost for the kiosk: big arrow pointing to the left as you read it. */
  kiosksign: { flat: false },
  hedge: { flat: false },
  lamppost: { flat: false },
};
export const PROP_KINDS = Object.keys(PROP_RULES) as PropKind[];

export type Facing = 'n' | 's' | 'e' | 'w';
export const FACINGS: readonly Facing[] = ['n', 's', 'e', 'w'];

/** What secret passages and decoys look like. Both always look identical. */
export type DisguiseLook = 'curtain' | 'wardrobe' | 'door';
export const DISGUISE_LOOKS: readonly DisguiseLook[] = ['curtain', 'wardrobe', 'door'];
