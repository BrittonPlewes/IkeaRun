import { describe, expect, it } from 'vitest';
import { EXPLORE_TUNING, createExploration, updateExploration } from '../src/sim/explore';
import { parse } from './helpers';

/**
 *   ##########
 *   #P...s...#    s = secret passage (a curtain) in a dividing wall
 *   #....#...#
 *   #....#...E
 *   ##########
 */
const TILES = ['#dd#######', '#P...s...#', '#....#...#', '#....#...E', '##########'];
const seenAt = (exp: ReturnType<typeof createExploration>, width: number, c: number, r: number) => exp.seen[r * width + c] === 1;

describe('fog of war', () => {
  it('reveals what is in sight, not what is behind a wall', () => {
    const { grid } = parse(TILES);
    const exp = createExploration(grid);
    updateExploration(grid, exp, 3.5, 2.5);
    expect(seenAt(exp, grid.width, 1, 1)).toBe(true); // open floor nearby
    expect(seenAt(exp, grid.width, 5, 2)).toBe(true); // the wall itself
    expect(seenAt(exp, grid.width, 6, 2)).toBe(false); // behind the wall
    expect(seenAt(exp, grid.width, 6, 1)).toBe(false); // behind the curtain
  });

  it('only reveals within sight radius', () => {
    const { grid } = parse(['#'.repeat(14), '#P...........E', '#'.repeat(14)]);
    const exp = createExploration(grid);
    updateExploration(grid, exp, 1.5, 1.5);
    expect(seenAt(exp, grid.width, Math.floor(1.5 + EXPLORE_TUNING.sightRadius - 1), 1)).toBe(true);
    expect(seenAt(exp, grid.width, Math.ceil(1.5 + EXPLORE_TUNING.sightRadius + 1), 1)).toBe(false);
  });

  it('a secret counts as found only once you walk through it', () => {
    const { grid } = parse(TILES);
    const exp = createExploration(grid);
    const i = 1 * grid.width + 5;
    updateExploration(grid, exp, 4.5, 1.5); // standing right next to it
    expect(exp.seen[i]).toBe(1);
    expect(exp.found[i]).toBe(0);
    updateExploration(grid, exp, 5.5, 1.5); // inside the curtain
    expect(exp.found[i]).toBe(1);
    updateExploration(grid, exp, 6.5, 1.5); // and out the other side
    expect(seenAt(exp, grid.width, 8, 3)).toBe(true);
  });

  it('bumps the version only when something new is revealed', () => {
    const { grid } = parse(TILES);
    const exp = createExploration(grid);
    updateExploration(grid, exp, 2.5, 2.5);
    const v = exp.version;
    expect(v).toBeGreaterThan(0);
    updateExploration(grid, exp, 2.5, 2.5);
    expect(exp.version).toBe(v);
  });
});
