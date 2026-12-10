import * as THREE from 'three';
import { formatPrice, priceOf } from '../../level/catalog';
import { salePrice } from '../../sim/sale';

/**
 * Small yellow price tags over loose floor items: a picture and a price.
 * (Displays get big hanging posters instead; see posters.ts.)
 */

const W = 192;
const H = 240;
const FONT = "ui-rounded, 'SF Pro Rounded', 'Segoe UI', system-ui, sans-serif";
/** World height of a tag, in tiles. */
const SIZE = 0.62;

const imageCache = new Map<string, HTMLImageElement>();
export const loadImage = (url: string): HTMLImageElement => {
  let img = imageCache.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    imageCache.set(url, img);
  }
  return img;
};

/** The catalog price, e.g. "$1,295" (or the sale price, with `percentOff`). */
export const priceLabel = (itemId: string, percentOff?: number): string =>
  formatPrice(percentOff === undefined ? priceOf(itemId) : salePrice(priceOf(itemId), percentOff));

const FONT_LOUD = "Impact, 'Arial Black', 'Segoe UI Black', system-ui, sans-serif";

/** A red starburst sticker with "−70%" on it, centred on (x, y), radius r. Deliberately loud. */
export function drawSaleBurst(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, percentOff: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.25);
  const spikes = 14;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * 0.78 : r;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = '#111111';
  ctx.fill();
  ctx.scale(0.88, 0.88);
  ctx.fillStyle = '#d62246';
  ctx.fill();
  ctx.fillStyle = '#ffe600';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${r * 0.62}px ${FONT_LOUD}`;
  ctx.fillText(`−${percentOff}%`, 0, r * 0.04);
  ctx.restore();
}

export class PriceTag {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private key = '';

  /** scale: bigger tags on small screens. sale: percent off per item, on sale day. */
  constructor(private readonly thumbnails: ReadonlyMap<string, string>, scale = 1, private readonly sale?: Readonly<Record<string, number>>) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true }));
    this.sprite.scale.set((SIZE * scale * W) / H, SIZE * scale, 1);
    this.sprite.center.set(0.5, 0);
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
    // Thumbnails are data URLs, but decoding is still async on first use.
    if (img && !img.complete) img.addEventListener('load', () => this.key === key && paint(), { once: true });
  }

  private paint(itemId: string, soldOut: boolean, img: HTMLImageElement | undefined, label?: string): void {
    const ctx = this.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    // Card with a drop shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.roundRect(10, 14, W - 16, H - 18, 18);
    ctx.fill();
    ctx.fillStyle = soldOut ? '#d9d6cf' : '#ffd166';
    ctx.beginPath();
    ctx.roundRect(6, 6, W - 16, H - 18, 18);
    ctx.fill();
    // White window with the product picture.
    ctx.fillStyle = '#fffaf2';
    ctx.beginPath();
    ctx.roundRect(20, 20, W - 44, W - 44, 12);
    ctx.fill();
    if (img?.complete) {
      ctx.globalAlpha = soldOut ? 0.35 : 1;
      ctx.drawImage(img, 22, 22, W - 48, W - 48);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'center';
    if (label) {
      // Warehouse location: white on dark, like the aisle signs.
      ctx.fillStyle = '#2b2d42';
      ctx.beginPath();
      ctx.roundRect(20, H - 64, W - 44, 46, 10);
      ctx.fill();
      ctx.fillStyle = soldOut ? '#8d8b94' : '#fffaf2';
      ctx.font = `900 38px ${FONT}`;
      ctx.fillText(label, (W - 10) / 2, H - 27);
    } else {
      ctx.fillStyle = soldOut ? '#8d8b94' : '#2b2d42';
      ctx.font = `900 40px ${FONT}`;
      ctx.fillText(soldOut ? 'Slut' : priceLabel(itemId, this.sale?.[itemId]), (W - 10) / 2, H - 28);
    }
    const off = this.sale?.[itemId];
    if (off !== undefined && !soldOut) drawSaleBurst(ctx, 46, 46, 42, off);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    (this.sprite.material as THREE.SpriteMaterial).dispose();
  }
}
