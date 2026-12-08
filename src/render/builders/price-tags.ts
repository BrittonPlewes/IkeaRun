import * as THREE from 'three';
import type { DisplayStyle } from '../../level/catalog';

/**
 * The store's price tags: every stocked display gets one, all the same
 * yellow, showing a picture of what's there and a price. No names and no
 * special marking for list items: you still have to match the picture.
 */

const W = 192;
const H = 240;
const FONT = "ui-rounded, 'SF Pro Rounded', 'Segoe UI', system-ui, sans-serif";
/** World height of a tag, in tiles. */
const SIZE = 0.62;

/** How high the tag hangs over each kind of display. */
export const TAG_HEIGHT: Record<DisplayStyle, number> = { pedestal: 1.35, shelf: 1.6, bin: 1.05, floor: 1.35 };

const imageCache = new Map<string, HTMLImageElement>();
const loadImage = (url: string): HTMLImageElement => {
  let img = imageCache.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    imageCache.set(url, img);
  }
  return img;
};

/** A made-up but stable price, Swedish style ("149:-"). */
export function priceOf(itemId: string): string {
  let h = 0;
  for (const ch of itemId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const prices = [9, 19, 29, 49, 79, 99, 149, 199, 299, 499, 799];
  return `${prices[h % prices.length]}:-`;
}

export class PriceTag {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private key = '';

  constructor(private readonly thumbnails: ReadonlyMap<string, string>) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true }));
    this.sprite.scale.set((SIZE * W) / H, SIZE, 1);
    this.sprite.center.set(0.5, 0);
  }

  /** Redraws only when the item or sold-out state changes. */
  draw(itemId: string, soldOut: boolean): void {
    const key = `${itemId}|${soldOut}`;
    if (key === this.key) return;
    this.key = key;
    const url = this.thumbnails.get(itemId);
    const img = url ? loadImage(url) : undefined;
    const paint = () => this.paint(itemId, soldOut, img);
    paint();
    // Thumbnails are data URLs, but decoding is still async on first use.
    if (img && !img.complete) img.addEventListener('load', () => this.key === key && paint(), { once: true });
  }

  private paint(itemId: string, soldOut: boolean, img: HTMLImageElement | undefined): void {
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
    ctx.fillStyle = soldOut ? '#8d8b94' : '#2b2d42';
    ctx.textAlign = 'center';
    ctx.font = `900 40px ${FONT}`;
    ctx.fillText(soldOut ? 'Slut' : priceOf(itemId), (W - 10) / 2, H - 28);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    (this.sprite.material as THREE.SpriteMaterial).dispose();
  }
}
