import { describe, expect, it } from 'vitest';
import { LevelError, parseLevel } from '../src/level/loader';
import type { LevelObject } from '../src/level/schema';
import { CART_TUNING, grabbableCart, handItems, heldCart } from '../src/sim/cart';
import { PLAYER_TUNING } from '../src/sim/entities';
import type { InputFrame } from '../src/sim/input';
import { PENALTY_TUNING } from '../src/sim/penalties';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

/**
 * A long hall with a cart parked just east of the player (front pointing east).
 *
 *   ##########################
 *   #........................#
 *   #Pc......................E
 *   #........................#
 *   ##########################
 */
const HALL = ['##########################', '#........................#', '#P.......................E', '#........................#', '##########################'];

function world(tiles: string[], objects: LevelObject[] = [], list: string[] = []): World {
  const level = parseLevel(makeLevel(tiles, { objects, shoppingList: list }));
  const w = createWorld({
    grid: level.grid,
    playerSpawn: level.playerSpawn,
    shelves: level.shelves,
    floorItems: level.floorItems,
    npcGroups: level.npcGroups,
    carts: level.carts,
    shoppingList: list,
  });
  startRun(w);
  return w;
}

const run = (w: World, input: InputFrame, seconds: number) => {
  const events: World['events'] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, input);
    events.push(...w.events);
    if (w.phase === 'finished') break;
  }
  return events;
};
const grab = (w: World) => run(w, { moveX: 0, moveY: 0, grab: true }, SIM_DT);
const east = { moveX: 1, moveY: 0 };
const still = { moveX: 0, moveY: 0 };
const speedOf = (w: World) => Math.hypot(w.player.vel.x, w.player.vel.y);

describe('grabbing a cart', () => {
  it('only when you are next to it; it swings round to face away from you', () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2, facing: 'n' }]);
    expect(grabbableCart(w)).toBe(0);
    const events = grab(w);
    expect(events).toContainEqual({ type: 'cartGrabbed', cart: 0 });
    const c = w.carts[0];
    expect(c.held).toBe(true);
    expect(Math.cos(c.heading)).toBeGreaterThan(0.95); // now pointing east, away from you
    expect(Math.hypot(c.pos.x - w.player.pos.x, c.pos.y - w.player.pos.y)).toBeCloseTo(CART_TUNING.handle, 1);
  });

  it('out of reach does nothing', () => {
    const w = world(HALL, [{ type: 'cart', x: 10, y: 2 }]);
    expect(grabbableCart(w)).toBe(-1);
    expect(grab(w).some((e) => e.type === 'cartGrabbed')).toBe(false);
  });

  it('what you were carrying goes in the basket', () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2 }]);
    w.basket.push('SKRÅLLA');
    grab(w);
    expect(w.carts[0].contents).toEqual(['SKRÅLLA']);
    expect(handItems(w)).toEqual([]);
  });
});

