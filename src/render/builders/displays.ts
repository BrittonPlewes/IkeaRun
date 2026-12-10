import type { DisplayStyle } from '../../level/catalog';
import { COLORS, FURNITURE, type ZoneColors } from '../palette';
import type { BoxBatch } from './batch';

/**
 * Showroom furniture for shelving tiles "=", and where the goods sit on it.
 * Everything fits inside the 1×1 tile, which is solid in the sim.
 */

/** Where one stock item sits, relative to the tile centre. */
export interface Slot {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  /** Slight tumble, for items jumbled in a bin. */
  tiltX: number;
  tiltZ: number;
}

export const DISPLAY_SIZES = {
  pedestalTop: 0.8,
  /** Top surface of each shelf board, bottom to top. */
  boards: [0.04, 0.42, 0.8, 1.18] as readonly number[],
  shelfHeight: 1.2,
  /** Warehouse racking: pallet on the floor, beams above. */
  rackHeight: 1.75,
  rackBeams: [0.85, 1.4] as readonly number[],
  binHeight: 0.36,
  binFloor: 0.08,
  platform: 0.06,
} as const;

const PAPER = COLORS.wall;
const BOARD = 0xfffaf2;
const BIN_RIM = 0xfffaf2;

/** Furniture for a stocked display. (cx, cz) is the tile centre. */
export function addDisplayFurniture(batch: BoxBatch, style: DisplayStyle, cx: number, cz: number, zone: ZoneColors): void {
  const S = DISPLAY_SIZES;
  switch (style) {
    case 'pedestal':
      batch.addOnFloor(cx, 0, cz, 0.62, S.pedestalTop - 0.06, 0.62, PAPER);
      batch.addOnFloor(cx, S.pedestalTop - 0.06, cz, 0.74, 0.06, 0.74, zone.shelf);
      break;
    case 'shelf':
      addShelfUnit(batch, cx, cz, zone);
      break;
    case 'bin': {
      const h = S.binHeight;
      const t = 0.05;
      const w = 0.82;
      batch.addOnFloor(cx, 0, cz, w, S.binFloor, w, zone.shelf);
      batch.addOnFloor(cx, 0, cz - w / 2 + t / 2, w, h, t, zone.shelf);
      batch.addOnFloor(cx, 0, cz + w / 2 - t / 2, w, h, t, zone.shelf);
      batch.addOnFloor(cx - w / 2 + t / 2, 0, cz, t, h, w - 2 * t, zone.shelf);
      batch.addOnFloor(cx + w / 2 - t / 2, 0, cz, t, h, w - 2 * t, zone.shelf);
      // A pale rim so it reads as a bin, not a crate.
      batch.addOnFloor(cx, h, cz - w / 2 + t / 2, w, 0.03, t + 0.01, BIN_RIM);
      batch.addOnFloor(cx, h, cz + w / 2 - t / 2, w, 0.03, t + 0.01, BIN_RIM);
      batch.addOnFloor(cx - w / 2 + t / 2, h, cz, t + 0.01, 0.03, w, BIN_RIM);
      batch.addOnFloor(cx + w / 2 - t / 2, h, cz, t + 0.01, 0.03, w, BIN_RIM);
      break;
    }
    case 'floor':
      batch.addOnFloor(cx, 0, cz, 0.94, S.platform, 0.94, BOARD);
      break;
    case 'rack':
      addRackFrame(batch, cx, cz);
      addPallet(batch, cx, cz);
      // Overstock up top, not for sale.
      addRackFiller(batch, cx, cz, Math.floor(cx * 7 + cz * 13));
      break;
    case 'pallet':
      addPallet(batch, cx, cz);
      break;
  }
}

/** Plain warehouse racking: overstock boxes on every level. */
export function addPlainRack(batch: BoxBatch, cx: number, cz: number, seed: number): void {
  addRackFrame(batch, cx, cz);
  addPallet(batch, cx, cz);
  const rand = seeded(seed);
  const n = 1 + Math.floor(rand() * 2);
  for (let i = 0; i < n; i++) {
    const h = 0.12 + rand() * 0.14;
    batch.addOnFloor(cx + (rand() - 0.5) * 0.1, DISPLAY_SIZES.platform + 0.06 + i * 0.3, cz + (rand() - 0.5) * 0.1, 0.8, h, 0.5 + rand() * 0.3, rand() < 0.5 ? COLORS.cardboard : COLORS.cardboardDark, (rand() - 0.5) * 0.15);
  }
  addRackFiller(batch, cx, cz, seed);
}

function addRackFrame(batch: BoxBatch, cx: number, cz: number): void {
  const S = DISPLAY_SIZES;
  const half = 0.45;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) batch.addOnFloor(cx + sx * half, 0, cz + sz * half, 0.07, S.rackHeight, 0.07, COLORS.rackUpright);
  for (const y of S.rackBeams) {
    for (const sz of [-1, 1]) batch.addOnFloor(cx, y - 0.07, cz + sz * half, 0.96, 0.07, 0.05, COLORS.rackBeam);
    batch.addOnFloor(cx, y - 0.04, cz, 0.9, 0.03, 0.9, BOARD);
  }
}

function addPallet(batch: BoxBatch, cx: number, cz: number): void {
  batch.addOnFloor(cx, 0, cz, 0.86, DISPLAY_SIZES.platform, 0.86, COLORS.pallet);
}

