import * as THREE from 'three';
import type { ParsedLevel } from '../../level/loader';
import { isSolid } from '../../sim/grid';

/**
 * Sale day dressing: big ugly banners hung all over the floor, the starting
 * line painted in hazard stripes, and a chequered finish line with banners
 * over it. Placement comes from the level (zones flagged start / finish, and
 * the open floor), so any sale layout gets dressed.
 */
export const SALE_DRESSING = {
  /** Banner size (tiles) and the height of its top edge. */
  width: 2.3,
  height: 0.75,
  top: 3.3,
  /** How far each one tips back toward the chase cam. */
  tilt: 0.5,
  /** A column of banners every this many tiles across the floor, one per this many tiles down it. */
  every: 7,
  spacing: 5,
  /** Painted lines. */
  lineWidth: 0.22,
} as const;

/** Clashing, shouty, deliberately ugly. [background, text, outline] */
const LOOKS: readonly [string, string, string][] = [
  ['#ffe600', '#d62246', '#111111'],
  ['#d62246', '#ffe600', '#111111'],
  ['#111111', '#ffe600', '#d62246'],
  ['#ff3ea5', '#ffffff', '#111111'],
  ['#00e5ff', '#d62246', '#111111'],
  ['#7cff00', '#111111', '#ff3ea5'],
];
const SLOGANS = ['BLACK FRIDAY', 'MEGA REA!!!', 'UP TO 90% OFF', 'ALLT SKA BORT!', 'DOORBUSTERS!', 'PRISRAS!', '−70%!!!', 'SALE SALE SALE', 'KÖP KÖP KÖP!', 'LOWEST PRICES EVER*'];
const FONT = "Impact, 'Arial Black', 'Segoe UI Black', system-ui, sans-serif";

export function buildSaleDressing(level: ParsedLevel): THREE.Group {
  const group = new THREE.Group();
  group.name = 'sale';
  if (!level.sale) return group;
  const { grid, data } = level;
  const flag = (col: number, row: number, f: 'start' | 'finish') => !!data.zoneDefs[grid.zoneIds[grid.zones[row * grid.width + col]]]?.[f];
  const open = (col: number, row: number) => !isSolid(grid, col, row);

  // Lines: wherever open floor in the pen meets open floor outside it (and the same for the finish).
  for (const f of ['start', 'finish'] as const) {
    const segments: { x: number; z: number; along: 'x' | 'z' }[] = [];
    for (let r = 0; r < grid.height; r++) {
      for (let c = 0; c < grid.width; c++) {
        if (!open(c, r)) continue;
        if (c + 1 < grid.width && open(c + 1, r) && flag(c, r, f) !== flag(c + 1, r, f)) segments.push({ x: c + 1, z: r + 0.5, along: 'z' });
        if (r + 1 < grid.height && open(c, r + 1) && flag(c, r, f) !== flag(c, r + 1, f)) segments.push({ x: c + 0.5, z: r + 1, along: 'x' });
      }
    }
    group.add(f === 'start' ? hazardLine(segments) : chequeredLine(segments));
    if (f === 'finish') {
      // FINISH banners over the line, every few tiles.
      segments.forEach((s, k) => {
        if (k % SALE_DRESSING.spacing !== 2) return;
        group.add(banner('FINISH · MÅL', ['#ffffff', '#d62246', '#111111'], s.x, s.z, true));
      });
    }
  }

  // Banners over the sale floor: columns of them, hung over open floor away from walls.
  let n = 0;
  for (let c = 2; c < grid.width - 2; c += SALE_DRESSING.every) {
    for (let r = 2; r < grid.height - 2; r += SALE_DRESSING.spacing) {
      if (flag(c, r, 'start') || flag(c, r, 'finish')) continue;
      if (!open(c, r) || !open(c - 1, r) || !open(c + 1, r)) continue;
      const look = LOOKS[(n * 7 + c) % LOOKS.length];
      group.add(banner(SLOGANS[n % SLOGANS.length], look, c + 0.5, r + 0.5, false, ((n * 37) % 9) / 9 - 0.5));
      n++;
    }
  }
  return group;
}

