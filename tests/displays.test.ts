import { describe, expect, it } from 'vitest';
import { CATALOG, DISPLAY_RULES } from '../src/level/catalog';
import { LevelError } from '../src/level/loader';
import type { LevelObject } from '../src/level/schema';
import { parse } from './helpers';

/** Four shelving tiles along the top wall. */
const TILES = ['#######', '#====.#', '#P....E', '#######'];
const shelf = (x: number, stock: string[], display?: string): LevelObject => ({ type: 'shelf', x, y: 1, stock, display });

const problemsOf = (objects: LevelObject[]): string[] => {
  try {
    parse(TILES, { objects });
    return [];
  } catch (e) {
    if (e instanceof LevelError) return e.problems;
    throw e;
  }
};

describe('display styles', () => {
  it('picks a display from the item size when the level does not say', () => {
    const level = parse(TILES, { objects: [shelf(1, ['FLUMSA']), shelf(2, ['BLÖRKA']), shelf(3, ['SKRÅLLA', 'SKRÅLLA'])] });
    expect(level.shelves.map((s) => s.display)).toEqual(['floor', 'pedestal', 'bin']);
  });

  it('keeps an explicit display', () => {
    const level = parse(TILES, { objects: [shelf(1, ['SKRÅLLA'], 'shelf')] });
    expect(level.shelves[0].display).toBe('shelf');
  });

  it('rejects items that do not fit the display', () => {
    const text = problemsOf([shelf(1, ['FLUMSA'], 'bin'), shelf(2, ['SKRÅLLA'], 'floor')]).join('\n');
    expect(text).toMatch(/FLUMSA is large and doesn't fit a bin/);
    expect(text).toMatch(/SKRÅLLA is small and doesn't fit a floor/);
  });

  it('rejects overfilled displays and unknown display styles', () => {
    const text = problemsOf([shelf(1, Array(DISPLAY_RULES.pedestal.capacity + 1).fill('BLÖRKA'), 'pedestal'), shelf(2, ['BLÖRKA'], 'trolley')]).join('\n');
    expect(text).toMatch(/holds at most 4 items as a pedestal/);
    expect(text).toMatch(/unknown display "trolley"/);
  });

  it('every catalog item has at least one display it fits', () => {
    for (const [id, def] of Object.entries(CATALOG)) {
      expect(Object.values(DISPLAY_RULES).some((r) => r.fits.includes(def.size)), id).toBe(true);
    }
  });
});
