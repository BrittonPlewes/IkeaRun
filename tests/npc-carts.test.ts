import { describe, expect, it } from 'vitest';
import store03 from '../src/level/levels/store-03.json';
import { parseLevel } from '../src/level/loader';
import type { LevelData } from '../src/level/schema';
import type { LevelObject } from '../src/level/schema';
import { grabbableCart } from '../src/sim/cart';
import type { InputFrame } from '../src/sim/input';
import { sparesIn } from '../src/sim/npc-carts';
import { zoneAt } from '../src/sim/grid';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

/**
 * A wide hall; the route runs east to the exit. Shoppers start at the west end,
 * by a cart bay.
 */
const HALL = [
  '##############################',
  '#............................#',
  '#P...........................#',
  '#............................E',
  '#............................E',
  '#............................#',
  '##############################',
];

function world(objects: LevelObject[], cartReserve = 1, tiles = HALL): World {
  const level = parseLevel(makeLevel(tiles, { objects }));
  const w = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, npcGroups: level.npcGroups, carts: level.carts, exitFlow: level.exitFlow, cartReserve });
  startRun(w);
  return w;
}

const still: InputFrame = { moveX: 0, moveY: 0 };
const run = (w: World, seconds: number, input: InputFrame = still) => {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) stepWorld(w, input);
};
const pushed = (w: World) => w.carts.filter((c) => c.pusher >= 0).length;
const shoppers = (x: number, y: number, extra: Partial<Extract<LevelObject, { type: 'npcGroup' }>> = {}): LevelObject => ({
  type: 'npcGroup', x, y, count: 2, kinds: ['adult', 'child'], speed: 1.2, cart: true, ...extra,
});
const cart = (x: number, y: number): LevelObject => ({ type: 'cart', x, y, facing: 'n' });

describe('shoppers with carts', () => {
  it('grab a spare from the bay and push it along the route', () => {
    const w = world([cart(4, 4), cart(6, 4), shoppers(5, 2)]);
    run(w, 3);
    expect(pushed(w)).toBe(1);
    const c = w.carts.find((k) => k.pusher >= 0)!;
    const x0 = c.pos.x;
    run(w, 4);
    expect(c.pos.x).toBeGreaterThan(x0 + 2); // heading for the exit
    expect(Math.abs(Math.cos(c.heading))).toBeGreaterThan(0.8); // pointing along the hall
    // The cart stays at the handle, in front of them.
    const n = w.npcs[c.pusher];
    expect(Math.hypot(c.pos.x - n.pos.x, c.pos.y - n.pos.y)).toBeCloseTo(0.9, 1);
  });

  it('always leave a spare for you', () => {
    const w = world([cart(4, 4), cart(6, 4), shoppers(5, 2), shoppers(3, 1)]);
    run(w, 6);
    expect(pushed(w)).toBe(1);
    expect(sparesIn(w, zoneAt(w.grid, 4, 4))).toBe(1);
  });

  it('take every spare when the level leaves none', () => {
    const w = world([cart(4, 4), cart(6, 4), shoppers(5, 2), shoppers(3, 1)], 0);
    run(w, 6);
    expect(pushed(w)).toBe(2);
  });

  it("leave carts alone that only a shopper without one wants, or that hold your shopping", () => {
    const w = world([cart(4, 4), cart(6, 4), shoppers(5, 2, { cart: false })], 0);
    run(w, 4);
    expect(pushed(w)).toBe(0);

    const v = world([cart(4, 4), shoppers(5, 2)], 0);
    v.carts[0].contents.push('GLUMPA');
    run(v, 4);
    expect(pushed(v)).toBe(0);
  });

  it("can't be robbed: you can't grab a cart a shopper is pushing", () => {
    const w = world([cart(4, 4), shoppers(5, 2)], 0);
    run(w, 3);
    const k = w.carts.findIndex((c) => c.pusher >= 0);
    expect(k).toBe(0);
    // Stand right behind it.
    const c = w.carts[k];
    w.player.pos.x = c.pos.x - Math.cos(c.heading) * 0.7;
    w.player.pos.y = c.pos.y - Math.sin(c.heading) * 0.7 + 0.5;
    expect(grabbableCart(w)).toBe(-1);
  });

  it('take their cart back to its bay when they leave through the checkout', () => {
    const w = world([cart(4, 4), shoppers(5, 2)], 0);
    run(w, 3);
    expect(pushed(w)).toBe(1);
    run(w, 40);
    const c = w.carts[0];
    // Gone through the exit (they'll be back later, re-entering by the spawn).
    expect(w.npcs.some((n) => n.active)).toBe(false);
    expect(c.pusher).toBe(-1);
    expect([c.pos.x, c.pos.y]).toEqual([c.home.x, c.home.y]);
  });

  it("don't run up a breakage bill for you", () => {
    const w = world([cart(4, 4), shoppers(5, 2), { type: 'floorItem', x: 15, y: 3, item: 'GLUMPA' }, { type: 'floorItem', x: 15, y: 4, item: 'GLUMPA' }], 0);
    run(w, 30);
    expect(w.broken).toEqual([]);
  });
});

describe('store 3', () => {
  it('has shoppers with carts, and never leaves a cart bay empty', () => {
    const level = parseLevel(store03 as LevelData);
    const w = createWorld({
      grid: level.grid, playerSpawn: level.playerSpawn, npcGroups: level.npcGroups, carts: level.carts,
      shelves: level.shelves, floorItems: level.floorItems, exitFlow: level.exitFlow, cartReserve: level.cartReserve, seed: 7,
    });
    startRun(w);
    const bays = [...new Set(w.carts.map((c) => zoneAt(w.grid, Math.floor(c.pos.x), Math.floor(c.pos.y))))];
    let most = 0;
    for (let s = 0; s < 180; s++) {
      run(w, 1);
      most = Math.max(most, pushed(w));
      for (const zone of bays) expect(sparesIn(w, zone), `spares in ${zone} at ${s}s`).toBeGreaterThanOrEqual(1);
      for (const c of w.carts) expect(Number.isFinite(c.pos.x) && Number.isFinite(c.pos.y)).toBe(true);
    }
    expect(most).toBeGreaterThanOrEqual(3);
  });
});
