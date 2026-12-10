import { describe, expect, it } from 'vitest';
import store04 from '../src/level/levels/store-04.json';
import { priceOf } from '../src/level/catalog';
import { LevelError, parseLevel, type ParsedLevel } from '../src/level/loader';
import type { LevelData, LevelObject } from '../src/level/schema';
import type { InputFrame } from '../src/sim/input';
import { SALE_TUNING, priceIn, salePrice, timeLeft } from '../src/sim/sale';
import { SIM_DT, createWorld, moneySpent, startRun, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

/**
 * A little sale: the pen (S) on the left, the floor (R) with a shelf of lamps,
 * and past the finish line (F) on the right.
 *
 *   ############
 *   #P..........#
 *   #.....=.....#
 *   #...........#
 *   ############
 */
const TILES = ['############', '#P.........#', '#.....=....#', '#..........#', '############'];
const ZONES = TILES.map(() => 'SSSRRRRRRFFF');

function saleLevel(overrides: Partial<LevelData> = {}, objects: LevelObject[] = []): LevelData {
  return makeLevel(TILES, {
    zones: ZONES,
    zoneDefs: {
      S: { name: 'Pen', palette: 'neutral', start: true },
      R: { name: 'Sale', palette: 'sunny' },
      F: { name: 'Finish', palette: 'fresh', finish: true },
    },
    objects: [{ type: 'shelf', x: 6, y: 2, stock: ['BLÖRKA', 'BLÖRKA', 'BLÖRKA'], display: 'shelf' }, ...objects],
    budget: 500,
    parTime: undefined,
    sale: { timeLimit: 20, discounts: { BLÖRKA: 80 } },
    ...overrides,
  });
}

function world(level: ParsedLevel): World {
  const w = createWorld({
    grid: level.grid, playerSpawn: level.playerSpawn, shelves: level.shelves, npcGroups: level.npcGroups, carts: level.carts,
    exitFlow: level.exitFlow, budget: level.budget, cartReserve: level.cartReserve, sale: level.sale,
  });
  startRun(w);
  return w;
}

const still: InputFrame = { moveX: 0, moveY: 0 };
const run = (w: World, seconds: number, input: InputFrame = still) => {
  const events: World['events'] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, input);
    events.push(...w.events);
  }
  return events;
};
/** Stand just above the lamp shelf and lean on it. */
const leanOnShelf = (w: World, seconds: number) => {
  w.player.pos.x = w.player.prevPos.x = 6.5;
  w.player.pos.y = w.player.prevPos.y = 1.65;
  return run(w, seconds, { moveX: 0, moveY: 1 });
};

describe('sale day: the level', () => {
  it('discounts everything 50-90%, the same every time, unless the level says otherwise', () => {
    const a = parseLevel(saleLevel({ sale: { timeLimit: 20 } })).sale!;
    const b = parseLevel(saleLevel({ sale: { timeLimit: 20 } })).sale!;
    expect(a.discounts.BLÖRKA).toBe(b.discounts.BLÖRKA);
    expect([50, 60, 70, 80, 90]).toContain(a.discounts.BLÖRKA);
    expect(parseLevel(saleLevel()).sale!.discounts.BLÖRKA).toBe(80);
    expect(salePrice(249, 80)).toBe(50);
  });

  it('needs a pen to start in, a finish line, a budget and no list; carts out on the floor', () => {
    const bad = (o: Partial<LevelData>, objects: LevelObject[] = []) => () => parseLevel(saleLevel(o, objects));
    expect(bad({ shoppingList: ['BLÖRKA'] })).toThrow(/no shopping list/);
    expect(bad({ budget: undefined })).toThrow(/needs a "budget"/);
    expect(bad({ zoneDefs: { S: { name: 'Pen', palette: 'neutral', start: true }, R: { name: 'Sale', palette: 'sunny' }, F: { name: 'F', palette: 'fresh' } } })).toThrow(/finish/);
    expect(bad({}, [{ type: 'npcGroup', x: 5, y: 1, count: 2 }])).toThrow(/behind the starting line/);
    expect(bad({}, [{ type: 'cart', x: 2, y: 2 }])).toThrow(/past the starting line/);
    expect(() => parseLevel(saleLevel({}, [{ type: 'npcGroup', x: 2, y: 3, count: 2 }, { type: 'cart', x: 4, y: 3 }]))).not.toThrow(LevelError);
  });
});

