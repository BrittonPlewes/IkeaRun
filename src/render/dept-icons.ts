import type { DeptIcon } from '../level/schema';

/**
 * Flat pictograms for the departments (sofa, bed, pot, boxes), drawn with canvas
 * paths so the hanging signs and the HUD zone pill share one look. No three.js here.
 */

type Ctx = CanvasRenderingContext2D;

const rect = (ctx: Ctx, x: number, y: number, w: number, h: number, r = 0.08): void => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
};

/** Each icon is drawn in a -1..1 box, centred on the origin. */
const DRAW: Record<DeptIcon, (ctx: Ctx, under?: string) => void> = {
  living(ctx) {
    rect(ctx, -0.72, -0.55, 1.44, 0.62, 0.18); // back
    rect(ctx, -0.95, -0.12, 0.34, 0.74, 0.14); // arms
    rect(ctx, 0.61, -0.12, 0.34, 0.74, 0.14);
    rect(ctx, -0.66, 0.12, 1.32, 0.42, 0.1); // seat
    rect(ctx, -0.82, 0.55, 0.14, 0.26, 0.04); // legs
    rect(ctx, 0.68, 0.55, 0.14, 0.26, 0.04);
  },
  bedroom(ctx) {
    rect(ctx, -0.95, -0.7, 0.24, 1.5, 0.08); // headboard
    rect(ctx, -0.74, 0.0, 1.69, 0.5, 0.12); // mattress
    rect(ctx, -0.66, -0.26, 0.5, 0.26, 0.12); // pillow
    rect(ctx, -0.12, -0.16, 1.07, 0.2, 0.1); // duvet edge
    rect(ctx, 0.8, 0.5, 0.15, 0.3, 0.04); // foot leg
  },
  kitchen(ctx) {
    rect(ctx, -0.7, -0.25, 1.4, 0.95, 0.2); // pot
    rect(ctx, -0.82, -0.42, 1.64, 0.2, 0.1); // lid
    rect(ctx, -0.14, -0.6, 0.28, 0.2, 0.08); // knob
    rect(ctx, -0.98, -0.08, 0.3, 0.16, 0.08); // handles
    rect(ctx, 0.68, -0.08, 0.3, 0.16, 0.08);
    // Steam.
    ctx.lineWidth = 0.1;
    ctx.lineCap = 'round';
    for (const x of [-0.35, 0.35]) {
      ctx.beginPath();
      ctx.moveTo(x, -0.7);
      ctx.bezierCurveTo(x - 0.15, -0.8, x + 0.15, -0.9, x, -1.0);
      ctx.stroke();
    }
  },
  warehouse(ctx, under) {
    rect(ctx, -0.95, 0.02, 0.9, 0.78, 0.06); // bottom boxes
    rect(ctx, 0.05, 0.02, 0.9, 0.78, 0.06);
    rect(ctx, -0.45, -0.86, 0.9, 0.78, 0.06); // top box
    // Tape: painted in the colour underneath, or punched out if there isn't one.
    ctx.save();
    if (under) ctx.fillStyle = under;
    else ctx.globalCompositeOperation = 'destination-out';
    for (const [x, y] of [[-0.5, 0.02], [0.5, 0.02], [0, -0.86]] as const) rect(ctx, x - 0.07, y, 0.14, 0.3, 0.02);
    ctx.restore();
  },
  play(ctx) {
    // Three balls in a heap.
    for (const [x, y] of [[-0.45, 0.35], [0.45, 0.35], [0, -0.42]] as const) {
      ctx.beginPath();
      ctx.arc(x, y, 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  cafe(ctx) {
    // A bowl of meatballs.
    for (const [x, y] of [[-0.45, -0.2], [0, -0.28], [0.45, -0.2], [-0.22, -0.55], [0.22, -0.55]] as const) {
      ctx.beginPath();
      ctx.arc(x, y, 0.24, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0.05, 0.9, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  },
  sale(ctx, under) {
    // A price tag, tipped over, with its string hole and a % sign.
    ctx.save();
    ctx.rotate(-0.6);
    ctx.beginPath();
    ctx.moveTo(-0.95, 0);
    ctx.lineTo(-0.5, -0.55);
    ctx.lineTo(0.9, -0.55);
    ctx.quadraticCurveTo(0.98, -0.55, 0.98, -0.45);
    ctx.lineTo(0.98, 0.45);
    ctx.quadraticCurveTo(0.98, 0.55, 0.9, 0.55);
    ctx.lineTo(-0.5, 0.55);
    ctx.closePath();
    ctx.fill();
    if (under) {
      ctx.fillStyle = under;
      ctx.strokeStyle = under;
    } else {
      ctx.globalCompositeOperation = 'destination-out';
    }
    ctx.beginPath();
    ctx.arc(-0.55, 0, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 0.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.05, 0.35);
    ctx.lineTo(0.55, -0.35);
    ctx.stroke();
    for (const [x, y] of [[0.08, -0.2], [0.52, 0.2]] as const) {
      ctx.beginPath();
      ctx.arc(x, y, 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  },
};

/** Draw `icon` centred on (cx, cy), `size` px across, in `color` (details in `under`, if given). */
export function drawDeptIcon(ctx: Ctx, icon: DeptIcon, cx: number, cy: number, size: number, color: string, under?: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size / 2, size / 2);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  DRAW[icon](ctx, under);
  ctx.restore();
}

const urlCache = new Map<string, string>();
/** The icon as a small PNG data URL, for the DOM HUD. */
export function deptIconUrl(icon: DeptIcon, color: string, px = 64): string {
  const key = `${icon}|${color}|${px}`;
  let url = urlCache.get(key);
  if (!url) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = px;
    drawDeptIcon(canvas.getContext('2d')!, icon, px / 2, px / 2, px * 0.9, color);
    url = canvas.toDataURL();
    urlCache.set(key, url);
  }
  return url;
}
