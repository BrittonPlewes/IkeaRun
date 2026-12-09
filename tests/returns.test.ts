import { describe, expect, it } from 'vitest';
import { parseLevel } from '../src/level/loader';
import { PENALTY_TUNING } from '../src/sim/penalties';
import { SIM_DT, createWorld, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

/**
 *   #######
 *   #..=..#   display at (3,1)
 *   #P....E
 *   #######
 */
function store(stock: string[], list: string[] = []): World {
  const level = parseLevel(makeLevel(['#######', '#..=..#', '#P....E', '#######'], { objects: [{ type: 'shelf', x: 3, y: 1, stock, display: 'bin' }], shoppingList: list }));
  return createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, shelves: level.shelves, shoppingList: list });
}
const hold = (w: World, moveX: number, moveY: number, seconds: number) => {
  const events: World['events'] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, { moveX, moveY });
    events.push(...w.events);
  }
  return events;
};
/** Walk up beside the display, then touch it briefly (shorter than the extra grace). */
const tap = (w: World) => {
  hold(w, 0, -1, 0.4);
  const events: World['events'] = [];
  for (let i = 0; i < 300 && w.touchingShelves.size === 0; i++) {
    stepWorld(w, { moveX: 1, moveY: 0 });
    events.push(...w.events);
  }
  events.push(...hold(w, 1, 0, PENALTY_TUNING.extraGrace / 2));
  events.push(...hold(w, -1, 0, 0.3));
  return events;
};

describe('returning extras', () => {
  it('a display that keeps several of an item takes your extra back', () => {
    const w = store(['SKRÅLLA', 'SKRÅLLA', 'SKRÅLLA']);
    w.shelves[0].stock.pop(); // as if you'd taken one earlier
    w.basket.push('SKRÅLLA');
    const events = tap(w);
    expect(events).toContainEqual({ type: 'itemReturned', itemId: 'SKRÅLLA', shelf: 0, x: 3.5, y: 1.5 });
    expect(w.basket).toEqual([]);
    expect(w.shelves[0].stock).toHaveLength(3);
    // ...and nothing is picked up again on that same touch.
    expect(events.some((e) => e.type === 'itemPicked')).toBe(false);
  });

  it('does not take back items it never kept several of, or when it is full', () => {
    const single = store(['SKRÅLLA']);
    single.basket.push('SKRÅLLA');
    single.shelves[0].stock.pop();
    expect(tap(single).some((e) => e.type === 'itemReturned')).toBe(false);

    const full = store(['SKRÅLLA', 'SKRÅLLA']);
    full.basket.push('SKRÅLLA');
    expect(tap(full).some((e) => e.type === 'itemReturned')).toBe(false);
  });

  it('never takes back something you still need', () => {
    const w = store(['SKRÅLLA', 'SKRÅLLA', 'SKRÅLLA'], ['SKRÅLLA']);
    w.shelves[0].stock.pop();
    w.basket.push('SKRÅLLA'); // this one is on the list
    expect(tap(w).some((e) => e.type === 'itemReturned')).toBe(false);
    expect(w.basket).toEqual(['SKRÅLLA']);
  });

  it('returning clears the checkout penalty', () => {
    const w = store(['SKRÅLLA', 'SKRÅLLA']);
    // Linger to buy an extra, step away, then tap to return it.
    hold(w, 0, -1, 0.4);
    hold(w, 1, 0, 0.8);
    expect(w.basket).toEqual(['SKRÅLLA']);
    hold(w, -1, 0, 0.3);
    hold(w, 0, 1, 0.01);
    const events = tap(w);
    expect(events.some((e) => e.type === 'itemReturned')).toBe(true);
    const finish = hold(w, 0, 1, 0.4).concat(hold(w, 1, 0, 2)).find((e) => e.type === 'runFinished');
    expect(finish?.type === 'runFinished' && finish.penalty).toBe(0);
  });
});
