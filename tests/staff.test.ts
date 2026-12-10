import { describe, expect, it } from 'vitest';
import type { LevelObject } from '../src/level/schema';
import { computeDistanceField } from '../src/sim/navigation';
import { STAFF_TUNING, addStaff, recordBump } from '../src/sim/staff';
import { Tile } from '../src/sim/grid';
import type { InputFrame } from '../src/sim/input';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from '../src/sim/world';
import { parse } from './helpers';

/**
 * A U-shaped store: you start top-left, the exit is bottom-left, and the
 * wall in the middle hides the bottom half from the top.
 */
const U = [
  '##############',
  '#P...........#',
  '#............#',
  '#########....#',
  '#............#',
  '#E...........#',
  '##############',
];

function world(tiles: string[], objects: LevelObject[] = []): World {
  const level = parse(tiles, { objects });
  const w = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, npcGroups: level.npcGroups, exitFlow: level.exitFlow });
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
const still = { moveX: 0, moveY: 0 };

/** Six well-spaced bumps on six different shoppers. */
function complain(w: World, times: number = STAFF_TUNING.strikesForComplaint, firstNpc = 0) {
  const events: World['events'] = [];
  for (let k = 0; k < times; k++) {
    w.events.length = 0;
    recordBump(w, firstNpc + k);
    events.push(...w.events);
    w.tick += 30;
  }
  return events;
}

describe('complaints', () => {
  it('counts hard bumps, but not the same person twice in a row or a pile-up as many', () => {
    const w = world(U);
    recordBump(w, 0);
    recordBump(w, 0);
    expect(w.complaints.strikes).toBe(1);
    w.tick += 30;
    recordBump(w, 1);
    expect(w.complaints.strikes).toBe(2);
    w.tick += 5; // too soon after the last one
    recordBump(w, 2);
    expect(w.complaints.strikes).toBe(2);
    w.tick += 30;
    recordBump(w, 0); // still within that person's cooldown
    expect(w.complaints.strikes).toBe(2);
    w.tick += STAFF_TUNING.personCooldown * 60;
    recordBump(w, 0);
    expect(w.complaints.strikes).toBe(3);
  });

  it('each strike says who was bumped, so their remark can hover over them', () => {
    const events = complain(world(U), 3, 4);
    expect(events.filter((e) => e.type === 'strike').map((e) => e.type === 'strike' && e.npc)).toEqual([4, 5, 6]);
  });

  it('a sprint into a crowd counts', () => {
    const w = world(['##########', '#P.......#', '#........E', '##########'], [{ type: 'npcGroup', x: 5, y: 1, count: 3, speed: 0.5 }]);
    run(w, { moveX: 1, moveY: 0 }, 1.5);
    expect(w.complaints.strikes).toBeGreaterThanOrEqual(1);
  });

  it('the sixth strike is a complaint, and staff turn up out of sight, a short walk away', () => {
    const w = world(U);
    const events = complain(w);
    expect(events.filter((e) => e.type === 'strike')).toHaveLength(6);
    expect(events.filter((e) => e.type === 'complaint')).toEqual([{ type: 'complaint', staff: 1 }]);
    expect(w.staff).toHaveLength(0);
    const arrived = run(w, still, STAFF_TUNING.arriveDelay + 0.1).filter((e) => e.type === 'staffArrived');
    expect(arrived).toHaveLength(1);
    const s = w.staff[0];
    const g = w.grid;
    expect(g.tiles[Math.floor(s.pos.y) * g.width + Math.floor(s.pos.x)]).toBe(Tile.Floor);
    const walk = computeDistanceField(g, [Math.floor(w.player.pos.y) * g.width + Math.floor(w.player.pos.x)], Infinity);
    const d = walk[Math.floor(s.pos.y) * g.width + Math.floor(s.pos.x)];
    expect(d).toBeGreaterThanOrEqual(STAFF_TUNING.spawnDistance[0]);
    expect(d).toBeLessThanOrEqual(STAFF_TUNING.spawnDistance[1]);
    // Hidden behind the middle wall.
    expect(s.pos.y).toBeGreaterThan(4);
  });

  it('more bumps call more staff, up to a limit', () => {
    const w = world(U);
    const events = complain(w, 20);
    expect(events.filter((e) => e.type === 'complaint').map((e) => e.type === 'complaint' && e.staff)).toEqual([1, 2, 3]);
  });
});

describe('staff', () => {
  it('come and get you if you stand still: the run ends, escorted out', () => {
    const w = world(U);
    complain(w);
    const events = run(w, still, 20);
    const caught = events.find((e) => e.type === 'caught');
    expect(caught).toBeDefined();
    expect(w.phase).toBe('finished');
    expect(w.outcome).toBe('caught');
    expect(events.some((e) => e.type === 'runFinished')).toBe(false);
  });

  it('chase you when they see you, and go looking when they lose you', () => {
    const w = world(U);
    const s = addStaff(w, 7.5, 1.5);
    const seen = run(w, still, 0.1);
    expect(seen).toContainEqual({ type: 'staffSpotted', index: 0 });
    expect(s.state).toBe('chase');
    // Vanish round the back of the wall, well out of sight.
    w.player.pos.x = w.player.prevPos.x = 2.5;
    w.player.pos.y = w.player.prevPos.y = 5.5;
    s.pos.x = s.prevPos.x = 3.5;
    s.pos.y = s.prevPos.y = 1.5;
    const lost = run(w, still, STAFF_TUNING.trackTime + 0.3);
    expect(lost).toContainEqual({ type: 'staffLost', index: 0 });
    expect(s.state).toBe('search');
  });

  it('do not know the secret passages', () => {
    // You're in the left room; the only way across is the secret passage.
    const w = world(['##dd#####', '#P..#...#', '#...s...E', '#########']);
    const s = addStaff(w, 6.5, 1.5);
    const events = run(w, still, 10);
    expect(events.some((e) => e.type === 'caught')).toBe(false);
    expect(s.pos.x).toBeGreaterThan(5);
  });

  it('are slower than you in the open', () => {
    expect(STAFF_TUNING.runSpeed).toBeLessThan(5.5);
  });

  it('get held up by a crowd instead of ploughing through it', () => {
    // An aisle the crowd fills from wall to wall.
    const tiles = ['#############', '#P..........#', '#...........E', '#############'];
    const timeToCatch = (crowd: boolean) => {
      const w = world(tiles, crowd ? [{ type: 'npcGroup', x: 6, y: 1, count: 8, speed: 0.3 }] : []);
      addStaff(w, 11.5, 1.5);
      const events = run(w, still, 15);
      const caught = events.find((e) => e.type === 'caught');
      return caught ? w.tick * SIM_DT : Infinity;
    };
    const open = timeToCatch(false);
    expect(open).toBeLessThan(5);
    expect(timeToCatch(true)).toBeGreaterThan(open * 1.5);
  });

  it('reaching the checkout first still counts as a finish', () => {
    const w = world(['#######', '#P...E#', '#######']);
    complain(w);
    const events = run(w, { moveX: 1, moveY: 0 }, 3);
    expect(events.some((e) => e.type === 'runFinished')).toBe(true);
    expect(w.outcome).toBe('checkout');
  });
});
