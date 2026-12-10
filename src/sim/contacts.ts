import { onPlayerBumpedNpc } from './crowd';
import { CONTACT_TUNING, NPC_TUNING, type Body } from './entities';
import { nextFloat } from './rng';
import type { CartProxy } from './cart';
import { STAFF_TUNING, recordBump, type Staff } from './staff';
import type { World } from './world';

const bodies: Body[] = [];
const neighbors: number[] = [];

/** Body ids: the player, a shopper (index into world.npcs), staff, or part of a cart. */
const PLAYER = -1;
const STAFF = -2;
const CART_HELD = -3;
const CART_PARKED = -4;
/** Per body: which cart rig it belongs to (the player, while pushing one), or -1. Parts of one rig don't collide. */
const rigs: number[] = [];

/**
 * Circle-vs-circle contacts between the player (body 0), active shoppers and
 * staff.
 * Momentum is exchanged with a restitution that grows with impact speed, so
 * a gentle push nudges and a sprint scatters. Two positional passes, one
 * impulse pass.
 */
export function solveContacts(world: World, carts: readonly CartProxy[] = [], crowd = true): void {
  bodies.length = 0;
  rigs.length = 0;
  bodies.push(world.player);
  const npcIds: number[] = [PLAYER];
  rigs.push(world.carts.findIndex((c) => c.held));
  world.npcs.forEach((n, i) => {
    if (!n.active || !crowd) return;
    bodies.push(n);
    npcIds.push(i);
    rigs.push(world.groups[n.group].cart >= 0 && world.carts[world.groups[n.group].cart].pusher === i ? world.groups[n.group].cart : -1);
  });
  for (const s of crowd ? world.staff : []) {
    bodies.push(s);
    npcIds.push(STAFF);
    rigs.push(-1);
  }
  for (const c of carts) {
    bodies.push(c);
    npcIds.push(c.held ? CART_HELD : CART_PARKED);
    rigs.push(c.cart);
  }

  for (let pass = 0; pass < 2; pass++) {
    world.hash.clear();
    bodies.forEach((b, i) => world.hash.insert(i, b.pos.x, b.pos.y));

    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      neighbors.length = 0;
      world.hash.query(a.pos.x, a.pos.y, neighbors);
      for (const j of neighbors) {
        if (j <= i || (rigs[i] >= 0 && rigs[i] === rigs[j])) continue;
        const b = bodies[j];
        let nx = b.pos.x - a.pos.x;
        let ny = b.pos.y - a.pos.y;
        const minD = a.radius + b.radius;
        const d2 = nx * nx + ny * ny;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-6) {
          nx /= d;
          ny /= d;
        } else {
          nx = 1;
          ny = 0;
        }

        const ia = 1 / a.mass;
        const ib = 1 / b.mass;
        const corr = (minD - d) / (ia + ib);
        a.pos.x -= nx * corr * ia;
        a.pos.y -= ny * corr * ia;
        b.pos.x += nx * corr * ib;
        b.pos.y += ny * corr * ib;

        if (npcIds[i] === STAFF && npcIds[j] >= 0) (a as Staff).jostled = STAFF_TUNING.crowdHold;
        if (npcIds[j] === STAFF && npcIds[i] >= 0) (b as Staff).jostled = STAFF_TUNING.crowdHold;

        if (pass !== 0) continue;
        const vn = (a.vel.x - b.vel.x) * nx + (a.vel.y - b.vel.y) * ny; // > 0: closing
        if (vn <= 0) continue;
        const t = CONTACT_TUNING;
        const e = Math.min(t.restitutionMax, t.restitutionBase + t.restitutionPerSpeed * vn);
        const jImp = ((1 + e) * vn) / (ia + ib);
        a.vel.x -= nx * jImp * ia;
        a.vel.y -= ny * jImp * ia;
        b.vel.x += nx * jImp * ib;
        b.vel.y += ny * jImp * ib;

        // Staff don't knock shoppers over; they say sorry and slow down.
        onImpact(world, npcIds[i], a, -nx, -ny, npcIds[j] === STAFF && npcIds[i] >= 0 ? 0 : vn);
        onImpact(world, npcIds[j], b, nx, ny, npcIds[i] === STAFF && npcIds[j] >= 0 ? 0 : vn);
        // The player (or the cart they're pushing) ran into a shopper.
        const pusher = (id: number) => id === PLAYER || id === CART_HELD;
        const victim = pusher(npcIds[i]) && npcIds[j] >= 0 ? j : pusher(npcIds[j]) && npcIds[i] >= 0 ? i : -1;
        if (victim >= 0) {
          const npc = npcIds[victim];
          const v = bodies[victim];
          if (vn > t.bumpEventThreshold) {
            world.events.push({ type: 'bump', npc, strength: vn, x: v.pos.x, y: v.pos.y });
            recordBump(world, npc);
          }
          onPlayerBumpedNpc(world, npc, vn);
        }
      }
    }
  }
}

/** n points away from the other body (the direction this one was knocked). */
function onImpact(world: World, npcId: number, body: Body, nx: number, ny: number, speed: number): void {
  const t = CONTACT_TUNING;
  if (npcId <= STAFF) return; // staff and carts don't stumble
  if (npcId === PLAYER) {
    if (speed > t.playerStaggerThreshold) {
      world.player.stagger = Math.max(world.player.stagger, Math.min(t.playerStaggerMax, t.playerStaggerPerSpeed * speed));
    }
    return;
  }
  const npc = world.npcs[npcId];
  const braced = world.groups[npc.group].swarm > 0 && npc.kind !== 'child';
  if (speed <= t.stumbleThreshold * (braced ? NPC_TUNING.swarmBrace : 1)) return;
  npc.stumble = Math.max(npc.stumble, Math.min(t.stumbleMax, t.stumbleBase + t.stumblePerSpeed * speed));
  // Sideways kick so a crowd sprays apart instead of sliding as one block.
  const kick = (nextFloat(world.rng) - 0.5) * 2 * t.scatterSpread * speed;
  body.vel.x += -ny * kick;
  body.vel.y += nx * kick;
}
