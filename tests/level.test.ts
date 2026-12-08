import { describe, expect, it } from 'vitest';
import { LevelError, parseLevel } from '../src/level/loader';
import store01 from '../src/level/levels/store-01.json';
import { Dir, Tile, flowAt, tileAt, zoneAt } from '../src/sim/grid';
import { makeLevel, parse } from './helpers';

describe('parseLevel', () => {
  it('parses tiles, flow arrows, spawn and exit', () => {
    const { grid, playerSpawn } = parse(['#dd###', '#P>s.#', '#=v.E#', '######']);
    expect(grid.width).toBe(6);
    expect(grid.height).toBe(4);
    expect(playerSpawn).toEqual({ x: 1.5, y: 1.5 });
    expect(tileAt(grid, 2, 1)).toBe(Tile.Floor);
    expect(flowAt(grid, 2, 1)).toBe(Dir.E);
    expect(flowAt(grid, 2, 2)).toBe(Dir.S);
    expect(tileAt(grid, 3, 1)).toBe(Tile.Secret);
    expect(tileAt(grid, 1, 2)).toBe(Tile.Shelf);
    expect(tileAt(grid, 4, 2)).toBe(Tile.Exit);
    expect(tileAt(grid, -1, 0)).toBe(Tile.Wall);
  });

  it('reports every problem at once', () => {
    const bad = makeLevel(['###', '#?#', '##'], { zones: ['AAA', 'AZA', 'AA'] });
    try {
      parseLevel(bad);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(LevelError);
      const p = (e as LevelError).problems.join('\n');
      expect(p).toMatch(/row 2 has length 2/);
      expect(p).toMatch(/unknown tile "\?"/);
      expect(p).toMatch(/zone "Z"/);
      expect(p).toMatch(/player spawn/);
      expect(p).toMatch(/exit/);
    }
  });

  it('loads the shipped store level', () => {
    const { grid, data } = parseLevel(store01);
    expect(grid.width).toBe(40);
    expect(zoneAt(grid, 1, 1)).toBe('L');
    expect(zoneAt(grid, 1, 20)).toBe('K');
    expect(data.zoneDefs.K.name).toBe('Kök');
  });
});
