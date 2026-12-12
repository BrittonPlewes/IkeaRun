import * as THREE from 'three';
import type { ParsedLevel } from '../../level/loader';
import { TREATS, inBalls, type Pit, type Treat } from '../../sim/ballpit';
import { Tile } from '../../sim/grid';
import type { World } from '../../sim/world';
import { shortestAngle } from '../camera';
import { COLORS } from '../palette';
import { seeded } from './displays';
import { buildNpc } from './npc';
import { buildTreat } from './play-props';

/**
 * The ball pit: a sunken floor brimming with balls. Kids under the surface are
 * never drawn; what you see is the balls heaving over them, with a wake that
 * settles slowly behind.
 */
export const PIT_LOOK = {
  /** Ball radius and spacing, in tiles. Phones get fewer, bigger balls. */
  radius: 0.19,
  spacing: 0.33,
  radiusCoarse: 0.23,
  spacingCoarse: 0.4,
  /** Height of the resting surface (ball centres). */
  surface: -0.1,
  floor: -0.55,
  /** How deep people stand in it. */
  wadeDepth: 0.52,
  /** Balls pile up this high over a kid at full speed, within this radius. */
  kidLift: 0.58,
  kidRadius: 0.95,
  /** Now and then a swimmer's head pops up: how high (feet), for how long, and seconds between (min, spread). */
  peekY: 0.14,
  peekTime: 1.1,
  peekGap: [4, 7],
  /** Around someone wading. */
  wadeLift: 0.2,
  wadeRadius: 0.8,
  /** How fast balls rise and settle (1/s): quick up, slow down, so there's a wake. */
  rise: 16,
  settle: 3.2,
  /**
   * Settled balls are muted toward one shade; stirred ones light up to their
   * full colour and beyond, so movement stands out from the confetti.
   */
  restTint: 0x2f6f9f,
  rest: 0.32,
  glow: 0.35,
  /** Height (tiles) at which a ball is fully lit. */
  litAt: 0.3,
  /** Your kid, once found: held this high over your feet, hoisted there in this many seconds. */
  holdHeight: 1.55,
  hoistTime: 0.3,
  colors: [0xef476f, 0xffd166, 0x118ab2, 0x06d6a0, 0xff8c42],
} as const;

interface Source {
  x: number;
  z: number;
  lift: number;
  radius: number;
  /** Balls are pushed aside within this distance (a body's in the way). */
  part: number;
}

