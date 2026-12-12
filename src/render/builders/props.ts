import * as THREE from 'three';
import type { PlacedProp } from '../../level/loader';
import type { Facing } from '../../level/props';
import { FURNITURE, type ZoneColors } from '../palette';
import type { BoxBatch } from './batch';
import { buildWardrobe } from './disguises';
import { seeded } from './displays';
import { bench, climbNet, climbTower, kiosk, kioskSign, playTunnel, railing } from './play-props';

const WOOD = 0xc8a27a;
const DARK = 0x2b2d42;
const WHITE = 0xfffaf2;
const LINEN = 0xf4efe6;
const DARK_WOOD = 0x3a3a48;
const BOOKS = [0xef476f, 0x118ab2, 0xffd166, 0x06d6a0, 0x8d99ae, 0xf4a259];

/** Rotation that turns local +z (a prop's front) to face the given side. */
const FACING_YAW: Record<Facing, number> = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };

/**
 * Draws boxes in a prop's local frame: origin at the footprint centre on the
 * floor, front toward +z, width W along x, depth D along z.
 */
export class Painter {
  readonly W: number;
  readonly D: number;
  private readonly cos: number;
  private readonly sin: number;
  constructor(
    private readonly batch: BoxBatch,
    private readonly cx: number,
    private readonly cz: number,
    readonly yaw: number,
    W: number,
    D: number,
  ) {
    this.W = W;
    this.D = D;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
  }
  /** Box with its bottom at y, centred at local (x, z). */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number): void {
    // three's rotation about +y: x' = x cos + z sin, z' = -x sin + z cos.
    const wx = this.cx + x * this.cos + z * this.sin;
    const wz = this.cz - x * this.sin + z * this.cos;
    this.batch.addOnFloor(wx, y, wz, w, h, d, color, this.yaw);
  }
  /** Local point to world (x, z). */
  world(x: number, z: number): [number, number] {
    return [this.cx + x * this.cos + z * this.sin, this.cz - x * this.sin + z * this.cos];
  }
}

/**
 * Adds a prop's boxes to the batch. A few props (wardrobes) are built as
 * separate meshes, which are added to `extras`.
 */
