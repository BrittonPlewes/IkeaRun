import { describe, expect, it } from 'vitest';
import store01 from '../src/level/levels/store-01.json';
import store02 from '../src/level/levels/store-02.json';
import { parseLevel, type ParsedLevel } from '../src/level/loader';
import type { LevelObject } from '../src/level/schema';
import { Tile, isSolid, tileAt } from '../src/sim/grid';
import type { InputFrame } from '../src/sim/input';
import { computeExitDistance, sampleFlow } from '../src/sim/navigation';
import { vec } from '../src/sim/vec';
import { SIM_DT, createWorld, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

const STILL: InputFrame = { moveX: 0, moveY: 0 };
const worldOf = (level: ParsedLevel, seed = 1) =>
  createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, shelves: level.shelves, shoppingList: level.data.shoppingList, npcGroups: level.npcGroups, exitFlow: level.exitFlow, seed });
const run = (w: World, input: InputFrame, seconds: number, each?: (w: World) => void) => {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, input);
    each?.(w);
  }
};
/** Start the clock (the crowd is frozen until the player moves) without going anywhere. */
const startClock = (w: World) => stepWorld(w, { moveX: 0, moveY: -0.02 });
const group = (x: number, y: number, count: number, speed?: number): LevelObject => ({ type: 'npcGroup', x, y, count, speed });

describe('exit flow field', () => {
  const level = parseLevel(store01);

  it('routes along the snake, not through secret curtains', () => {
    const d = computeExitDistance(level.grid);
    const at = (c: number, r: number) => d[r * level.grid.width + c];
    // Above the bedroom-to-kitchen curtain at (30,14), the shopper route goes the long way round.
    expect(at(30, 13)).toBeGreaterThan(40);
    expect(at(30, 15)).toBeLessThan(15);
  });

  it('points down each aisle', () => {
    const f = vec();
    sampleFlow(level.grid, level.exitFlow, 15.5, 3.5, f);
    expect(f.x).toBeGreaterThan(0.9); // living room: east
    sampleFlow(level.grid, level.exitFlow, 15.5, 10.5, f);
    expect(f.x).toBeLessThan(-0.9); // bedroom: west
  });
});

describe('crowd', () => {
  it('is frozen until the run starts', () => {
    const w = worldOf(parseLevel(store01));
    const before = w.npcs.map((n) => ({ ...n.pos }));
    run(w, STILL, 2);
    expect(w.npcs.map((n) => n.pos)).toEqual(before);
  });

  it('walks the whole store to the exit without using shortcuts or clipping walls', () => {
    const level = parseLevel(makeLevel(store01.tiles, { zones: store01.zones, zoneDefs: store01.zoneDefs as never, objects: [group(1, 2, 1, 1.5)] }));
    const w = worldOf(level);
    startClock(w);
    let usedSecret = false;
    let clipped = false;
    run(w, STILL, 150, (w) => {
      const n = w.npcs[0];
      if (!n.active) return;
      if (tileAt(w.grid, Math.floor(n.pos.x), Math.floor(n.pos.y)) === Tile.Secret) usedSecret = true;
      if (isSolid(w.grid, Math.floor(n.pos.x), Math.floor(n.pos.y))) clipped = true;
    });
    expect(usedSecret).toBe(false);
    expect(clipped).toBe(false);
    // It reached the exit: either it's gone, or it already re-entered at the entrance.
    expect(w.groups[0].members.length).toBe(1);
    const n = w.npcs[0];
    expect(!n.active || Math.hypot(n.pos.x - w.entrance.x, n.pos.y - w.entrance.y) < 12).toBe(true);
  });

  it('groups stop to browse now and then', () => {
    const w = worldOf(parseLevel(store01));
    startClock(w);
    let sawBrowse = false;
    run(w, STILL, 20, (w) => (sawBrowse ||= w.groups.some((g) => g.state === 'browse')));
    expect(sawBrowse).toBe(true);
  });

  it('keeps everyone out of walls and mostly apart in a dense crowd', () => {
    const w = worldOf(parseLevel(store01));
    startClock(w);
    run(w, STILL, 30);
    for (const n of w.npcs.filter((n) => n.active)) {
      expect(isSolid(w.grid, Math.floor(n.pos.x), Math.floor(n.pos.y))).toBe(false);
    }
    const active = w.npcs.filter((n) => n.active);
    let worst = 0;
    for (let i = 0; i < active.length; i++)
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        worst = Math.max(worst, a.radius + b.radius - Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y));
      }
    expect(worst).toBeLessThan(0.15);
  });

  it('is deterministic for the same seed and inputs', () => {
    const level = parseLevel(store01);
    const a = worldOf(level, 7);
    const b = worldOf(level, 7);
    const script: InputFrame[] = [{ moveX: 1, moveY: 0 }, { moveX: 0.6, moveY: 0.8 }, { moveX: 1, moveY: 0 }];
    for (const w of [a, b]) for (const input of script) run(w, input, 4);
    expect(a.npcs.map((n) => n.pos)).toEqual(b.npcs.map((n) => n.pos));
    expect(a.player.pos).toEqual(b.player.pos);
  });
});

