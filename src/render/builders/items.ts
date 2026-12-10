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
const LEG = 0x2b2d42;
const WOOD = 0xc8a27a;
const FLAME = 0xffb703;
const INK_BLUE = 0x073b4c;
const PLATE = 0xfdfcf8;
const GLASS_ACCENT = 0xef476f;
const DARK = 0x2b2d42;

/**
 * Small and medium shapes are modelled at about 0.35 tiles; small ones shrink.
 * Large ones, and the loose floor pieces (vase, plates, glassware), are modelled at full size.
 */
const SIZE_SCALE: Record<ItemSize, number> = { small: 0.7, medium: 1, large: 1, bulky: 1 };
const CARDBOARD = 0xd4a373;
const LABEL = 0xfffaf2;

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
  const accent = def?.accent ?? LABEL;

  switch (shape) {
    case 'box':
      // Storage box: body, contrasting lid, a hand-hole in the front.
      add(geo('box', () => new THREE.BoxGeometry(0.34, 0.22, 0.28)), color, 0.11);
      add(geo('boxLid', () => new THREE.BoxGeometry(0.36, 0.05, 0.3)), accent, 0.245);
      add(geo('boxHole', () => new THREE.BoxGeometry(0.1, 0.035, 0.01)), DARK, 0.15, 0, 0.141);
      break;
    case 'cushion':
      // Plump square cushion with a contrasting stripe and a button.
      add(geo('cushion', () => new THREE.BoxGeometry(0.36, 0.1, 0.36)), color, 0.05);
      add(geo('cushionPuff', () => new THREE.SphereGeometry(0.21, 14, 8)), color, 0.1).scale.set(0.95, 0.32, 0.95);
      add(geo('cushionStripe', () => new THREE.BoxGeometry(0.37, 0.13, 0.07)), accent, 0.065);
      add(geo('cushionButton', () => new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10)), accent, 0.17);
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
    case 'mug': {
      add(geo('mug', () => new THREE.CylinderGeometry(0.13, 0.12, 0.28, 16)), color, 0.14);
      add(geo('mugInside', () => new THREE.CylinderGeometry(0.105, 0.105, 0.01, 16)), accent, 0.281);
      add(geo('mugBand', () => new THREE.CylinderGeometry(0.132, 0.131, 0.04, 16)), accent, 0.19);
      const handle = add(geo('mugHandle', () => new THREE.TorusGeometry(0.075, 0.024, 8, 14, Math.PI)), color, 0.15, 0.125);
      handle.rotation.z = -Math.PI / 2;
      break;
    }
    case 'whisk': {
      // Standing on its handle, wire loops up top.
      add(geo('whiskHandle', () => new THREE.CylinderGeometry(0.03, 0.035, 0.2, 10)), accent, 0.1);
      add(geo('whiskCap', () => new THREE.SphereGeometry(0.035, 10, 6)), accent, 0.2);
      const loop = geo('whiskLoop', () => new THREE.TorusGeometry(0.09, 0.009, 4, 18));
      for (let k = 0; k < 4; k++) {
        const m = add(loop, color, 0.36);
        m.rotation.y = (k * Math.PI) / 4;
        m.scale.y = 1.7;
      }
      break;
    }
    case 'vase': {
      const body = geo('vaseBody', () => {
        const pts = [[0, 0], [0.09, 0], [0.15, 0.07], [0.16, 0.16], [0.1, 0.28], [0.065, 0.34], [0.085, 0.4]];
        return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 18);
      });
      add(body, color, 0);
      add(geo('vaseMouth', () => new THREE.CylinderGeometry(0.07, 0.07, 0.01, 14)), DARK, 0.37);
      add(geo('vaseBand', () => new THREE.CylinderGeometry(0.162, 0.162, 0.035, 18)), accent, 0.15);
      break;
    }
    case 'clock': {
      // Twin-bell alarm clock, face toward +z.
      const body = add(geo('clockBody', () => new THREE.CylinderGeometry(0.15, 0.15, 0.09, 20)), color, 0.2);
      body.rotation.x = Math.PI / 2;
      const face = add(geo('clockFace', () => new THREE.CylinderGeometry(0.12, 0.12, 0.01, 20)), accent, 0.2, 0, 0.046);
      face.rotation.x = Math.PI / 2;
      add(geo('clockHour', () => new THREE.BoxGeometry(0.016, 0.07, 0.006)), DARK, 0.215, 0, 0.053);
      add(geo('clockMinute', () => new THREE.BoxGeometry(0.012, 0.1, 0.006)), DARK, 0.22, 0.03, 0.054).rotation.z = -1.1;
      const bell = geo('clockBell', () => new THREE.SphereGeometry(0.06, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2));
      for (const sx of [-1, 1]) {
        add(bell, color, 0.33, sx * 0.09).rotation.z = -sx * 0.5;
        add(geo('clockLeg', () => new THREE.CylinderGeometry(0.018, 0.012, 0.07, 6)), DARK, 0.035, sx * 0.08);
      }
      add(geo('clockKnob', () => new THREE.SphereGeometry(0.025, 8, 6)), accent, 0.37);
      break;
    }
    case 'plant':
      add(geo('pot', () => new THREE.CylinderGeometry(0.12, 0.09, 0.16, 10)), accent, 0.08);
      add(geo('potRim', () => new THREE.CylinderGeometry(0.135, 0.135, 0.04, 10)), accent, 0.17);
      add(geo('leaves', () => new THREE.IcosahedronGeometry(0.15, 0)), color, 0.3, -0.05);
      add(geo('leavesSmall', () => new THREE.IcosahedronGeometry(0.11, 0)), color, 0.38, 0.07, 0.03).rotation.y = 0.8;
      add(geo('leavesSmall', () => new THREE.IcosahedronGeometry(0.11, 0)), color, 0.27, 0.06, -0.08).rotation.y = 1.9;
      break;
    case 'lamp':
      add(geo('lampBase', () => new THREE.CylinderGeometry(0.1, 0.12, 0.04, 14)), accent, 0.02);
      add(geo('stem', () => new THREE.CylinderGeometry(0.025, 0.025, 0.34, 6)), accent, 0.2);
      add(geo('shade', () => new THREE.CylinderGeometry(0.09, 0.17, 0.18, 14, 1, true)), color, 0.4);
      add(geo('bulb', () => new THREE.SphereGeometry(0.05, 10, 6)), 0xfff3b0, 0.37);
      break;
    case 'candle':
      add(geo('candleDish', () => new THREE.CylinderGeometry(0.16, 0.12, 0.04, 14)), accent, 0.02);
      add(geo('candle', () => new THREE.CylinderGeometry(0.1, 0.1, 0.26, 12)), color, 0.17);
      add(geo('wick', () => new THREE.CylinderGeometry(0.008, 0.008, 0.04, 4)), DARK, 0.32);
      add(geo('flame', () => new THREE.ConeGeometry(0.04, 0.1, 8)), FLAME, 0.37);
      break;
    case 'armchair': {
      for (const [lx, lz] of [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]]) {
        add(geo('chairleg', () => new THREE.CylinderGeometry(0.03, 0.025, 0.12, 6)), LEG, 0.06, lx, lz);
      }
      add(geo('seat', () => new THREE.BoxGeometry(0.72, 0.2, 0.66)), color, 0.22);
      add(geo('back', () => new THREE.BoxGeometry(0.72, 0.42, 0.16)), color, 0.53, 0, -0.25);
      add(geo('arm', () => new THREE.BoxGeometry(0.13, 0.26, 0.6)), color, 0.4, -0.3, 0.02);
      add(geo('arm', () => new THREE.BoxGeometry(0.13, 0.26, 0.6)), color, 0.4, 0.3, 0.02);
      add(geo('cushionseat', () => new THREE.BoxGeometry(0.46, 0.07, 0.44)), accent, 0.35, 0, 0.06);
      break;
    }
    case 'sidetable':
      add(geo('tablebase', () => new THREE.CylinderGeometry(0.2, 0.22, 0.04, 16)), accent, 0.02);
      add(geo('tableleg', () => new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8)), accent, 0.27);
      add(geo('tableEdge', () => new THREE.CylinderGeometry(0.345, 0.345, 0.02, 20)), accent, 0.51);
      add(geo('tabletop', () => new THREE.CylinderGeometry(0.34, 0.34, 0.05, 20)), color, 0.54);
      break;
    case 'floorplant':
      add(geo('bigpot', () => new THREE.CylinderGeometry(0.22, 0.16, 0.34, 12)), accent, 0.17);
      add(geo('bigpotBand', () => new THREE.CylinderGeometry(0.215, 0.21, 0.05, 12)), POT, 0.26);
      add(geo('trunk', () => new THREE.CylinderGeometry(0.03, 0.04, 0.5, 6)), WOOD, 0.55);
      add(geo('bigleaves', () => new THREE.IcosahedronGeometry(0.3, 0)), color, 0.85);
      add(geo('topleaves', () => new THREE.IcosahedronGeometry(0.22, 0)), color, 1.12, 0.06, -0.04).rotation.y = 0.7;
      break;
    case 'rugroll': {
      const roll = add(geo('rugroll', () => new THREE.CylinderGeometry(0.11, 0.11, 0.8, 14)), color, 0.11);
      roll.rotation.z = Math.PI / 2;
      add(geo('rugend', () => new THREE.CylinderGeometry(0.05, 0.05, 0.81, 10)), LABEL, 0.11).rotation.z = Math.PI / 2;
      for (const x of [-0.26, 0, 0.26]) add(geo('rugStripe', () => new THREE.CylinderGeometry(0.113, 0.113, 0.07, 14)), accent, 0.11, x).rotation.z = Math.PI / 2;
      break;
    }
    case 'pouf':
      add(geo('pouf', () => new THREE.CylinderGeometry(0.3, 0.3, 0.34, 18)), color, 0.17);
      add(geo('poufTop', () => new THREE.SphereGeometry(0.3, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2)), color, 0.34).scale.y = 0.25;
      for (const y of [0.09, 0.25]) add(geo('poufStripe', () => new THREE.CylinderGeometry(0.305, 0.305, 0.045, 18)), accent, y);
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
    case 'flatpack': {
      // A long flat cardboard box: coloured band round the middle, white label on top.
      const [w, h, d] = def?.box ?? [0.9, 0.18, 0.45];
      add(geo(`fp:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d)), CARDBOARD, h / 2);
      add(geo(`fpBand:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w * 0.14, h + 0.01, d + 0.01)), color, h / 2, -w * 0.28);
      add(geo(`fpLabel:${w}:${d}`, () => new THREE.BoxGeometry(w * 0.3, 0.01, d * 0.45)), LABEL, h + 0.005, w * 0.15);
      break;
    }
  }
  g.scale.setScalar(SIZE_SCALE[def?.size ?? 'medium']);
  return g;
}
