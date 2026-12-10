import * as THREE from 'three';
import { CATALOG, type DisplayStyle } from '../../level/catalog';
import { drawSaleBurst, loadImage, priceLabel } from './price-tags';

/**
 * Product posters hanging on strings over each display: a big picture on
 * the item's own colour, its name, what it is, and the price (or, on
 * warehouse racks, the rack's location). They swing round to face the
 * camera and tip up toward it.
 */

const W = 256;
const H = 320;
const FONT = "ui-rounded, 'SF Pro Rounded', 'Segoe UI', system-ui, sans-serif";

export const POSTER_SIZE = {
  /** World size of the board, in tiles. */
  width: 0.72,
  height: 0.9,
  /** How far the board tips back toward the chase cam (radians). */
  tilt: 0.55,
  /** Strings run this far above the board. */
  string: 1.1,
} as const;

/** Height of the board's top edge over each kind of display. */
/** Enlarged (mobile) signs hang this much higher, so they don't cover what's under them. */
export const BIG_SIGN_LIFT = 1.2;

export const POSTER_TOP: Record<DisplayStyle, number> = { pedestal: 2.25, shelf: 2.5, bin: 1.85, floor: 2.4, rack: 2.75, pallet: 1.95 };

const STRING = 0x5c5470;
const DOWEL = 0xc8a27a;

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** Perceived brightness 0..1. */
function luminance(c: number): number {
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

let shared: { board: THREE.PlaneGeometry; dowel: THREE.BoxGeometry; string: THREE.CylinderGeometry; dowelMat: THREE.Material; stringMat: THREE.Material } | undefined;
function parts() {
  if (!shared) {
    const S = POSTER_SIZE;
    const board = new THREE.PlaneGeometry(S.width, S.height);
    board.translate(0, -S.height / 2, 0); // hang from the top edge
    shared = {
      board,
      dowel: new THREE.BoxGeometry(S.width + 0.08, 0.04, 0.04),
      string: new THREE.CylinderGeometry(0.008, 0.008, S.string, 4).translate(0, S.string / 2, 0),
      dowelMat: new THREE.MeshLambertMaterial({ color: DOWEL }),
      stringMat: new THREE.MeshBasicMaterial({ color: STRING }),
    };
  }
  return shared;
}

export class Poster {
  /** Turn this about y to face the camera (see `face`). */
  readonly root = new THREE.Group();
  private readonly swing = new THREE.Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.MeshBasicMaterial;
  private key = '';
  private readonly phase: number;

  /**
   * scale: bigger boards on small screens; they grow upward so they still clear the display,
   * and hang a further 20% higher so the board doesn't hide the goods from the high camera.
   */
  constructor(
    private readonly thumbnails: ReadonlyMap<string, string>,
    x: number,
    top: number,
    z: number,
    scale = 1,
    /** Sale day: percent off per item. */
    private readonly sale?: Readonly<Record<string, number>>,
  ) {
    const S = POSTER_SIZE;
    const p = parts();
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });

    this.root.position.set(x, (top + POSTER_SIZE.height * (scale - 1)) * (scale > 1 ? BIG_SIGN_LIFT : 1), z);
    this.root.scale.setScalar(scale);
    this.phase = x * 1.3 + z * 0.7;
    // Strings straight up from the dowel ends.
    for (const sx of [-1, 1]) {
      const s = new THREE.Mesh(p.string, p.stringMat);
      s.position.x = sx * (S.width / 2 - 0.04);
      this.root.add(s);
    }
    this.root.add(this.swing);
    this.swing.rotation.x = -S.tilt;
    const board = new THREE.Mesh(p.board, this.material);
    const topDowel = new THREE.Mesh(p.dowel, p.dowelMat);
    const bottomDowel = new THREE.Mesh(p.dowel, p.dowelMat);
    bottomDowel.position.y = -S.height;
    topDowel.castShadow = bottomDowel.castShadow = true;
    this.swing.add(board, topDowel, bottomDowel);
  }

  /** Face a camera looking along (fx, fz) in the ground plane; t in seconds, for a lazy sway. */
  face(fx: number, fz: number, t: number): void {
    this.root.rotation.y = Math.atan2(-fx, -fz);
    this.swing.rotation.z = Math.sin(t * 0.9 + this.phase) * 0.035;
  }

  /** Redraws only when the item or sold-out state changes. label: a rack's location, shown instead of the price. */
  draw(itemId: string, soldOut: boolean, label?: string): void {
    const key = `${itemId}|${soldOut}|${label}`;
    if (key === this.key) return;
    this.key = key;
    const url = this.thumbnails.get(itemId);
    const img = url ? loadImage(url) : undefined;
    const paint = () => this.paint(itemId, soldOut, img, label);
    paint();
    if (img && !img.complete) img.addEventListener('load', () => this.key === key && paint(), { once: true });
  }

  private paint(itemId: string, soldOut: boolean, img: HTMLImageElement | undefined, label?: string): void {
    const ctx = this.canvas.getContext('2d')!;
    const def = CATALOG[itemId];
    const color = soldOut ? 0xc9c5bd : def?.color ?? 0xffd166;
    const ink = luminance(color) > 0.62 ? '#2b2d42' : '#fffaf2';
    ctx.clearRect(0, 0, W, H);

    // Paper border, then the colour panel.
    ctx.fillStyle = '#fffaf2';
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 16);
    ctx.fill();
    ctx.fillStyle = hex(color);
    ctx.beginPath();
    ctx.roundRect(10, 10, W - 20, H - 20, 10);
    ctx.fill();
    // A few big soft dots for a printed feel.
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (const [cx, cy, r] of [[40, 250, 60], [220, 70, 46], [200, 290, 30]] as const) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Name, shrunk to fit.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = ink;
    let size = 46;
    ctx.font = `900 ${size}px ${FONT}`;
    while (ctx.measureText(itemId).width > W - 40 && size > 20) ctx.font = `900 ${--size}px ${FONT}`;
    ctx.fillText(itemId, W / 2, 58);

    // Picture window.
    const pic = 164;
    const px = (W - pic) / 2;
    const py = 72;
    ctx.fillStyle = '#fffaf2';
    ctx.beginPath();
    ctx.arc(W / 2, py + pic / 2, pic / 2, 0, Math.PI * 2);
    ctx.fill();
    if (img?.complete) {
      ctx.globalAlpha = soldOut ? 0.35 : 1;
      ctx.drawImage(img, px + 6, py + 6, pic - 12, pic - 12);
      ctx.globalAlpha = 1;
    }

    // What it is.
    ctx.fillStyle = ink;
    ctx.font = `700 22px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(def?.kind ?? '', 22, H - 30);

    // Price bubble, or the rack's location plate.
    ctx.textAlign = 'center';
    if (label) {
      ctx.font = `900 34px ${FONT}`;
      const w = Math.max(70, ctx.measureText(label).width + 22);
      ctx.fillStyle = '#2b2d42';
      ctx.beginPath();
      ctx.roundRect(W - 18 - w, H - 68, w, 46, 10);
      ctx.fill();
      ctx.fillStyle = soldOut ? '#8d8b94' : '#fffaf2';
      ctx.fillText(label, W - 18 - w / 2, H - 32);
    } else if (!soldOut) {
      const off = this.sale?.[itemId];
      const price = priceLabel(itemId, off);
      ctx.font = `900 34px ${FONT}`;
      const w = ctx.measureText(price).width + 24;
      ctx.fillStyle = off === undefined ? '#ffd166' : '#ffe600';
      ctx.beginPath();
      ctx.roundRect(W - 18 - w, H - 68, w, 46, 23);
      ctx.fill();
      if (off !== undefined) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#d62246';
        ctx.stroke();
      }
      ctx.fillStyle = off === undefined ? '#2b2d42' : '#d62246';
      ctx.fillText(price, W - 18 - w / 2, H - 33);
      if (off !== undefined) {
        // What it was, crossed out, over the bubble.
        const was = priceLabel(itemId);
        ctx.font = `800 22px ${FONT}`;
        ctx.fillStyle = ink;
        const tw = ctx.measureText(was).width;
        const tx = W - 18 - w / 2;
        ctx.fillText(was, tx, H - 76);
        ctx.strokeStyle = '#d62246';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(tx - tw / 2 - 3, H - 82);
        ctx.lineTo(tx + tw / 2 + 3, H - 90);
        ctx.stroke();
      }
    }

    const off = this.sale?.[itemId];
    if (off !== undefined && !soldOut) drawSaleBurst(ctx, 62, 112, 56, off);

    if (soldOut) {
      // Diagonal "Slut" band.
      ctx.save();
      ctx.translate(W / 2, py + pic / 2);
      ctx.rotate(-0.35);
      ctx.fillStyle = '#d62246';
      ctx.fillRect(-W, -24, W * 2, 48);
      ctx.fillStyle = '#fffaf2';
      ctx.font = `900 36px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.fillText('SLUT', 0, 2);
      ctx.restore();
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}
