import { describe, expect, it } from 'vitest';
import { LevelError, parseLevel } from '../src/level/loader';
import store01 from '../src/level/levels/store-01.json';
import type { LevelObject } from '../src/level/schema';
import type { InputFrame } from '../src/sim/input';
import { SIM_DT, createWorld, elapsedSeconds, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

const run = (w: World, input: InputFrame, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) stepWorld(w, input);
};
const allEvents = (w: World, input: InputFrame, seconds: number) => {
  const out: World['events'] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, input);
    out.push(...w.events);
  }
  return out;
};

const shelf = (x: number, y: number, ...stock: string[]): LevelObject => ({ type: 'shelf', x, y, stock });

/**
 *   #######
 *   #..=..#   shelf at (3,1) stocks BLÖRKA x2
 *   #P....E   exit on the right
 *   #######
 */
function smallStore(list = ['BLÖRKA']) {
  const level = parseLevel(
    makeLevel(['#######', '#..=..#', '#P....E', '#######'], { objects: [shelf(3, 1, 'BLÖRKA', 'BLÖRKA')], shoppingList: list }),
  );
  return createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, shelves: level.shelves, shoppingList: list });
}

describe('run clock', () => {
  it('does not start until the player moves', () => {
    const w = smallStore();
    run(w, { moveX: 0, moveY: 0 }, 2);
    expect(w.phase).toBe('ready');
    expect(elapsedSeconds(w)).toBe(0);
    run(w, { moveX: 0, moveY: -1 }, 0.5);
    expect(w.phase).toBe('running');
    expect(elapsedSeconds(w)).toBeCloseTo(0.5, 5);
  });
});

describe('pickup on contact', () => {
  it('takes one item when you touch a stocked shelf, not one per frame', () => {
    const w = smallStore();
    run(w, { moveX: 0, moveY: -1 }, 0.4); // up into row 1, beside the shelf
    const events = allEvents(w, { moveX: 1, moveY: 0 }, 1); // press into the shelf and hold
    expect(events.filter((e) => e.type === 'itemPicked')).toHaveLength(1);
    expect(w.basket).toEqual(['BLÖRKA']);
    expect(w.shelves[0].stock).toHaveLength(1);
  });

  it('takes another if you let go and touch again, and flags it as extra', () => {
    const w = smallStore();
    run(w, { moveX: 0, moveY: -1 }, 0.4);
    run(w, { moveX: 1, moveY: 0 }, 0.6);
    run(w, { moveX: -1, moveY: 0 }, 0.4); // step away
    const events = allEvents(w, { moveX: 1, moveY: 0 }, 0.6); // touch again
    expect(events).toContainEqual(expect.objectContaining({ type: 'itemPicked', itemId: 'BLÖRKA', from: 'shelf', index: 0, onList: false }));
    expect(w.basket).toEqual(['BLÖRKA', 'BLÖRKA']);
  });
});

describe('checkout', () => {
  it('refuses to finish while the list is incomplete', () => {
    const w = smallStore();
    const events = allEvents(w, { moveX: 1, moveY: 0 }, 2); // straight along the bottom row to the exit
    expect(events).toContainEqual({ type: 'checkoutBlocked', missing: ['BLÖRKA'], leftInCart: false });
    expect(w.phase).toBe('running');
  });

  it('finishes with the list complete and freezes the clock', () => {
    const w = smallStore();
    run(w, { moveX: 0, moveY: -1 }, 0.4);
    run(w, { moveX: 1, moveY: 0 }, 0.5); // grab the item
    run(w, { moveX: 0, moveY: 1 }, 0.4); // back down to the bottom row
    const events = allEvents(w, { moveX: 1, moveY: 0 }, 3);
    const finished = events.find((e) => e.type === 'runFinished');
    expect(finished).toBeDefined();
    expect(w.phase).toBe('finished');
    const t = elapsedSeconds(w);
    run(w, { moveX: -1, moveY: 0 }, 1);
    expect(elapsedSeconds(w)).toBe(t);
  });
});

describe('level playability checks', () => {
  const problemsOf = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return (e as LevelError).problems.join('\n');
    }
    return '';
  };

  it('rejects a secret passage that leads into a shelf', () => {
    const p = problemsOf(() => parseLevel(makeLevel(['#####', '#P.E#', '##s##', '##=##', '#####'])));
    expect(p).toMatch(/secret passage at \(2, 2\) does not lead anywhere/);
  });

  it('rejects an unreachable exit', () => {
    const p = problemsOf(() => parseLevel(makeLevel(['######', '#P.#E#', '######'])));
    expect(p).toMatch(/no exit/);
  });

  it('rejects bad shelf objects and unwinnable lists', () => {
    const p = problemsOf(() =>
      parseLevel(
        makeLevel(['######', '#P.=E#', '######'], {
          objects: [shelf(2, 1, 'BLÖRKA'), shelf(3, 1, 'NOPE')],
          shoppingList: ['BLÖRKA', 'FNÜGGEL'],
        }),
      ),
    );
    expect(p).toMatch(/shelf object 0 at \(2, 1\) is not on a shelving tile/);
    expect(p).toMatch(/unknown item "NOPE"/);
    expect(p).toMatch(/needs 1× FNÜGGEL but only 0/);
  });

  it('the shipped store is winnable and its shortcuts lead somewhere', () => {
    expect(() => parseLevel(store01)).not.toThrow();
  });
});
