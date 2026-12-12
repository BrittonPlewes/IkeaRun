import { describe, expect, it } from 'vitest';
import store05 from '../src/level/levels/store-05.json';
import { parseLevel, type ParsedLevel } from '../src/level/loader';
import type { LevelData, LevelObject } from '../src/level/schema';
import { PIT_TUNING, grabKid, hasKid, inBalls, kidInReach } from '../src/sim/ballpit';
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

  it('your kid is always Bjorn, and nobody else is', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { kids, mine } = world(undefined, seed).pit!;
      expect(kids.filter((k) => k.name === 'Bjorn')).toEqual([kids[mine]]);
    }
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

  it('yours is carried along, and leaving together wins; leaving alone does not', () => {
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
    expect(Math.hypot(k.pos.x - w.player.pos.x, k.pos.y - w.player.pos.y)).toBeLessThan(0.01);
  });

  it('the wrong kid crosses their parent; the second time, staff come', () => {
    const w = world();
    const family = w.pit!.families[0];
    for (let n = 1; n <= 2; n++) {
      const events = grab(w, family.kid);
      expect(events).toContainEqual(expect.objectContaining({ type: 'parentAngry', anger: n, limit: 2 }));
      expect(events.some((e) => e.type === 'complaint')).toBe(n === 2);
      expect(hasKid(w)).toBe(false);
      if (n < 2) run(w, PIT_TUNING.heldUp + 0.2); // they get away again
      if (n < 2) expect(w.pit!.kids[family.kid].state).toBe('swim');
    }
    run(w, 2);
    expect(w.staff).toHaveLength(1);
    expect(w.pit!.families[1].anger).toBe(0);
  });

  it('crossing different parents does not add up to a complaint', () => {
    const w = world();
    for (const f of w.pit!.families) {
      grab(w, f.kid);
      run(w, PIT_TUNING.heldUp + 0.2);
    }
    expect(w.complaints.called).toBe(0);
  });

  it('barging into a waiting parent is an ordinary strike, and they go back to their spot', () => {
    const w = world();
    put(w, 1.5, 1.5);
    const events = run(w, 0.5, { moveX: 1, moveY: 0 });
    expect(events.filter((e) => e.type === 'strike')).toHaveLength(1);
    expect(w.pit!.families[0].anger).toBe(0);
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

describe('lying low', () => {
  it('once the balls settle they are somewhere else, and not next to you', () => {
    const w = world();
    const k = w.pit!.kids[0];
    put(w, 5, 3.5);
    k.pos.x = k.prevPos.x = 5.5; k.pos.y = k.prevPos.y = 3.5;
    k.vel.x = k.vel.y = 0;
    k.hide = PIT_TUNING.slipAfter + 0.3;
    run(w, PIT_TUNING.slipAfter - 0.1);
    expect(Math.hypot(k.pos.x - 5.5, k.pos.y - 3.5)).toBeLessThan(1); // quick, and you still get them
    run(w, 0.15);
    expect(Math.hypot(k.pos.x - 5.5, k.pos.y - 3.5)).toBeGreaterThan(PIT_TUNING.slipDistance - 1);
    expect(inBalls(w.grid, w.pit!, k.pos.x, k.pos.y)).toBe(true);
    expect(k.prevPos.x).toBeCloseTo(k.pos.x, 0); // no streak across the pit
    run(w, 1);
    expect(Math.hypot(k.vel.x, k.vel.y)).toBeGreaterThan(0.5); // and off they go again
  });
});

describe('knowing when to grab', () => {
  it('says so only when a moving kid is in reach, and they still are if they swim on a touch', () => {
    const w = world();
    const [a, b] = w.pit!.kids;
    b.pos.x = 14.5; b.pos.y = 3.5;
    put(w, 7, 3.5);
    a.vel.x = 2;
    a.pos.x = 7 + PIT_TUNING.reach + 0.1; a.pos.y = 3.5;
    expect(kidInReach(w)).toBe(false);
    a.pos.x = 7 + PIT_TUNING.reach - 0.05;
    expect(kidInReach(w)).toBe(true);
    a.vel.x = 0; // lying low: no telling, but you can still try
    expect(kidInReach(w)).toBe(false);
    a.pos.x += 0.2;
    grabKid(w);
    expect(a.state).not.toBe('swim');
    expect(kidInReach(w)).toBe(false); // hands busy
  });
});

describe('the kiosk', () => {
  const KIOSK_TILES = [...TILES];
  KIOSK_TILES[1] = '#====..........#';
  const level = parseLevel(
    makeLevel(KIOSK_TILES, {
      ...pitLevel(), tiles: KIOSK_TILES,
      objects: [{ type: 'prop', x: 1, y: 1, w: 4, h: 1, kind: 'kiosk', facing: 's' }, { type: 'npcGroup', x: 3, y: 5, count: 1, watch: true }],
    }),
  );
  const atCounter = (w: World, x: number) => {
    put(w, x, 2.31);
    return run(w, PIT_TUNING.serveTime + 0.1);
  };

  it('hands you meatballs at one end and a bun at the other, one at a time', () => {
    const w = world(level);
    expect(atCounter(w, 1.6)).toContainEqual({ type: 'treatTaken', treat: 'meatballs' });
    expect(atCounter(w, 4.2)).toContainEqual({ type: 'treatTaken', treat: 'bun' });
    expect(w.pit!.treat).toBe('bun');
  });

  it('lures kids who can smell it; too slow and they eat it', () => {
    const w = world(level);
    const [a, b] = w.pit!.kids;
    put(w, 6.5, 3.5);
    a.pos.x = 9.5; a.pos.y = 3.5;
    b.pos.x = 14.5; b.pos.y = 3.5; // too far for a bun
    b.hide = b.still = 60; // staying put
    w.pit!.treat = 'bun';
    const events = run(w, 5);
    expect(events.filter((e) => e.type === 'treatStolen')).toHaveLength(1);
    expect(w.pit!.treat).toBeNull();
    expect(Math.hypot(b.pos.x - 14.5, b.pos.y - 3.5)).toBeLessThan(0.1);
  });

  it('gives you time to grab them first, even standing on dry land', () => {
    const w = world(level);
    const mine = w.pit!.kids[w.pit!.mine];
    w.pit!.kids[1].shy = 60;
    put(w, 4.6, 3.5);
    mine.pos.x = 9; mine.pos.y = 3.5;
    w.pit!.treat = 'meatballs';
    for (let i = 0; i < 600 && mine.nibble < 0.3; i++) stepWorld(w, still);
    expect(w.pit!.treat).toBe('meatballs');
    stepWorld(w, { ...still, grab: true });
    expect(hasKid(w)).toBe(true);
    expect(w.pit!.treat).toBeNull();
  });

  it('a kid you just held up is not fooled straight away', () => {
    const w = world(level);
    grab(w, 1);
    w.pit!.kids[0].shy = 60;
    w.pit!.treat = 'meatballs';
    run(w, PIT_TUNING.heldUp + PIT_TUNING.shyTime - 0.5);
    expect(w.pit!.kids[1].nibble).toBe(0);
    expect(w.pit!.treat).toBe('meatballs');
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
