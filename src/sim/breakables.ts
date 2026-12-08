import type { Body } from './entities';
import type { World } from './world';
import type { Vec2 } from './vec';

export type BreakableKind = 'vase' | 'lamp' | 'plates' | 'tower';
export const BREAKABLE_KINDS: readonly BreakableKind[] = ['vase', 'lamp', 'plates', 'tower'];
export const isBreakableKind = (k: unknown): k is BreakableKind => BREAKABLE_KINDS.includes(k as BreakableKind);

/** Fragile set dressing standing on the floor. */
export interface Breakable {
  pos: Vec2;
  kind: BreakableKind;
  radius: number;
  broken: boolean;
  /** Sim tick it broke on (for the shatter animation). */
  brokenTick: number;
  /** 0..1, how hard it's rocking; decays over time. */
  wobble: number;
  /** Direction it was last knocked (radians, sim plane). */
  knockDir: number;
}

export interface BreakableDef {
  pos: Vec2;
  kind: BreakableKind;
}

/**
 * radius: collision size. breakSpeed: closing speed (tiles/s) that shatters it;
 * anything gentler just makes it rock. The player sprints at 5.5.
 */
export const BREAKABLE_TUNING: Record<BreakableKind, { radius: number; breakSpeed: number; label: string }> = {
  vase: { radius: 0.2, breakSpeed: 2.6, label: 'a vase' },
  lamp: { radius: 0.18, breakSpeed: 2.2, label: 'a floor lamp' },
  plates: { radius: 0.24, breakSpeed: 2.0, label: 'a stack of plates' },
  tower: { radius: 0.3, breakSpeed: 3.0, label: 'a glassware tower' },
};

export const PENALTY_TUNING = {
  /** Seconds added per thing you break. "You broke it, you bought it." */
  breakage: 3,
  /** Seconds added at checkout per item in the basket that wasn't on the list. */
  extra: 2,
  /** Seconds you must keep touching a shelf before it gives you something you don't need. */
  extraGrace: 0.2,
  /** A display takes back an extra only if it started the run holding at least this many of that item. */
  returnMinStock: 2,
  /** Bounce off a standing breakable. */
  restitution: 0.2,
  /** Fraction of closing speed lost when smashing through one. */
  smashDrag: 0.4,
  /** Below this closing speed a touch doesn't even rock it. */
  wobbleMin: 0.3,
  /** Wobble decay per second. */
  wobbleDecay: 1.5,
} as const;

export function createBreakables(defs: readonly BreakableDef[]): Breakable[] {
  return defs.map((d) => ({
    pos: { x: d.pos.x, y: d.pos.y },
    kind: d.kind,
    radius: BREAKABLE_TUNING[d.kind].radius,
    broken: false,
    brokenTick: 0,
    wobble: 0,
    knockDir: 0,
  }));
}

/**
 * Bodies vs breakables. Standing breakables are immovable: a gentle touch
 * rocks them and bounces you off, a hard one shatters them. Shoppers only
 * break things while stumbling, and since stumbling comes from being shoved,
 * those breakages are the player's fault too.
 */
export function resolveBreakables(world: World, dt: number): void {
  const t = PENALTY_TUNING;
  for (let i = 0; i < world.breakables.length; i++) {
    const b = world.breakables[i];
    if (b.broken) continue;
    b.wobble = Math.max(0, b.wobble - t.wobbleDecay * dt);

    // Nothing breaks before the clock starts or after checkout.
    const live = world.phase === 'running';
    if (hit(world, i, b, world.player, live)) continue;
    for (const n of world.npcs) {
      if (n.active && hit(world, i, b, n, live && n.stumble > 0)) break;
    }
  }
}

/** Returns true if the breakable shattered. */
function hit(world: World, index: number, b: Breakable, body: Body, canBreak: boolean): boolean {
  let nx = body.pos.x - b.pos.x;
  let ny = body.pos.y - b.pos.y;
  const minD = b.radius + body.radius;
  const d2 = nx * nx + ny * ny;
  if (d2 >= minD * minD) return false;
  const d = Math.sqrt(d2);
  if (d > 1e-6) {
    nx /= d;
    ny /= d;
  } else {
    nx = 1;
    ny = 0;
  }

  const t = PENALTY_TUNING;
  const closing = -(body.vel.x * nx + body.vel.y * ny); // > 0: moving into it
  const tuning = BREAKABLE_TUNING[b.kind];

  if (canBreak && closing > tuning.breakSpeed) {
    b.broken = true;
    b.brokenTick = world.tick;
    b.knockDir = Math.atan2(-ny, -nx);
    body.vel.x += nx * closing * t.smashDrag;
    body.vel.y += ny * closing * t.smashDrag;
    world.penalties.push({ reason: 'broke', what: tuning.label, seconds: t.breakage });
    world.events.push({ type: 'broke', index, kind: b.kind, x: b.pos.x, y: b.pos.y, penalty: t.breakage });
    return true;
  }

  // Solid: push the body out and bounce it a little.
  body.pos.x = b.pos.x + nx * minD;
  body.pos.y = b.pos.y + ny * minD;
  if (closing > 0) {
    body.vel.x += nx * closing * (1 + t.restitution);
    body.vel.y += ny * closing * (1 + t.restitution);
    if (closing > t.wobbleMin) {
      b.wobble = Math.max(b.wobble, Math.min(1, closing / tuning.breakSpeed));
      b.knockDir = Math.atan2(-ny, -nx);
    }
  }
  return false;
}
