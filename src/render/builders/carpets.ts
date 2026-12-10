import * as THREE from 'three';
import type { CarpetPlan } from '../dressing';
import { FURNITURE } from '../palette';
import { seeded } from './displays';
import { extrudeUp, roundedRectShape } from './walls';

/** Big patterned rugs under the room sets, spilling onto the floor around them. */

const INSET = 0.12;
const THICK = 0.014;
const RADIUS = 0.22;
const PX_PER_TILE = 96;
const CREAM = '#fffaf2';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

type Pattern = 'stripes' | 'border' | 'diamonds' | 'dots' | 'checks';
const PATTERNS: readonly Pattern[] = ['stripes', 'border', 'diamonds', 'dots', 'checks'];

export function buildCarpets(plans: readonly CarpetPlan[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'carpets';
  for (const plan of plans) {
    const rand = seeded(plan.seed);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
    const base = pick(FURNITURE.fabric);
    let second: number = pick(FURNITURE.fabric);
    if (second === base) second = 0xfffaf2;
    const pattern = pick(PATTERNS);

    const w = plan.w - INSET * 2;
    const h = plan.h - INSET * 2;
    const geo = extrudeUp(roundedRectShape(0, 0, w, h, [RADIUS, RADIUS, RADIUS, RADIUS]), THICK, 6);
    // Top cap: map the texture across the whole carpet.
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w, 1 - pos.getZ(i) / h);
    uv.needsUpdate = true;

    const map = carpetTexture(plan.w, plan.h, base, second, pattern, rand);
    const top = new THREE.MeshLambertMaterial({ map });
    const edge = new THREE.MeshLambertMaterial({ color: new THREE.Color(base).multiplyScalar(0.75) });
    const mesh = new THREE.Mesh(geo, [top, edge]);
    mesh.position.set(plan.col + INSET, 0.002, plan.row + INSET);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function carpetTexture(tw: number, th: number, base: number, second: number, pattern: Pattern, rand: () => number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const W = (canvas.width = Math.min(1024, tw * PX_PER_TILE));
  const H = (canvas.height = Math.min(1024, th * PX_PER_TILE));
  const ctx = canvas.getContext('2d')!;
  const px = W / tw; // pixels per tile
  const b = hex(base);
  const s = hex(second);
  ctx.fillStyle = b;
  ctx.fillRect(0, 0, W, H);

  switch (pattern) {
    case 'stripes': {
      const band = px * (0.25 + rand() * 0.2);
      const alongW = tw >= th;
      ctx.fillStyle = s;
      for (let k = band; k < (alongW ? W : H); k += band * 2.4) {
        if (alongW) ctx.fillRect(k, 0, band * 0.7, H);
        else ctx.fillRect(0, k, W, band * 0.7);
      }
      break;
    }
    case 'border': {
      ctx.strokeStyle = s;
      ctx.lineWidth = px * 0.14;
      ctx.strokeRect(px * 0.3, px * 0.3, W - px * 0.6, H - px * 0.6);
      ctx.lineWidth = px * 0.05;
      ctx.strokeStyle = CREAM;
      ctx.strokeRect(px * 0.5, px * 0.5, W - px, H - px);
      ctx.fillStyle = s;
      ctx.beginPath();
      ctx.ellipse(W / 2, H / 2, Math.max(px * 0.3, W / 2 - px * 0.9), Math.max(px * 0.3, H / 2 - px * 0.9), 0, 0, Math.PI * 2);
      ctx.globalAlpha = 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case 'diamonds': {
      const d = px * 0.5;
      ctx.fillStyle = s;
      for (let y = 0; y < H + d; y += d) {
        for (let x = ((y / d) % 2) * (d / 2); x < W + d; x += d) {
          ctx.beginPath();
          ctx.moveTo(x, y - d * 0.28);
          ctx.lineTo(x + d * 0.22, y);
          ctx.lineTo(x, y + d * 0.28);
          ctx.lineTo(x - d * 0.22, y);
          ctx.fill();
        }
      }
      break;
    }
    case 'dots': {
      const step = px * 0.34;
      ctx.fillStyle = s;
      for (let y = step / 2; y < H; y += step) {
        for (let x = step / 2 + ((Math.round(y / step) % 2) * step) / 2; x < W; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, step * 0.17, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'checks': {
      const step = px * 0.5;
      ctx.fillStyle = s;
      ctx.globalAlpha = 0.55;
      for (let y = 0; y < H; y += step) for (let x = ((y / step) % 2) * step; x < W; x += step * 2) ctx.fillRect(x, y, step, step);
      ctx.globalAlpha = 1;
      break;
    }
  }

  // Woven grain: faint fine lines both ways.
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#000000';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
  ctx.fillStyle = '#ffffff';
  for (let x = 0; x < W; x += 5) ctx.fillRect(x, 0, 1, H);
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
