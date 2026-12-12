import type { ParsedLevel } from '../level/loader';
import type { PropKind } from '../level/props';
import { DIR_VECTORS, Dir, Tile, flowAt, inBounds, tileAt, zoneAt, type DirKind, type Grid } from '../sim/grid';

/**
 * Where purely decorative dressing goes: rounded wall corners, carpets under
 * room sets, framed posters on walls. Derived from the level data, so it's
 * the same every time; no three.js here, so it can be tested.
 */

export const DRESSING_TUNING = {
  /** How many tiles a carpet may spread past its room set, per side. */
  carpetSpread: 2,
  /** Fraction of free-standing display clusters that stand on a rug. */
  displayCarpetChance: 0.5,
  /** Fraction of eligible wall faces that get a poster. */
  posterChance: 0.22,
  /** No two posters closer than this (tiles, Manhattan). */
  posterSpacing: 4,
} as const;

/** Corner bits for a wall tile: which corners are rounded. */
export const CORNER = { NW: 1, NE: 2, SE: 4, SW: 8 } as const;

/** Tiles a wall corner can sit flush against without rounding: other walls, passages, shelving, off the map. */
const blocksRounding = (grid: Grid, c: number, r: number): boolean => {
  const t = tileAt(grid, c, r);
  return t !== Tile.Floor && t !== Tile.Exit;
};

/** Which corners of the wall at (c, r) are outside corners (both sides open), to be rounded. 0 for non-walls. */
export function wallCornerMask(grid: Grid, c: number, r: number): number {
  if (tileAt(grid, c, r) !== Tile.Wall || !inBounds(grid, c, r)) return 0;
  const openW = !blocksRounding(grid, c - 1, r);
  const openE = !blocksRounding(grid, c + 1, r);
  const openN = !blocksRounding(grid, c, r - 1);
  const openS = !blocksRounding(grid, c, r + 1);
  return (openN && openW ? CORNER.NW : 0) | (openN && openE ? CORNER.NE : 0) | (openS && openE ? CORNER.SE : 0) | (openS && openW ? CORNER.SW : 0);
}

const hash = (a: number, b: number, c: number): number => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};

export interface CarpetPlan {
  col: number;
  row: number;
  w: number;
  h: number;
  seed: number;
}

/** Kitchens and the play place get no carpet. */
const NO_CARPET: ReadonlySet<PropKind> = new Set(['counter', 'fridge', 'island', 'climbtower', 'climbnet', 'playtunnel', 'railing', 'bench', 'kiosk', 'kiosksign']);

/**
 * One carpet per room set (props that touch each other), spread a little
 * onto the open floor around it, but never over the arrowed path, walls,
 * passages, the exit, another department or another carpet.
 */