export function addProp(batch: BoxBatch, extras: THREE.Group, prop: PlacedProp, zone: ZoneColors): void {
  const facingNS = prop.facing === 'n' || prop.facing === 's';
  const W = facingNS ? prop.w : prop.h;
  const D = facingNS ? prop.h : prop.w;
  const p = new Painter(batch, prop.col + prop.w / 2, prop.row + prop.h / 2, FACING_YAW[prop.facing], W, D);
  // Each piece picks its own colours, seeded by where it stands; now and then it keeps the department's colour.
  const rand = seeded(prop.col * 73 + prop.row * 151 + prop.kind.length * 17 + 1);
  const pick = (list: readonly number[]): number => list[Math.floor(rand() * list.length)];
  const fabric = rand() < 0.25 ? zone.shelf : pick(FURNITURE.fabric);
  let fabric2 = pick(FURNITURE.fabric);
  if (fabric2 === fabric) fabric2 = LINEN;
  const wood = pick(FURNITURE.wood);
  const paint = pick(FURNITURE.paint);
  const accent = fabric;

  switch (prop.kind) {
    case 'sofa': {
      const w = W - 0.12;
      const d = Math.min(D, 1) - 0.12;
      const back = -D / 2 + 0.06;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06), 0.06, 0.1, 0.06, wood === WHITE ? DARK : wood);
      p.box(0, 0.1, back + d / 2, w, 0.2, d, accent);
      p.box(0, 0.3, back + 0.12, w, 0.42, 0.22, accent);
      for (const sx of [-1, 1]) p.box(sx * (w / 2 - 0.08), 0.3, back + d / 2, 0.16, 0.22, d, accent);
      const seats = Math.max(1, Math.round(W));
      const sw = (w - 0.32) / seats;
      for (let i = 0; i < seats; i++) p.box(-w / 2 + 0.16 + sw * (i + 0.5), 0.3, back + d / 2 + 0.08, sw - 0.04, 0.08, d - 0.26, LINEN);
      // Scatter cushions in a second colour.
      for (const sx of [-1, 1]) p.box(sx * (w / 2 - 0.3), 0.38, back + 0.3, 0.26, 0.24, 0.1, fabric2);
      break;
    }
    case 'coffeetable': {
      const w = W - 0.25;
      const d = D - 0.35;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05), 0.05, 0.36, 0.05, DARK);
      p.box(0, 0.36, 0, w, 0.06, d, wood);
      p.box(0.1, 0.42, 0.02, 0.22, 0.05, 0.16, pick(BOOKS));
      p.box(-0.2, 0.42, -0.05, 0.12, 0.14, 0.12, fabric2);
      break;
    }
    case 'bookcase': {
      const back = -D / 2 + 0.25;
      const w = W - 0.08;
      const carcass = rand() < 0.4 ? WHITE : wood;
      p.box(0, 0, back, w, 1.35, 0.06, rand() < 0.3 ? fabric : carcass);
      for (const sx of [-1, 1]) p.box(sx * (w / 2 - 0.03), 0, back + 0.2, 0.06, 1.35, 0.42, carcass);
      const shelves = [0, 0.34, 0.68, 1.02, 1.3];
      shelves.forEach((y) => p.box(0, y, back + 0.2, w, 0.05, 0.42, carcass));
      let k = Math.round(prop.col * 7 + prop.row * 3);
      for (const y of shelves.slice(0, 4)) {
        let x = -w / 2 + 0.1;
        while (x < w / 2 - 0.15) {
          const bw = 0.05 + ((k * 37) % 5) * 0.015;
          const bh = 0.18 + ((k * 13) % 4) * 0.025;
          if ((k * 7) % 9 !== 0) p.box(x + bw / 2, y + 0.05, back + 0.18, bw, bh, 0.26, BOOKS[k % BOOKS.length]);
          x += bw + 0.01;
          k++;
        }
      }
      break;
    }
    case 'tvbench': {
      const back = -D / 2 + 0.3;
      const w = W - 0.15;
      p.box(0, 0.05, back, w, 0.34, 0.45, wood === DARK_WOOD ? WHITE : wood);
      for (const sx of [-1, 1]) p.box(sx * w / 4, 0.1, back + 0.226, w / 2 - 0.06, 0.24, 0.01, paint);
      p.box(0, 0, back, w - 0.1, 0.05, 0.4, DARK);
      p.box(0, 0.39, back - 0.05, Math.min(1.1, w - 0.2), 0.03, 0.15, DARK);
      p.box(0, 0.42, back - 0.05, Math.min(1.1, w - 0.2), 0.6, 0.05, DARK);
      break;
    }
    case 'bed': {
      const w = W - 0.15;
      const d = D - 0.15;
      const head = -d / 2;
      p.box(0, 0, 0, w, 0.25, d, wood);
      p.box(0, 0.25, 0.02, w - 0.08, 0.16, d - 0.1, WHITE);
      p.box(0, 0.41, 0.25, w - 0.04, 0.06, d * 0.6, accent);
      // A throw across the foot of the bed.
      p.box(0, 0.47, d / 2 - 0.25, w - 0.02, 0.03, 0.22, fabric2);
      p.box(0, 0, head + 0.05, w + 0.04, 0.85, 0.1, rand() < 0.35 ? fabric2 : wood);
      const pillows = W >= 2 ? [-w / 4, w / 4] : [0];
      for (const px of pillows) p.box(px, 0.41, head + 0.32, Math.min(0.7, w / pillows.length - 0.12), 0.1, 0.3, LINEN);
      break;
    }
    case 'nightstand': {
      const back = -D / 2 + 0.3;
      p.box(0, 0, back, 0.5, 0.5, 0.45, wood);
      p.box(0, 0.32, back + 0.23, 0.36, 0.04, 0.02, DARK);
      p.box(0.08, 0.5, back, 0.14, 0.04, 0.14, DARK);
      p.box(0.08, 0.54, back, 0.03, 0.22, 0.03, DARK);
      p.box(0.08, 0.72, back, 0.22, 0.16, 0.22, fabric);
      break;
    }
    case 'wardrobe': {
      // One wardrobe per tile along the width, shared model with the disguises.
      for (let i = 0; i < Math.round(W); i++) {
        const g = new THREE.Group();
        buildWardrobe(g);
        const [x, z] = p.world(-W / 2 + 0.5 + i, -D / 2 + 0.5);
        g.position.set(x, 0, z);
        g.rotation.y = p.yaw;
        g.traverse((o) => {
          if (o instanceof THREE.Mesh) o.castShadow = true;
        });
        extras.add(g);
      }
      break;
    }
    case 'dresser': {
      const back = -D / 2 + 0.3;
      const w = Math.min(W - 0.1, 0.95);
      p.box(0, 0, back, w, 0.8, 0.5, paint);
      for (const y of [0.22, 0.46, 0.7]) p.box(0, y - 0.02, back + 0.255, w - 0.1, 0.02, 0.01, DARK);
      p.box(-0.2, 0.8, back, 0.18, 0.3, 0.12, fabric2);
      p.box(0.22, 0.8, back, 0.3, 0.04, 0.2, wood);
      break;
    }
    case 'counter': {
      const back = -D / 2 + 0.33;
      const w = W - 0.02;
      p.box(0, 0, back, w, 0.82, 0.6, paint);
      p.box(0, 0.82, back, w + 0.02, 0.06, 0.66, wood === DARK_WOOD ? WOOD : wood);
      for (let i = 0; i < Math.round(W); i++) {
        const x = -W / 2 + 0.5 + i;
        p.box(x, 0.3, back + 0.305, 0.02, 0.2, 0.02, DARK); // handles
        if (i === 0) p.box(x, 0.86, back, 0.45, 0.03, 0.4, 0x8d99ae); // sink
        if (i === 1) for (const hx of [-0.12, 0.12]) p.box(x + hx, 0.88, back, 0.18, 0.02, 0.18, DARK); // hob
      }
      break;
    }
    case 'fridge': {
      const back = -D / 2 + 0.38;
      p.box(0, 0, back, 0.8, 1.35, 0.7, WHITE);
      p.box(0, 0.85, back + 0.355, 0.78, 0.015, 0.01, 0x8d99ae);
      p.box(0.3, 0.45, back + 0.37, 0.04, 0.3, 0.04, 0x8d99ae);
      p.box(0.3, 0.95, back + 0.37, 0.04, 0.25, 0.04, 0x8d99ae);
      break;
    }
    case 'island': {
      const w = W - 0.2;
      const d = D - 0.3;
      p.box(0, 0, 0, w, 0.82, d, paint);
      p.box(0, 0.82, 0, w + 0.08, 0.06, d + 0.08, wood === DARK_WOOD ? WOOD : wood);
      p.box(-w / 4, 0.88, 0, 0.3, 0.12, 0.3, fabric); // fruit bowl
      break;
    }
    case 'dining': {
      const w = W - 0.8;
      const d = D - 0.8;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06), 0.06, 0.66, 0.06, DARK);
      p.box(0, 0.66, 0, w, 0.06, d, wood);
      const chairs: [number, number, number][] = [];
      const along = Math.max(1, Math.round(w / 0.6));
      for (let i = 0; i < along; i++) {
        const x = -w / 2 + (w / along) * (i + 0.5);
        chairs.push([x, -d / 2 - 0.2, 1], [x, d / 2 + 0.2, -1]);
      }
      // Mismatched chairs: two colours, alternating.
      chairs.forEach(([x, z, dir], i) => {
        const c = i % 2 ? fabric2 : fabric;
        p.box(x, 0, z, 0.36, 0.4, 0.36, c);
        p.box(x, 0.4, z - dir * 0.16, 0.36, 0.42, 0.05, c);
      });
      break;
    }
    case 'climbtower':
      climbTower(p, extras, prop.col + prop.row);
      break;
    case 'climbnet':
      climbNet(p, prop.col + prop.row);
      break;
    case 'playtunnel':
      playTunnel(p, extras, prop.col + prop.row);
      break;
    case 'railing':
      railing(p);
      break;
    case 'bench':
      bench(p);
      break;
    case 'kiosksign':
      kioskSign(p, extras);
      break;
    case 'kiosk':
      kiosk(p, extras);
      break;
    case 'hedge':
      // Clipped, but not by a professional.
      p.box(0, 0, 0, W, 0.14, D, 0xd9d4cb);
      for (let i = 0; i < W; i++) {
        for (let j = 0; j < D; j++) p.box(-W / 2 + i + 0.5, 0.1, -D / 2 + j + 0.5, W > D ? 1 : 0.76, 0.5 + rand() * 0.22, W > D ? 0.76 : 1, pick([0x3d9a6a, 0x43aa8b, 0x4f9d69]));
      }
      break;
    case 'lamppost':
      p.box(0, 0, 0, W, 0.14, D, 0xd9d4cb);
      p.box(0, 0, 0, 0.4, 0.45, 0.4, 0xffd166);
      p.box(0, 0.4, 0, 0.12, 2.6, 0.12, 0x5c677d);
      for (const s of [-1, 1]) {
        p.box(0, 2.95, s * 0.45, 0.1, 0.08, 0.9, 0x5c677d);
        p.box(0, 2.86, s * 0.85, 0.26, 0.1, 0.4, 0xfff3c4);
      }
      break;
    case 'rug': {
      p.box(0, 0, 0, W - 0.1, 0.02, D - 0.1, rand() < 0.5 ? WHITE : fabric2);
      p.box(0, 0.005, 0, W - 0.3, 0.02, D - 0.3, accent);
      // Stripes across the middle.
      const stripes = Math.max(2, Math.round(W * 1.5));
      for (let i = 0; i < stripes; i += 2) p.box(-(W - 0.3) / 2 + ((W - 0.3) / stripes) * (i + 0.5), 0.01, 0, (W - 0.3) / stripes, 0.02, D - 0.3, fabric2 === WHITE ? LINEN : fabric2);
      break;
    }
  }
}
