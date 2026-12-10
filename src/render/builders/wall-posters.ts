import * as THREE from 'three';
import { DIR_VECTORS } from '../../sim/grid';
import type { WallPosterPlan } from '../dressing';
import { FURNITURE } from '../palette';
import { seeded } from './displays';

/**
 * Framed art on the walls: simple flat graphic prints (a sun over hills,
 * bold shapes, a cheery word). A dozen designs, shared between posters.
 */

const FONT = "ui-rounded, 'SF Pro Rounded', 'Segoe UI', system-ui, sans-serif";
const DESIGNS = 12;
const WORDS = ['HEJ!', 'FIKA', 'MYS', 'TACK', 'LAGOM', 'KOM IN'];
const FRAMES = [0x3a3a48, 0xc8a27a, 0xfffaf2, 0x9c6b43];
/** Centre height on the wall (walls are 1.4 tall). */
const HANG_Y = 0.82;

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

const textures = new Map<string, THREE.CanvasTexture>();
function design(index: number, landscape: boolean): THREE.CanvasTexture {
  const key = `${index}|${landscape}`;
  let tex = textures.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  const W = (canvas.width = landscape ? 200 : 160);
  const H = (canvas.height = landscape ? 160 : 200);
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(index * 97 + (landscape ? 5 : 1));
  const pick = () => hex(FURNITURE.fabric[Math.floor(rand() * FURNITURE.fabric.length)]);
  const paper = ['#fffaf2', '#f6e7cf', '#e8eef7', '#fbe5e1'][index % 4];
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);
  const c1 = pick();
  let c2 = pick();
  if (c2 === c1) c2 = '#2b2d42';
  const c3 = pick();

  switch (index % 4) {
    case 0: {
      // Sun over rolling hills.
      ctx.fillStyle = c1;
      ctx.beginPath();
      ctx.arc(W * (0.3 + rand() * 0.4), H * 0.4, Math.min(W, H) * 0.18, 0, Math.PI * 2);
      ctx.fill();
      for (const [col, y] of [[c2, 0.66], [c3, 0.78]] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, H);
        ctx.lineTo(0, H * y);
        ctx.bezierCurveTo(W * 0.3, H * (y - 0.15), W * 0.6, H * (y + 0.1), W, H * (y - 0.05));
        ctx.lineTo(W, H);
        ctx.fill();
      }
      break;
    }
    case 1: {
      // Bold overlapping circles and a bar.
      ctx.globalAlpha = 0.9;
      for (const col of [c1, c2, c3]) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(W * (0.2 + rand() * 0.6), H * (0.2 + rand() * 0.6), Math.min(W, H) * (0.15 + rand() * 0.15), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#2b2d42';
      ctx.fillRect(W * 0.12, H * 0.84, W * 0.5, 6);
      break;
    }
    case 2: {
      // A cheery word on a colour block.
      ctx.fillStyle = c1;
      ctx.fillRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
      const word = WORDS[Math.floor(index / 4) % WORDS.length];
      ctx.fillStyle = '#fffaf2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let size = 60;
      ctx.font = `900 ${size}px ${FONT}`;
      while (ctx.measureText(word).width > W * 0.7 && size > 16) ctx.font = `900 ${--size}px ${FONT}`;
      ctx.fillText(word, W / 2, H / 2);
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(W * 0.8, H * 0.2, 10, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 3: {
      // A leafy stem.
      ctx.strokeStyle = c2;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(W / 2, H * 0.9);
      ctx.quadraticCurveTo(W * 0.45, H * 0.5, W / 2, H * 0.12);
      ctx.stroke();
      ctx.fillStyle = c1;
      for (let k = 0; k < 5; k++) {
        const y = H * (0.25 + k * 0.13);
        const side = k % 2 ? 1 : -1;
        ctx.beginPath();
        ctx.ellipse(W / 2 + side * W * 0.14, y, W * 0.14, H * 0.045, side * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textures.set(key, tex);
  return tex;
}

export function buildWallPosters(plans: readonly WallPosterPlan[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'wall-posters';
  const frameMats = new Map<number, THREE.Material>();
  const frameMat = (c: number) => {
    let m = frameMats.get(c);
    if (!m) frameMats.set(c, (m = new THREE.MeshLambertMaterial({ color: c })));
    return m;
  };
  const artMats = new Map<THREE.Texture, THREE.Material>();
  for (const plan of plans) {
    const rand = seeded(plan.seed);
    const landscape = rand() < 0.4;
    const pw = landscape ? 0.62 : 0.48;
    const ph = landscape ? 0.48 : 0.6;
    const tex = design(Math.floor(rand() * DESIGNS), landscape);
    let art = artMats.get(tex);
    if (!art) artMats.set(tex, (art = new THREE.MeshLambertMaterial({ map: tex })));

    const [dx, dz] = DIR_VECTORS[plan.dir];
    const root = new THREE.Group();
    root.position.set(plan.col + 0.5 + dx * 0.5, HANG_Y, plan.row + 0.5 + dz * 0.5);
    root.rotation.y = Math.atan2(dx, dz); // local +z out of the wall
    const frame = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.06, ph + 0.06, 0.03), frameMat(FRAMES[Math.floor(rand() * FRAMES.length)]));
    frame.position.z = 0.015;
    frame.castShadow = true;
    const print = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), art);
    print.position.z = 0.031;
    root.add(frame, print);
    group.add(root);
  }
  return group;
}