export function planCarpets(level: ParsedLevel): CarpetPlan[] {
  const { grid } = level;
  const props = level.props;
  // Group props whose footprints touch (edge or overlap).
  const parent = props.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const touches = (a: (typeof props)[number], b: (typeof props)[number]) =>
    a.col <= b.col + b.w && b.col <= a.col + a.w && a.row <= b.row + b.h && b.row <= a.row + a.h &&
    // Corner-only contact doesn't count.
    !((a.col + a.w === b.col || b.col + b.w === a.col) && (a.row + a.h === b.row || b.row + b.h === a.row));
  for (let i = 0; i < props.length; i++) for (let j = i + 1; j < props.length; j++) if (touches(props[i], props[j])) parent[find(i)] = find(j);
  const groups = new Map<number, typeof props>();
  props.forEach((p, i) => {
    const k = find(i);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  });

  const taken = new Uint8Array(grid.width * grid.height);
  const out: CarpetPlan[] = [];
  /** Spread a rectangle out over plain floor in its zone, then claim it if enough shows. */
  const lay = (c0: number, r0: number, c1: number, r1: number, spread: number): void => {
    const zone = zoneAt(grid, c0, r0);
    const ok = (c: number, r: number) => {
      if (!inBounds(grid, c, r) || taken[r * grid.width + c]) return false;
      if (zoneAt(grid, c, r) !== zone) return false;
      const t = tileAt(grid, c, r);
      if (t === Tile.Shelf) return true;
      return t === Tile.Floor && flowAt(grid, c, r) === Dir.None;
    };
    const stripOk = (ca: number, ra: number, cb: number, rb: number) => {
      for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) if (!ok(c, r)) return false;
      return true;
    };
    for (let step = 0; step < spread; step++) {
      if (stripOk(c0 - 1, r0, c0 - 1, r1)) c0--;
      if (stripOk(c1 + 1, r0, c1 + 1, r1)) c1++;
      if (stripOk(c0, r0 - 1, c1, r0 - 1)) r0--;
      if (stripOk(c0, r1 + 1, c1, r1 + 1)) r1++;
    }
    // Only worth drawing if some of it shows on open floor.
    let open = 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (!ok(c, r)) return;
        if (tileAt(grid, c, r) === Tile.Floor) open++;
      }
    }
    if (open < 2) return;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) taken[r * grid.width + c] = 1;
    out.push({ col: c0, row: r0, w: c1 - c0 + 1, h: r1 - r0 + 1, seed: c0 * 31 + r0 * 17 + 3 });
  };

  const underProps = new Uint8Array(grid.width * grid.height);
  for (const p of props) for (let r = p.row; r < p.row + p.h; r++) for (let c = p.col; c < p.col + p.w; c++) underProps[r * grid.width + c] = 1;
  for (const group of groups.values()) {
    if (group.some((p) => NO_CARPET.has(p.kind))) continue;
    lay(
      Math.min(...group.map((p) => p.col)),
      Math.min(...group.map((p) => p.row)),
      Math.max(...group.map((p) => p.col + p.w)) - 1,
      Math.max(...group.map((p) => p.row + p.h)) - 1,
      DRESSING_TUNING.carpetSpread,
    );
  }

  // Then some free-standing displays get a rug too (not in the warehouse).
  const seen = new Uint8Array(grid.width * grid.height);
  for (let i = 0; i < grid.width * grid.height; i++) {
    if (seen[i] || underProps[i] || grid.tiles[i] !== Tile.Shelf) continue;
    const cluster: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      cluster.push(k);
      const c = k % grid.width;
      for (const n of [k - 1, k + 1, k - grid.width, k + grid.width]) {
        if (n < 0 || n >= grid.tiles.length || Math.abs((n % grid.width) - c) > 1) continue;
        if (seen[n] || underProps[n] || grid.tiles[n] !== Tile.Shelf) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    const zone = level.data.zoneDefs[grid.zoneIds[grid.zones[i]]];
    if (zone?.shelving === 'rack') continue;
    if ((hash(i, cluster.length, 7) % 1000) / 1000 >= DRESSING_TUNING.displayCarpetChance) continue;
    const cols = cluster.map((k) => k % grid.width);
    const rows = cluster.map((k) => Math.floor(k / grid.width));
    lay(Math.min(...cols), Math.min(...rows), Math.max(...cols), Math.max(...rows), 1);
  }
  return out;
}

export interface WallPosterPlan {
  /** The wall tile. */
  col: number;
  row: number;
  /** Which side of the wall it hangs on (toward the open floor). */
  dir: DirKind;
  seed: number;
}


/**
 * Framed posters on plain stretches of wall: the wall must continue on both
 * sides (not an end or a doorway) and face open floor.
 */
export function planWallPosters(level: ParsedLevel): WallPosterPlan[] {
  const { grid } = level;
  const out: WallPosterPlan[] = [];
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      if (tileAt(grid, c, r) !== Tile.Wall) continue;
      // Leave the entrance doors (and the wall right beside them) bare.
      if (level.entrances?.some((e) => Math.abs(e.col - c) + Math.abs(e.row - r) <= 1)) continue;
      for (const dir of [Dir.N, Dir.E, Dir.S, Dir.W] as const) {
        const [dx, dy] = DIR_VECTORS[dir];
        if (tileAt(grid, c + dx, r + dy) !== Tile.Floor) continue;
        // Wall runs on across the face, with open floor in front of both neighbours too.
        const ax = dy !== 0 ? 1 : 0;
        const ay = dx !== 0 ? 1 : 0;
        const runs = [-1, 1].every((s) => tileAt(grid, c + ax * s, r + ay * s) === Tile.Wall && tileAt(grid, c + ax * s + dx, r + ay * s + dy) === Tile.Floor);
        if (!runs) continue;
        const h = hash(c, r, dir);
        if ((h % 1000) / 1000 >= DRESSING_TUNING.posterChance) continue;
        if (out.some((p) => Math.abs(p.col - c) + Math.abs(p.row - r) < DRESSING_TUNING.posterSpacing)) continue;
        out.push({ col: c, row: r, dir, seed: h });
      }
    }
  }
  return out;
}