/** A banner hung on two strings, facing the camera (which looks east), tipped back, a little crooked. */
function banner(text: string, [bg, fg, outline]: readonly [string, string, string], x: number, z: number, wide: boolean, crooked = 0): THREE.Group {
  const S = SALE_DRESSING;
  const w = wide ? S.width * 1.3 : S.width;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * S.height) / w);
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;
  // Zigzag edges, like a torn price sticker.
  ctx.fillStyle = outline;
  ctx.beginPath();
  const teeth = 18;
  ctx.moveTo(0, 0);
  for (let i = 0; i <= teeth; i++) ctx.lineTo((W * i) / teeth, i % 2 ? 10 : 0);
  ctx.lineTo(W, H);
  for (let i = teeth; i >= 0; i--) ctx.lineTo((W * i) / teeth, i % 2 ? H - 10 : H);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = bg;
  ctx.fillRect(10, 16, W - 20, H - 32);
  if (wide) {
    // Chequered ends on the finish banner.
    const sq = (H - 32) / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#111111' : '#ffffff';
      ctx.fillRect(10 + j * sq, 16 + i * sq, sq, sq);
      ctx.fillRect(W - 10 - (j + 1) * sq, 16 + i * sq, sq, sq);
    }
  }
  ctx.save();
  ctx.translate(W / 2, H / 2 + 4);
  ctx.rotate(-0.04);
  let size = H * 0.62;
  ctx.font = `900 ${size}px ${FONT}`;
  const room = wide ? W - 2 * (10 + 3 * ((H - 32) / 4)) - 20 : W - 50;
  while (ctx.measureText(text).width > room && size > 12) ctx.font = `900 ${--size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = outline;
  ctx.strokeText(text, 3, 4);
  ctx.fillStyle = outline;
  ctx.fillText(text, 3, 4);
  ctx.fillStyle = fg;
  ctx.fillText(text, 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(w, S.height).translate(0, -S.height / 2, 0);
  const board = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  const root = new THREE.Group();
  root.position.set(x, S.top, z);
  root.rotation.y = -Math.PI / 2 + crooked * 0.25; // face west, toward the camera
  const swing = new THREE.Group();
  swing.rotation.x = -S.tilt;
  swing.rotation.z = crooked * 0.12;
  swing.add(board);
  const stringMat = new THREE.MeshBasicMaterial({ color: 0x5c5470 });
  for (const sx of [-1, 1]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.2, 4).translate(0, 0.6, 0), stringMat);
    s.position.x = sx * (w / 2 - 0.1);
    root.add(s);
  }
  root.add(swing);
  return root;
}

/** Yellow and black hazard stripes along each segment. */
function hazardLine(segments: { x: number; z: number; along: 'x' | 'z' }[]): THREE.Group {
  const g = new THREE.Group();
  const yellow = new THREE.MeshBasicMaterial({ color: 0xffe600 });
  const black = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const piece = 0.25;
  const geo = new THREE.BoxGeometry(SALE_DRESSING.lineWidth, 0.02, piece);
  for (const s of segments) {
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(geo, k % 2 ? black : yellow);
      const off = -0.5 + piece * (k + 0.5);
      if (s.along === 'z') m.position.set(s.x, 0.012, s.z + off);
      else {
        m.position.set(s.x + off, 0.012, s.z);
        m.rotation.y = Math.PI / 2;
      }
      g.add(m);
    }
  }
  return g;
}

/** Black and white squares, two wide, along each segment. */
function chequeredLine(segments: { x: number; z: number; along: 'x' | 'z' }[]): THREE.Group {
  const g = new THREE.Group();
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const black = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const sq = 0.25;
  const geo = new THREE.BoxGeometry(sq, 0.02, sq);
  for (const s of segments) {
    for (let k = 0; k < 4; k++) {
      for (let j = 0; j < 2; j++) {
        const m = new THREE.Mesh(geo, (k + j) % 2 ? black : white);
        const along = -0.5 + sq * (k + 0.5);
        const across = (j - 0.5) * sq;
        if (s.along === 'z') m.position.set(s.x + across, 0.012, s.z + along);
        else m.position.set(s.x + along, 0.012, s.z + across);
        g.add(m);
      }
    }
  }
  return g;
}