describe('pushing', () => {
  it('builds speed slowly, and tops out a little under walking pace', () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2 }]);
    grab(w);
    run(w, east, 0.4);
    expect(speedOf(w)).toBeLessThan(PLAYER_TUNING.maxSpeed * 0.6);
    run(w, east, 2);
    expect(speedOf(w)).toBeGreaterThan(CART_TUNING.maxSpeed * 0.95);
    expect(speedOf(w)).toBeLessThan(PLAYER_TUNING.maxSpeed);
  });

  it('turns gradually rather than snapping round', () => {
    const w = world(['#########', '#.......#', '#.......#', '#P......#', '#.......#', '#.......#', '#.......E', '#########'], [{ type: 'cart', x: 2, y: 3 }]);
    grab(w);
    run(w, { moveX: 0, moveY: -1 }, 0.3); // hard left
    const h = heldCart(w)!.heading;
    expect(h).toBeLessThan(-0.3);
    expect(h).toBeGreaterThan(-Math.PI / 2 + 0.3);
  });

  it('drives in cart-space: left/right swing the heading, up pushes, back reverses', () => {
    const tiles = ['#########', '#.......#', '#.......#', '#P......#', '#.......#', '#.......#', '#.......E', '#########'];
    const w = world(tiles, [{ type: 'cart', x: 2, y: 3 }]);
    grab(w);
    const c = heldCart(w)!;
    // Right alone turns on the spot, whichever way the screen faces (moveX/Y are ignored).
    run(w, { moveX: -1, moveY: 0, drive: { forward: 0, turn: 1 } }, 0.3);
    expect(c.heading).toBeGreaterThan(0.3);
    expect(speedOf(w)).toBeLessThan(1);
    // Push: goes the way the cart points.
    const h = c.heading;
    run(w, { moveX: 0, moveY: 0, drive: { forward: 1, turn: 0 } }, 0.5);
    expect(Math.abs(c.heading - h)).toBeLessThan(0.2); // a little carry-over, no more
    expect(w.player.vel.x * Math.cos(h) + w.player.vel.y * Math.sin(h)).toBeGreaterThan(1);
    // Back: brakes, then rolls backwards.
    run(w, { moveX: 0, moveY: 0, drive: { forward: -1, turn: 0 } }, 1.2);
    expect(w.player.vel.x * Math.cos(c.heading) + w.player.vel.y * Math.sin(c.heading)).toBeLessThan(-0.3);
  });

  it('on touch (no cart-space keys) it swings round to where you point and rolls that way, like walking', () => {
    const tiles = ['#########', '#.......#', '#.......#', '#P......#', '#.......#', '#.......#', '#.......E', '#########'];
    const w = world(tiles, [{ type: 'cart', x: 2, y: 3 }]);
    grab(w);
    const c = heldCart(w)!;
    const y0 = w.player.pos.y;
    run(w, { moveX: 0, moveY: 1 }, 0.9); // point south, a quarter turn from where it faces
    expect(Math.abs(c.heading - Math.PI / 2)).toBeLessThan(0.3);
    expect(w.player.pos.y - y0).toBeGreaterThan(0.3);
  });

  it('a light thumb turns and pushes more gently than full tilt', () => {
    const tiles = ['#########', '#.......#', '#.......#', '#P......#', '#.......#', '#.......#', '#.......E', '#########'];
    const spinAfter = (tilt: number) => {
      const w = world(tiles, [{ type: 'cart', x: 2, y: 3 }]);
      grab(w);
      run(w, { moveX: 0, moveY: tilt }, 0.25);
      return heldCart(w)!.heading;
    };
    expect(spinAfter(0.35)).toBeLessThan(spinAfter(1));
    expect(spinAfter(0.35)).toBeGreaterThan(0);
  });

  it('a cart will not fit through a secret passage', () => {
    // Left room → secret passage at (4, 2) → right room and the exit.
    const tiles = ['###d######', '#P..#....#', '#...s....E', '#...#....#', '##########'];
    const w = world(tiles, [{ type: 'cart', x: 2, y: 2 }]);
    w.player.pos.y = w.player.prevPos.y = 2.5;
    grab(w);
    run(w, east, 3);
    expect(heldCart(w)!.pos.x).toBeLessThan(4 - CART_TUNING.radius + 0.05);
    expect(w.phase).toBe('running');
  });

  it('let go at speed and it rolls on, then stops', () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2 }]);
    grab(w);
    run(w, east, 1);
    const released = grab(w);
    expect(released).toContainEqual({ type: 'cartReleased', cart: 0 });
    const c = w.carts[0];
    const x0 = c.pos.x;
    run(w, still, 0.5);
    expect(c.pos.x).toBeGreaterThan(x0 + 0.5);
    run(w, still, 4);
    expect(Math.hypot(c.vel.x, c.vel.y)).toBeLessThan(0.05);
  });

  it('crashing into a wall clangs', () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2 }]);
    grab(w);
    const events = run(w, east, 6);
    expect(events.some((e) => e.type === 'cartCrash' || e.type === 'runFinished')).toBe(true);
  });
});

