import type { Body } from './entities';
import type { Vec2 } from './vec';

/**
 * A single product standing loose on the floor (a vase by a wall, a lamp in a
 * corner). Solid until picked up. Touching one is like touching a display: it
 * comes with you instantly if it's on your list, otherwise after a brief linger.
 * Bumping it only makes it rock; nothing breaks on foot. A cart is another
 * matter: `onHit` decides whether an impact smashes it.
 */
export interface FloorItem {
  pos: Vec2;
  itemId: string;
  radius: number;
  taken: boolean;
  /** Smashed by a cart (taken, but gone for good: it can't be put back). */
  smashed: boolean;
  /** 0..1, how hard it's rocking; decays over time. */
  wobble: number;
  /** Direction it was last knocked (radians, sim plane). */
  knockDir: number;
}

export interface FloorItemDef {
  pos: Vec2;
  itemId: string;
  radius: number;
}

export const FLOOR_ITEM_TUNING = {
  /** Bounce off a standing item. */
  restitution: 0.2,
  /** Below this closing speed a touch doesn't rock it. */
  wobbleMin: 0.3,
  /** Closing speed that rocks it as hard as it goes. */
  wobbleFull: 3,
  /** Wobble decay per second. */
  wobbleDecay: 1.5,
} as const;

export function createFloorItems(defs: readonly FloorItemDef[]): FloorItem[] {
  return defs.map((d) => ({ pos: { x: d.pos.x, y: d.pos.y }, itemId: d.itemId, radius: d.radius, taken: false, smashed: false, wobble: 0, knockDir: 0 }));
}

/** Return true if this impact destroys the item (the body then carries on through). */
export type FloorHit = (item: FloorItem, index: number, body: Body, closing: number) => boolean;

/** Bodies vs standing floor items: immovable, a little bouncy, and they rock when knocked. */
export function resolveFloorItems(items: readonly FloorItem[], bodies: readonly Body[], dt: number, onHit?: FloorHit): void {
  const t = FLOOR_ITEM_TUNING;
  items.forEach((f, i) => {
    if (f.taken) return;
    f.wobble = Math.max(0, f.wobble - t.wobbleDecay * dt);
    for (const body of bodies) if (!f.taken) push(f, i, body, onHit);
  });
}

function push(f: FloorItem, index: number, body: Body, onHit?: FloorHit): void {
  let nx = body.pos.x - f.pos.x;
  let ny = body.pos.y - f.pos.y;
  const minD = f.radius + body.radius;
  const d2 = nx * nx + ny * ny;
  if (d2 >= minD * minD) return;
  const d = Math.sqrt(d2);
  if (d > 1e-6) {
    nx /= d;
    ny /= d;
  } else {
    nx = 1;
    ny = 0;
  }
  const t = FLOOR_ITEM_TUNING;
  const closing0 = -(body.vel.x * nx + body.vel.y * ny);
  if (onHit?.(f, index, body, closing0)) {
    f.taken = true;
    return;
  }
  body.pos.x = f.pos.x + nx * minD;
  body.pos.y = f.pos.y + ny * minD;
  const closing = -(body.vel.x * nx + body.vel.y * ny); // > 0: moving into it
  if (closing <= 0) return;
  body.vel.x += nx * closing * (1 + t.restitution);
  body.vel.y += ny * closing * (1 + t.restitution);
  if (closing > t.wobbleMin) {
    f.wobble = Math.max(f.wobble, Math.min(1, closing / t.wobbleFull));
    f.knockDir = Math.atan2(-ny, -nx);
  }
}
