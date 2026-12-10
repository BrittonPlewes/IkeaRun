import { describe, expect, it } from 'vitest';
import { toWorldInput } from '../src/input/camera-relative';
import store01 from '../src/level/levels/store-01.json';
import store02 from '../src/level/levels/store-02.json';
import store03 from '../src/level/levels/store-03.json';
import { parseLevel } from '../src/level/loader';
import { aisleAt, computeSmoothAisle, sampleAisleAngle } from '../src/sim/aisle';
import { AisleCamera, CAMERA_TUNING, shortestAngle, smoothDampAngle } from '../src/render/camera';
import { Dir } from '../src/sim/grid';
import { parse } from './helpers';

describe('aisle field', () => {
  it('fills walkable tiles with the nearest arrow direction', () => {
    const { grid } = parse(['######', '#P...#', '#.>>v#', '#...E#', '######']);
    expect(aisleAt(grid, 1, 1)).toBe(Dir.E);
    expect(aisleAt(grid, 4, 3)).toBe(Dir.S);
    expect(aisleAt(grid, 0, 0)).toBe(Dir.None); // wall
  });

  it('does not leak through walls', () => {
    const { grid } = parse(['#####', '#P>E#', '#####', '#...#', '#####']);
    expect(aisleAt(grid, 1, 3)).toBe(Dir.None);
  });

  it('follows the snake through the shipped store', () => {
    const { grid } = parseLevel(store01);
    expect(aisleAt(grid, 12, 2)).toBe(Dir.E); // living room aisle
    expect(aisleAt(grid, 36, 8)).toBe(Dir.S); // corner down into bedroom
    expect(aisleAt(grid, 15, 12)).toBe(Dir.W); // bedroom runs back west
    expect(aisleAt(grid, 20, 19)).toBe(Dir.E); // kitchen runs east to the exit
  });
});

describe('camera-relative input', () => {
  const close = (a: { moveX: number; moveY: number }, x: number, y: number) => {
    expect(a.moveX).toBeCloseTo(x, 6);
    expect(a.moveY).toBeCloseTo(y, 6);
  };

  it('forward follows the camera direction', () => {
    close(toWorldInput({ forward: 1, right: 0 }, 0), 1, 0); // facing east
    close(toWorldInput({ forward: 1, right: 0 }, Math.PI / 2), 0, 1); // facing south
    close(toWorldInput({ forward: 1, right: 0 }, -Math.PI / 2), 0, -1); // facing north
  });

  it('right is screen-right', () => {
    close(toWorldInput({ forward: 0, right: 1 }, -Math.PI / 2), 1, 0); // facing north: right is east
    close(toWorldInput({ forward: 0, right: 1 }, 0), 0, 1); // facing east: right is south
  });
});

describe('smoothed aisle direction', () => {
  const { grid } = parseLevel(store01);
  const field = computeSmoothAisle(grid);
  const deg = (a: number | null) => (a === null ? null : (a * 180) / Math.PI);

  it('points straight down a long aisle', () => {
    expect(deg(sampleAisleAngle(grid, field, 15.5, 3.5))).toBeCloseTo(0, 0); // living room, east
  });

  it('turns gradually, not in one jump, approaching a corner', () => {
    // Walk east along the living room aisle toward the turn south at column 36.
    const angles: number[] = [];
    for (let x = 28; x <= 36.5; x += 0.25) angles.push(deg(sampleAisleAngle(grid, field, x, 3.5))!);
    const steps = angles.slice(1).map((a, i) => Math.abs(a - angles[i]));
    expect(Math.abs(angles[0])).toBeLessThan(15); // only just starting to turn
    expect(angles[angles.length - 1]).toBeGreaterThan(30); // has swung toward south (+90)
    expect(Math.max(...steps)).toBeLessThan(15); // no big jumps per quarter tile
  });
});

