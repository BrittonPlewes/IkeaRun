import { isSolid, type Grid } from './grid';
import type { Vec2 } from './vec';

const MAX_ITERATIONS = 4;

/**
 * Push a circle out of every solid tile it overlaps, and remove the
 * velocity component pointing into the contact. Mutates pos and vel.
 * Returns true if any contact happened. `solid` decides which tiles block (default: walls, shelving, decoys).
 */
export function resolveCircleVsGrid(grid: Grid, pos: Vec2, vel: Vec2, radius: number, solid: (grid: Grid, col: number, row: number) => boolean = isSolid): boolean {
  let hit = false;
  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    let pushed = false;
    const minCol = Math.floor(pos.x - radius);
    const maxCol = Math.floor(pos.x + radius);
    const minRow = Math.floor(pos.y - radius);
    const maxRow = Math.floor(pos.y + radius);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        if (!solid(grid, col, row)) continue;

        const cx = clamp(pos.x, col, col + 1);
        const cy = clamp(pos.y, row, row + 1);
        let nx = pos.x - cx;
        let ny = pos.y - cy;
        const d2 = nx * nx + ny * ny;
        if (d2 >= radius * radius) continue;

        let penetration: number;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2);
          nx /= d;
          ny /= d;
          penetration = radius - d;
        } else {
          // Center is inside the tile: exit through the nearest edge.
          const left = pos.x - col;
          const right = col + 1 - pos.x;
          const top = pos.y - row;
          const bottom = row + 1 - pos.y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) { nx = -1; ny = 0; } else if (m === right) { nx = 1; ny = 0; } else if (m === top) { nx = 0; ny = -1; } else { nx = 0; ny = 1; }
          penetration = m + radius;
        }

        pos.x += nx * penetration;
        pos.y += ny * penetration;
        const vn = vel.x * nx + vel.y * ny;
        if (vn < 0) {
          vel.x -= nx * vn;
          vel.y -= ny * vn;
        }
        pushed = true;
        hit = true;
      }
    }
    if (!pushed) break;
  }
  return hit;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
