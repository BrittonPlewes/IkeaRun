import { describe, expect, it } from 'vitest';
import { LevelError, parseLevel } from '../src/level/loader';
import type { LevelObject } from '../src/level/schema';
import { priceOf } from '../src/level/catalog';
import { PENALTY_TUNING } from '../src/sim/penalties';
import type { InputFrame } from '../src/sim/input';
import { SIM_DT, carrySpeedFactor, createWorld, stepWorld, type World } from '../src/sim/world';
import { makeLevel, parse } from './helpers';

const collect = (w: World, input: InputFrame, seconds: number) => {
  const out: World['events'] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, input);
    out.push(...w.events);
  }
  return out;
};

/**
 *   ##########
 *   #........#
 *   #P....o..E    o = floor item at (6, 2), in the open
 *   #........#
 *   ##########
 */
const HALL = ['##########', '#........#', '#P.......E', '#........#', '##########'];
function hall(item = 'VOLMÅ', extra: LevelObject[] = [], list: string[] = []) {
  const level = parseLevel(makeLevel(HALL, { objects: [{ type: 'floorItem', x: 6, y: 2, item }, ...extra], shoppingList: list }));
  return createWorld({
    grid: level.grid,
    playerSpawn: level.playerSpawn,
    floorItems: level.floorItems,
    shelves: level.shelves,
    npcGroups: level.npcGroups,
    shoppingList: list,
  });
}

describe('floor item placement', () => {
  it('tucks against an adjacent wall, stays centred in the open', () => {
    const level = parse(HALL, {
      objects: [
        { type: 'floorItem', x: 3, y: 1, item: 'VOLMÅ' }, // wall to the north
        { type: 'floorItem', x: 8, y: 3, item: 'SKIMLA' }, // walls east and south
        { type: 'floorItem', x: 5, y: 2, item: 'PLINKA' }, // open floor
      ],
    });
    const [a, b, c] = level.floorItems;
    expect(a.pos.x).toBeCloseTo(3.5);
    expect(a.pos.y).toBeLessThan(1.3);
    expect(b.pos.x).toBeGreaterThan(8.7);
    expect(b.pos.y).toBeGreaterThan(3.7);
    expect(c.pos).toEqual({ x: 5.5, y: 2.5 });
  });

  it('rejects unknown items, non-floor tiles and one-tile corridors', () => {
    const tiles = ['#######', '#P....#', '###.###', '#.....E', '#######'];
    let error: LevelError | undefined;
    try {
      parse(tiles, {
        objects: [
          { type: 'floorItem', x: 2, y: 1, item: 'PIANO' },
          { type: 'floorItem', x: 0, y: 1, item: 'VOLMÅ' },
          { type: 'floorItem', x: 3, y: 2, item: 'VOLMÅ' },
          { type: 'floorItem', x: 1, y: 1, item: 'VOLMÅ' },
        ],
      });
    } catch (e) {
      error = e as LevelError;
    }
    expect(error).toBeInstanceOf(LevelError);
    const text = error!.problems.join('\n');
    expect(text).toMatch(/unknown item "PIANO"/);
    expect(text).toMatch(/\(0, 1\) must be on plain floor/);
    expect(text).toMatch(/\(3, 2\) would block a one-tile corridor/);
    expect(text).toMatch(/\(1, 1\) is on the player spawn/);
  });
});

