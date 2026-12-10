import * as THREE from 'three';

/**
 * Little floating labels ("+1 FNÜGGEL") that pop up over the player when
 * something lands in the basket, rise and fade. Drawn over everything so a
 * shelf never hides them.
 */

export const FLOAT_TUNING = {
  /** Seconds on screen. */
  life: 1.1,
  /** How far it rises over its life, in tiles. */
  rise: 1.1,
  /** World height of the label, in tiles. */
  height: 0.42,
  /** Starts this high over the floor. */
  startY: 1.75,
} as const;

export type FloatTone = 'good' | 'bad' | 'neutral';

const FONT = "ui-rounded, 'SF Pro Rounded', 'Segoe UI', system-ui, sans-serif";
const TONES: Record<FloatTone, { bg: string; ink: string; accent: string }> = {
  good: { bg: '#fffaf2', ink: '#2b2d42', accent: '#06a77d' },
  bad: { bg: '#d62246', ink: '#fffaf2', accent: '#ffd23f' },
  neutral: { bg: '#2b2d42', ink: '#fffaf2', accent: '#8ecae6' },
};

export interface FloatLabel {
  sprite: THREE.Sprite;
  age: number;
  baseY: number;
}

/** prefix is drawn in the tone's accent colour ("+1"), then the text. */
export function makeFloatLabel(prefix: string, text: string, tone: FloatTone): THREE.Sprite {
  const H = 96;
  const pad = 26;
  const gap = 14;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `900 56px ${FONT}`;
  ctx.font = font;
  const wp = ctx.measureText(prefix).width;
  const wt = ctx.measureText(text).width;
  const W = Math.ceil(pad * 2 + wp + gap + wt);
  canvas.width = W;
  canvas.height = H + 8;
  const t = TONES[tone];
  // Pill with a drop shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.roundRect(0, 8, W, H, H / 2);
  ctx.fill();
  ctx.fillStyle = t.bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, H / 2);
  ctx.fill();
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = t.accent;
  ctx.fillText(prefix, pad, H / 2 + 3);
  ctx.fillStyle = t.ink;
  ctx.fillText(text, pad + wp + gap, H / 2 + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  const h = FLOAT_TUNING.height;
  sprite.scale.set((h * canvas.width) / canvas.height, h, 1);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 10;
  return sprite;
}

/** Advance a label; returns false once it's done (and frees it). */
export function updateFloatLabel(f: FloatLabel, dt: number): boolean {
  f.age += dt;
  const k = f.age / FLOAT_TUNING.life;
  const mat = f.sprite.material as THREE.SpriteMaterial;
  if (k >= 1) {
    mat.map?.dispose();
    mat.dispose();
    f.sprite.removeFromParent();
    return false;
  }
  // Ease out as it rises; pop in over the first moment; fade over the last 40%.
  f.sprite.position.y = f.baseY + FLOAT_TUNING.rise * (1 - (1 - k) * (1 - k));
  const pop = Math.min(1, f.age / 0.12);
  const s = 0.6 + 0.4 * pop + 0.15 * Math.sin(Math.min(1, f.age / 0.25) * Math.PI);
  const h = FLOAT_TUNING.height;
  const aspect = f.sprite.scale.x / f.sprite.scale.y;
  f.sprite.scale.set(h * s * aspect, h * s, 1);
  mat.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
  return true;
}

export const BUBBLE_TUNING = {
  /** Seconds a shopper's remark stays up. */
  life: 1.8,
  /** World height of the bubble, in tiles. */
  height: 0.4,
  /** Gap between the top of their head and the bubble's tail. */
  gap: 0.12,
} as const;

/** A comic speech bubble (white, red outline, tail at the bottom) for a shopper's remark. */
export function makeSpeechBubble(text: string): THREE.Sprite {
  const H = 84;
  const tail = 20;
  const pad = 26;
  const line = 5;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `800 44px ${FONT}`;
  ctx.font = font;
  const W = Math.ceil(ctx.measureText(text).width + pad * 2);
  canvas.width = W + line * 2;
  canvas.height = H + tail + line * 2;
  const x0 = line;
  const y0 = line;
  const cx = canvas.width / 2;
  ctx.beginPath();
  ctx.roundRect(x0, y0, W, H, 24);
  // Tail, slightly off-centre like a comic.
  ctx.moveTo(cx - 14, y0 + H - 1);
  ctx.lineTo(cx - 4, y0 + H + tail);
  ctx.lineTo(cx + 12, y0 + H - 1);
  ctx.fillStyle = '#fffaf2';
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = '#d62246';
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Paint over the seam where the tail meets the box.
  ctx.fillRect(cx - 12, y0 + H - line - 1, 22, line + 2);
  ctx.font = font;
  ctx.fillStyle = '#2b2d42';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, y0 + H / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  const h = BUBBLE_TUNING.height;
  sprite.scale.set((h * canvas.width) / canvas.height, h, 1);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 9;
  return sprite;
}

/** Fade a bubble: pops in, holds, fades over the last 30%. Returns false once done (and frees it). */
export function updateSpeechBubble(sprite: THREE.Sprite, age: number): boolean {
  const k = age / BUBBLE_TUNING.life;
  const mat = sprite.material as THREE.SpriteMaterial;
  if (k >= 1) {
    mat.map?.dispose();
    mat.dispose();
    sprite.removeFromParent();
    return false;
  }
  const pop = Math.min(1, age / 0.15);
  const s = 0.5 + 0.5 * pop + 0.12 * Math.sin(Math.min(1, age / 0.3) * Math.PI);
  const h = BUBBLE_TUNING.height;
  const aspect = sprite.scale.x / sprite.scale.y;
  sprite.scale.set(h * s * aspect, h * s, 1);
  mat.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
  return true;
}