function addRackFiller(batch: BoxBatch, cx: number, cz: number, seed: number): void {
  const rand = seeded(seed);
  for (const y of DISPLAY_SIZES.rackBeams) {
    let x = -0.4;
    while (x < 0.3) {
      const w = 0.2 + rand() * 0.25;
      if (rand() < 0.8) {
        const h = 0.18 + rand() * 0.3;
        batch.addOnFloor(cx + x + w / 2, y, cz + (rand() - 0.5) * 0.1, w, h, 0.5 + rand() * 0.35, rand() < 0.5 ? COLORS.cardboard : COLORS.cardboardDark);
      }
      x += w + 0.04;
    }
  }
}

/** Plain shelving with filler stock that isn't for sale: boxes and folded linen. */
export function addPlainShelving(batch: BoxBatch, cx: number, cz: number, zone: ZoneColors, seed: number): void {
  addShelfUnit(batch, cx, cz, zone);
  const rand = seeded(seed);
  const filler = [0xd9b48f, 0xc9a27e, 0xe8d5b5, BOARD, zone.floorB];
  // Some shelves hold a run of colourful stock (folded towels, boxes) instead.
  const pop = [FURNITURE.fabric[Math.floor(rand() * FURNITURE.fabric.length)], FURNITURE.fabric[Math.floor(rand() * FURNITURE.fabric.length)]];
  const colourful = rand() < 0.55;
  DISPLAY_SIZES.boards.forEach((top, level) => {
    const maxH = level === DISPLAY_SIZES.boards.length - 1 ? 0.32 : 0.3;
    let x = -0.38 + rand() * 0.1;
    while (x < 0.3) {
      const w = 0.14 + rand() * 0.18;
      if (rand() < 0.75) {
        const h = 0.1 + rand() * (maxH - 0.1);
        const d = 0.3 + rand() * 0.4;
        const color = colourful && rand() < 0.6 ? pop[Math.floor(rand() * 2)] : filler[Math.floor(rand() * filler.length)];
        batch.addOnFloor(cx + x + w / 2, top, cz + (rand() - 0.5) * 0.15, w, h, d, color, (rand() - 0.5) * 0.2);
      }
      x += w + 0.03 + rand() * 0.08;
    }
  });
}

function addShelfUnit(batch: BoxBatch, cx: number, cz: number, zone: ZoneColors): void {
  const S = DISPLAY_SIZES;
  const post = 0.05;
  const half = 0.44;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) batch.addOnFloor(cx + sx * half, 0, cz + sz * half, post, S.shelfHeight, post, zone.shelf);
  for (const top of S.boards) batch.addOnFloor(cx, top - 0.04, cz, 0.92, 0.04, 0.92, BOARD);
}

/**
 * Slot i holds stock[i]. Stock is taken from the end, so the last slots
 * empty first: for bins that's the top of the pile.
 */
export function displaySlots(style: DisplayStyle, count: number, seed: number): Slot[] {
  const S = DISPLAY_SIZES;
  const rand = seeded(seed);
  const slot = (x: number, y: number, z: number, scale = 1, tilt = 0): Slot => ({
    x, y, z, scale, rotY: rand() * Math.PI * 2, tiltX: (rand() - 0.5) * tilt, tiltZ: (rand() - 0.5) * tilt,
  });
  const out: Slot[] = [];
  switch (style) {
    case 'pedestal': {
      const spots = count === 1 ? [[0, 0]] : [[-0.17, -0.15], [0.17, 0.15], [0.17, -0.17], [-0.17, 0.17]];
      for (let i = 0; i < count; i++) out.push(slot(spots[i % spots.length][0], S.pedestalTop, spots[i % spots.length][1], count === 1 ? 1 : 0.85));
      break;
    }
    case 'shelf': {
      // Top board first (the one you see from the chase cam), then down.
      const levels = [3, 2, 1];
      const xs = [0, -0.27, 0.27];
      for (let i = 0; i < count; i++) {
        const level = levels[Math.floor(i / 3) % levels.length];
        out.push(slot(xs[i % 3], S.boards[level], (rand() - 0.5) * 0.1, level === 3 ? 1 : 0.8));
      }
      break;
    }
    case 'bin': {
      // A jumbled pile, bottom layer first.
      const spots = [[-0.17, -0.17], [0.17, 0.17], [0.17, -0.17], [-0.17, 0.17]];
      for (let i = 0; i < count; i++) {
        const layer = Math.floor(i / 4);
        const [sx, sz] = spots[(i + layer) % 4];
        out.push(slot(sx + (rand() - 0.5) * 0.08, S.binFloor + 0.06 + layer * 0.13, sz + (rand() - 0.5) * 0.08, 1, 0.9));
      }
      break;
    }
    case 'rack':
    case 'pallet':
      // Flat-packs stacked on the pallet, bottom first.
      for (let i = 0; i < count; i++) {
        out.push({ x: (rand() - 0.5) * 0.06, y: DISPLAY_SIZES.platform + i * 0.24, z: (rand() - 0.5) * 0.06, scale: 0.92, rotY: (rand() - 0.5) * 0.15, tiltX: 0, tiltZ: 0 });
      }
      break;
    case 'floor': {
      const spots = count === 1 ? [[0, 0]] : [[-0.2, -0.12], [0.2, 0.12]];
      for (let i = 0; i < count; i++) out.push(slot(spots[i % spots.length][0], S.platform, spots[i % spots.length][1], count === 1 ? 1 : 0.7));
      break;
    }
  }
  return out;
}

export function seeded(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
