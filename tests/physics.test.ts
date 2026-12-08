import { describe, expect, it } from 'vitest';
import store01 from '../src/level/levels/store-01.json';
import { parseLevel } from '../src/level/loader';
import { isSolid } from '../src/sim/grid';
import type { InputFrame } from '../src/sim/input';
import { createWorld, stepWorld, type World } from '../src/sim/world';
import { parse } from './helpers';

const run = (world: World, input: InputFrame, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) stepWorld(world, input);
};

const worldFrom = (tiles: string[]) => {
  const l = parse(tiles);
  return createWorld({ grid: l.grid, playerSpawn: l.playerSpawn });
};

describe('player movement', () => {
  it('accelerates and moves in the input direction', () => {
    const w = worldFrom(['##########', '#P......E#', '##########']);
    run(w, { moveX: 1, moveY: 0 }, 0.5);
    expect(w.player.pos.x).toBeGreaterThan(2.5);
    expect(w.player.pos.y).toBeCloseTo(1.5, 5);
  });

  it('stops against a wall and never overlaps it', () => {
    const w = worldFrom(['#####', '#P.E#', '#####']);
    run(w, { moveX: -1, moveY: 0 }, 2);
    expect(w.player.pos.x).toBeCloseTo(1 + w.player.radius, 3);
    expect(w.player.vel.x).toBeCloseTo(0, 5);
  });

  it('cannot pass through shelving even when pushing diagonally', () => {
    const w = worldFrom(['#######', '#P....#', '#.===.#', '#....E#', '#######']);
    run(w, { moveX: 0.6, moveY: 0.8 }, 3);
    const p = w.player;
    for (const [dx, dy] of [[0, 0], [p.radius * 0.99, 0], [-p.radius * 0.99, 0], [0, p.radius * 0.99], [0, -p.radius * 0.99]]) {
      expect(isSolid(w.grid, Math.floor(p.pos.x + dx), Math.floor(p.pos.y + dy))).toBe(false);
    }
  });

  it('can walk through a secret passage', () => {
    const w = worldFrom(['#####', '#.P.#', '#dsd#', '#.E.#', '#####']);
    run(w, { moveX: 0, moveY: 1 }, 2);
    expect(w.player.pos.y).toBeGreaterThan(3);
  });

  it('emits a zone event on entering a zone', () => {
    const w = worldFrom(['#####', '#PE##', '#####']);
    stepWorld(w, { moveX: 0, moveY: 0 });
    expect(w.events).toContainEqual({ type: 'zoneEntered', zoneId: 'A' });
  });

  it('is deterministic', () => {
    const level = parseLevel(store01);
    const a = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn });
    const b = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn });
    const script: InputFrame[] = [{ moveX: 1, moveY: 0 }, { moveX: 0.7, moveY: 0.7 }, { moveX: 0, moveY: 1 }];
    for (const w of [a, b]) for (const input of script) run(w, input, 1.3);
    expect(a.player.pos).toEqual(b.player.pos);
  });
});
