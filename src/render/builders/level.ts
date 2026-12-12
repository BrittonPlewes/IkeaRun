import * as THREE from 'three';
import { DIR_VECTORS, Dir, Tile, flowAt, type DirKind } from '../../sim/grid';
import type { ParsedLevel } from '../../level/loader';
import { COLORS, ZONE_COLORS } from '../palette';
import { BoxBatch } from './batch';
import { buildDepartmentSigns, buildExitSigns } from './dept-signs';
import { buildDoors } from './doors';
import { buildLot } from './parking';
import { buildSaleDressing } from './sale';
import { addDisplayFurniture, addPlainRack, addPlainShelving } from './displays';
import { addProp } from './props';
import { buildCarpets } from './carpets';
import { FLOOR_PATTERN, floorTexture, type FloorPattern } from './textures';
import { buildWallPosters } from './wall-posters';
import { buildWalls } from './walls';
import { planCarpets, planWallPosters, wallCornerMask } from '../dressing';

import { WALL_HEIGHT } from './level-constants';

export { WALL_HEIGHT };

/** Build static store geometry from the level grid. Uses instancing: one draw call per tile type. */
/** nextStore: where the exit leads, signposted over it. */
export function buildLevel(level: ParsedLevel, nextStore?: string): THREE.Group {
  const { grid, data } = level;
  const group = new THREE.Group();
  group.name = 'level';

  const cells = { floor: [] as number[], wall: [] as number[], shelf: [] as number[], arrow: [] as number[], exit: [] as number[] };
  // Entrance doors are solid to the sim, but drawn as a doorway (floor and doors, no wall block).
  const entrances = new Set(level.entrances.map((e) => e.row * grid.width + e.col));
  for (let i = 0; i < grid.width * grid.height; i++) {
    const t = grid.tiles[i];
    if (t === Tile.Wall && !entrances.has(i)) cells.wall.push(i);
    else if (!data.zoneDefs[grid.zoneIds[grid.zones[i]]].balls) cells.floor.push(i); // (the ball pit has its own, sunken)
    if (t === Tile.Shelf) cells.shelf.push(i);
    if (t === Tile.Exit) cells.exit.push(i);
    if (grid.flow[i] !== Dir.None) cells.arrow.push(i);
  }

  const zoneDefOf = (i: number) => data.zoneDefs[grid.zoneIds[grid.zones[i]]];
  const zoneColors = (i: number) => ZONE_COLORS[zoneDefOf(i).palette];
  const colOf = (i: number) => i % grid.width;
  const rowOf = (i: number) => Math.floor(i / grid.width);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();

  // Floor: checkerboard in each zone's two floor tones, with a subtle pattern
  // per department (planks, tiles, concrete). Rounded wall corners leave a
  // bit of floor showing, so those wall tiles get floor too, borrowed from a neighbour.
  const patternOf = (i: number): FloorPattern => (zoneDefOf(i).shelving === 'rack' ? 'concrete' : FLOOR_PATTERN[zoneDefOf(i).palette]);
  const floorTiles: { i: number; src: number }[] = cells.floor.map((i) => ({ i, src: i }));
  for (const i of cells.wall) {
    if (!wallCornerMask(grid, colOf(i), rowOf(i))) continue;
    const src = [i - 1, i + 1, i - grid.width, i + grid.width].find((j) => j >= 0 && j < grid.tiles.length && grid.tiles[j] !== Tile.Wall && Math.abs(colOf(j) - colOf(i)) <= 1);
    if (src !== undefined) floorTiles.push({ i, src });
  }
  const byPattern = new Map<FloorPattern, { i: number; src: number }[]>();
  for (const t of floorTiles) {
    const pat = patternOf(t.src);
    byPattern.set(pat, [...(byPattern.get(pat) ?? []), t]);
  }
  const floorGeo = new THREE.BoxGeometry(1, 0.1, 1);
  for (const [pat, tiles] of byPattern) {
    const floor = instanced(floorGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, map: floorTexture(pat) }), tiles.length, { receive: true });
    tiles.forEach(({ i, src }, k) => {
      m.makeTranslation(colOf(i) + 0.5, -0.05, rowOf(i) + 0.5);
      floor.setMatrixAt(k, m);
      const z = zoneColors(src);
      const isExit = grid.tiles[src] === Tile.Exit;
      floor.setColorAt(k, color.setHex(isExit ? COLORS.exit : (colOf(i) + rowOf(i)) % 2 ? z.floorA : z.floorB));
    });
    group.add(floor);
  }

  group.add(buildWalls(grid, cells.wall));
  if (level.parking) {
    group.add(buildLot(level));
  } else {
    group.add(buildCarpets(planCarpets(level)));
    group.add(buildWallPosters(planWallPosters(level)));
  }

  // Shelving tiles: stocked ones get their display (pedestal, shelf unit, bin,
  // floor platform); the rest are open shelving with filler that isn't for sale.
  // Room furniture (props) covers some shelving tiles too.
  const displays = new Map(level.shelves.map((s) => [s.row * grid.width + s.col, s.display]));
  const furniture = new BoxBatch();
  const propMeshes = new THREE.Group();
  const underProps = new Set<number>();
  // Parked cars stand on shelving tiles too.
  for (const b of level.bays) if (b.car) for (let r = b.y; r < b.y + b.h; r++) for (let c = b.x; c < b.x + b.w; c++) underProps.add(r * grid.width + c);
  for (const prop of level.props) {
    addProp(furniture, propMeshes, prop, zoneColors(prop.row * grid.width + prop.col));
    for (let r = prop.row; r < prop.row + prop.h; r++) for (let c = prop.col; c < prop.col + prop.w; c++) underProps.add(r * grid.width + c);
  }
  for (const i of cells.shelf) {
    const style = displays.get(i);
    if (style) addDisplayFurniture(furniture, style, colOf(i) + 0.5, rowOf(i) + 0.5, zoneColors(i));
    else if (underProps.has(i)) continue;
    else if (data.zoneDefs[grid.zoneIds[grid.zones[i]]].shelving === 'rack') addPlainRack(furniture, colOf(i) + 0.5, rowOf(i) + 0.5, i + 1);
    else addPlainShelving(furniture, colOf(i) + 0.5, rowOf(i) + 0.5, zoneColors(i), i + 1);
  }
  group.add(furniture.build(), propMeshes);
  group.add(buildDepartmentSigns(level));
  if (nextStore) group.add(buildExitSigns(level, nextStore));

  // One-way arrows painted on the floor.
  const arrowMat = new THREE.MeshBasicMaterial({ color: COLORS.arrow, transparent: true, opacity: 0.55, depthWrite: false });
  const arrows = instanced(arrowGeometry(), arrowMat, cells.arrow.length, {});
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  cells.arrow.forEach((i, k) => {
    const [dx, dy] = DIR_VECTORS[flowAt(grid, colOf(i), rowOf(i)) as DirKind];
    q.setFromAxisAngle(up, -Math.atan2(dy, dx));
    m.compose(new THREE.Vector3(colOf(i) + 0.5, 0.01, rowOf(i) + 0.5), q, one);
    arrows.setMatrixAt(k, m);
  });
  group.add(arrows);

  // Open double doors at the exit; closed ones where you came in.
  group.add(buildDoors(level));
  // Sale day: banners everywhere, and the start and finish lines.
  if (level.sale) group.add(buildSaleDressing(level));

  return group;
}

function arrowGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.3, 0);
  s.lineTo(0.02, 0.24);
  s.lineTo(0.02, 0.1);
  s.lineTo(-0.28, 0.1);
  s.lineTo(-0.28, -0.1);
  s.lineTo(0.02, -0.1);
  s.lineTo(0.02, -0.24);
  s.closePath();
  const geo = new THREE.ShapeGeometry(s);
  geo.rotateX(-Math.PI / 2); // lie flat; shape +x stays world +x
  return geo;
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, opts: { cast?: boolean; receive?: boolean }): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(count, 1));
  mesh.count = count;
  mesh.castShadow = !!opts.cast;
  mesh.receiveShadow = !!opts.receive;
  return mesh;
}