describe('smoothDampAngle', () => {
  it('eases in: the first frame moves much less than exponential easing would', () => {
    let s = { value: 0, velocity: 0 };
    s = smoothDampAngle(s.value, Math.PI / 2, s.velocity, 0.7, 1 / 60);
    const exponential = (Math.PI / 2) * (1 - Math.exp(-3 / 60));
    expect(s.value).toBeGreaterThan(0);
    expect(s.value).toBeLessThan(exponential * 0.5);
  });

  it('settles on the target across the ±180° wrap', () => {
    let s = { value: Math.PI * 0.9, velocity: 0 };
    for (let i = 0; i < 300; i++) s = smoothDampAngle(s.value, -Math.PI * 0.9, s.velocity, 0.7, 1 / 60);
    expect(Math.abs(shortestAngle(s.value, -Math.PI * 0.9))).toBeLessThan(1e-3);
  });
});

describe('camera follows the general direction of each row', () => {
  const deg = (a: number | null) => (a === null ? NaN : (a * 180) / Math.PI);

  it("store-02's showroom wiggles up and down, but the camera keeps facing east, only tilting", () => {
    const { grid } = parseLevel(store02);
    const field = computeSmoothAisle(grid);
    // The first department: up column 5, east along row 2, down column 16, east along row 8, up again...
    const spots = [[5.5, 5.5], [10.5, 2.5], [16.5, 5.5], [22.5, 8.5], [27.5, 5.5], [33.5, 2.5]];
    for (const [x, y] of spots) {
      const a = deg(sampleAisleAngle(grid, field, x, y));
      expect(Math.abs(a)).toBeLessThan(30);
    }
  });

  it('swings round once through a U-turn between rows, without jumps', () => {
    const { grid } = parseLevel(store01);
    const field = computeSmoothAisle(grid);
    // Down the connector at column 36 from the living room (east) to the bedroom (west).
    const angles: number[] = [];
    for (let y = 3.5; y <= 10.5; y += 0.25) angles.push(deg(sampleAisleAngle(grid, field, 36.5, y)));
    const steps = angles.slice(1).map((a, i) => Math.abs(shortestAngle((angles[i] * Math.PI) / 180, (a * Math.PI) / 180) * (180 / Math.PI)));
    expect(Math.max(...steps)).toBeLessThan(20);
    expect(Math.abs(shortestAngle(0, (angles[angles.length - 1] * Math.PI) / 180))).toBeGreaterThan(Math.PI / 2); // facing back west by the end
  });

  it("store-03's warehouse is one aisle: the camera faces the same way in every row", () => {
    const level = parseLevel(store03);
    const { grid } = level;
    const field = computeSmoothAisle(grid, [{ zone: 'W', dir: level.data.zoneDefs.W.singleAisle === 'e' ? Dir.E : Dir.S }]);
    // Middle of each warehouse aisle, both ends: rows run east, west, east.
    for (const [x, y] of [[8.5, 20.5], [38.5, 20.5], [38.5, 25.5], [8.5, 25.5], [8.5, 30.5], [40.5, 30.5]]) {
      expect(deg(sampleAisleAngle(grid, field, x, y))).toBeCloseTo(0, 0); // looking east, down the length of the racks
    }
    // The bedroom upstairs still follows its own row (west).
    expect(Math.abs(Math.abs(deg(sampleAisleAngle(grid, field, 20.5, 13.5))) - 180)).toBeLessThan(20);
  });
});

describe('camera lead', () => {
  const settle = (leadX: number, leadZ: number) => {
    const cam = new AisleCamera(16 / 9);
    for (let i = 0; i < 600; i++) cam.update(10, 10, 0, 1 / 60, leadX, leadZ); // camera faces east
    return cam.focus.x - 10;
  };

  it('shifts the view toward where you are heading', () => {
    expect(settle(0, 0)).toBeCloseTo(0, 2);
    expect(settle(2, 0)).toBeCloseTo(2, 1);
  });

  it('shifts further when you head back toward the camera, where there is less to see', () => {
    expect(settle(-2, 0)).toBeCloseTo(-2 * CAMERA_TUNING.leadBackBoost, 1);
  });

  it('never shifts more than the cap', () => {
    expect(Math.abs(settle(-20, 0))).toBeCloseTo(CAMERA_TUNING.leadMax, 1);
  });
});