export class BallpitView {
  readonly root = new THREE.Group();
  private readonly balls: THREE.InstancedMesh;
  private readonly homes: Float32Array;
  /** Per ball: current offset (x, y, z), then this frame's target. */
  private readonly offset: Float32Array;
  private readonly target: Float32Array;
  private readonly shimmer: Float32Array;
  private readonly hue: Uint8Array;
  private readonly palette = PIT_LOOK.colors.map((c) => ({ rest: new THREE.Color(c).lerp(new THREE.Color(PIT_LOOK.restTint), PIT_LOOK.rest), lit: new THREE.Color(c).lerp(new THREE.Color(0xffffff), PIT_LOOK.glow) }));
  /** Ball indices by tile. */
  private readonly byTile = new Map<number, number[]>();
  private readonly awake = new Set<number>();
  private kids: { mesh: THREE.Group; yaw: number; y: number; hoist: number; from: THREE.Vector3; nextPeek: number; peek: number; body: THREE.Mesh; shirt: THREE.Material }[] = [];
  /** Yours, held up, while you've got your kid. */
  private readonly arms = buildArms();
  private readonly heart = heartSprite();
  private kidGroup = new THREE.Group();
  private moods = new Map<number, { sprite: THREE.Sprite; anger: number }>();
  /** What you're holding, and rings spreading over the balls as far as it can be smelled. */
  private readonly treats: Record<Treat, THREE.Group> = { meatballs: buildTreat('meatballs'), bun: buildTreat('bun') };
  private readonly rings = [0, 1, 2].map(() => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, depthWrite: false, depthTest: false }));
    ring.renderOrder = 5;
    return ring;
  });
  private readonly width: number;
  private readonly height: number;

  constructor(level: ParsedLevel, coarse: boolean) {
    const { grid } = level;
    this.width = grid.width;
    this.height = grid.height;
    const L = PIT_LOOK;
    const radius = coarse ? L.radiusCoarse : L.radius;
    const spacing = coarse ? L.spacingCoarse : L.spacing;
    // Balls lie under the climbing gear too, not just where you can walk.
    const filled = (c: number, r: number) =>
      c >= 0 && r >= 0 && c < grid.width && r < grid.height && grid.tiles[r * grid.width + c] !== Tile.Wall && level.data.zoneDefs[grid.zoneIds[grid.zones[r * grid.width + c]]]?.balls === true;

    const rand = seeded(7);
    const homes: number[] = [];
    let row = 0;
    for (let z = 0; z < grid.height; z += spacing * 0.866, row++) {
      for (let x = (row % 2) * spacing * 0.5; x < grid.width; x += spacing) {
        const bx = x + (rand() - 0.5) * spacing * 0.3;
        const bz = z + (rand() - 0.5) * spacing * 0.3;
        if (!filled(Math.floor(bx), Math.floor(bz))) continue;
        const i = homes.length / 3;
        homes.push(bx, L.surface + (rand() - 0.5) * 0.09, bz);
        const tile = Math.floor(bz) * grid.width + Math.floor(bx);
        this.byTile.set(tile, [...(this.byTile.get(tile) ?? []), i]);
      }
    }
    const n = homes.length / 3;
    this.homes = Float32Array.from(homes);
    this.offset = new Float32Array(n * 3);
    this.target = new Float32Array(n * 3);
    this.shimmer = Float32Array.from({ length: n }, () => rand() * Math.PI * 2);
    this.balls = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(radius, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    this.balls.receiveShadow = true;
    this.balls.castShadow = !coarse;
    this.balls.frustumCulled = false;
    this.hue = Uint8Array.from({ length: n }, () => Math.floor(rand() * L.colors.length));
    for (let i = 0; i < n; i++) this.place(i);
    this.root.add(this.balls);

    // What shows between the balls: a deep blue floor.
    const tiles: number[] = [];
    for (let i = 0; i < grid.tiles.length; i++) if (filled(i % grid.width, Math.floor(i / grid.width))) tiles.push(i);
    const floor = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshLambertMaterial({ color: 0x2f5d8a }), tiles.length);
    const m = new THREE.Matrix4();
    tiles.forEach((t, k) => floor.setMatrixAt(k, m.makeTranslation((t % grid.width) + 0.5, L.surface - radius - 0.06, Math.floor(t / grid.width) + 0.5)));
    this.root.add(floor, this.kidGroup, ...Object.values(this.treats), ...this.rings, this.heart);
  }

  reset(world: World): void {
    const pit = world.pit!;
    this.root.remove(this.kidGroup);
    this.kidGroup = new THREE.Group();
    this.kids = pit.kids.map((k) => {
      // Yours dresses like you.
      const mesh = buildNpc(k.look, k.radius, 'child', k.family < 0 ? COLORS.playerBody : undefined);
      mesh.visible = false;
      const body = mesh.children[0].children[0] as THREE.Mesh;
      this.kidGroup.add(mesh);
      return { mesh, yaw: -k.facing, y: -1, hoist: 0, from: new THREE.Vector3(), nextPeek: Math.random() * (PIT_LOOK.peekGap[0] + PIT_LOOK.peekGap[1]), peek: 0, body, shirt: body.material as THREE.Material };
    });
    this.root.add(this.kidGroup);
    this.moods.forEach((m) => this.dropMood(m.sprite));
    this.moods.clear();
    this.offset.fill(0);
    for (let i = 0; i < this.offset.length / 3; i++) this.place(i);
    this.awake.clear();
    this.uploaded();
  }

  private uploaded(): void {
    this.balls.instanceMatrix.needsUpdate = true;
    if (this.balls.instanceColor) this.balls.instanceColor.needsUpdate = true;
  }

  /** How far below the floor someone at (x, z) stands. */
  static depthAt(world: World, x: number, z: number): number {
    return world.pit && inBalls(world.grid, world.pit, x, z) ? PIT_LOOK.wadeDepth : 0;
  }

  update(world: World, player: THREE.Object3D, alpha: number, dt: number, time: number): void {
    const pit = world.pit;
    if (!pit) return;
    this.poseKids(pit, player, alpha, dt, time);
    this.stir(world, pit, dt, time);
    this.showMoods(world, pit, time);
  }

  /** Held out in front of you, its smell spreading over the pit. */
  showTreat(world: World, player: THREE.Object3D, time: number): void {
    const treat = world.pit?.treat ?? null;
    const yaw = player.rotation.y;
    for (const [kind, g] of Object.entries(this.treats)) {
      g.visible = kind === treat;
      g.position.set(player.position.x + Math.cos(yaw) * 0.42, player.position.y + 0.95 + Math.sin(time * 5) * 0.03, player.position.z - Math.sin(yaw) * 0.42);
      g.rotation.y = yaw;
    }
    this.rings.forEach((ring, i) => {
      ring.visible = treat !== null;
      if (!treat) return;
      const k = (time / 2.4 + i / this.rings.length) % 1;
      ring.position.set(player.position.x, 0.12, player.position.z);
      ring.scale.setScalar(0.5 + (TREATS[treat].smell - 0.5) * k);
      ring.material.opacity = 0.5 * (1 - k * 0.75) * Math.min(1, k * 6);
    });
  }

  /** Kids are out of sight unless you've pulled them up, or they pop up for a look round. */
  private poseKids(pit: Pit, player: THREE.Object3D, alpha: number, dt: number, time: number): void {
    const pose = player.children[0];
    if (this.arms.parent !== pose) pose.add(this.arms);
    this.arms.visible = this.heart.visible = pit.kids[pit.mine].state === 'mine';
    pit.kids.forEach((k, i) => {
      const v = this.kids[i];
      if (!v) return;
      // All alike in the balls, or the shirt would say who's yours before you've grabbed them.
      v.body.material = k.state === 'swim' ? this.plainShirt : v.shirt;
      if (k.state === 'mine') {
        // Up over your head for all to see, lying across your hands and wriggling happily.
        if (v.hoist === 0) v.from.set(v.mesh.position.x, Math.max(v.y, -0.5), v.mesh.position.z);
        v.hoist = Math.min(1, v.hoist + dt / PIT_LOOK.hoistTime);
        player.updateMatrixWorld(true);
        const held = pose.localToWorld(this.held.set(0, PIT_LOOK.holdHeight + Math.abs(Math.sin(time * 6)) * 0.05, 0));
        const t = 1 - (1 - v.hoist) ** 3;
        v.mesh.visible = true;
        v.mesh.position.lerpVectors(v.from, held, t);
        v.yaw = player.rotation.y;
        v.mesh.rotation.y = v.yaw;
        const body = v.mesh.children[0];
        body.rotation.x = t * (Math.PI / 2 + Math.sin(time * 9) * 0.12);
        body.position.z = -0.62 * t; // centred on your hands, not standing on them
        this.heart.position.set(v.mesh.position.x, v.mesh.position.y + 0.6 + Math.sin(time * 4) * 0.06, v.mesh.position.z);
        return;
      }
      const x = k.prevPos.x + (k.pos.x - k.prevPos.x) * alpha;
      const z = k.prevPos.y + (k.pos.y - k.prevPos.y) * alpha;
      // Up for a moment, only while swimming along: one lying low doesn't give itself away.
      const swimming = k.state === 'swim' && k.hide === 0 && Math.hypot(k.vel.x, k.vel.y) > 0.5;
      v.peek = swimming ? Math.max(0, v.peek - dt) : 0;
      if (swimming && v.peek === 0 && (v.nextPeek -= dt) <= 0) {
        v.peek = PIT_LOOK.peekTime;
        v.nextPeek = PIT_LOOK.peekGap[0] + Math.random() * PIT_LOOK.peekGap[1];
      }
      // Held up by the armpits, head above the balls, or back under.
      const goal = k.state === 'up' ? 0.12 : v.peek > 0 ? PIT_LOOK.peekY : -1.1;
      v.y += (goal - v.y) * (1 - Math.exp(-dt * 12));
      v.mesh.visible = v.y > -0.95;
      v.mesh.position.set(x, v.y, z);
      v.yaw += shortestAngle(v.yaw, -k.facing) * (1 - Math.exp(-dt * 12));
      v.mesh.rotation.y = v.yaw;
      // The wrong kid wriggles.
      v.mesh.children[0].rotation.x = k.state === 'up' ? Math.sin(time * 22) * 0.3 : 0;
    });
  }

  /** Heave the balls over every swimmer and around every wader; let the rest settle. */
  private stir(world: World, pit: Pit, dt: number, time: number): void {
    const L = PIT_LOOK;
    const sources: Source[] = [];
    pit.kids.forEach((k, i) => {
      if (k.state === 'mine') return; // clear of the balls
      const speed = Math.hypot(k.vel.x, k.vel.y);
      // A kid at your food makes a commotion even while treading water.
      const stir = Math.max(Math.min(1.25, speed / 1.8), k.nibble > 0 ? 1.1 : 0);
      if (k.state === 'swim') sources.push({ x: k.pos.x, z: k.pos.y, lift: L.kidLift * stir * (this.kids[i]?.peek > 0 ? 0.6 : 1), radius: L.kidRadius, part: this.kids[i]?.peek > 0 ? 0.3 : 0 });
      else sources.push({ x: k.pos.x, z: k.pos.y, lift: L.wadeLift, radius: L.wadeRadius, part: 0.4 });
    });
    for (const b of [world.player, ...world.staff]) {
      const speed = Math.hypot(b.vel.x, b.vel.y);
      sources.push({ x: b.pos.x, z: b.pos.y, lift: L.wadeLift * (0.3 + Math.min(0.7, speed / 2)), radius: L.wadeRadius, part: 0.48 });
    }

    for (const i of this.awake) this.target[i * 3] = this.target[i * 3 + 1] = this.target[i * 3 + 2] = 0;
    for (const s of sources) {
      if (s.lift < 0.01 && s.part === 0) continue;
      for (let r = Math.floor(s.z - s.radius); r <= Math.floor(s.z + s.radius); r++) {
        for (let c = Math.floor(s.x - s.radius); c <= Math.floor(s.x + s.radius); c++) {
          if (r < 0 || c < 0 || r >= this.height || c >= this.width) continue;
          for (const i of this.byTile.get(r * this.width + c) ?? []) {
            const dx = this.homes[i * 3] - s.x;
            const dz = this.homes[i * 3 + 2] - s.z;
            const d = Math.hypot(dx, dz);
            if (d >= s.radius) continue;
            if (!this.awake.has(i)) {
              this.awake.add(i);
              this.target[i * 3] = this.target[i * 3 + 1] = this.target[i * 3 + 2] = 0;
            }
            const k = 1 - (d / s.radius) ** 2;
            // A dome, jostling.
            const y = s.lift * k * k * (1 + 0.35 * Math.sin(time * 17 + this.shimmer[i]));
            this.target[i * 3 + 1] = Math.max(this.target[i * 3 + 1], y);
            if (d < s.part && d > 1e-4) {
              this.target[i * 3] += (dx / d) * (s.part - d);
              this.target[i * 3 + 2] += (dz / d) * (s.part - d);
            }
          }
        }
      }
    }

    const up = 1 - Math.exp(-dt * PIT_LOOK.rise);
    const down = 1 - Math.exp(-dt * PIT_LOOK.settle);
    for (const i of this.awake) {
      let moving = 0;
      for (let a = 0; a < 3; a++) {
        const j = i * 3 + a;
        const gap = this.target[j] - this.offset[j];
        this.offset[j] += gap * (a !== 1 || gap > 0 ? up : down);
        moving += Math.abs(this.offset[j]) + Math.abs(this.target[j]);
      }
      if (moving < 0.004) {
        this.offset[i * 3] = this.offset[i * 3 + 1] = this.offset[i * 3 + 2] = 0;
        this.awake.delete(i);
      }
      this.place(i);
    }
    this.uploaded();
  }

  private readonly plainShirt = new THREE.MeshLambertMaterial({ color: 0xfffaf2 });
  private readonly held = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly m = new THREE.Matrix4();
  private place(i: number): void {
    const h = this.homes;
    const o = this.offset;
    this.balls.setMatrixAt(i, this.m.makeTranslation(h[i * 3] + o[i * 3], h[i * 3 + 1] + o[i * 3 + 1], h[i * 3 + 2] + o[i * 3 + 2]));
    const c = this.palette[this.hue[i]];
    this.balls.setColorAt(i, this.color.lerpColors(c.rest, c.lit, Math.min(1, o[i * 3 + 1] / PIT_LOOK.litAt)));
  }

  /** Parents you've crossed wear it: one red mark per time, over their head. */
  private showMoods(world: World, pit: Pit, time: number): void {
    pit.families.forEach((f, i) => {
      if (f.anger === 0) return;
      const old = this.moods.get(i);
      if (old?.anger !== f.anger) {
        if (old) this.dropMood(old.sprite);
        const sprite = moodSprite(Math.min(f.anger, pit.angerLimit), pit.angerLimit);
        this.root.add(sprite);
        this.moods.set(i, { sprite, anger: f.anger });
      }
      const n = world.npcs[world.groups[f.group].members[0]];
      const fury = f.anger >= pit.angerLimit ? Math.abs(Math.sin(time * 9)) * 0.1 : 0;
      this.moods.get(i)!.sprite.position.set(n.pos.x, 1.45 + fury, n.pos.y);
    });
  }

  private dropMood(s: THREE.Sprite): void {
    s.removeFromParent();
    s.material.map?.dispose();
    s.material.dispose();
  }
}

