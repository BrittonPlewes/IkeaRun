import * as THREE from 'three';
import type { BreakableKind } from '../../sim/breakables';
import { COLORS } from '../palette';

const matCache = new Map<number, THREE.Material>();
const mat = (color: number) => {
  let m = matCache.get(color);
  if (!m) matCache.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
};
const shardGeo = new THREE.TetrahedronGeometry(0.07);

export interface ShardData {
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  /** Seconds until it lands. */
  land: number;
}

/**
 * root
 *  ├─ pivot  (the intact model; rotate it to make it rock about its base)
 *  └─ shards (hidden until it breaks; each child has ShardData in userData)
 */
export function buildBreakable(kind: BreakableKind, seed: number): THREE.Group {
  const root = new THREE.Group();
  root.name = `breakable:${kind}`;
  const pivot = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, color: number, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geometry, mat(color));
    m.position.set(x, y, z);
    m.castShadow = true;
    pivot.add(m);
    return m;
  };

  const c = COLORS.breakables;
  let colors: number[];
  switch (kind) {
    case 'vase': {
      add(new THREE.SphereGeometry(0.17, 14, 10), c.vase, 0, 0.2);
      add(new THREE.CylinderGeometry(0.07, 0.1, 0.25, 12), c.vase, 0, 0.42);
      add(new THREE.CylinderGeometry(0.1, 0.07, 0.05, 12), c.vaseRim, 0, 0.56);
      colors = [c.vase, c.vase, c.vaseRim];
      break;
    }
    case 'lamp': {
      add(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 14), c.lampBase, 0, 0.02);
      add(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 8), c.lampBase, 0, 0.67);
      add(new THREE.ConeGeometry(0.24, 0.32, 16), c.lampShade, 0, 1.38);
      colors = [c.lampShade, c.lampShade, c.lampBase];
      break;
    }
    case 'plates': {
      const plate = new THREE.CylinderGeometry(0.21, 0.17, 0.035, 16);
      for (let i = 0; i < 8; i++) add(plate, i % 2 ? c.plate : c.plateRim, ((i * 7) % 3) * 0.006, 0.02 + i * 0.04);
      colors = [c.plate, c.plate, c.plateRim];
      break;
    }
    case 'tower': {
      // A pyramid of glasses: 3, 2, 1 tiers.
      const glass = new THREE.CylinderGeometry(0.075, 0.06, 0.17, 10);
      for (let tier = 0; tier < 3; tier++) {
        const n = 3 - tier;
        for (let k = 0; k < n; k++) {
          const x = (k - (n - 1) / 2) * 0.17;
          add(glass, tier === 1 ? c.glassB : c.glassA, x, 0.09 + tier * 0.18, ((k + tier) % 2) * 0.05 - 0.025);
        }
      }
      colors = [c.glassA, c.glassB];
      break;
    }
  }
  root.add(pivot);

  // Debris: pre-rolled so every replay of a run looks the same.
  const shards = new THREE.Group();
  shards.visible = false;
  let r = seed * 9301 + 49297;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const count = kind === 'lamp' ? 8 : 12;
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(shardGeo, mat(colors[i % colors.length]));
    m.castShadow = true;
    const angle = rand() * Math.PI * 2;
    const speed = 0.8 + rand() * 1.8;
    const up = 1.5 + rand() * 2.5;
    const data: ShardData = {
      vel: new THREE.Vector3(Math.cos(angle) * speed, up, Math.sin(angle) * speed),
      spin: new THREE.Vector3(rand() * 12, rand() * 12, rand() * 12),
      land: 0,
    };
    // Starting at y≈0.3 under gravity 12: solve 0.3 + up·t − 6t² = 0.03.
    data.land = (up + Math.sqrt(up * up + 4 * 6 * 0.27)) / 12;
    m.userData.shard = data;
    m.scale.setScalar(0.6 + rand() * 0.8);
    shards.add(m);
  }
  root.add(shards);
  return root;
}

const GRAVITY = 12;

/** Place shards `age` seconds after breaking; `knock` biases the spray direction (three's x/z). */
export function animateShards(shards: THREE.Object3D, age: number, knockX: number, knockZ: number): void {
  for (const s of shards.children) {
    const d = s.userData.shard as ShardData;
    const t = Math.min(age, d.land);
    const bias = 1.6;
    s.position.set(
      (d.vel.x + knockX * bias) * t,
      Math.max(0.03, 0.3 + d.vel.y * t - 0.5 * GRAVITY * t * t),
      (d.vel.z + knockZ * bias) * t,
    );
    s.rotation.set(d.spin.x * t, d.spin.y * t, d.spin.z * t);
  }
}
