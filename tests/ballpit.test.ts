import { describe, expect, it } from 'vitest';
import store05 from '../src/level/levels/store-05.json';
import { parseLevel, type ParsedLevel } from '../src/level/loader';
import type { LevelData, LevelObject } from '../src/level/schema';
import { PIT_TUNING, grabKid, hasKid, inBalls } from '../src/sim/ballpit';
import { PLAYER_TUNING } from '../src/sim/entities';
import type { InputFrame } from '../src/sim/input';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

const TILES = ['################', '#..............#', 'E..............#', 'E.P............#', '#..............#', '#..............#', '################'];
const ZONES = TILES.map(() => 'WWWWWBBBBBBBBBBB');
const PARENTS: LevelObject[] = [
  { type: 'npcGroup', x: 3, y: 1, count: 1, watch: true },
  { type: 'npcGroup', x: 3, y: 5, count: 1, watch: true },
];
const pitLevel = (overrides: Partial<LevelData> = {}, objects = PARENTS) =>
  makeLevel(TILES, {
    zones: ZONES,
    zoneDefs: { W: { name: 'Waiting', palette: 'cool' }, B: { name: 'Balls', palette: 'sunny', balls: true } },
    objects,
    ballpit: {},
    ...overrides,
  });
function world(level: ParsedLevel = parseLevel(pitLevel()), seed = 1): World {
  const w = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, npcGroups: level.npcGroups, exitFlow: level.exitFlow, budget: level.budget, ballpit: level.ballpit, seed });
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
const put = (w: World, x: number, y: number) => {
  w.player.pos.x = w.player.prevPos.x = x;
  w.player.pos.y = w.player.prevPos.y = y;
  w.player.vel.x = w.player.vel.y = 0;
};
/** Stand right by a kid and grab. */
const grab = (w: World, kid: number) => {
  const k = w.pit!.kids[kid];
  w.pit!.kids.forEach((o, i) => i !== kid && o.state === 'swim' && Math.hypot(o.pos.x - k.pos.x, o.pos.y - k.pos.y) < 2 && (o.pos.x = k.pos.x < 10 ? 14.5 : 5.5));
  w.pit!.cooldown = 0;
  put(w, k.pos.x, k.pos.y);
  w.events.length = 0;
  grabKid(w);
  return [...w.events];
};