describe('floor items', () => {
  it('sprinting past and glancing off one does not buy it, and nothing ever breaks', () => {
    const w = hall();
    stepWorld(w, { moveX: 1, moveY: 0 }); // start the clock
    // Sprint along row 2, just clipping the item's top edge.
    const p = w.player;
    p.pos.x = p.prevPos.x = 3.5;
    p.pos.y = p.prevPos.y = 2.08;
    p.vel.x = 5.5;
    p.vel.y = 0;
    const events = collect(w, { moveX: 1, moveY: 0 }, 1.2);
    expect(events.some((e) => e.type === 'itemPicked')).toBe(false);
    expect(w.floorItems[0].taken).toBe(false);
  });

  it('a sprint straight into it rocks it and bounces you off', () => {
    const w = hall();
    let peak = 0;
    for (let i = 0; i < 120; i++) {
      stepWorld(w, { moveX: 1, moveY: 0 });
      peak = Math.max(peak, w.floorItems[0].wobble);
      if (w.floorItems[0].taken) break;
    }
    expect(peak).toBeGreaterThan(0.5);
  });

  it('leaning on one you do not need buys it after the grace period: paid for, no time added', () => {
    const w = hall();
    const events = collect(w, { moveX: 0.6, moveY: 0 }, 2);
    expect(events).toContainEqual({ type: 'itemPicked', itemId: 'VOLMÅ', onList: false, from: 'floor', index: 0, x: 6.5, y: 2.5 });
    expect(w.floorItems[0].taken).toBe(true);
    expect(w.basket).toEqual(['VOLMÅ']);
    // It's gone, so you walk on through to the exit.
    const finished = collect(w, { moveX: 1, moveY: 0 }, 2).find((e) => e.type === 'runFinished');
    expect(finished?.type === 'runFinished' && finished.penalty).toBe(0);
    expect(finished?.type === 'runFinished' && finished.spent).toBe(priceOf('VOLMÅ'));
  });

  it('the empty spot an extra came from does not take it back (displays do)', () => {
    const w = hall();
    for (let i = 0; i < 300 && !w.floorItems[0].taken; i++) stepWorld(w, { moveX: 0.6, moveY: 0 });
    expect(w.basket).toEqual(['VOLMÅ']);
    collect(w, { moveX: -1, moveY: 0 }, 0.25); // step back off the spot...
    const events = collect(w, { moveX: 1, moveY: 0 }, 0.6); // ...and walk over it again
    expect(events.some((e) => e.type === 'itemReturned')).toBe(false);
    expect(w.basket).toEqual(['VOLMÅ']);
  });

  it('leaves one alone if you already have one', () => {
    const w = hall();
    w.basket.push('VOLMÅ'); // say, off a display earlier
    collect(w, { moveX: 0.6, moveY: 0 }, 1.2);
    expect(w.floorItems[0].taken).toBe(false);
    expect(w.basket).toEqual(['VOLMÅ']);
  });

  it('one on your list comes with you on first touch', () => {
    const w = hall('VOLMÅ', [], ['VOLMÅ']);
    const events = collect(w, { moveX: 1, moveY: 0 }, 1.2);
    expect(events.some((e) => e.type === 'itemPicked' && e.onList)).toBe(true);
  });

  it('shoppers bump into them too but never take them', () => {
    const w = hall('PLINKA', [{ type: 'npcGroup', x: 4, y: 2, count: 1, speed: 1 }]);
    stepWorld(w, { moveX: 0, moveY: -0.05 }); // start the clock
    const n = w.npcs[0];
    n.pos.x = 6.05;
    n.pos.y = 2.5;
    n.vel.x = 4;
    n.vel.y = 0;
    stepWorld(w, { moveX: 0, moveY: 0 });
    expect(n.pos.x).toBeLessThan(w.floorItems[0].pos.x);
    expect(w.floorItems[0].taken).toBe(false);
    expect(w.floorItems[0].wobble).toBeGreaterThan(0);
  });

  it('carrying large items slows you down, a little', () => {
    expect(carrySpeedFactor(['SKRÅLLA', 'BLÖRKA'])).toBe(1);
    expect(carrySpeedFactor(['FLUMSA'])).toBeCloseTo(0.94);
    expect(carrySpeedFactor(['FLUMSA', 'FLUMSA', 'PLÖMF', 'SKIMLA', 'VÄRPSO'])).toBeCloseTo(0.82);
  });
});

/**
 *   #######
 *   #..=..#   shelf at (3,1)
 *   #P....E
 *   #######
 */
function shelfStore(stock: string[], list: string[]) {
  const level = parseLevel(
    makeLevel(['#######', '#..=..#', '#P....E', '#######'], { objects: [{ type: 'shelf', x: 3, y: 1, stock }], shoppingList: list }),
  );
  const w = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, shelves: level.shelves, shoppingList: list });
  collect(w, { moveX: 0, moveY: -1 }, 0.4); // up into row 1, beside the shelf
  return w;
}
/** Push into the shelf until first contact; returns ticks taken. */
function pushUntilTouching(w: World): number {
  let ticks = 0;
  while (w.touchingShelves.size === 0 && ticks < 300) {
    stepWorld(w, { moveX: 1, moveY: 0 });
    ticks++;
  }
  return ticks;
}

describe('grace period for extras', () => {
  it('items on the list come off the shelf the moment you touch it', () => {
    const w = shelfStore(['BLÖRKA'], ['BLÖRKA']);
    pushUntilTouching(w);
    expect(w.basket).toEqual(['BLÖRKA']);
  });

  it('a brief brush does not buy an extra', () => {
    const w = shelfStore(['GLUMPA'], []);
    pushUntilTouching(w);
    collect(w, { moveX: 1, moveY: 0 }, PENALTY_TUNING.extraGrace / 2);
    collect(w, { moveX: -1, moveY: 0 }, 0.4); // back off
    expect(w.basket).toEqual([]);
    expect(w.shelves[0].stock).toEqual(['GLUMPA']);
  });

  it('lingering for the grace period does, and it costs money, not seconds', () => {
    const w = shelfStore(['GLUMPA', 'BLÖRKA'], ['BLÖRKA']); // BLÖRKA comes off first (end of stock)
    pushUntilTouching(w);
    expect(w.basket).toEqual(['BLÖRKA']);
    collect(w, { moveX: -1, moveY: 0 }, 0.3); // let go
    pushUntilTouching(w);
    collect(w, { moveX: 1, moveY: 0 }, PENALTY_TUNING.extraGrace - 2 * SIM_DT);
    expect(w.basket).toEqual(['BLÖRKA']); // not yet...
    collect(w, { moveX: 1, moveY: 0 }, 3 * SIM_DT);
    expect(w.basket).toEqual(['BLÖRKA', 'GLUMPA']); // ...now

    // Down to the bottom row and out.
    collect(w, { moveX: 0, moveY: 1 }, 0.4);
    const events = collect(w, { moveX: 1, moveY: 0 }, 2);
    const finished = events.find((e) => e.type === 'runFinished');
    expect(finished?.type).toBe('runFinished');
    if (finished?.type !== 'runFinished') return;
    expect(finished.penalty).toBe(0);
    expect(w.penalties).toEqual([]);
    expect(finished.spent).toBe(priceOf('BLÖRKA') + priceOf('GLUMPA'));
  });
});
