import { describe, expect, it } from 'vitest';
import { LevelError, parseLevel } from '../src/level/loader';
import type { LevelObject } from '../src/level/schema';
import { BREAKABLE_TUNING, PENALTY_TUNING } from '../src/sim/breakables';
import type { InputFrame } from '../src/sim/input';
import { SIM_DT, createWorld, penaltySeconds, stepWorld, type World } from '../src/sim/world';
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
 *   #P....o..E    o = breakable at (6, 2), in the open
 *   #........#
 *   ##########
 */
const HALL = ['##########', '#........#', '#P.......E', '#........#', '##########'];
function hall(kind = 'vase', extra: LevelObject[] = [], list: string[] = []) {
  const level = parseLevel(makeLevel(HALL, { objects: [{ type: 'breakable', x: 6, y: 2, kind }, ...extra], shoppingList: list }));
  return createWorld({
    grid: level.grid,
    playerSpawn: level.playerSpawn,
    breakables: level.breakables,
    shelves: level.shelves,
    npcGroups: level.npcGroups,
    shoppingList: list,
  });
}

describe('breakable placement', () => {
  it('tucks against an adjacent wall, stays centred in the open', () => {
    const level = parse(HALL, {
      objects: [
        { type: 'breakable', x: 3, y: 1, kind: 'vase' }, // wall to the north
        { type: 'breakable', x: 8, y: 3, kind: 'lamp' }, // walls east and south
        { type: 'breakable', x: 5, y: 2, kind: 'plates' }, // open floor
      ],
    });
    const [a, b, c] = level.breakables;
    expect(a.pos.x).toBeCloseTo(3.5);
    expect(a.pos.y).toBeLessThan(1.3);
    expect(b.pos.x).toBeGreaterThan(8.7);
    expect(b.pos.y).toBeGreaterThan(3.7);
    expect(c.pos).toEqual({ x: 5.5, y: 2.5 });
  });

  it('rejects unknown kinds, non-floor tiles and one-tile corridors', () => {
    const tiles = ['#######', '#P....#', '###.###', '#.....E', '#######'];
    let error: LevelError | undefined;
    try {
      parse(tiles, {
        objects: [
          { type: 'breakable', x: 2, y: 1, kind: 'piano' },
          { type: 'breakable', x: 0, y: 1, kind: 'vase' },
          { type: 'breakable', x: 3, y: 2, kind: 'vase' },
          { type: 'breakable', x: 1, y: 1, kind: 'vase' },
        ],
      });
    } catch (e) {
      error = e as LevelError;
    }
    expect(error).toBeInstanceOf(LevelError);
    const text = error!.problems.join('\n');
    expect(text).toMatch(/unknown kind "piano"/);
    expect(text).toMatch(/\(0, 1\) must be on plain floor/);
    expect(text).toMatch(/\(3, 2\) would block a one-tile corridor/);
    expect(text).toMatch(/\(1, 1\) is on the player spawn/);
  });
});

describe('breaking things', () => {
  it('a slow walk into a vase only rocks it, and it blocks you', () => {
    const w = hall();
    const events = collect(w, { moveX: 0.3, moveY: 0 }, 4);
    const vase = w.breakables[0];
    expect(vase.broken).toBe(false);
    expect(events.some((e) => e.type === 'broke')).toBe(false);
    expect(w.player.pos.x).toBeLessThan(vase.pos.x - vase.radius - w.player.radius + 0.01);
    expect(penaltySeconds(w)).toBe(0);
  });

  it('rocks when bumped at a moderate speed', () => {
    const w = hall();
    let peak = 0;
    for (let i = 0; i < 240; i++) {
      stepWorld(w, { moveX: 0.35, moveY: 0 });
      peak = Math.max(peak, w.breakables[0].wobble);
    }
    expect(peak).toBeGreaterThan(0.3);
  });

  it('a sprint smashes it, costs seconds, and you keep going', () => {
    const w = hall();
    const events = collect(w, { moveX: 1, moveY: 0 }, 2);
    const broke = events.filter((e) => e.type === 'broke');
    expect(broke).toHaveLength(1);
    expect(broke[0]).toMatchObject({ kind: 'vase', penalty: PENALTY_TUNING.breakage });
    expect(w.breakables[0].broken).toBe(true);
    expect(w.penalties).toEqual([{ reason: 'broke', what: BREAKABLE_TUNING.vase.label, seconds: PENALTY_TUNING.breakage }]);
    // Through the debris and out the exit, with the breakage on the bill.
    const finished = events.find((e) => e.type === 'runFinished');
    expect(finished).toBeDefined();
    if (finished?.type !== 'runFinished') return;
    expect(finished.total).toBeCloseTo(finished.seconds + PENALTY_TUNING.breakage, 5);
  });

  it('a stumbling shopper you shoved breaks it on your bill; a calm one never does', () => {
    const w = hall('plates');
    stepWorld(w, { moveX: 0, moveY: -0.05 }); // start the clock
    const npcWorld = hall('plates', [{ type: 'npcGroup', x: 4, y: 2, count: 1, speed: 1 }]);
    stepWorld(npcWorld, { moveX: 0, moveY: -0.05 });
    const n = npcWorld.npcs[0];

    // Calm: walking right into it fast still doesn't break it.
    n.pos.x = 5.8;
    n.pos.y = 2.5;
    n.vel.x = 4;
    n.vel.y = 0;
    n.stumble = 0;
    stepWorld(npcWorld, { moveX: 0, moveY: 0 });
    expect(npcWorld.breakables[0].broken).toBe(false);

    // Stumbling (from a shove): it shatters and the player pays.
    n.pos.x = 5.8;
    n.vel.x = 4;
    n.stumble = 1;
    const events = collect(npcWorld, { moveX: 0, moveY: 0 }, 0.1);
    expect(events.some((e) => e.type === 'broke')).toBe(true);
    expect(penaltySeconds(npcWorld)).toBe(PENALTY_TUNING.breakage);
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

  it('lingering for the grace period does, and it costs seconds at checkout', () => {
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
    expect(finished.penalty).toBe(PENALTY_TUNING.extra);
    expect(w.penalties).toEqual([{ reason: 'extra', what: 'GLUMPA', seconds: PENALTY_TUNING.extra }]);
  });
});
