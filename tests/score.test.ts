import { describe, expect, it } from 'vitest';
import { starsFor } from '../src/sim/score';

describe('stars', () => {
  it('three at par or better, two within 25% over, one otherwise', () => {
    expect(starsFor(40, 50)).toBe(3);
    expect(starsFor(50, 50)).toBe(3);
    expect(starsFor(50.1, 50)).toBe(2);
    expect(starsFor(62.5, 50)).toBe(2);
    expect(starsFor(63, 50)).toBe(1);
  });
});
