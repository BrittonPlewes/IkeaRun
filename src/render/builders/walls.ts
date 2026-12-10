import * as THREE from 'three';
import type { Grid } from '../../sim/grid';
import { CORNER, wallCornerMask } from '../dressing';
import { COLORS } from '../palette';
import { WALL_HEIGHT } from './level-constants';
import { wallTexture } from './textures';

export const WALL_STYLE = {
  /** Radius of rounded outside corners, in tiles. */
  cornerRadius: 0.3,
  curveSegments: 5,
} as const;

/**
 * A flat rounded rectangle in the ground plane, as a Shape whose (x, y) is
 * world (x, -z), ready to extrude upward. radii: NW, NE, SE, SW (−z is north).
 */
export function roundedRectShape(x0: number, z0: number, x1: number, z1: number, radii: readonly [number, number, number, number]): THREE.Shape {
  const corners: [number, number][] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const shape = new THREE.Shape();
  corners.forEach(([cx, cz], i) => {
    const [px, pz] = corners[(i + 3) % 4];
    const [nx, nz] = corners[(i + 1) % 4];
    const r = radii[i];
    const towards = (tx: number, tz: number): [number, number] => {
      const len = Math.hypot(tx - cx, tz - cz);
      return [cx + ((tx - cx) / len) * r, cz + ((tz - cz) / len) * r];
    };
    const [ax, az] = towards(px, pz);
    if (i === 0) shape.moveTo(ax, -az);
    else shape.lineTo(ax, -az);
    if (r > 0) {
      const [bx, bz] = towards(nx, nz);
      // Quarter circle through the corner (control points at 0.55 of r give a near-circular arc).
      const k = 0.5523;
      shape.bezierCurveTo(ax + (cx - ax) * k, -(az + (cz - az) * k), bx + (cx - bx) * k, -(bz + (cz - bz) * k), bx, -bz);
    }
  });
  shape.closePath();
  return shape;
}

/** Extrude a ground-plane shape up to `height`; returns geometry with y up, caps in group 0, sides in group 1. */
export function extrudeUp(shape: THREE.Shape, height: number, curveSegments: number = WALL_STYLE.curveSegments): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments });
  geo.rotateX(-Math.PI / 2); // extrusion depth → +y; shape y (= −z) → world z
  return geo;
}

/**
 * Wall-side UVs: u along the wall in tiles (offset so each tile is 0..1),
 * v from floor 0 to top 1. Caps get plain ground-plane UVs.
 */
function wallUVs(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    if (Math.abs(ny) > 0.5) uv.setXY(i, x + 0.5, z + 0.5);
    else uv.setXY(i, (Math.abs(nx) > Math.abs(nz) ? z : x) + 0.5, y / WALL_HEIGHT);
  }
  uv.needsUpdate = true;
}

const wallGeoCache = new Map<number, THREE.BufferGeometry>();
function wallGeometry(mask: number): THREE.BufferGeometry {
  let geo = wallGeoCache.get(mask);
  if (!geo) {
    const R = WALL_STYLE.cornerRadius;
    const r = (bit: number) => (mask & bit ? R : 0);
    geo = extrudeUp(roundedRectShape(-0.5, -0.5, 0.5, 0.5, [r(CORNER.NW), r(CORNER.NE), r(CORNER.SE), r(CORNER.SW)]), WALL_HEIGHT);
    wallGeoCache.set(mask, geo);
  }
  return geo;
}

/**
 * All the store's walls: one instanced mesh per corner shape (at most 16),
 * textured sides, plain bright tops.
 */
export function buildWalls(grid: Grid, wallTiles: readonly number[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'walls';
  const sideMat = new THREE.MeshLambertMaterial({ color: COLORS.wall, map: wallTexture() });
  const topMat = new THREE.MeshLambertMaterial({ color: COLORS.wallTop });
  const byMask = new Map<number, number[]>();
  for (const i of wallTiles) {
    const mask = wallCornerMask(grid, i % grid.width, Math.floor(i / grid.width));
    byMask.set(mask, [...(byMask.get(mask) ?? []), i]);
  }
  const m = new THREE.Matrix4();
  for (const [mask, tiles] of byMask) {
    const geo = wallGeometry(mask);
    if (!geo.userData.uvDone) {
      wallUVs(geo);
      geo.userData.uvDone = true;
    }
    const mesh = new THREE.InstancedMesh(geo, [topMat, sideMat], tiles.length);
    mesh.castShadow = mesh.receiveShadow = true;
    tiles.forEach((i, k) => mesh.setMatrixAt(k, m.makeTranslation((i % grid.width) + 0.5, 0, Math.floor(i / grid.width) + 0.5)));
    group.add(mesh);
  }
  return group;
}