describe('bumping into shoppers', () => {
  // A long open hall; one stationary shopper (speed 0.3, crawling to the exit far right).
  const hall = ['##########################', '#P......................E#', '##########################'];
  it('a sprinting hit sends them flying much harder than a gentle push', () => {
    const gentle = (() => {
      const level = parseLevel(makeLevel(hall, { objects: [group(4, 1, 1, 0.3)] }));
      const w = worldOf(level);
      let max = 0;
      run(w, { moveX: 0.2, moveY: 0 }, 3, (w) => (max = Math.max(max, Math.hypot(w.npcs[0].vel.x, w.npcs[0].vel.y))));
      return { max, stumble: w.npcs[0].stumble };
    })();
    const sprint = (() => {
      const level = parseLevel(makeLevel(hall, { objects: [group(10, 1, 1, 0.3)] }));
      const w = worldOf(level);
      let maxSpeed = 0;
      let maxStumble = 0;
      let bumps = 0;
      run(w, { moveX: 1, moveY: 0 }, 2.5, (w) => {
        const n = w.npcs[0];
        maxSpeed = Math.max(maxSpeed, Math.hypot(n.vel.x, n.vel.y));
        maxStumble = Math.max(maxStumble, n.stumble);
        bumps += w.events.filter((e) => e.type === 'bump').length;
      });
      return { maxSpeed, maxStumble, bumps };
    })();
    expect(sprint.maxSpeed).toBeGreaterThan(gentle.max * 3);
    expect(sprint.maxStumble).toBeGreaterThan(0.5);
    expect(gentle.stumble).toBe(0);
    expect(sprint.bumps).toBeGreaterThan(0);
  });

  it('shoves the player back on a hard hit', () => {
    const level = parseLevel(makeLevel(hall, { objects: [group(10, 1, 1, 0.3)] }));
    const w = worldOf(level);
    let staggered = false;
    let minVx = Infinity;
    run(w, { moveX: 1, moveY: 0 }, 2.5, (w) => {
      staggered ||= w.player.stagger > 0;
      minVx = Math.min(minVx, w.player.vel.x);
    });
    expect(staggered).toBe(true);
    expect(minVx).toBeLessThan(2); // lost most of their speed on impact
  });
});

describe('re-entry', () => {
  it('groups that leave come back in at the entrance', () => {
    const tiles = ['############', '#P........E#', '############'];
    const level = parseLevel(makeLevel(tiles, { objects: [group(8, 1, 2, 1.5)] }));
    const w = worldOf(level);
    run(w, { moveX: 1, moveY: 0 }, 0.5); // start the clock and step away from the entrance
    run(w, STILL, 2);
    expect(w.npcs.every((n) => !n.active)).toBe(true);
    // Player is within the clearance radius of the entrance, so wait until they move off.
    run(w, { moveX: 1, moveY: 0 }, 2);
    run(w, STILL, 6);
    expect(w.npcs.some((n) => n.active)).toBe(true);
  });
});

describe('erratic shoppers', () => {
  it('stop dead, wander off route, double back and cross over to displays', () => {
    const w = worldOf(parseLevel(store02), 3);
    startClock(w);
    const seen = { pause: false, offRoute: false, backtrack: false, detour: false };
    run(w, STILL, 60, (w) => {
      for (const n of w.npcs) {
        if (n.pause > 0) seen.pause = true;
        if (n.strayDir !== null) seen.offRoute = true;
      }
      for (const g of w.groups) {
        if (g.state === 'backtrack') seen.backtrack = true;
        if (g.target) seen.detour = true;
      }
    });
    expect(seen).toEqual({ pause: true, offRoute: true, backtrack: true, detour: true });
  });

  it('never step into a secret passage, however they wander', () => {
    const w = worldOf(parseLevel(store02), 5);
    startClock(w);
    let inSecret = false;
    run(w, STILL, 90, (w) => {
      for (const n of w.npcs) if (n.active && tileAt(w.grid, Math.floor(n.pos.x), Math.floor(n.pos.y)) === Tile.Secret) inSecret = true;
    });
    expect(inSecret).toBe(false);
  });

  it('scripted groups (fixed speed) stay predictable: no doubling back or detours', () => {
    const level = parseLevel(makeLevel(store01.tiles, { zones: store01.zones, zoneDefs: store01.zoneDefs as never, objects: [group(1, 2, 3, 1.2)] }));
    const w = worldOf(level);
    startClock(w);
    run(w, STILL, 60, (w) => {
      expect(w.groups[0].state).not.toBe('backtrack');
      expect(w.groups[0].target).toBeNull();
      for (const n of w.npcs) expect(n.pause).toBe(0);
    });
  });
});
