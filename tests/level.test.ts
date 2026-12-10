import { describe, expect, it } from 'vitest';
import { LevelError, floorItemsWithoutDisplay, parseLevel } from '../src/level/loader';
import type { LevelData } from '../src/level/schema';
import { formatPrice, suggestedBudget, totalPrice } from '../src/level/catalog';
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

describe('budget', () => {
  const ROOM = ['#######', '#.....#', '#P....E', '#.....#', '#######'];
  const stocked = (shoppingList: string[], budget?: number) =>
    makeLevel(ROOM, { shoppingList, budget, objects: shoppingList.map((item, i) => ({ type: 'floorItem' as const, x: 3 + i, y: 2, item })) });
  it('defaults to twice the list total, rounded up', () => {
    const list = ['SKRÅLLA', 'BLÖRKA']; // 39 + 249 = 288 → 576 → 600
    expect(totalPrice(list)).toBe(288);
    expect(parseLevel(stocked(list)).budget).toBe(600);
    expect(suggestedBudget(['SOFFMULL'])).toBe(10000); // 4995 × 2 = 9990
  });

  it('rejects a set budget that cannot cover the list', () => {
    expect(() => parseLevel(stocked(['BLÖRKA'], 100))).toThrow(LevelError);
    expect(parseLevel(stocked(['BLÖRKA'], 300)).budget).toBe(300);
  });

  it('formats prices in dollars', () => {
    expect(formatPrice(39)).toBe('$39');
    expect(formatPrice(4995)).toBe('$4,995');
  });
});

describe('shipped stores', () => {
  const levels = Object.entries(import.meta.glob<LevelData>('../src/level/levels/*.json', { eager: true, import: 'default' }));
  it.each(levels)('%s: every floor item is also sold on a display, to return it to', (_, data) => {
    expect(floorItemsWithoutDisplay(parseLevel(data))).toEqual([]);
  });

  it.each(levels)('%s: double doors in (closed, by the spawn) and out (two exit tiles side by side)', (_, data) => {
    const level = parseLevel(data);
    expect(level.entrances).toHaveLength(2);
    const spawn = level.playerSpawn;
    expect(Math.min(...level.entrances.map((e) => Math.hypot(e.col + 0.5 - spawn.x, e.row + 0.5 - spawn.y)))).toBeLessThan(3);
    const exits = data.tiles.flatMap((row, r) => [...row].flatMap((ch, c) => (ch === 'E' ? [[c, r]] : [])));
    // Sale day ends at a finish line instead of the checkout doors.
    if (data.sale) return expect(exits).toHaveLength(0);
    expect(exits).toHaveLength(2);
    expect(Math.abs(exits[0][0] - exits[1][0]) + Math.abs(exits[0][1] - exits[1][1])).toBe(1);
  });

  it('rejects a list with the same item twice: you only carry one of each', () => {
    const tiles = ['#######', '#.....#', '#P....E', '#.....#', '#######'];
    const objects = [3, 4].map((x) => ({ type: 'floorItem' as const, x, y: 2, item: 'BLÖRKA' }));
    expect(() => parseLevel(makeLevel(tiles, { shoppingList: ['BLÖRKA', 'BLÖRKA'], objects }))).toThrow(/more than once/);
  });
});
