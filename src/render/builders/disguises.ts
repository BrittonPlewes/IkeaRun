import * as THREE from 'three';
import type { DisguiseLook } from '../../level/props';
import { COLORS } from '../palette';
import { WALL_HEIGHT } from './level-constants';

/**
 * Secret passages and decoys share these models exactly; the only difference
 * is that a real passage opens when you step into it. Models are built with
 * the passage running along local z (you walk through along z) and spanning
 * local x; the caller rotates them into place.
 */

const matCache = new Map<number, THREE.Material>();
const mat = (color: number) => {
  let m = matCache.get(color);
  if (!m) matCache.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
};

export const DISGUISE_COLORS = {
  wardrobe: 0xfffaf2,
  wardrobeDoor: 0xe8dcc8,
  knob: 0x2b2d42,
  doorFrame: 0xfffaf2,
  door: 0xc8a27a,
  plate: 0xef476f,
} as const;

/** Things the view animates. */
export interface DisguiseParts {
  /** Swing open: each leaf rotates about its hinge by sign * angle. */
  leaves: { pivot: THREE.Object3D; sign: number }[];
  /** Slide apart: curtain halves move outward. */
  drapes: { mesh: THREE.Object3D; side: number }[];
}

export function buildDisguise(look: DisguiseLook): { group: THREE.Group; parts: DisguiseParts } {
  const group = new THREE.Group();
  group.name = `disguise:${look}`;
  const parts: DisguiseParts = { leaves: [], drapes: [] };
  switch (look) {
    case 'curtain':
      buildCurtain(group, parts);
      break;
    case 'wardrobe':
      buildWardrobe(group, parts);
      break;
    case 'door':
      buildDoor(group, parts);
      break;
  }
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  return { group, parts };
}

const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  return m;
};

function buildCurtain(g: THREE.Group, parts: DisguiseParts): void {
  const h = WALL_HEIGHT;
  g.add(box(1, 0.1, 0.12, COLORS.curtainRod, 0, h - 0.05, 0));
  for (const side of [-1, 1]) {
    // Pivot at the rod so a rattle swings the drape like cloth.
    const hang = new THREE.Group();
    hang.position.set(side * 0.25, h - 0.08, 0);
    const cloth = box(0.52, h * 0.88, 0.08, COLORS.curtain, 0, -h * 0.44, 0);
    // A couple of folds so it reads as fabric.
    for (const fx of [-0.13, 0.13]) hang.add(box(0.05, h * 0.88, 0.1, COLORS.curtainFold, fx, -h * 0.44, 0));
    hang.add(cloth);
    g.add(hang);
    parts.drapes.push({ mesh: hang, side });
  }
}

/** A wardrobe filling the tile; double doors on both faces. Also used as an ordinary bedroom prop. */
export function buildWardrobe(g: THREE.Group, parts?: DisguiseParts): void {
  const C = DISGUISE_COLORS;
  const h = 1.35;
  const depth = 0.9;
  // Carcass as panels (sides + top + plinth), so a real passage can be walked through.
  g.add(box(0.06, h, depth, C.wardrobe, -0.47, h / 2, 0));
  g.add(box(0.06, h, depth, C.wardrobe, 0.47, h / 2, 0));
  g.add(box(1, 0.06, depth, C.wardrobe, 0, h - 0.03, 0));
  g.add(box(0.88, 0.04, 0.04, C.wardrobe, 0, h - 0.12, 0)); // hanging rail
  for (const face of [-1, 1]) {
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(side * 0.44, 0, face * (depth / 2 - 0.02));
      const door = box(0.43, h - 0.12, 0.03, C.wardrobeDoor, -side * 0.215, (h - 0.12) / 2 + 0.04, 0);
      const knob = box(0.03, 0.12, 0.04, C.knob, -side * 0.39, h * 0.5, face * 0.02);
      hinge.add(door, knob);
      g.add(hinge);
      parts?.leaves.push({ pivot: hinge, sign: side * face });
    }
  }
}

function buildDoor(g: THREE.Group, parts: DisguiseParts): void {
  const C = DISGUISE_COLORS;
  const h = WALL_HEIGHT;
  // Frame flush with the wall, door leaf hinged on one side.
  g.add(box(0.12, h, 1, C.doorFrame, -0.44, h / 2, 0));
  g.add(box(0.12, h, 1, C.doorFrame, 0.44, h / 2, 0));
  g.add(box(1, 0.22, 1, C.doorFrame, 0, h - 0.11, 0));
  const hinge = new THREE.Group();
  hinge.position.set(-0.38, 0, 0);
  hinge.add(box(0.76, h - 0.24, 0.06, C.door, 0.38, (h - 0.24) / 2, 0));
  // "Personal" plate and a handle on both faces.
  for (const face of [-1, 1]) {
    hinge.add(box(0.3, 0.1, 0.02, C.plate, 0.38, h * 0.68, face * 0.04));
    hinge.add(box(0.1, 0.03, 0.05, COLORS.curtainRod, 0.64, h * 0.42, face * 0.05));
  }
  g.add(hinge);
  parts.leaves.push({ pivot: hinge, sign: 1 });
}

/**
 * Pose a disguise. open: 0..1 (only real passages ever open).
 * rattle: 0..1, a decaying shake after you thud into it; t is a clock in seconds.
 */
export function poseDisguise(parts: DisguiseParts, open: number, rattle: number, t: number): void {
  const shake = rattle * Math.sin(t * 40) * 0.12;
  for (const l of parts.leaves) l.pivot.rotation.y = l.sign * (open * 1.5 + shake);
  for (const d of parts.drapes) {
    d.mesh.position.x = d.side * (0.25 + open * 0.2);
    d.mesh.scale.x = 1 - open * 0.55;
    d.mesh.rotation.x = shake * 1.5 + open * 0.15;
  }
}
