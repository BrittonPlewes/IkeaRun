import { CATALOG } from '../level/catalog';
import type { LevelData } from '../level/schema';
import { COLORS, ZONE_COLORS } from '../render/palette';
import type { Exploration } from '../sim/explore';
import { Dir, Tile, type Grid } from '../sim/grid';
import { isStillNeeded } from '../sim/shopping';
import type { World } from '../sim/world';

type MapSize = 'small' | 'large' | 'hidden';
const TILE_PX: Record<Exclude<MapSize, 'hidden'>, number> = { small: 6, large: 11 };
const NEXT: Record<MapSize, MapSize> = { small: 'large', large: 'hidden', hidden: 'small' };

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const FOUND_SECRET = '#c9a8f2';

/**
 * Fog-of-war map: only tiles you've seen are drawn, and secret passages look
 * like wall until you've walked through one. North-up, with your arrow.
 */
export class Minimap {
  private readonly canvas = document.createElement('canvas');
  /** Explored terrain, redrawn only when exploration changes. */
  private readonly base = document.createElement('canvas');
  private drawnVersion = -1;
  private drawnSize: MapSize | undefined;
  private size: MapSize = 'small';

  constructor(
    root: HTMLElement,
    private readonly grid: Grid,
    private readonly level: LevelData,
  ) {
    this.canvas.className = 'hud-map';
    root.append(this.canvas);
  }

  /** Small → large → hidden. */
  cycleSize(): void {
    this.size = NEXT[this.size];
  }

  draw(world: World, exp: Exploration, cameraYaw: number): void {
    this.canvas.style.display = this.size === 'hidden' ? 'none' : '';
    if (this.size === 'hidden') return;
    // The parking lot is huge: shrink to fit.
    const px = TILE_PX[this.size] * Math.min(1, 42 / this.grid.width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.grid.width * px;
    const h = this.grid.height * px;

    if (this.drawnSize !== this.size) {
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
      this.canvas.width = this.base.width = Math.round(w * dpr);
      this.canvas.height = this.base.height = Math.round(h * dpr);
      this.drawnSize = this.size;
      this.drawnVersion = -1;
    }
    if (this.drawnVersion !== exp.version) {
      this.drawBase(exp, px * dpr);
      this.drawnVersion = exp.version;
    }

    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.base, 0, 0);
    ctx.scale(px * dpr, px * dpr); // from here on, units are tiles

    // Shelves you've seen that hold something you still need.
    for (const s of world.shelves) {
      if (!exp.seen[s.row * this.grid.width + s.col]) continue;
      const top = s.stock[s.stock.length - 1];
      if (top === undefined || !isStillNeeded(world.shoppingList, world.basket, top)) continue;
      dot(ctx, s.col + 0.5, s.row + 0.5, 0.55, hex(CATALOG[top]?.color ?? 0xffffff), '#ffd166', 0.22);
    }

    // Parked carts you've seen: grey squares, yellow-rimmed if your shopping is in one.
    for (const c of world.carts) {
      if (c.held || !exp.seen[Math.floor(c.pos.y) * this.grid.width + Math.floor(c.pos.x)]) continue;
      ctx.save();
      ctx.translate(c.pos.x, c.pos.y);
      ctx.rotate(c.heading);
      ctx.fillStyle = hex(COLORS.cartFrame);
      ctx.strokeStyle = c.contents.length ? '#ffd166' : '#2b2d42';
      ctx.lineWidth = c.contents.length ? 0.3 : 0.12;
      ctx.fillRect(-0.55, -0.32, 1.1, 0.64);
      ctx.strokeRect(-0.55, -0.32, 1.1, 0.64);
      ctx.restore();
    }

    // Staff: red dots (with a ring while they're chasing you).
    for (const st of world.staff) {
      dot(ctx, st.pos.x, st.pos.y, 0.6, hex(COLORS.staffVest), st.state === 'chase' ? hex(COLORS.alert) : '#fffaf2', st.state === 'chase' ? 0.35 : 0.18);
    }

    // You: a view wedge in the camera's direction, then your arrow.
    const p = world.player.pos;
    ctx.fillStyle = 'rgba(255, 250, 242, 0.25)';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, 3, cameraYaw - 0.5, cameraYaw + 0.5);
    ctx.closePath();
    ctx.fill();

    const f = world.player.facing;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(f);
    ctx.fillStyle = hex(COLORS.playerBody);
    ctx.strokeStyle = '#fffaf2';
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.moveTo(0.9, 0);
    ctx.lineTo(-0.55, 0.6);
    ctx.lineTo(-0.3, 0);
    ctx.lineTo(-0.55, -0.6);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  private drawBase(exp: Exploration, s: number): void {
    const ctx = this.base.getContext('2d')!;
    const g = this.grid;
    ctx.clearRect(0, 0, this.base.width, this.base.height);
    const wall = '#fffaf2';

    for (let r = 0; r < g.height; r++) {
      for (let c = 0; c < g.width; c++) {
        const i = r * g.width + c;
        if (!exp.seen[i]) continue;
        const zone = this.level.zoneDefs[g.zoneIds[g.zones[i]]];
        const colors = ZONE_COLORS[zone?.palette ?? 'neutral'];
        const t = g.tiles[i];
        let fill: string;
        if (t === Tile.Wall || t === Tile.Decoy) fill = wall;
        else if (t === Tile.Shelf) fill = hex(colors.shelf);
        else if (t === Tile.Exit) fill = hex(COLORS.exit);
        else if (t === Tile.Secret) fill = exp.found[i] ? FOUND_SECRET : wall;
        else fill = hex((c + r) % 2 ? colors.floorA : colors.floorB);
        ctx.fillStyle = fill;
        // Slight overlap avoids hairline seams between tiles.
        ctx.fillRect(c * s, r * s, s + 0.5, s + 0.5);

        if (g.flow[i] !== Dir.None) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          const d = s * 0.3;
          ctx.fillRect(c * s + s / 2 - d / 2, r * s + s / 2 - d / 2, d, d);
        }
      }
    }
  }
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, ring: string, ringWidth: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = ringWidth;
  ctx.strokeStyle = ring;
  ctx.stroke();
}