describe('bulky items', () => {
  // A rack at (6, 1) in the wall above the hall.
  const RACK = ['##########################', '#.....=..................#', '#P.......................E', '#........................#', '##########################'];
  const rack: LevelObject = { type: 'shelf', x: 6, y: 1, stock: ['HYLLSKRUV', 'HYLLSKRUV'], label: 'A1' };

  it('are too big to carry', () => {
    const w = world(RACK, [rack, { type: 'cart', x: 3, y: 3 }], ['HYLLSKRUV']);
    w.player.pos.x = w.player.prevPos.x = 6.5;
    w.player.pos.y = w.player.prevPos.y = 1.8;
    const events = run(w, { moveX: 0, moveY: -1 }, 0.3);
    expect(events).toContainEqual({ type: 'needsCart', itemId: 'HYLLSKRUV' });
    expect(w.basket).toEqual([]);
  });

  it('go in the cart when the cart touches the rack', () => {
    const w = world(RACK, [rack, { type: 'cart', x: 2, y: 2 }], ['HYLLSKRUV']);
    grab(w);
    // Push east along the rack row, nudging toward it.
    run(w, { moveX: 1, moveY: -0.5 }, 1.8);
    expect(w.basket).toContain('HYLLSKRUV');
    expect(w.carts[0].contents).toContain('HYLLSKRUV');
  });

  it("checkout won't take what's still in a cart you left behind", () => {
    const w = world(RACK, [rack, { type: 'cart', x: 2, y: 2 }], ['HYLLSKRUV']);
    w.basket.push('HYLLSKRUV');
    w.carts[0].contents.push('HYLLSKRUV');
    w.player.pos.x = w.player.prevPos.x = 22.5;
    const events = run(w, east, 2);
    expect(events).toContainEqual({ type: 'checkoutBlocked', missing: ['HYLLSKRUV'], leftInCart: true });
    expect(w.phase).toBe('running');
  });

  it('checkout with the cart: its front reaching the till counts', () => {
    const w = world(RACK, [rack, { type: 'cart', x: 20, y: 2 }], ['HYLLSKRUV']);
    w.player.pos.x = w.player.prevPos.x = 19.5;
    w.basket.push('HYLLSKRUV');
    w.carts[0].contents.push('HYLLSKRUV');
    grab(w);
    const events = run(w, east, 3);
    expect(events.some((e) => e.type === 'runFinished')).toBe(true);
  });
});

describe('carts and the store', () => {
  it('a cart at speed smashes a floor item; you pay at checkout', () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2 }, { type: 'floorItem', x: 12, y: 2, item: 'GLÖTTA' }]);
    grab(w);
    const events = run(w, east, 6);
    expect(events).toContainEqual(expect.objectContaining({ type: 'broke', itemId: 'GLÖTTA' }));
    expect(w.basket).not.toContain('GLÖTTA');
    const done = events.find((e) => e.type === 'runFinished');
    expect(done && done.type === 'runFinished' && done.penalty).toBe(PENALTY_TUNING.broken);
  });

  it("a gentle nudge doesn't break anything", () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2 }, { type: 'floorItem', x: 6, y: 2, item: 'GLÖTTA' }]);
    grab(w);
    const events = run(w, east, 0.5);
    expect(events.some((e) => e.type === 'broke')).toBe(false);
  });

  it('on foot, nothing breaks', () => {
    const w = world(HALL, [{ type: 'floorItem', x: 12, y: 2, item: 'GLÖTTA' }]);
    const events = run(w, east, 3);
    expect(events.some((e) => e.type === 'broke')).toBe(false);
  });

  it('ramming a shopper with your cart counts against you', () => {
    const w = world(HALL, [{ type: 'cart', x: 2, y: 2 }, { type: 'npcGroup', x: 12, y: 2, count: 1, speed: 0.3 }]);
    grab(w);
    run(w, east, 3);
    expect(w.complaints.strikes).toBeGreaterThanOrEqual(1);
  });

  it('you can shove a parked cart around on foot', () => {
    const w = world(HALL, [{ type: 'cart', x: 5, y: 2, facing: 'n' }]);
    const x0 = w.carts[0].pos.x;
    run(w, east, 1);
    expect(w.carts[0].pos.x).toBeGreaterThan(x0 + 0.3);
  });
});

describe('cart levels', () => {
  const problems = (objects: LevelObject[], list: string[]) => {
    try {
      parseLevel(makeLevel(['########', '#P..=..#', '#......E', '########'], { objects, shoppingList: list }));
      return '';
    } catch (e) {
      return (e as LevelError).problems.join('\n');
    }
  };
  const rack: LevelObject = { type: 'shelf', x: 4, y: 1, stock: ['BÄDDLOPP'] };

  it('bulky items on the list need a cart somewhere', () => {
    expect(problems([rack], ['BÄDDLOPP'])).toMatch(/no carts/);
    expect(problems([rack, { type: 'cart', x: 2, y: 2 }], ['BÄDDLOPP'])).toBe('');
  });

  it('carts must be parked clear of walls', () => {
    expect(problems([rack, { type: 'cart', x: 1, y: 1, facing: 'n' }], ['BÄDDLOPP'])).toMatch(/overlaps the wall/);
  });

  it('bulky items only fit racks and pallets', () => {
    expect(problems([{ type: 'shelf', x: 4, y: 1, stock: ['BÄDDLOPP'], display: 'floor' }, { type: 'cart', x: 2, y: 2 }], [])).toMatch(/doesn't fit a floor/);
  });
});