describe('sale day: playing', () => {
  it('charges the sale price, and grabs at once (no list, nothing is an "extra")', () => {
    const w = world(parseLevel(saleLevel()));
    const events = leanOnShelf(w, 0.1);
    expect(events.some((e) => e.type === 'itemPicked' && e.itemId === 'BLÖRKA')).toBe(true);
    expect(priceIn(w, 'BLÖRKA')).toBe(50);
    expect(moneySpent(w)).toBe(50);
  });

  it("puts something back only if you hold it against the display (brushing past doesn't)", () => {
    const w = world(parseLevel(saleLevel()));
    leanOnShelf(w, 0.1);
    run(w, 0.2); // step back
    w.player.pos.y = w.player.prevPos.y = 1.2;
    run(w, 0.1);
    expect(leanOnShelf(w, SALE_TUNING.returnHold * 0.5).some((e) => e.type === 'itemReturned')).toBe(false);
    expect(w.basket).toEqual(['BLÖRKA']);
    expect(leanOnShelf(w, SALE_TUNING.returnHold).some((e) => e.type === 'itemReturned')).toBe(true);
    expect(w.basket).toEqual([]);
  });

  it('counts down; past the finish line when it runs out, you keep what you have and see what you saved', () => {
    const w = world(parseLevel(saleLevel()));
    expect(timeLeft(w)).toBe(20);
    leanOnShelf(w, 0.1);
    w.player.pos.x = w.player.prevPos.x = 10.5;
    w.player.pos.y = w.player.prevPos.y = 2.5;
    const events = run(w, 21);
    expect(w.phase).toBe('finished');
    expect(w.outcome).toBe('sale');
    const over = events.find((e) => e.type === 'saleOver');
    expect(over).toEqual({ type: 'saleOver', madeIt: true, items: ['BLÖRKA'], spent: 50, saved: priceOf('BLÖRKA') - 50, budget: 500 });
  });

  it("anywhere else when time's up, you leave with nothing", () => {
    const w = world(parseLevel(saleLevel()));
    leanOnShelf(w, 0.1);
    const events = run(w, 21);
    expect(w.outcome).toBe('missed');
    expect(events.find((e) => e.type === 'saleOver')).toMatchObject({ madeIt: false, items: [], saved: 0 });
  });

  it('shoppers rush the displays and clear them out, and shoving them never brings staff', () => {
    const level = parseLevel(saleLevel({ sale: { timeLimit: 60 } }, [{ type: 'npcGroup', x: 2, y: 2, count: 3, kinds: ['adult', 'adult', 'adult'] }]));
    const w = world(level);
    const events = run(w, 25);
    expect(events.filter((e) => e.type === 'shopperGrabbed').length).toBeGreaterThanOrEqual(1);
    expect(w.shelves[0].stock.length).toBeLessThan(3);
    // Barge through them: no strikes, no complaints.
    w.player.pos.x = w.player.prevPos.x = 1.5;
    for (let i = 0; i < 6; i++) {
      const n = w.npcs[i % 3];
      w.player.pos.x = w.player.prevPos.x = n.pos.x - 0.8;
      w.player.pos.y = w.player.prevPos.y = n.pos.y;
      events.push(...run(w, 0.3, { moveX: 1, moveY: 0 }));
    }
    expect(events.some((e) => e.type === 'strike' || e.type === 'complaint')).toBe(false);
    expect(w.staff).toEqual([]);
  });
});

describe('store 4: Black Friday', () => {
  const level = parseLevel(store04 as LevelData);

  it('is a sale with no spare carts kept back, and more shoppers than carts', () => {
    expect(level.sale?.timeLimit).toBe(180);
    expect(level.cartReserve).toBe(0);
    expect(level.npcGroups.every((g) => g.cart)).toBe(true);
    expect(level.npcGroups.length).toBeGreaterThan(level.carts.length);
    const offs = Object.values(level.sale!.discounts);
    expect(Math.min(...offs)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...offs)).toBeLessThanOrEqual(90);
  });

  it('everyone waits behind the line until go, then the carts all go and the shelves start emptying', () => {
    const w = createWorld({
      grid: level.grid, playerSpawn: level.playerSpawn, shelves: level.shelves, npcGroups: level.npcGroups, carts: level.carts,
      exitFlow: level.exitFlow, budget: level.budget, cartReserve: level.cartReserve, sale: level.sale, seed: 5,
    });
    const before = w.npcs.map((n) => ({ ...n.pos }));
    for (let i = 0; i < 60; i++) stepWorld(w, still); // the 3-2-1: nobody moves
    expect(w.npcs.map((n) => ({ ...n.pos }))).toEqual(before);
    startRun(w);
    const stock = () => w.shelves.reduce((n, s) => n + s.stock.length, 0);
    const full = stock();
    run(w, 30);
    expect(w.carts.every((c) => c.pusher >= 0)).toBe(true); // too slow, no cart
    expect(stock()).toBeLessThan(full * 0.9);
    run(w, 151);
    expect(w.phase).toBe('finished');
    expect(w.outcome).toBe('missed'); // you stood in the pen the whole time
  });
});
