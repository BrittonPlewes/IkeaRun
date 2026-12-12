import { describe, expect, it } from 'vitest';
import store06 from '../src/level/levels/store-06.json';
import { parseLevel } from '../src/level/loader';
import { looseCargo } from '../src/sim/parking';
import { isSolid } from '../src/sim/grid';
import { TRAFFIC_TUNING, carContact, type TrafficCar } from '../src/sim/traffic';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from '../src/sim/world';

const level = parseLevel(store06);
function world(seed = 1, crowd = true): World {
  const w = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, exitFlow: level.exitFlow, parking: level.parking, npcGroups: crowd ? level.npcGroups : [], seed });
  startRun(w);
  return w;
}
const still = { moveX: 0, moveY: 0, drive: { forward: 0, turn: 0 } };
const run = (w: World, seconds: number, each?: () => void) => {
  const events: World['events'] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, still);
    events.push(...w.events);
    each?.();
  }
  return events;
};
/** One car only, driving north straight at the cart's side or the player's back. */
const aim = (w: World, dx: number, dy: number, heading: number, speed: number): TrafficCar => {
  const c = w.lot!.traffic[0];
  w.lot!.traffic.length = 1;
  const cart = w.carts.find((k) => k.held)!;
  c.pos.x = cart.pos.x + dx;
  c.pos.y = cart.pos.y + dy;
  c.heading = heading;
  c.from = { x: 21, y: 47 };
  c.to = { x: 39, y: 47 };
  c.speed = c.cruise = speed;
  c.whim = 99;
  c.side = cart.pos.y - 47;
  return c;
};

describe('traffic', () => {
  it('starts well away from you, and gets about without driving through parked cars', () => {
    const w = world(3);
    expect(w.lot!.traffic).toHaveLength(level.parking!.traffic!.cars);
    const travelled = w.lot!.traffic.map(() => 0);
    let clipped = 0;
    let steps = 0;
    for (const c of w.lot!.traffic) expect(Math.hypot(c.pos.x - w.player.pos.x, c.pos.y - w.player.pos.y)).toBeGreaterThanOrEqual(TRAFFIC_TUNING.startClear);
    run(w, 90, () => {
      w.lot!.traffic.forEach((c, i) => {
        travelled[i] += Math.hypot(c.pos.x - c.prevPos.x, c.pos.y - c.prevPos.y);
        steps++;
        // Any solid tile's middle or a corner well inside the bodywork?
        for (const a of [-1.2, 0, 1.2]) for (const b of [-0.6, 0.6]) {
          const x = c.pos.x + Math.cos(c.heading) * a - Math.sin(c.heading) * b;
          const y = c.pos.y + Math.sin(c.heading) * a + Math.cos(c.heading) * b;
          if (isSolid(w.grid, Math.floor(x), Math.floor(y))) return void clipped++;
        }
      });
    });
    expect(Math.min(...travelled)).toBeGreaterThan(60);
    expect(clipped / steps).toBeLessThan(0.01);
  });

  it('is erratic: speeds all over the place, sudden stops, backing up', () => {
    const w = world(5, false);
    const seen = { still: 0, slow: 0, fast: 0, back: 0 };
    run(w, 60, () => w.lot!.traffic.forEach((c) => seen[c.speed < -0.5 ? 'back' : c.speed < 0.2 ? 'still' : c.speed < 2.5 ? 'slow' : 'fast']++));
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(200);
  });

  it('cars rarely overlap each other', () => {
    let overlaps = 0;
    let pairs = 0;
    for (const seed of [1, 2, 3]) {
      const w = world(seed);
      run(w, 60, () => {
        const t = w.lot!.traffic;
        for (let i = 0; i < t.length; i++) for (let j = 0; j < i; j++) {
          pairs++;
          if (carContact(t[i], t[j].pos.x, t[j].pos.y, 0.7)) overlaps++;
        }
      });
    }
    expect(overlaps / pairs).toBeLessThan(0.002);
  });

  it('a car driving into the cart knocks everything off, kid and all, and then minds you', () => {
    const w = world();
    const c = aim(w, -4, 0, 0, 4);
    const events = run(w, 2);
    expect(events.filter((e) => e.type === 'carHit')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'cargoFell')).toHaveLength(5);
    expect(events.some((e) => e.type === 'honk')).toBe(true);
    expect(looseCargo(w.lot!).length).toBeGreaterThan(0);
    expect(w.phase).toBe('running'); // nobody's hurt
    // Everything lands within easy reach, and the car doesn't do it again.
    for (const l of looseCargo(w.lot!)) expect(Math.hypot(l.pos.x - w.player.pos.x, l.pos.y - w.player.pos.y)).toBeLessThan(5);
    expect(c.minding).toBeGreaterThan(0);
    expect(run(w, 4).some((e) => e.type === 'carHit')).toBe(false);
  });

  it('running into a car that has stopped is just a bump', () => {
    const w = world();
    const c = aim(w, 0, -2.2, 0, 0);
    c.stopped = 99;
    const events: World['events'] = [];
    for (let i = 0; i < 2 / SIM_DT; i++) {
      stepWorld(w, { moveX: 0, moveY: 0, drive: { forward: 0.5, turn: 0 } });
      events.push(...w.events);
    }
    expect(events.some((e) => e.type === 'carHit')).toBe(false);
    expect(w.player.pos.y).toBeGreaterThan(c.pos.y + 1);
  });

  it('shoppers step aside: nobody is driven over or sent flying', () => {
    const w = world(2);
    let under = 0;
    let stumbling = 0;
    let steps = 0;
    run(w, 60, () => w.npcs.forEach((n) => {
      if (!n.active) return;
      steps++;
      if (n.stumble > 0) stumbling++;
      if (w.lot!.traffic.some((c) => (carContact(c, n.pos.x, n.pos.y, n.radius)?.depth ?? 0) > 0.2)) under++;
    }));
    expect(under / steps).toBeLessThan(0.001);
    expect(stumbling / steps).toBeLessThan(0.01);
  });
});
