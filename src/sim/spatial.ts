/** Uniform grid of 1-tile cells for neighbour queries. Rebuilt every step. */
export class SpatialHash {
  private readonly cells = new Map<number, number[]>();
  private readonly pool: number[][] = [];

  clear(): void {
    for (const list of this.cells.values()) {
      list.length = 0;
      this.pool.push(list);
    }
    this.cells.clear();
  }

  insert(id: number, x: number, y: number): void {
    const k = key(Math.floor(x), Math.floor(y));
    let list = this.cells.get(k);
    if (!list) {
      list = this.pool.pop() ?? [];
      this.cells.set(k, list);
    }
    list.push(id);
  }

  /** Ids in the 3x3 cells around (x, y). Appends to `out` and returns it. */
  query(x: number, y: number, out: number[]): number[] {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.cells.get(key(cx + dx, cy + dy));
        if (list) for (const id of list) out.push(id);
      }
    }
    return out;
  }
}

// Cells are small non-negative ints in practice; pack (x, y) into one number.
const key = (x: number, y: number): number => (x + 1024) * 4096 + (y + 1024);
