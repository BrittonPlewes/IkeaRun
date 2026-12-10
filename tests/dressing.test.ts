import { describe, expect, it } from 'vitest';
import { parseLevel } from '../src/level/loader';
import store01 from '../src/level/levels/store-01.json';
import store02 from '../src/level/levels/store-02.json';
import store03 from '../src/level/levels/store-03.json';
import type { LevelData } from '../src/level/schema';
import { CORNER, planCarpets, planWallPosters, wallCornerMask } from '../src/render/dressing';
import { DIR_VECTORS, Dir, Tile, flowAt, tileAt } from '../src/sim/grid';
import { parse } from './helpers';

const stores = [store01, store02, store03].map((d) => parseLevel(d as unknown as LevelData));

describe('rounded wall corners', () => {
  it('round all four corners of a lone pillar, none in the middle of a run', () => {
    const { grid } = parse(['#######', '#.....#', '#..#..#', '#.....#', '#P...E#', '#######']);
    expect(wallCornerMask(grid, 3, 2)).toBe(CORNER.NW | CORNER.NE | CORNER.SE | CORNER.SW);
    expect(wallCornerMask(grid, 3, 0)).toBe(0); // outer wall: open only on one side
    expect(wallCornerMask(grid, 1, 1)).toBe(0); // not a wall
  });

  it('round only the exposed end of a wall stub', () => {
    const { grid } = parse(['#######', '#..#..#', '#..#..#', '#.....#', '#P...E#', '#######']);
    // The stub hangs down from the outer wall; its bottom end is open below, left and right.
    expect(wallCornerMask(grid, 3, 2)).toBe(CORNER.SE | CORNER.SW);
    expect(wallCornerMask(grid, 3, 1)).toBe(0);
  });

  it('leave corners square next to a secret passage, so the disguise still fits the gap', () => {
    const { grid } = parse(['#####', '#.P.#', '#dsd#', '#.E.#', '#####']);
    for (let c = 0; c < 5; c++) expect(wallCornerMask(grid, c, 2)).toBe(0);
  });
});

describe('carpets', () => {
  it('cover only shelving and plain floor, never the path, walls or passages, and never overlap', () => {
    for (const level of stores) {
      const plans = planCarpets(level);
      expect(plans.length).toBeGreaterThan(0);
      const seen = new Set<number>();
      for (const p of plans) {
        for (let r = p.row; r < p.row + p.h; r++) {
          for (let c = p.col; c < p.col + p.w; c++) {
            const t = tileAt(level.grid, c, r);
            expect([Tile.Floor, Tile.Shelf]).toContain(t);
            expect(flowAt(level.grid, c, r)).toBe(Dir.None);
            const k = r * level.grid.width + c;
            expect(seen.has(k)).toBe(false);
            seen.add(k);
          }
        }
      }
    }
  });
});

describe('wall posters', () => {
  it('hang on a straight wall facing open floor, spaced apart', () => {
    for (const level of stores) {
      const plans = planWallPosters(level);
      expect(plans.length).toBeGreaterThan(3);
      for (const p of plans) {
        expect(tileAt(level.grid, p.col, p.row)).toBe(Tile.Wall);
        const [dx, dy] = DIR_VECTORS[p.dir];
        expect(tileAt(level.grid, p.col + dx, p.row + dy)).toBe(Tile.Floor);
      }
      for (const a of plans) for (const b of plans) if (a !== b) expect(Math.abs(a.col - b.col) + Math.abs(a.row - b.row)).toBeGreaterThanOrEqual(4);
    }
  });
});
