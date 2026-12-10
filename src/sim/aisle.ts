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

export const CAMERA_AISLE_TUNING = {
  /**
   * How far along the one-way path (tiles, each way) the camera looks to judge
   * the general direction. Longer than the little jogs inside a department,
   * shorter than a whole row, so long rows set the direction and short
   * corners only tilt it.
   */
  pathWindow: 12,
  /** Then a light blend over nearby tiles (walking distance), to soften the edges between rows. */
  blendRadius: 2,
} as const;

/**
 * Camera directions: for each walkable tile, which way "forward" is. Built
 * from the one-way arrow path rather than the arrow underfoot: each arrow
 * tile takes the path's overall heading over a window of tiles behind and
 * ahead. Other tiles borrow from the nearest arrow,
 * then everything is lightly blended. Returns [x, y] pairs per tile, not
 * normalized: a short vector means nearby directions disagree.
 */
export function computeSmoothAisle(
  grid: Grid,
  singleAisleZones: readonly { zone: string; dir?: DirKind }[] = [],
  window: number = CAMERA_AISLE_TUNING.pathWindow,
  radius: number = CAMERA_AISLE_TUNING.blendRadius,
): Float32Array {
  const { width, height, flow } = grid;
  const n = width * height;
  const pathDir = new Float32Array(n * 2);

  // 1. Trace the arrow path as chains of tiles, starting from tiles nothing points into.
  const next = (i: number): number => {
    const [dx, dy] = DIR_VECTORS[flow[i] as DirKind];
    const c = (i % width) + dx;
    const r = Math.floor(i / width) + dy;
    return c >= 0 && r >= 0 && c < width && r < height && flow[r * width + c] !== Dir.None ? r * width + c : -1;
  };
  const pointedAt = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (flow[i] !== Dir.None && next(i) >= 0) pointedAt[next(i)] = 1;
  const inChain = new Uint8Array(n);
  const chains: number[][] = [];
  const trace = (start: number) => {
    const chain: number[] = [];
    for (let i = start; i >= 0 && !inChain[i]; i = next(i)) {
      inChain[i] = 1;
      chain.push(i);
    }
    if (chain.length) chains.push(chain);
  };
  for (let i = 0; i < n; i++) if (flow[i] !== Dir.None && !pointedAt[i]) trace(i);
  for (let i = 0; i < n; i++) if (flow[i] !== Dir.None && !inChain[i]) trace(i); // loops

  // 2. Each arrow tile: weighted sum of the arrow directions around it along its chain.
  for (const chain of chains) {
    chain.forEach((i, k) => {
      let sx = 0;
      let sy = 0;
      for (let j = Math.max(0, k - window); j <= Math.min(chain.length - 1, k + window); j++) {
        // Evenly weighted: a short jog barely moves the average, however close it is.
        const [vx, vy] = DIR_VECTORS[flow[chain[j]] as DirKind];
        sx += vx;
        sy += vy;
      }
      const len = Math.hypot(sx, sy);
      const [rx, ry] = DIR_VECTORS[flow[i] as DirKind];
      // A path that doubles straight back on itself has no overall direction; keep the arrow's.
      pathDir[i * 2] = len > 1e-6 ? sx / len : rx;
      pathDir[i * 2 + 1] = len > 1e-6 ? sy / len : ry;
    });
  }

  // 3. Everywhere else: the nearest arrow tile's direction (walking distance, never through walls).
  const queue = new Int32Array(n);
  const reached = new Uint8Array(n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i++) {
    if (flow[i] !== Dir.None) {
      reached[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const col = i % width;
    const row = (i - col) / width;
    for (const [c, r] of [[col + 1, row], [col - 1, row], [col, row + 1], [col, row - 1]] as const) {
      if (c < 0 || r < 0 || c >= width || r >= height || isSolid(grid, c, r)) continue;
      const j = r * width + c;
      if (reached[j]) continue;
      reached[j] = 1;
      pathDir[j * 2] = pathDir[i * 2];
      pathDir[j * 2 + 1] = pathDir[i * 2 + 1];
      queue[tail++] = j;
    }
  }

  // Single-aisle zones: one direction for the whole zone, the path's overall heading through it.
  for (const { zone: key, dir } of singleAisleZones) {
    const zone = grid.zoneIds.indexOf(key);
    if (zone < 0) continue;
    let [sx, sy] = dir !== undefined ? DIR_VECTORS[dir] : [0, 0];
    for (let i = 0; i < n && dir === undefined; i++) {
      if (grid.zones[i] !== zone || flow[i] === Dir.None) continue;
      const [vx, vy] = DIR_VECTORS[flow[i] as DirKind];
      sx += vx;
      sy += vy;
    }
    const len = Math.hypot(sx, sy);
    if (len < 1e-6) continue;
    for (let i = 0; i < n; i++) {
      if (grid.zones[i] !== zone || !reached[i]) continue;
      pathDir[i * 2] = sx / len;
      pathDir[i * 2 + 1] = sy / len;
    }
  }

  // 4. Light blend over nearby tiles.
  const out = new Float32Array(n * 2);
  const dist = new Int16Array(n).fill(-1);
  const touched: number[] = [];
  for (let start = 0; start < n; start++) {
    if (!reached[start]) continue;
    head = 0;
    tail = 0;
    queue[tail++] = start;
    dist[start] = 0;
    touched.push(start);
    let sx = 0;
    let sy = 0;
    let sw = 0;
    while (head < tail) {
      const i = queue[head++];
      const d = dist[i];
      const w = 1 - d / (radius + 1);
      sx += pathDir[i * 2] * w;
      sy += pathDir[i * 2 + 1] * w;
      sw += w;
      if (d === radius) continue;
      const col = i % width;
      const row = (i - col) / width;
      for (const [c, r] of [[col + 1, row], [col - 1, row], [col, row + 1], [col, row - 1]] as const) {
        if (c < 0 || r < 0 || c >= width || r >= height || !reached[r * width + c]) continue;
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
