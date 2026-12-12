import { describe, expect, it } from 'vitest';
import store06 from '../src/level/levels/store-06.json';
import { LevelError, parseLevel } from '../src/level/loader';
import type { LevelData, LevelObject, ParkingDef } from '../src/level/schema';
import { CART_TUNING, heldCart } from '../src/sim/cart';
import { LOT_TUNING, carCentre, fobLit, kidOf, looseCargo, slip } from '../src/sim/parking';
import type { InputFrame } from '../src/sim/input';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from '../src/sim/world';
import { makeLevel } from './helpers';

/** A long, wide strip with one car at the far (north) end. */
const H = 40;
const TILES = Array.from({ length: H }, (_, r) => {
  if (r === 0 || r === H - 1) return '#'.repeat(20);
  if (r === 1 || r === 2) return 'E' + '.'.repeat(18) + '#';
  if (r >= 4 && r <= 6) return '#' + '.'.repeat(14) + '==' + '..' + '#';
  return '#' + '.'.repeat(8) + (r === H - 3 ? 'P' : '.') + '.'.repeat(9) + '#';
});
const CAR: LevelObject = { type: 'car', x: 15, y: 4, facing: 'n' };
const PARKING: ParkingDef = { load: ['BÄDDLOPP', 'SKÅPDUNK'], cargo: ['BLÖRKA', 'GLUMPA', 'KNÄBBIG', 'DUNKLA'] };
const lotLevel = (overrides: Partial<LevelData> = {}) => makeLevel(TILES, { objects: [CAR], parking: PARKING, ...overrides });

function world(seed = 1, data: unknown = lotLevel()): World {
  const level = parseLevel(data);
  const w = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn, exitFlow: level.exitFlow, budget: level.budget, parking: level.parking, seed });
  startRun(w);
  return w;
}
const drive = (forward: number, turn = 0): InputFrame => ({ moveX: 0, moveY: 0, drive: { forward, turn } });
const run = (w: World, seconds: number, input: InputFrame) => {
  const events: World['events'] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepWorld(w, input);
    events.push(...w.events);
  }
  return events;
};
const fell = (events: World['events']) => events.filter((e) => e.type === 'cargoFell').length;
/** Stand somewhere, cart and all, at rest. */
const put = (w: World, x: number, y: number) => {
  w.player.pos.x = w.player.prevPos.x = x;
  w.player.pos.y = w.player.prevPos.y = y;
  w.player.vel.x = w.player.vel.y = 0;
  w.lot!.lastVel.x = w.lot!.lastVel.y = 0;
};
const drop = (w: World, i: number, dx: number, dy: number) => {
  const c = w.lot!.cargo[i];
  c.state = 'loose';
  c.age = 2;
  c.vel.x = c.vel.y = 0;
  c.pos.x = w.player.pos.x + dx;
  c.pos.y = w.player.pos.y + dy;
  return c;
};

describe('the loaded cart', () => {
  it('starts in your hands with everything aboard, the kid on top', () => {
    const w = world();
    expect(heldCart(w)?.contents).toEqual(PARKING.load);
    expect(w.lot!.cargo).toHaveLength(5);
    expect(kidOf(w.lot!).itemId).toBeUndefined();
    expect(kidOf(w.lot!).name).toBe('Bjorn');
    expect(looseCargo(w.lot!)).toHaveLength(0);
  });

  it('loses nothing setting off, rolling flat out and coasting to a stop', () => {
    const w = world();
    expect(fell([...run(w, 4, drive(1)), ...run(w, 4, drive(0))])).toBe(0);
    expect(w.lot!.cargo.every((c) => slip(c) === 0)).toBe(true);
  });

  it('sheds things on a full emergency stop, but survives a dab of the brakes', () => {
    const hard = world();
    run(hard, 3, drive(1));
    expect(fell(run(hard, 1, drive(-1)))).toBeGreaterThan(0);

    const gentle = world();
    run(gentle, 3, drive(1));
    expect(fell([...run(gentle, 0.15, drive(-1)), ...run(gentle, 1, drive(0))])).toBe(0);
  });

  it('sheds things in a sharp turn at full speed, not in the same turn taken slowly', () => {
    const turnAt = (speed: number) => {
      const w = world();
      let n = 0;
      for (let i = 0; i < 4 / SIM_DT; i++) {
        const v = Math.hypot(w.player.vel.x, w.player.vel.y);
        stepWorld(w, drive(v < speed ? 1 : 0, i * SIM_DT > 2 && i * SIM_DT < 3.5 ? -1 : 0));
        n += fell(w.events);
      }
      return n;
    };
    expect(turnAt(CART_TUNING.maxSpeed)).toBeGreaterThan(0);
    expect(turnAt(1.2)).toBe(0);
  });

  it('settles back into place once you drive calmly', () => {
    const w = world();
    const c = w.lot!.cargo[0];
    c.off.x = c.home.x + 0.1;
    run(w, 1.5, drive(0));
    expect(slip(c)).toBe(0);
  });

  it('can lose the kid too, and you get them back by drawing up slowly', () => {
    const w = world();
    const kid = kidOf(w.lot!);
    kid.slide.y = 5;
    expect(run(w, 0.5, drive(0)).some((e) => e.type === 'cargoFell' && e.kid)).toBe(true);
    drop(w, 4, 0.7, 0);
    expect(run(w, 1, drive(0)).some((e) => e.type === 'cargoReloaded' && e.kid)).toBe(true);
    expect(kid.state).toBe('aboard');
  });

  it('you have to slow down to pick something up', () => {
    const w = world();
    run(w, 2.5, drive(1));
    const c = drop(w, 0, 0.8, -3);
    run(w, 1.2, drive(1));
    expect(c.state).toBe('loose');
  });
});

