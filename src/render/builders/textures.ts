import * as THREE from 'three';
import type { ZonePalette } from '../../level/schema';
import { seeded } from './displays';

/**
 * Subtle procedural surface textures. All are near-white greyscale, so they
 * multiply over the flat colours already chosen (zone floors, wall paint)
 * and only add a little grain and structure: seams, planks, a skirting board.
 */

export type FloorPattern = 'wood' | 'tile' | 'smalltile' | 'concrete' | 'asphalt';

/** Which floor each department palette gets; racked (warehouse) zones are always concrete. */
export const FLOOR_PATTERN: Record<ZonePalette, FloorPattern> = {
  warm: 'wood',
  sunny: 'wood',
  cool: 'tile',
  fresh: 'smalltile',
  neutral: 'concrete',
  asphalt: 'asphalt',
};

const cache = new Map<string, THREE.CanvasTexture>();

function canvasTexture(key: string, size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  let tex = cache.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

/** Tiny dots, a shade darker or lighter than the base: printed-paper grain. */
function speckle(ctx: CanvasRenderingContext2D, size: number, count: number, alpha: number, seed: number): void {
  const rand = seeded(seed);
  for (let i = 0; i < count; i++) {
    const dark = rand() < 0.6;
    ctx.fillStyle = dark ? `rgba(60,50,40,${alpha * (0.5 + rand())})` : `rgba(255,255,255,${alpha * 2})`;
    const r = 0.6 + rand() * 1.4;
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** One floor tile's worth (UV 0..1 across a tile). */
export function floorTexture(pattern: FloorPattern): THREE.CanvasTexture {
  return canvasTexture(`floor:${pattern}`, 256, (ctx, s) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, s, s);
    const line = (x0: number, y0: number, x1: number, y1: number, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    };
    switch (pattern) {
      case 'wood': {
        // Three planks across the tile, butt joints staggered, a few soft grain streaks.
        const rand = seeded(11);
        const plank = s / 3;
        for (let i = 0; i < 3; i++) {
          const y = i * plank;
          ctx.fillStyle = `rgba(90,60,30,${0.015 + rand() * 0.03})`;
          ctx.fillRect(0, y, s, plank);
          for (let g = 0; g < 4; g++) {
            const gy = y + 8 + rand() * (plank - 16);
            ctx.strokeStyle = 'rgba(90,60,30,0.05)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.bezierCurveTo(s * 0.3, gy + (rand() - 0.5) * 8, s * 0.7, gy + (rand() - 0.5) * 8, s, gy);
            ctx.stroke();
          }
          line(0, y + 1, s, y + 1, 'rgba(70,45,25,0.16)', 2.5);
          const joint = ((i * 0.37 + 0.2) % 1) * s;
          line(joint, y, joint, y + plank, 'rgba(70,45,25,0.13)', 2.5);
        }
        break;
      }
      case 'tile': {
        speckle(ctx, s, 260, 0.05, 23);
        ctx.strokeStyle = 'rgba(60,60,90,0.13)';
        ctx.lineWidth = 5;
        ctx.strokeRect(0, 0, s, s);
        // A soft highlight in one corner so tiles read as slightly glazed.
        const g = ctx.createRadialGradient(s * 0.3, s * 0.3, 0, s * 0.3, s * 0.3, s * 0.6);
        g.addColorStop(0, 'rgba(255,255,255,0.0)');
        g.addColorStop(1, 'rgba(40,40,80,0.04)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
        break;
      }
      case 'smalltile': {
        speckle(ctx, s, 160, 0.04, 31);
        ctx.strokeStyle = 'rgba(40,80,60,0.14)';
        ctx.lineWidth = 4;
        for (const k of [0, s / 2]) {
          line(k, 0, k, s, ctx.strokeStyle, 4);
          line(0, k, s, k, ctx.strokeStyle, 4);
        }
        // Every other small tile a hair darker: a faint checker.
        ctx.fillStyle = 'rgba(40,80,60,0.035)';
        ctx.fillRect(0, 0, s / 2, s / 2);
        ctx.fillRect(s / 2, s / 2, s / 2, s / 2);
        break;
      }
      case 'asphalt':
        speckle(ctx, s, 900, 0.1, 61);
        break;
      case 'concrete': {
        const rand = seeded(47);
        for (let i = 0; i < 9; i++) {
          const x = rand() * s;
          const y = rand() * s;
          const r = 30 + rand() * 70;
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, `rgba(70,70,80,${0.03 + rand() * 0.03})`);
          g.addColorStop(1, 'rgba(70,70,80,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, s, s);
        }
        speckle(ctx, s, 520, 0.07, 53);
        // Slab joint along one edge only, so joints fall every tile without a heavy grid.
        line(0, 1, s, 1, 'rgba(50,50,60,0.12)', 2);
        break;
      }
    }
  });
}

/**
 * Wall sides: u runs along the wall (one tile per repeat), v from floor (0)
 * to the top (1). Skirting board, a faint panel seam each tile, grain, and
 * a little shade toward the floor.
 */
export function wallTexture(): THREE.CanvasTexture {
  return canvasTexture('wall', 256, (ctx, s) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, s, s);
    // Canvas y runs top-down; v = 1 (wall top) is the canvas top.
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.55, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(60,50,80,0.10)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 200, 0.035, 71);
    // Skirting board.
    const skirt = s * 0.1;
    ctx.fillStyle = 'rgba(60,50,80,0.14)';
    ctx.fillRect(0, s - skirt, s, skirt);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(0, s - skirt - 3, s, 3);
    // Panel seam.
    ctx.fillStyle = 'rgba(60,50,80,0.07)';
    ctx.fillRect(0, 0, 3, s - skirt);
    // A thin top edge, just under the cap.
    ctx.fillStyle = 'rgba(60,50,80,0.06)';
    ctx.fillRect(0, 0, s, 5);
  });
}
