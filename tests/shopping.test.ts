import { describe, expect, it } from 'vitest';
import { extraItems, isStillNeeded, missingItems } from '../src/sim/shopping';

describe('shopping list maths', () => {
  const list = ['A', 'B', 'B'];
  it('tracks what is missing, with repeats', () => {
    expect(missingItems(list, [])).toEqual(['A', 'B', 'B']);
    expect(missingItems(list, ['B', 'X'])).toEqual(['A', 'B']);
    expect(missingItems(list, ['A', 'B', 'B', 'B'])).toEqual([]);
  });
  it('tracks extras, with repeats', () => {
    expect(extraItems(list, ['A', 'B', 'B', 'B', 'X'])).toEqual(['B', 'X']);
  });
  it('knows whether the next pick is still needed', () => {
    expect(isStillNeeded(list, ['B'], 'B')).toBe(true);
    expect(isStillNeeded(list, ['B', 'B'], 'B')).toBe(false);
  });
});
