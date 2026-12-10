import * as THREE from 'three';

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
      ctx.fillText(soldOut ? 'Slut' : priceOf(itemId), (W - 10) / 2, H - 28);
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    (this.sprite.material as THREE.SpriteMaterial).dispose();
  }
}
