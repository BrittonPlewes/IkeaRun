import * as THREE from 'three';
import { CATALOG } from '../../level/catalog';
import { COLORS } from '../palette';
import { buildItem } from './items';

/**
 * A shopping cart, front pointing +x, sitting on y = 0. The basket is about
 * 1 tile long and 0.6 wide (matching the sim's two circles); the handle sticks
 * out the back toward the player.
 */
export interface CartMesh {
  root: THREE.Group;
  /** Rocks and jolts on bumps; holds everything else. */
  body: THREE.Group;
  /** What's in the basket; rebuilt when the contents change. */
  load: THREE.Group;
}

export const BASKET = { length: 0.95, width: 0.56, bottom: 0.34, top: 0.82 } as const;
const mats = new Map<number, THREE.Material>();
const mat = (c: number) => {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = new THREE.MeshLambertMaterial({ color: c })));
  return m;
};

export function buildCart(): CartMesh {
  const root = new THREE.Group();
  root.name = 'cart';
  const body = new THREE.Group();
  root.add(body);
  const bar = (x: number, y: number, z: number, w: number, h: number, d: number, color: number = COLORS.cartFrame) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z);
    m.castShadow = true;
    body.add(m);
    return m;
  };
  const { length: L, width: Wd, bottom: B, top: T } = BASKET;
  const t = 0.035;
  // Basket floor and wire sides: rims, a mid rail and corner posts.
  bar(0, B, 0, L, 0.03, Wd);
  for (const y of [T, (B + T) / 2]) {
    bar(0, y, -Wd / 2, L, t, t);
    bar(0, y, Wd / 2, L, t, t);
    bar(L / 2, y, 0, t, t, Wd);
    bar(-L / 2, y, 0, t, t, Wd);
  }
  for (const x of [-L / 2, L / 2]) for (const z of [-Wd / 2, Wd / 2]) bar(x, (B + T) / 2, z, t, T - B, t);
  // Vertical wires on the long sides.
  for (let k = 1; k < 6; k++) {
    const x = -L / 2 + (L * k) / 6;
    bar(x, (B + T) / 2, -Wd / 2, 0.015, T - B, 0.015);
    bar(x, (B + T) / 2, Wd / 2, 0.015, T - B, 0.015);
  }
  // Chassis, legs and wheels.
  bar(0, 0.12, -Wd / 2 + 0.05, L * 0.9, t, t);
  bar(0, 0.12, Wd / 2 - 0.05, L * 0.9, t, t);
  for (const x of [-L / 2 + 0.08, L / 2 - 0.08]) {
    for (const z of [-Wd / 2 + 0.05, Wd / 2 - 0.05]) {
      bar(x, (0.12 + B) / 2, z, t, B - 0.12, t);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 10), mat(COLORS.cartWheel));
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x, 0.06, z);
      body.add(wheel);
    }
  }
  // Handle: two arms back from the basket, and the grip.
  for (const z of [-Wd / 2, Wd / 2]) bar(-L / 2 - 0.1, T + 0.04, z, 0.22, t, t);
  bar(-L / 2 - 0.21, T + 0.06, 0, 0.06, 0.06, Wd + 0.08, COLORS.cartHandle);

  const load = new THREE.Group();
  load.position.y = B + 0.02;
  body.add(load);
  return { root, body, load };
}

/** Fill the basket: flat-packs lie across the top (sticking out a bit), smaller things nestle in. */
export function fillCart(cart: CartMesh, contents: readonly string[]): void {
  cart.load.clear();
  let boxY = BASKET.top - BASKET.bottom - 0.12;
  let small = 0;
  contents.forEach((id, i) => {
    const item = buildItem(id);
    if (CATALOG[id]?.size === 'bulky') {
      // Long boxes ride on top of the basket, lengthways.
      item.position.set(0.05, boxY, ((i % 2) - 0.5) * 0.06);
      item.rotation.y = (i % 3 - 1) * 0.06;
      boxY += (CATALOG[id]?.box?.[1] ?? 0.2) + 0.01;
    } else {
      const spots = [[-0.25, -0.12], [0.2, 0.1], [-0.05, 0.12], [0.25, -0.12], [0, -0.05], [-0.3, 0.1]];
      const [x, z] = spots[small % spots.length];
      item.position.set(x, Math.floor(small / spots.length) * 0.15, z);
      item.rotation.y = small * 1.3;
      item.scale.multiplyScalar(0.85);
      small++;
    }
    cart.load.add(item);
  });
}
