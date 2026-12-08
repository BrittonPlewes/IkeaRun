import { DIR_VECTORS, Dir, isSolid, type DirKind, type Grid } from './grid';

/**
 * For every walkable tile, the one-way arrow direction of the nearest arrow
 * tile by walking distance (BFS, so it never leaks through walls).
 * Used to orient the camera along the current aisle. Tiles that can't reach
 * any arrow get Dir.None.
 */
export function computeAisleField(grid: Grid): Uint8Array {
  const { width, height, flow } = grid;
  const n = width * height;
  const field = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < n; i++) {
    if (flow[i] !== Dir.None) {
      field[i] = flow[i];
      queue[tail++] = i;
    }
  }

  while (head < tail) {
    const i = queue[head++];
    const col = i % width;
    const row = (i - col) / width;
    const neighbors: [number, number][] = [[col + 1, row], [col - 1, row], [col, row + 1], [col, row - 1]];
    for (const [c, r] of neighbors) {
      if (c < 0 || r < 0 || c >= width || r >= height || isSolid(grid, c, r)) continue;
      const j = r * width + c;
      if (field[j] !== Dir.None) continue;
      field[j] = field[i];
      queue[tail++] = j;
    }
  }
  return field;
}

export const aisleAt = (grid: Grid, col: number, row: number): DirKind =>
  col >= 0 && row >= 0 && col < grid.width && row < grid.height ? (grid.aisle[row * grid.width + col] as DirKind) : Dir.None;

/**
 * Smoothed aisle directions: for each walkable tile, a weighted average of
 * aisle direction vectors within `radius` tiles of walking distance (closer
 * tiles weigh more). Returns [x, y] pairs per tile, not normalized: a short
 * vector means nearby aisles disagree (e.g. a U-turn).
 */
export function computeSmoothAisle(grid: Grid, radius = 4): Float32Array {
  const { width, height } = grid;
  const n = width * height;
  const out = new Float32Array(n * 2);
  const dist = new Int16Array(n).fill(-1);
  const queue = new Int32Array(n);
  const touched: number[] = [];

  for (let start = 0; start < n; start++) {
    if (grid.aisle[start] === Dir.None) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    dist[start] = 0;
    touched.push(start);
    let sx = 0;
    let sy = 0;
    let sw = 0;

    while (head < tail) {
      const i = queue[head++];
      const d = dist[i];
      const [vx, vy] = DIR_VECTORS[grid.aisle[i] as DirKind];
      const w = 1 - d / (radius + 1);
      sx += vx * w;
      sy += vy * w;
      sw += w;
      if (d === radius) continue;

      const col = i % width;
      const row = (i - col) / width;
      const neighbors: [number, number][] = [[col + 1, row], [col - 1, row], [col, row + 1], [col, row - 1]];
      for (const [c, r] of neighbors) {
        if (c < 0 || r < 0 || c >= width || r >= height || isSolid(grid, c, r)) continue;
        const j = r * width + c;
        if (dist[j] >= 0) continue;
        dist[j] = d + 1;
        touched.push(j);
        queue[tail++] = j;
      }
    }

    out[start * 2] = sx / sw;
    out[start * 2 + 1] = sy / sw;
    for (const t of touched) dist[t] = -1;
    touched.length = 0;
  }
  return out;
}

/** Below this length the smoothed field is ambiguous, so fall back to the raw aisle. */
const MIN_AGREEMENT = 0.3;

/**
 * Continuous camera direction at a sim position: bilinear blend of the
 * smoothed field over the four nearest tile centers. Returns an angle
 * (atan2(y, x)), or null if there is no aisle information here.
 */
export function sampleAisleAngle(grid: Grid, smooth: Float32Array, x: number, y: number): number | null {
  const u = x - 0.5;
  const v = y - 0.5;
  const c0 = Math.floor(u);
  const r0 = Math.floor(v);
  const fu = u - c0;
  const fv = v - r0;
  let sx = 0;
  let sy = 0;
  let sw = 0;

  for (const [dc, dr, w] of [[0, 0, (1 - fu) * (1 - fv)], [1, 0, fu * (1 - fv)], [0, 1, (1 - fu) * fv], [1, 1, fu * fv]] as const) {
    const c = c0 + dc;
    const r = r0 + dr;
    if (aisleAt(grid, c, r) === Dir.None || w <= 0) continue;
    const i = r * grid.width + c;
    sx += smooth[i * 2] * w;
    sy += smooth[i * 2 + 1] * w;
    sw += w;
  }

  if (sw > 0) {
    sx /= sw;
    sy /= sw;
    if (Math.hypot(sx, sy) >= MIN_AGREEMENT) return Math.atan2(sy, sx);
  }
  const raw = aisleAt(grid, Math.floor(x), Math.floor(y));
  if (raw === Dir.None) return null;
  const [rx, ry] = DIR_VECTORS[raw];
  return Math.atan2(ry, rx);
}
