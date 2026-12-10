import { describe, expect, it } from 'vitest';
import { isBulky } from '../src/level/catalog';
import { DECOYS_PER_SECRET, LevelError, parseLevel } from '../src/level/loader';
import store01 from '../src/level/levels/store-01.json';
import store02 from '../src/level/levels/store-02.json';
import store03 from '../src/level/levels/store-03.json';
import type { LevelObject } from '../src/level/schema';
import { findDepartmentEntrances } from '../src/render/builders/dept-signs';
import { Tile, isSolid } from '../src/sim/grid';
import { SIM_DT, createWorld, stepWorld } from '../src/sim/world';
import { makeLevel, parse } from './helpers';

const problemsOf = (tiles: string[], objects: LevelObject[] = []): string => {
  try {
    parse(tiles, { objects });
    return '';
  } catch (e) {
    if (e instanceof LevelError) return e.problems.join('\n');
    throw e;
  }
};

describe('decoys', () => {
  it('are solid, and look like secrets to the loader', () => {
    const { grid, disguises } = parse(['#####', '#.P.#', '#dsd#', '#.E.#', '#####']);
    expect(isSolid(grid, 1, 2)).toBe(true);
    expect(isSolid(grid, 2, 2)).toBe(false);
    expect(disguises).toHaveLength(3);
    expect(new Set(disguises.map((d) => d.look))).toEqual(new Set(['curtain']));
  });

  it('go "thud" once when you push into one', () => {
    const level = parse(['#####', '#.P.#', '#dsd#', '#.E.#', '#####']);
    const w = createWorld({ grid: level.grid, playerSpawn: level.playerSpawn });
    w.player.pos.x = 1.5;
    w.player.prevPos.x = 1.5;
    const thuds = [];
    for (let i = 0; i < Math.round(1 / SIM_DT); i++) {
      stepWorld(w, { moveX: 0, moveY: 1 });
      thuds.push(...w.events.filter((e) => e.type === 'thud'));
    }
    expect(thuds).toEqual([{ type: 'thud', col: 1, row: 2 }]);
    expect(w.player.pos.y).toBeLessThan(2); // still on the near side
  });

  it(`a level needs ${DECOYS_PER_SECRET} decoys per secret`, () => {
    expect(problemsOf(['#####', '#.P.#', '##s##', '#.E.#', '#####'])).toMatch(new RegExp(`need at least ${DECOYS_PER_SECRET} decoy`));
    expect(problemsOf(['#####', '#.P.#', '#dsd#', '#.E.#', '#####'])).toBe('');
  });

  it('must be reachable from somewhere', () => {
    expect(problemsOf(['d####', '#.P.#', '#.d.#', '#.E.#', '#####'])).toMatch(/decoy at \(0, 0\) can't be reached/);
  });

  it('take their look from the zone, unless overridden', () => {
    const data = makeLevel(['#####', '#.P.#', '#dsd#', '#.E.#', '#####'], {
      objects: [{ type: 'disguise', x: 3, y: 2, look: 'door' }],
    });
    data.zoneDefs.A.disguise = 'wardrobe';
    const looks = parseLevel(data).disguises.map((d) => d.look);
    expect(looks).toEqual(['wardrobe', 'wardrobe', 'door']);
  });
});

describe('props', () => {
  const ROOM = ['######', '#==..#', '#P...E', '######'];
  it('stand on shelving tiles, or on floor if flat', () => {
    const { props } = parse(ROOM, {
      objects: [
        { type: 'prop', x: 1, y: 1, kind: 'sofa', w: 2, facing: 's' },
        { type: 'prop', x: 3, y: 1, kind: 'rug', w: 2 },
      ],
    });
    expect(props.map((p) => [p.kind, p.w, p.h, p.facing])).toEqual([
      ['sofa', 2, 1, 's'],
      ['rug', 2, 1, 's'],
    ]);
  });

  it('reject bad placement, overlaps and unknown kinds', () => {
    const text = problemsOf(ROOM, [
      { type: 'prop', x: 3, y: 1, kind: 'sofa' },
      { type: 'prop', x: 1, y: 1, kind: 'piano' },
      { type: 'shelf', x: 1, y: 1, stock: ['BLÖRKA'] },
      { type: 'prop', x: 1, y: 1, kind: 'bed', w: 2 },
      { type: 'prop', x: 2, y: 2, kind: 'rug', facing: 'up' },
    ]);
    expect(text).toMatch(/sofa\) at \(3, 1\) covers \(3, 1\), which must be a shelving tile/);
    expect(text).toMatch(/piano.*unknown kind/);
    expect(text).toMatch(/bed\) at \(1, 1\) overlaps a display/);
    expect(text).toMatch(/unknown facing "up"/);
  });
});

describe('shipped stores', () => {
  for (const [name, raw] of [['store-01', store01], ['store-02', store02], ['store-03', store03]] as const) {
    it(`${name} loads, with enough decoys to hide its shortcuts`, () => {
      const level = parseLevel(raw);
      const count = (t: number) => level.grid.tiles.filter((x) => x === t).length;
      expect(count(Tile.Secret)).toBeGreaterThan(0);
      expect(count(Tile.Decoy)).toBeGreaterThanOrEqual(count(Tile.Secret) * DECOYS_PER_SECRET);
    });
  }

  it('store-03 has carts, bulky items on the list, and labelled warehouse racks', () => {
    const level = parseLevel(store03);
    expect(level.carts.length).toBeGreaterThanOrEqual(3);
    expect(level.data.shoppingList.filter(isBulky).length).toBeGreaterThanOrEqual(2);
    expect(level.shelves.filter((s) => s.display === 'rack' && s.label).length).toBeGreaterThan(5);
  });

  it('store-02 is a furnished showroom with signposted departments', () => {
    const level = parseLevel(store02);
    const kinds = new Set(level.props.map((p) => p.kind));
    for (const k of ['sofa', 'bed', 'wardrobe', 'counter', 'dining']) expect(kinds).toContain(k);
    const entrances = findDepartmentEntrances(level).map((e) => level.data.zoneDefs[e.zone].name);
    expect(entrances).toEqual(['Sovrum', 'Kök']);
  });
});
