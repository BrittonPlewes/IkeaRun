/**
 * Static store layout. Coordinates are in tiles: tile (col, row) covers
 * [col, col+1) x [row, row+1). Sim +x is east, +y is south (down the screen).
 */

export const Tile = {
  Floor: 0,
  Wall: 1,
  Shelf: 2,
  /** Walkable passage disguised as set dressing (curtain, closet, door). */
  Secret: 3,
  Exit: 4,
  /** Looks exactly like a Secret, but it's solid: a closet that's just a closet. */
  Decoy: 5,
} as const;
export type TileKind = (typeof Tile)[keyof typeof Tile];

/** One-way floor arrows. NPCs follow these; the player may ignore them. */
export const Dir = { None: 0, E: 1, S: 2, W: 3, N: 4 } as const;
export type DirKind = (typeof Dir)[keyof typeof Dir];

export const DIR_VECTORS: Record<DirKind, readonly [number, number]> = {
  [Dir.None]: [0, 0],
  [Dir.E]: [1, 0],
  [Dir.S]: [0, 1],
  [Dir.W]: [-1, 0],
  [Dir.N]: [0, -1],
};

export interface Grid {
  readonly width: number;
  readonly height: number;
  readonly tiles: Uint8Array;
  readonly flow: Uint8Array;
  /** Index into zoneIds for each tile. */
  readonly zones: Uint8Array;
  readonly zoneIds: readonly string[];
  /** Direction of the nearest one-way arrow per tile; filled by computeAisleField. */
  readonly aisle: Uint8Array;
}

export function createGrid(width: number, height: number, zoneIds: readonly string[]): Grid {
  const n = width * height;
  return {
    width,
    height,
    tiles: new Uint8Array(n).fill(Tile.Wall),
    flow: new Uint8Array(n),
    zones: new Uint8Array(n),
    zoneIds,
    aisle: new Uint8Array(n),
  };
}

export const inBounds = (g: Grid, col: number, row: number): boolean =>
  col >= 0 && row >= 0 && col < g.width && row < g.height;

export const tileAt = (g: Grid, col: number, row: number): TileKind =>
  inBounds(g, col, row) ? (g.tiles[row * g.width + col] as TileKind) : Tile.Wall;

export const flowAt = (g: Grid, col: number, row: number): DirKind =>
  inBounds(g, col, row) ? (g.flow[row * g.width + col] as DirKind) : Dir.None;

export const zoneAt = (g: Grid, col: number, row: number): string | undefined =>
  inBounds(g, col, row) ? g.zoneIds[g.zones[row * g.width + col]] : undefined;

export const isSolidKind = (t: TileKind): boolean => t === Tile.Wall || t === Tile.Shelf || t === Tile.Decoy;

/** Out-of-bounds counts as solid so nothing escapes the map. */
export const isSolid = (g: Grid, col: number, row: number): boolean => isSolidKind(tileAt(g, col, row));

/** Shoppers don't know the secret passages: to them a curtain is a wall. */
export const blocksShopper = (g: Grid, col: number, row: number): boolean => isSolid(g, col, row) || tileAt(g, col, row) === Tile.Secret;
