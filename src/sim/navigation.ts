import { DIR_VECTORS, Dir, Tile, isSolid, type DirKind, type Grid } from './grid';
import type { Vec2 } from './vec';

/** Entering a secret tile costs this much: shoppers don't know about shortcuts. */
const SECRET_COST = 1000;

/** How much the aisle's arrow direction counts against the shortest-path direction. */
const AISLE_WEIGHT = 0.6;

/**
 * Walking distance to the nearest exit for every walkable tile (Dijkstra,
 * 8-way with diagonal cost √2 so routes are near-straight rather than
 * Manhattan staircases). Unreachable or solid tiles get Infinity.
 */
export function computeExitDistance(grid: Grid, alsoTo: readonly number[] = []): Float64Array {
  const exits: number[] = [...alsoTo];
  for (let i = 0; i < grid.tiles.length; i++) if (grid.tiles[i] === Tile.Exit) exits.push(i);
  return computeDistanceField(grid, exits, SECRET_COST);
}

/**
 * Walking distance from the nearest source tile for every walkable tile.
 * secretCost: extra cost to step into a secret passage (Infinity: never).
 * Writes into `out` if given (must be width × height long).
 */
export function computeDistanceField(
  grid: Grid,
  sources: readonly number[],
  secretCost: number,
  out: Float64Array = new Float64Array(grid.width * grid.height),
): Float64Array {
  const { width, height } = grid;
  const dist = out.fill(Infinity);
  const heap = new MinHeap();
  for (const i of sources) {
    dist[i] = 0;
    heap.push(i, 0);
  }
  while (heap.size) {
    const [i, d] = heap.pop();
    if (d > dist[i]) continue;
    const col = i % width;
    const row = (i - col) / width;
    for (const [dx, dy] of EIGHT) {
      const c = col + dx;
      const r = row + dy;
      if (c < 0 || r < 0 || c >= width || r >= height || isSolid(grid, c, r)) continue;
      const diagonal = dx !== 0 && dy !== 0;
      // No cutting corners: both orthogonal steps must be open.
      if (diagonal && (isSolid(grid, col + dx, row) || isSolid(grid, col, row + dy))) continue;
      const j = r * width + c;
      const nd = d + (grid.tiles[j] === Tile.Secret ? secretCost : diagonal ? Math.SQRT2 : 1);
      if (nd < dist[j]) {
        dist[j] = nd;
        heap.push(j, nd);
      }
    }
  }
  return dist;
}

export const EIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * Per-tile unit vector for shoppers, [x, y] pairs: "downhill" toward the exit
 * (central differences; walls count as uphill, nudging shoppers off walls),
 * blended with the aisle's arrow direction so they walk down aisles instead
 * of beelining for the inside of every corner. Expects grid.aisle filled in.
 */
export function computeExitFlow(grid: Grid, dist: Float64Array = computeExitDistance(grid)): Float32Array {
  const { width, height } = grid;
  const out = new Float32Array(width * height * 2);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      const here = dist[i];
      if (!Number.isFinite(here) || here === 0) continue;
      const d = (c: number, r: number) => {
        if (c < 0 || r < 0 || c >= width || r >= height || isSolid(grid, c, r)) return here + 1;
        const v = dist[r * width + c];
        return Number.isFinite(v) ? v : here + 1;
      };
      let gx = d(col - 1, row) - d(col + 1, row);
      let gy = d(col, row - 1) - d(col, row + 1);
      if (Math.hypot(gx, gy) < 0.5) {
        let best = here;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const v = d(col + dx, row + dy);
          if (v < best) {
            best = v;
            gx = dx;
            gy = dy;
          }
        }
      }
      let len = Math.hypot(gx, gy);
      if (len === 0) continue;
      gx /= len;
      gy /= len;
      // Follow the arrows too, unless that would walk straight into something.
      const aisle = grid.aisle[i] as DirKind;
      const [ax, ay] = DIR_VECTORS[aisle];
      if (aisle !== Dir.None && !isSolid(grid, col + ax, row + ay) && ax * gx + ay * gy > 0) {
        gx += ax * AISLE_WEIGHT;
        gy += ay * AISLE_WEIGHT;
        len = Math.hypot(gx, gy);
        gx /= len;
        gy /= len;
      }
      out[i * 2] = gx;
      out[i * 2 + 1] = gy;
    }
  }
  // Exit tiles keep pointing the way people were going.
  for (let i = 0; i < width * height; i++) {
    if (grid.tiles[i] !== Tile.Exit) continue;
    const col = i % width;
    const row = (i - col) / width;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const c = col - dx;
      const r = row - dy;
      if (c >= 0 && r >= 0 && c < width && r < height && !isSolid(grid, c, r)) {
        out[i * 2] = dx;
        out[i * 2 + 1] = dy;
      }
    }
  }
  return out;
}

/** Smooth flow direction at a continuous position (bilinear over tile centers). Writes into `out`; zero if none. */
export function sampleFlow(grid: Grid, flow: Float32Array, x: number, y: number, out: Vec2): Vec2 {
  const u = x - 0.5;
  const v = y - 0.5;
  const c0 = Math.floor(u);
  const r0 = Math.floor(v);
  const fu = u - c0;
  const fv = v - r0;
  let sx = 0;
  let sy = 0;
  for (let k = 0; k < 4; k++) {
    const c = c0 + (k & 1);
    const r = r0 + (k >> 1);
    if (c < 0 || r < 0 || c >= grid.width || r >= grid.height || isSolid(grid, c, r)) continue;
    const w = (k & 1 ? fu : 1 - fu) * (k >> 1 ? fv : 1 - fv);
    const i = r * grid.width + c;
    sx += flow[i * 2] * w;
    sy += flow[i * 2 + 1] * w;
  }
  const len = Math.hypot(sx, sy);
  out.x = len > 1e-6 ? sx / len : 0;
  out.y = len > 1e-6 ? sy / len : 0;
  return out;
}

class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size(): number {
    return this.ids.length;
  }
  push(id: number, key: number): void {
    this.ids.push(id);
    this.keys.push(key);
    let i = this.ids.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): [number, number] {
    const top: [number, number] = [this.ids[0], this.keys[0]];
    const lastId = this.ids.pop()!;
    const lastKey = this.keys.pop()!;
    if (this.ids.length) {
      this.ids[0] = lastId;
      this.keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.ids.length && this.keys[l] < this.keys[m]) m = l;
        if (r < this.ids.length && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.ids[a], this.ids[b]] = [this.ids[b], this.ids[a]];
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
  }
}