/** Floats over you for as long as you've got your kid. */
function heartSprite(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.moveTo(48, 84);
  ctx.bezierCurveTo(-14, 42, 14, -6, 48, 26);
  ctx.bezierCurveTo(82, -6, 110, 42, 48, 84);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#fffaf2';
  ctx.stroke();
  ctx.fillStyle = '#ef476f';
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sprite.scale.setScalar(0.6);
  sprite.renderOrder = 8;
  return sprite;
}

/** The player's arms, straight up (the model faces +x). Only there when there's a kid to hold. */
function buildArms(): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.CapsuleGeometry(0.065, 0.55, 3, 8);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: COLORS.playerHead }));
    arm.position.set(0, 1.08, side * 0.28);
    arm.rotation.x = -side * 0.12; // hands in, under the kid
    arm.castShadow = true;
    g.add(arm);
  }
  return g;
}

/** "!" pips on a pill: how many times they've been crossed, out of how many they'll stand. */
function moodSprite(anger: number, limit: number): THREE.Sprite {
  const R = 30;
  const canvas = document.createElement('canvas');
  canvas.width = limit * R * 2 + 20;
  canvas.height = R * 2 + 12;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fffaf2';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2);
  ctx.fill();
  ctx.font = "900 40px ui-rounded, 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < limit; i++) {
    const x = 10 + R + i * R * 2;
    ctx.fillStyle = i < anger ? '#d62246' : '#d9d4cb';
    ctx.beginPath();
    ctx.arc(x, canvas.height / 2, R - 4, 0, Math.PI * 2);
    ctx.fill();
    if (i >= anger) continue;
    ctx.fillStyle = '#fffaf2';
    ctx.fillText('!', x, canvas.height / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  const h = 0.26;
  sprite.scale.set((h * canvas.width) / canvas.height, h, 1);
  sprite.renderOrder = 8;
  return sprite;
}