describe('the ball pit', () => {
  it('holds your kid plus one per waiting family, who never leave the balls', () => {
    const w = world();
    expect(w.pit!.kids).toHaveLength(3);
    expect(new Set(w.pit!.kids.map((k) => k.name)).size).toBe(3);
    const travelled = w.pit!.kids.map(() => 0);
    for (let i = 0; i < 1200; i++) {
      stepWorld(w, still);
      w.pit!.kids.forEach((k, n) => {
        expect(inBalls(w.grid, w.pit!, k.pos.x, k.pos.y)).toBe(true);
        travelled[n] += Math.hypot(k.pos.x - k.prevPos.x, k.pos.y - k.prevPos.y);
      });
    }
    for (const d of travelled) expect(d).toBeGreaterThan(15); // not slowed: ~1 tile/s or better, rests included
  });

  it('slows you down, but only in the balls', () => {
    const w = world();
    put(w, 1.5, 3.5);
    run(w, 0.3, { moveX: 1, moveY: 0 });
    expect(w.player.vel.x).toBeCloseTo(PLAYER_TUNING.maxSpeed, 1);
    put(w, 7, 3.5);
    run(w, 0.5, { moveX: 1, moveY: 0 });
    expect(w.player.vel.x).toBeCloseTo(PLAYER_TUNING.maxSpeed * PIT_TUNING.wade, 1);
  });

  it('yours comes along, and leaving together wins; leaving alone does not', () => {
    const w = world();
    put(w, 1.5, 3.5);
    expect(run(w, 0.5, { moveX: -1, moveY: 0 }).some((e) => e.type === 'noKid')).toBe(true);
    expect(w.phase).toBe('running');

    expect(grab(w, w.pit!.mine)).toContainEqual(expect.objectContaining({ type: 'kidGrabbed', yours: true }));
    expect(hasKid(w)).toBe(true);
    put(w, 5.5, 3.5);
    const events = run(w, 4, { moveX: -1, moveY: 0 });
    expect(w.outcome).toBe('collected');
    expect(events.some((e) => e.type === 'runFinished')).toBe(true);
    const k = w.pit!.kids[w.pit!.mine];
    expect(Math.hypot(k.pos.x - w.player.pos.x, k.pos.y - w.player.pos.y)).toBeLessThan(1);
  });

  it('the wrong kid crosses their parent; the third time, staff come', () => {
    const w = world();
    const family = w.pit!.families[0];
    for (let n = 1; n <= 3; n++) {
      const events = grab(w, family.kid);
      expect(events).toContainEqual(expect.objectContaining({ type: 'parentAngry', anger: n, limit: 3, cause: 'grab' }));
      expect(events.some((e) => e.type === 'complaint')).toBe(n === 3);
      expect(hasKid(w)).toBe(false);
      if (n < 3) run(w, PIT_TUNING.heldUp + 0.2); // they get away again
      if (n < 3) expect(w.pit!.kids[family.kid].state).toBe('swim');
    }
    run(w, 2);
    expect(w.staff).toHaveLength(1);
    expect(w.pit!.families[1].anger).toBe(0);
  });

  it('crossing different parents does not add up to a complaint', () => {
    const w = world();
    for (const f of w.pit!.families) {
      for (let n = 0; n < 2; n++) {
        grab(w, f.kid);
        run(w, PIT_TUNING.heldUp + 0.2);
      }
    }
    expect(w.complaints.called).toBe(0);
  });

  it('barging into a waiting parent crosses them too, and they go back to their spot', () => {
    const w = world();
    put(w, 1.5, 1.5);
    const events = run(w, 0.5, { moveX: 1, moveY: 0 });
    expect(events.filter((e) => e.type === 'parentAngry')).toHaveLength(1);
    put(w, 1.5, 5.5);
    run(w, 6);
    const n = w.npcs[0];
    expect(Math.hypot(n.pos.x - n.home.x, n.pos.y - n.home.y)).toBeLessThan(0.3);
  });

  it('grabbing at nothing just gets you balls, and you cannot rake', () => {
    const w = world();
    for (const k of w.pit!.kids) k.pos.x = 14.5;
    put(w, 6.5, 3.5);
    const events = run(w, 0.3, { ...still, grab: true });
    expect(events.filter((e) => e.type === 'grabMissed')).toHaveLength(1);
  });

  it('rejects a pit with a shopping list, no parents, or a spawn in the balls', () => {
    expect(() => parseLevel(pitLevel({ shoppingList: ['BLÖRKA'] }))).toThrow(/no shopping list/);
    expect(() => parseLevel(pitLevel({}, []))).toThrow(/waiting parents/);
    expect(() => parseLevel(pitLevel({ zones: TILES.map(() => 'B'.repeat(16)) }))).toThrow(/outside the balls/);
  });
});

describe('store 5: the ball pit', () => {
  const level = parseLevel(store05);
  it('has a crowd of kids, parents by the rail, and the kiosk', () => {
    const w = world(level);
    expect(w.pit!.kids.length).toBeGreaterThanOrEqual(8);
    expect(level.props.some((p) => p.kind === 'kiosk')).toBe(true);
    expect(level.props.filter((p) => p.kind.startsWith('climb')).length).toBeGreaterThan(2);
  });

  it('puts your kid somewhere else each time', () => {
    const spots = [1, 2, 3, 4].map((seed) => {
      const w = world(level, seed);
      const k = w.pit!.kids[w.pit!.mine];
      return `${k.pos.x},${k.pos.y}`;
    });
    expect(new Set(spots).size).toBeGreaterThan(1);
  });
});
