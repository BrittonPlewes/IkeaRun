import { parseLevel } from '../src/level/loader';
import type { LevelData } from '../src/level/schema';

/** Build a tiny level from tile rows; every tile is in zone "A". */
export function makeLevel(tiles: string[], overrides: Partial<LevelData> = {}): LevelData {
  return {
    id: 'test',
    name: 'Test',
    tiles,
    zones: tiles.map((r) => 'A'.repeat(r.length)),
    zoneDefs: { A: { name: 'Zone A', palette: 'neutral' } },
    objects: [],
    shoppingList: [],
    parTime: 60,
    ...overrides,
  };
}

export const parse = (tiles: string[], overrides?: Partial<LevelData>) => parseLevel(makeLevel(tiles, overrides));
