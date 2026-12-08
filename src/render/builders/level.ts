import * as THREE from 'three';
import { DIR_VECTORS, Dir, Tile, flowAt, type DirKind } from '../../sim/grid';
import type { ParsedLevel } from '../../level/loader';
import { COLORS, ZONE_COLORS } from '../palette';
import { BoxBatch } from './batch';
import { buildDepartmentSigns } from './dept-signs';
import { addDisplayFurniture, addPlainShelving } from './displays';
import { addProp } from './props';

import { WALL_HEIGHT } from './level-constants';

export { WALL_HEIGHT };

/** Build static store geometry from the level grid. Uses instancing: one draw call per tile type. */
export function buildLevel(level: ParsedLevel): THREE.Group {
  const { grid, data } = level;
  const group = new THREE.Group();
  group.name = 'level';

  const cells = { floor: [] as number[], wall: [] as number[], shelf: [] as number[], arrow: [] as number[], exit: [] as number[] };
  for (let i = 0; i < grid.width * grid.height; i++) {
    const t = grid.tiles[i];
    if (t === Tile.Wall) cells.wall.push(i);
    else cells.floor.push(i);
    if (t === Tile.Shelf) cells.shelf.push(i);
    if (t === Tile.Exit) cells.exit.push(i);
    if (grid.flow[i] !== Dir.None) cells.arrow.push(i);
  }

  const zoneColors = (i: number) => ZONE_COLORS[data.zoneDefs[grid.zoneIds[grid.zones[i]]].palette];
  const colOf = (i: number) => i % grid.width;
  const rowOf = (i: number) => Math.floor(i / grid.width);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();

  // Floor: checkerboard in each zone's two floor tones.
  const floor = instanced(new THREE.BoxGeometry(1, 0.1, 1), lambert(0xffffff), cells.floor.length, { receive: true });
  cells.floor.forEach((i, k) => {
    m.makeTranslation(colOf(i) + 0.5, -0.05, rowOf(i) + 0.5);
    floor.setMatrixAt(k, m);
    const z = zoneColors(i);
    const isExit = grid.tiles[i] === Tile.Exit;
    floor.setColorAt(k, color.setHex(isExit ? COLORS.exit : (colOf(i) + rowOf(i)) % 2 ? z.floorA : z.floorB));
  });
  group.add(floor);

  const walls = instanced(new THREE.BoxGeometry(1, WALL_HEIGHT, 1), lambert(COLORS.wall), cells.wall.length, { cast: true, receive: true });
  cells.wall.forEach((i, k) => {
    walls.setMatrixAt(k, m.makeTranslation(colOf(i) + 0.5, WALL_HEIGHT / 2, rowOf(i) + 0.5));
  });
  group.add(walls);

  // Shelving tiles: stocked ones get their display (pedestal, shelf unit, bin,
  // floor platform); the rest are open shelving with filler that isn't for sale.
  // Room furniture (props) covers some shelving tiles too.
  const displays = new Map(level.shelves.map((s) => [s.row * grid.width + s.col, s.display]));
  const furniture = new BoxBatch();
  const propMeshes = new THREE.Group();
  const underProps = new Set<number>();
  for (const prop of level.props) {
    addProp(furniture, propMeshes, prop, zoneColors(prop.row * grid.width + prop.col));
    for (let r = prop.row; r < prop.row + prop.h; r++) for (let c = prop.col; c < prop.col + prop.w; c++) underProps.add(r * grid.width + c);
  }
  for (const i of cells.shelf) {
    const style = displays.get(i);
    if (style) addDisplayFurniture(furniture, style, colOf(i) + 0.5, rowOf(i) + 0.5, zoneColors(i));
    else if (!underProps.has(i)) addPlainShelving(furniture, colOf(i) + 0.5, rowOf(i) + 0.5, zoneColors(i), i + 1);
  }
  group.add(furniture.build(), propMeshes);
  group.add(buildDepartmentSigns(level));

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

  // Exit marker: a little arch.
  for (const i of cells.exit) group.add(buildExitArch(colOf(i), rowOf(i)));

  return group;
}

function buildExitArch(col: number, row: number): THREE.Group {
  const g = new THREE.Group();
  const mat = lambert(COLORS.exit);
  const postGeo = new THREE.BoxGeometry(0.15, 1.6, 0.15);
  const a = new THREE.Mesh(postGeo, mat);
  const b = new THREE.Mesh(postGeo, mat);
  a.position.set(0, 0.8, -0.45);
  b.position.set(0, 0.8, 0.45);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 1.05), mat);
  top.position.set(0, 1.6, 0);
  for (const mesh of [a, b, top]) mesh.castShadow = true;
  g.add(a, b, top);
  g.position.set(col + 0.5, 0, row + 0.5);
  return g;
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

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, opts: { cast?: boolean; receive?: boolean }): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(count, 1));
  mesh.count = count;
  mesh.castShadow = !!opts.cast;
  mesh.receiveShadow = !!opts.receive;
  return mesh;
}
