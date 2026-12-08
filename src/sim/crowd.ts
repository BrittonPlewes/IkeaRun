import { resolveCircleVsGrid } from './collision';
import { KIND_TUNING, NPC_KINDS, NPC_TUNING, type Npc, type NpcGroup, type NpcKind } from './entities';
import { Tile, isSolid, tileAt } from './grid';
import { sampleFlow } from './navigation';
import { nextFloat, type Rng } from './rng';
import { vec, type Vec2 } from './vec';
import type { World } from './world';

export interface NpcGroupDef {
  x: number;
  y: number;
  count: number;
  /** Fixed walking speed for every member (disables wandering). Mostly for tests. */
  speed?: number;
  /** Exact make-up of the group; random mix if omitted. */
  kinds?: NpcKind[];
}

const range = (rng: Rng, [lo, hi]: readonly [number, number]) => lo + (hi - lo) * nextFloat(rng);

function pickKind(rng: Rng, index: number): NpcKind {
  if (index === 0) return 'adult';
  const r = nextFloat(rng);
  if (r < NPC_TUNING.childChance) return 'child';
  if (r < NPC_TUNING.childChance + NPC_TUNING.elderChance) return 'elder';
  return 'adult';
}

/** Create shoppers for each group definition, clustered around its tile. */
export function spawnCrowd(world: World, defs: readonly NpcGroupDef[]): void {
  defs.forEach((def, g) => {
    const group: NpcGroup = { members: [], state: 'walk', timer: range(world.rng, NPC_TUNING.walkTime), swarm: 0, reentry: 0, scripted: def.speed !== undefined };
    world.groups.push(group);
    for (let k = 0; k < def.count; k++) {
      const kind = def.kinds?.[k] ?? pickKind(world.rng, k);
      const kt = KIND_TUNING[kind];
      const radius = range(world.rng, kt.radius);
      const npc: Npc = {
        pos: vec(),
        prevPos: vec(),
        vel: vec(),
        radius,
        mass: 0.7 + (radius - 0.22) * 6,
        facing: 0,
        group: g,
        active: true,
        speed: def.speed ?? range(world.rng, kt.speed),
        stumble: 0,
        kind,
        stray: 0,
        wander: 0,
        look: Math.floor(nextFloat(world.rng) * 1e6),
      };
      group.members.push(world.npcs.length);
      world.npcs.push(npc);
    }
    placeGroup(world, group, def.x + 0.5, def.y + 0.5);
  });
}

export const isNpcKind = (k: unknown): k is NpcKind => NPC_KINDS.includes(k as NpcKind);

function placeGroup(world: World, group: NpcGroup, cx: number, cy: number): void {
  group.members.forEach((id, k) => {
    const npc = world.npcs[id];
    const a = nextFloat(world.rng) * Math.PI * 2;
    const r = k === 0 ? 0 : 0.3 + 0.4 * nextFloat(world.rng);
    let x = cx + Math.cos(a) * r;
    let y = cy + Math.sin(a) * r;
    if (isSolid(world.grid, Math.floor(x), Math.floor(y))) {
      x = cx + (nextFloat(world.rng) - 0.5) * 0.2;
      y = cy + (nextFloat(world.rng) - 0.5) * 0.2;
    }
    npc.pos.x = x;
    npc.pos.y = y;
    npc.vel.x = npc.vel.y = 0;
    resolveCircleVsGrid(world.grid, npc.pos, npc.vel, npc.radius);
    npc.prevPos.x = npc.pos.x;
    npc.prevPos.y = npc.pos.y;
    npc.stumble = 0;
    npc.stray = 0;
    npc.wander = 0;
    npc.active = true;
  });
}

const flowTmp = vec();
const neighbors: number[] = [];
const centroids: Vec2[] = [];

