import { describe, expect, it } from 'vitest';
import { toWorldInput } from '../src/input/camera-relative';
import store01 from '../src/level/levels/store-01.json';
import { parseLevel } from '../src/level/loader';
import { aisleAt, computeSmoothAisle, sampleAisleAngle } from '../src/sim/aisle';
import { shortestAngle, smoothDampAngle } from '../src/render/camera';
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
    expect(angles[0]).toBeCloseTo(0, 0);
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