describe('the car key', () => {
  it("blinks your car's lights, a different car each time", () => {
    const w = world();
    expect(fobLit(w.lot!)).toBe(false);
    expect(run(w, SIM_DT, { ...drive(0), grab: true }).some((e) => e.type === 'fob')).toBe(true);
    const lit: boolean[] = [];
    for (let i = 0; i < 3 / SIM_DT; i++) {
      stepWorld(w, drive(0));
      lit.push(fobLit(w.lot!));
    }
    expect(lit.filter((on, i) => on && !lit[i - 1]).length).toBe(5);
    expect(lit.at(-1)).toBe(false);
    expect(heldCart(w)).toBeDefined(); // it doesn't let go of the cart

    const mine = new Set(Array.from({ length: 12 }, (_, seed) => world(seed, store06).lot!.mine));
    expect(mine.size).toBeGreaterThan(6);
  });
});

describe('getting home', () => {
  it('ends the run at your own car with the kid aboard; things left behind cost time', () => {
    const w = world();
    drop(w, 1, 3, 0);
    put(w, 16, 8);
    const done = run(w, 0.1, drive(0)).find((e) => e.type === 'runFinished');
    expect(w.outcome).toBe('home');
    expect(done?.type === 'runFinished' && done.penalty).toBe(LOT_TUNING.leftBehind);
  });

  it("won't leave without the kid", () => {
    const w = world();
    drop(w, 4, 3, 0);
    put(w, 16, 8);
    const events = run(w, 0.5, drive(0));
    expect(events.filter((e) => e.type === 'noKid')).toHaveLength(1);
    expect(w.phase).toBe('running');
  });

  it('nobody calls staff on you out here', () => {
    const level = parseLevel(store06);
    const w = createWorld({ grid: level.grid, playerSpawn: { x: 21.5, y: 47.5 }, exitFlow: level.exitFlow, parking: level.parking, npcGroups: [{ x: 21, y: 40, count: 5, speed: 0.3 }] });
    startRun(w);
    const events = run(w, 3, drive(1));
    expect(events.some((e) => e.type === 'bump')).toBe(true);
    expect(events.some((e) => e.type === 'strike')).toBe(false);
  });
});

describe('store 6', () => {
  it('is a big lot, full of cars, and yours is never near the doors', () => {
    const level = parseLevel(store06);
    expect(level.parking!.cars.length).toBeGreaterThan(80);
    for (let seed = 0; seed < 30; seed++) {
      const { lot, player } = world(seed, store06);
      const m = carCentre(lot!.cars[lot!.mine]);
      expect(Math.hypot(m.x - player.pos.x, m.y - player.pos.y)).toBeGreaterThanOrEqual(level.parking!.minDistance);
    }
  });

  it('the loader explains what is wrong with a lot', () => {
    const problems = (o: Partial<LevelData>) => {
      try {
        parseLevel(lotLevel(o));
        return '';
      } catch (e) {
        return e instanceof LevelError ? e.problems.join('\n') : String(e);
      }
    };
    expect(problems({})).toBe('');
    expect(problems({ objects: [{ ...CAR, x: 14 } as LevelObject] })).toMatch(/must be a shelving tile/);
    expect(problems({ objects: [] })).toMatch(/at least one car/);
    expect(problems({ parking: { load: ['BLÖRKA'], cargo: ['FLUMSA'] } })).toMatch(/bulky items[\s\S]*small or medium/);
    expect(problems({ ballpit: {} })).toMatch(/can't also be/);
  });
});
