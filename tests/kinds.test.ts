import { describe, expect, it } from 'vitest';
import store02 from '../src/level/levels/store-02.json';
import { parseLevel, type ParsedLevel } from '../src/level/loader';
import type { LevelObject } from '../src/level/schema';
import type { NpcKind } from '../src/sim/entities';
import type { InputFrame } from '../src/sim/input';
import { SIM_DT, createWorld, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

const worldOf = (level: ParsedLevel, seed = 1) =>
  createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, npcGroups: level.npcGroups, exitFlow: level.exitFlow, seed });
const run = (w: World, input: InputFrame, seconds: number, each?: (w: World) => void) => {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, input);
    each?.(w);
  }
};
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('mixed ages', () => {
  const w = worldOf(parseLevel(store02 as never));
  const of = (k: NpcKind) => w.npcs.filter((n) => n.kind === k);

  it('the store has children, adults and elders, and every group is led by an adult', () => {
    expect(of('child').length).toBeGreaterThan(5);
    expect(of('adult').length).toBeGreaterThan(5);
    expect(of('elder').length).toBeGreaterThan(0);
    for (const g of w.groups) expect(w.npcs[g.members[0]].kind).toBe('adult');
  });

  it('children are small and fast, elders slow', () => {
    expect(Math.max(...of('child').map((n) => n.radius))).toBeLessThan(Math.min(...of('adult').map((n) => n.radius)));
    expect(avg(of('child').map((n) => n.speed))).toBeGreaterThan(avg(of('adult').map((n) => n.speed)) * 1.4);
    expect(avg(of('elder').map((n) => n.speed))).toBeLessThan(avg(of('adult').map((n) => n.speed)) * 0.7);
  });

  it('children wander off far more often than adults, and wobble more', () => {
    const w = worldOf(parseLevel(store02 as never), 3);
    const strayStarts: Record<NpcKind, number> = { child: 0, adult: 0, elder: 0 };
    const wobble: Record<NpcKind, number[]> = { child: [], adult: [], elder: [] };
    const wasStraying = w.npcs.map(() => false);
    stepWorld(w, { moveX: 0, moveY: -0.05 }); // start the clock
    run(w, { moveX: 0, moveY: 0 }, 60, (w) =>
      w.npcs.forEach((n, i) => {
        if (n.stray > 0 && !wasStraying[i]) strayStarts[n.kind]++;
        wasStraying[i] = n.stray > 0;
        wobble[n.kind].push(Math.abs(n.wander));
      }),
    );
    const count = (k: NpcKind) => w.npcs.filter((n) => n.kind === k).length;
    const childRate = strayStarts.child / count('child');
    const adultRate = strayStarts.adult / count('adult');
    expect(childRate).toBeGreaterThan(adultRate * 3);
    expect(avg(wobble.child)).toBeGreaterThan(avg(wobble.adult) * 3);
  });
});

describe('bumping a child', () => {
  // Family of two adults and a child, standing still (speed 0.3), in a wide hall.
  const tiles = [
    '##############################',
    '#............................#',
    '#P...........................E',
    '#............................#',
    '##############################',
  ];
  const family = (kinds: NpcKind[]): LevelObject => ({ type: 'npcGroup', x: 12, y: 2, count: kinds.length, speed: 0.3, kinds });

  const setup = (kinds: NpcKind[]) => {
    const w = worldOf(parseLevel(makeLevel(tiles, { objects: [family(kinds)] })));
    // Put the target directly in the player's path and the others off to the side, a little ahead.
    const [target, ...rest] = w.groups[0].members.map((id) => w.npcs[id]);
    target.pos = { x: 8.5, y: 2.5 };
    rest.forEach((n, k) => (n.pos = { x: 13.5 + k, y: k % 2 ? 1.5 : 3.5 }));
    for (const n of w.npcs) n.prevPos = { ...n.pos };
    return { w, target, rest };
  };

  it('makes the whole group crowd around the player', () => {
    const { w, rest } = setup(['child', 'adult', 'adult']);
    // Run into the child, then stop.
    let swarmEvents = 0;
    run(w, { moveX: 1, moveY: 0 }, 1.6, (w) => (swarmEvents += w.events.filter((e) => e.type === 'swarm').length));
    expect(swarmEvents).toBe(1);
    expect(w.groups[0].swarm).toBeGreaterThan(0);
    run(w, { moveX: 0, moveY: 0 }, 1.5);
    const p = w.player.pos;
    // They started 5+ tiles away; now they're pressed up around the player.
    for (const n of rest) expect(Math.hypot(n.pos.x - p.x, n.pos.y - p.y)).toBeLessThan(1.5);
  });

  it('bumping an adult does not', () => {
    const { w } = setup(['adult', 'adult', 'adult']);
    run(w, { moveX: 1, moveY: 0 }, 1.6);
    expect(w.groups[0].swarm).toBe(0);
  });

  it('they give up if you get far enough away', () => {
    const { w } = setup(['child', 'elder']);
    run(w, { moveX: 1, moveY: 0 }, 1.6);
    expect(w.groups[0].swarm).toBeGreaterThan(0);
    run(w, { moveX: 1, moveY: -0.3 }, 4); // run off and keep going
    expect(w.groups[0].swarm).toBe(0);
  });
});

describe('level kinds', () => {
  it('rejects a kinds list that does not match the count, or unknown kinds', () => {
    const bad = makeLevel(['######', '#P..E#', '######'], {
      objects: [{ type: 'npcGroup', x: 2, y: 1, count: 2, kinds: ['child'] }, { type: 'npcGroup', x: 3, y: 1, count: 1, kinds: ['toddler' as NpcKind] }],
    });
    expect(() => parseLevel(bad)).toThrow(/kinds must list exactly 2[\s\S]*unknown kind "toddler"/);
  });
});
