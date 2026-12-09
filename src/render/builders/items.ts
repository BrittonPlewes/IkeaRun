import * as THREE from 'three';
import { CATALOG, type ItemShape, type ItemSize } from '../../level/catalog';

const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<number, THREE.Material>();

const geo = (key: string, make: () => THREE.BufferGeometry) => {
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = make()));
  return g;
};
const mat = (color: number) => {
  let m = matCache.get(color);
  if (!m) matCache.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
};

const POT = 0xb5651d;
const STEM = 0x5c5470;
const LEG = 0x2b2d42;
const WOOD = 0xc8a27a;
const FLAME = 0xffb703;
const INK_BLUE = 0x073b4c;
const PLATE = 0xfdfcf8;
const GLASS_ACCENT = 0xef476f;

/**
 * Small and medium shapes are modelled at about 0.35 tiles; small ones shrink.
 * Large ones, and the loose floor pieces (vase, plates, glassware), are modelled at full size.
 */
const SIZE_SCALE: Record<ItemSize, number> = { small: 0.7, medium: 1, large: 1 };

/** A product mesh sitting on y = 0. Large items are up to ~0.85 tiles across. */
export function buildItem(itemId: string): THREE.Group {
  const def = CATALOG[itemId];
  const g = new THREE.Group();
  g.name = `item:${itemId}`;
  const add = (geometry: THREE.BufferGeometry, color: number, y: number, x = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, mat(color));
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  const shape: ItemShape = def?.shape ?? 'box';
  const color = def?.color ?? 0xff00ff;

  switch (shape) {
    case 'box':
      add(geo('box', () => new THREE.BoxGeometry(0.34, 0.26, 0.28)), color, 0.13);
      break;
    case 'cushion':
      add(geo('cushion', () => new THREE.BoxGeometry(0.36, 0.14, 0.36)), color, 0.07);
      break;
    case 'cylinder':
      add(geo('cyl', () => new THREE.CylinderGeometry(0.13, 0.13, 0.3, 14)), color, 0.15);
      break;
    case 'cone':
      add(geo('cone', () => new THREE.ConeGeometry(0.15, 0.38, 14)), color, 0.19);
      break;
    case 'sphere':
      add(geo('sphere', () => new THREE.SphereGeometry(0.17, 14, 10)), color, 0.17);
      break;
    case 'plant':
      add(geo('pot', () => new THREE.CylinderGeometry(0.12, 0.09, 0.16, 10)), POT, 0.08);
      add(geo('leaves', () => new THREE.IcosahedronGeometry(0.17, 0)), color, 0.3);
      break;
    case 'lamp':
      add(geo('stem', () => new THREE.CylinderGeometry(0.025, 0.025, 0.34, 6)), STEM, 0.17);
      add(geo('shade', () => new THREE.ConeGeometry(0.16, 0.18, 14, 1, true)), color, 0.38);
      break;
    case 'candle':
      add(geo('candle', () => new THREE.CylinderGeometry(0.1, 0.1, 0.26, 12)), color, 0.13);
      add(geo('flame', () => new THREE.ConeGeometry(0.04, 0.1, 8)), FLAME, 0.31);
      break;
    case 'armchair': {
      for (const [lx, lz] of [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]]) {
        add(geo('chairleg', () => new THREE.CylinderGeometry(0.03, 0.025, 0.12, 6)), LEG, 0.06, lx, lz);
      }
      add(geo('seat', () => new THREE.BoxGeometry(0.72, 0.2, 0.66)), color, 0.22);
      add(geo('back', () => new THREE.BoxGeometry(0.72, 0.42, 0.16)), color, 0.53, 0, -0.25);
      add(geo('arm', () => new THREE.BoxGeometry(0.13, 0.26, 0.6)), color, 0.4, -0.3, 0.02);
      add(geo('arm', () => new THREE.BoxGeometry(0.13, 0.26, 0.6)), color, 0.4, 0.3, 0.02);
      add(geo('cushionseat', () => new THREE.BoxGeometry(0.46, 0.07, 0.44)), 0xfffaf2, 0.35, 0, 0.06);
      break;
    }
    case 'sidetable':
      add(geo('tablebase', () => new THREE.CylinderGeometry(0.2, 0.22, 0.04, 16)), LEG, 0.02);
      add(geo('tableleg', () => new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8)), LEG, 0.27);
      add(geo('tabletop', () => new THREE.CylinderGeometry(0.34, 0.34, 0.05, 20)), color, 0.54);
      break;
    case 'floorplant':
      add(geo('bigpot', () => new THREE.CylinderGeometry(0.22, 0.16, 0.34, 12)), POT, 0.17);
      add(geo('trunk', () => new THREE.CylinderGeometry(0.03, 0.04, 0.5, 6)), WOOD, 0.55);
      add(geo('bigleaves', () => new THREE.IcosahedronGeometry(0.3, 0)), color, 0.85);
      add(geo('topleaves', () => new THREE.IcosahedronGeometry(0.22, 0)), color, 1.12, 0.06, -0.04).rotation.y = 0.7;
      break;
    case 'rugroll': {
      const roll = add(geo('rugroll', () => new THREE.CylinderGeometry(0.11, 0.11, 0.8, 14)), color, 0.11);
      roll.rotation.z = Math.PI / 2;
      add(geo('rugend', () => new THREE.CylinderGeometry(0.05, 0.05, 0.81, 10)), 0xfffaf2, 0.11).rotation.z = Math.PI / 2;
      break;
    }
    case 'pouf':
      add(geo('pouf', () => new THREE.CylinderGeometry(0.3, 0.3, 0.34, 18)), color, 0.17);
      add(geo('poufTop', () => new THREE.SphereGeometry(0.3, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2)), color, 0.34).scale.y = 0.25;
      break;
    case 'floorvase':
      add(geo('fvBody', () => new THREE.SphereGeometry(0.17, 14, 10)), color, 0.2);
      add(geo('fvNeck', () => new THREE.CylinderGeometry(0.07, 0.1, 0.25, 12)), color, 0.42);
      add(geo('fvRim', () => new THREE.CylinderGeometry(0.1, 0.07, 0.05, 12)), INK_BLUE, 0.56);
      break;
    case 'floorlamp':
      add(geo('flBase', () => new THREE.CylinderGeometry(0.16, 0.18, 0.04, 14)), LEG, 0.02);
      add(geo('flPole', () => new THREE.CylinderGeometry(0.025, 0.025, 1.3, 8)), LEG, 0.67);
      add(geo('flShade', () => new THREE.ConeGeometry(0.24, 0.32, 16)), color, 1.38);
      break;
    case 'platestack': {
      const plate = geo('plate', () => new THREE.CylinderGeometry(0.21, 0.17, 0.035, 16));
      for (let i = 0; i < 8; i++) add(plate, i % 2 ? PLATE : color, 0.02 + i * 0.04, ((i * 7) % 3) * 0.006);
      break;
    }
    case 'glasstower': {
      // A pyramid of glasses: 3, 2, 1 tiers.
      const glass = geo('glass', () => new THREE.CylinderGeometry(0.075, 0.06, 0.17, 10));
      for (let tier = 0; tier < 3; tier++) {
        const n = 3 - tier;
        for (let k = 0; k < n; k++) {
          add(glass, tier === 1 ? GLASS_ACCENT : color, 0.09 + tier * 0.18, (k - (n - 1) / 2) * 0.17, ((k + tier) % 2) * 0.05 - 0.025);
        }
      }
      break;
    }
  }
  g.scale.setScalar(SIZE_SCALE[def?.size ?? 'medium']);
  return g;
}