/** Set each active shopper's velocity for this step. Positions are integrated by the world. */
export function steerCrowd(world: World, dt: number): void {
  const t = NPC_TUNING;
  updateGroups(world, dt);

  world.hash.clear();
  world.npcs.forEach((n, i) => n.active && world.hash.insert(i, n.pos.x, n.pos.y));
  const player = world.player.pos;

  for (let i = 0; i < world.npcs.length; i++) {
    const npc = world.npcs[i];
    if (!npc.active) continue;
    const kt = KIND_TUNING[npc.kind];

    if (npc.stumble > 0) {
      npc.stumble = Math.max(0, npc.stumble - dt);
      applyFriction(npc.vel, t.friction * dt);
      continue;
    }

    const group = world.groups[npc.group];
    const fixedSpeed = group.scripted;
    const swarming = group.swarm > 0;
    let dx = 0;
    let dy = 0;
    let accel: number = t.accel;
    let space: number = t.personalSpace;

    if (swarming) {
      // Crowd around the player who knocked into their kid.
      const px = player.x - npc.pos.x;
      const py = player.y - npc.pos.y;
      const d = Math.hypot(px, py);
      const speed = Math.max(t.swarmMinSpeed, npc.speed * t.swarmSpeedFactor);
      const want = Math.min(speed, Math.max(0.3, (d - npc.radius - world.player.radius) * 3));
      if (d > 1e-6) {
        dx = (px / d) * want;
        dy = (py / d) * want;
      }
      accel = t.swarmAccel;
      space = t.swarmPersonalSpace;
      npc.stray = 0;
    } else {
      // Wander off from the group now and then (kids much more often).
      if (!fixedSpeed) {
        if (npc.stray > 0) npc.stray = Math.max(0, npc.stray - dt);
        else if (nextFloat(world.rng) < kt.strayChance * dt) npc.stray = range(world.rng, kt.strayTime);
        // Heading wobble: a mean-reverting random walk; strays wobble more.
        const jitter = kt.wanderJitter * (npc.stray > 0 ? 1.5 : 1);
        npc.wander += ((nextFloat(world.rng) - 0.5) * 2 * jitter - npc.wander * 1.5) * dt;
        npc.wander = Math.max(-kt.wanderMax, Math.min(kt.wanderMax, npc.wander));
      }
      const straying = npc.stray > 0;

      let speed = 0;
      if (group.state === 'walk' || straying) {
        sampleFlow(world.grid, world.exitFlow, npc.pos.x, npc.pos.y, flowTmp);
        speed = npc.speed;
      } else if (kt.browseFidget > 0) {
        // Kids don't stand still while the grown-ups browse.
        flowTmp.x = Math.cos(npc.facing);
        flowTmp.y = Math.sin(npc.facing);
        speed = npc.speed * kt.browseFidget;
      }
      if (speed > 0) {
        const c = Math.cos(npc.wander);
        const s = Math.sin(npc.wander);
        dx = (flowTmp.x * c - flowTmp.y * s) * speed;
        dy = (flowTmp.x * s + flowTmp.y * c) * speed;
      }

      // Cohesion: drift back toward the group, unless off on their own.
      if (!straying) {
        const cen = centroids[npc.group];
        const cxd = cen.x - npc.pos.x;
        const cyd = cen.y - npc.pos.y;
        const cd = Math.hypot(cxd, cyd);
        if (cd > t.cohesionRadius) {
          const k = (t.cohesionStrength * Math.min(1, cd - t.cohesionRadius)) / cd;
          dx += cxd * k;
          dy += cyd * k;
        }
      }
    }

    // Separation from other shoppers (never from the player: they're oblivious).
    neighbors.length = 0;
    world.hash.query(npc.pos.x, npc.pos.y, neighbors);
    for (const j of neighbors) {
      if (j === i) continue;
      const o = world.npcs[j];
      const ox = npc.pos.x - o.pos.x;
      const oy = npc.pos.y - o.pos.y;
      const d = Math.hypot(ox, oy);
      const reach = npc.radius + o.radius + space;
      if (d >= reach || d < 1e-6) continue;
      const k = (t.separationStrength * (reach - d)) / reach / d;
      dx += ox * k;
      dy += oy * k;
    }

    // Accelerate (slowly, unless swarming) toward the desired velocity.
    let ax = dx - npc.vel.x;
    let ay = dy - npc.vel.y;
    const al = Math.hypot(ax, ay);
    const maxDv = accel * dt;
    if (al > maxDv) {
      ax = (ax / al) * maxDv;
      ay = (ay / al) * maxDv;
    }
    npc.vel.x += ax;
    npc.vel.y += ay;
    if (Math.hypot(npc.vel.x, npc.vel.y) > 0.2) npc.facing = Math.atan2(npc.vel.y, npc.vel.x);
  }
}

function updateGroups(world: World, dt: number): void {
  const t = NPC_TUNING;
  const player = world.player.pos;
  world.groups.forEach((g, gi) => {
    // Centre of the active members, for cohesion and swarm give-up.
    const c = (centroids[gi] ??= vec());
    c.x = c.y = 0;
    let n = 0;
    for (const id of g.members) {
      const m = world.npcs[id];
      if (!m.active) continue;
      c.x += m.pos.x;
      c.y += m.pos.y;
      n++;
    }

    if (n === 0) {
      g.reentry -= dt;
      const sp = world.entrance;
      if (g.reentry <= 0 && Math.hypot(player.x - sp.x, player.y - sp.y) > t.reentryClearance) {
        placeGroup(world, g, sp.x, sp.y);
        g.state = 'walk';
        g.timer = range(world.rng, t.walkTime);
        g.swarm = 0;
      }
      return;
    }
    c.x /= n;
    c.y /= n;

    if (g.swarm > 0) {
      g.swarm = Math.max(0, g.swarm - dt);
      if (Math.hypot(player.x - c.x, player.y - c.y) > t.swarmGiveUpDistance) g.swarm = 0;
    }
    g.timer -= dt;
    if (g.timer <= 0) {
      g.state = g.state === 'walk' ? 'browse' : 'walk';
      g.timer = range(world.rng, g.state === 'walk' ? t.walkTime : t.browseTime);
    }
  });
}

/** Called when the player bumps a shopper. Bumping a child sets their whole group on you. */
export function onPlayerBumpedNpc(world: World, npcId: number, speed: number): void {
  const npc = world.npcs[npcId];
  if (npc.kind !== 'child' || speed < NPC_TUNING.swarmTriggerSpeed) return;
  const g = world.groups[npc.group];
  if (g.swarm <= 0) world.events.push({ type: 'swarm', group: npc.group });
  g.swarm = NPC_TUNING.swarmTime;
}

/** Shoppers standing on an exit tile leave the store. */
export function removeExitedNpcs(world: World): void {
  for (const npc of world.npcs) {
    if (!npc.active || tileAt(world.grid, Math.floor(npc.pos.x), Math.floor(npc.pos.y)) !== Tile.Exit) continue;
    npc.active = false;
    const g = world.groups[npc.group];
    if (g.members.every((id) => !world.npcs[id].active)) g.reentry = NPC_TUNING.reentryDelay;
  }
}

function applyFriction(v: Vec2, amount: number): void {
  const s = Math.hypot(v.x, v.y);
  if (s <= amount) {
    v.x = v.y = 0;
  } else {
    v.x -= (v.x / s) * amount;
    v.y -= (v.y / s) * amount;
  }
}
