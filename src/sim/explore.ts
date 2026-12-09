import { Tile, isSolid, tileAt, type Grid } from './grid';

/**
 * What the player has discovered, for the fog-of-war map. It outlives a single
 * run, so the map fills in as you learn the store.
 */
export interface Exploration {
  /** 1 = tile has been in sight. */
  seen: Uint8Array;
  /** 1 = secret passage the player has actually walked through. */
  found: Uint8Array;
  /** Bumped whenever something new is revealed, so the map knows to redraw. */
  version: number;
}

export const EXPLORE_TUNING = {
  /** How far you can see, in tiles. */
  sightRadius: 4.5,
  /** Ray-march step for line of sight, in tiles. */
  rayStep: 0.2,
} as const;

export function createExploration(grid: Grid): Exploration {
  const n = grid.width * grid.height;
  return { seen: new Uint8Array(n), found: new Uint8Array(n), version: 0 };
}

/**
 * Reveal tiles within sight of (x, y). Walls, shelves and secret passages
 * (which look like closets and curtains) block the view, so you only map what
 * you could actually see. Secrets count as found once you stand in them.
 */
export function updateExploration(grid: Grid, exp: Exploration, x: number, y: number): void {
  const R = EXPLORE_TUNING.sightRadius;
  const pc = Math.floor(x);
  const pr = Math.floor(y);

  const here = pr * grid.width + pc;
  if (tileAt(grid, pc, pr) === Tile.Secret && !exp.found[here]) {
    exp.found[here] = 1;
    exp.version++;
  }

  for (let r = Math.floor(y - R); r <= Math.floor(y + R); r++) {
    for (let c = Math.floor(x - R); c <= Math.floor(x + R); c++) {
      if (c < 0 || r < 0 || c >= grid.width || r >= grid.height) continue;
      const i = r * grid.width + c;
      if (exp.seen[i]) continue;
      const tx = c + 0.5;
      const ty = r + 0.5;
      if ((tx - x) ** 2 + (ty - y) ** 2 > R * R) continue;
      if (lineOfSight(grid, x, y, c, r)) {
        exp.seen[i] = 1;
        exp.version++;
      }
    }
  }
}

/** Clear view between two points? Walls, shelves and (disguised) secret passages block it. */
export function canSee(grid: Grid, x0: number, y0: number, x1: number, y1: number): boolean {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.ceil(dist / EXPLORE_TUNING.rayStep);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    if (blocksSight(grid, Math.floor(x0 + (x1 - x0) * t), Math.floor(y0 + (y1 - y0) * t))) return false;
  }
  return true;
}

/** Clear view from (x, y) to tile (c, r)? The target itself may be solid (you can see a wall). */
function lineOfSight(grid: Grid, x: number, y: number, c: number, r: number): boolean {
  const tx = c + 0.5;
  const ty = r + 0.5;
  const dist = Math.hypot(tx - x, ty - y);
  const steps = Math.ceil(dist / EXPLORE_TUNING.rayStep);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const sc = Math.floor(x + (tx - x) * t);
    const sr = Math.floor(y + (ty - y) * t);
    if (sc === c && sr === r) return true;
    if (blocksSight(grid, sc, sr)) return false;
  }
  return true;
}

const blocksSight = (grid: Grid, c: number, r: number): boolean => isSolid(grid, c, r) || tileAt(grid, c, r) === Tile.Secret;
