import * as THREE from 'three';
import type { ParsedLevel } from '../level/loader';
import { SIM_DT, type World } from '../sim/world';
import type { SimEvent } from '../sim/events';
import { Tile, isSolid, tileAt } from '../sim/grid';
import { animateShards, buildBreakable } from './builders/breakables';
import { buildDisguise, poseDisguise, type DisguiseParts } from './builders/disguises';
import { buildItem } from './builders/items';
import { PriceTag, TAG_HEIGHT } from './builders/price-tags';
import { buildNpc } from './builders/npc';
import { buildLevel } from './builders/level';
import { displaySlots } from './builders/displays';
import { buildPlayer } from './builders/player';
import { computeSmoothAisle, sampleAisleAngle } from '../sim/aisle';
import { AisleCamera, shortestAngle } from './camera';
import { COLORS } from './palette';

/** Owns the three.js scene. Reads sim state; never writes it. Sim (x, y) maps to world (x, 0, y). */
export class GameView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private cam: AisleCamera;
  /** Per shelf, one mesh per stock slot (slot i shows stock[i]). */
  /** Per shelf, one holder per stock slot (slot i shows stock[i]); the item mesh is its only child. */
  private shelfItems: THREE.Object3D[][] = [];
  /** Which item each holder currently shows (returns can change it on mixed displays). */
  private shelfItemIds: string[][] = [];
  private tags: PriceTag[] = [];
  private itemsGroup = new THREE.Group();
  private npcGroup = new THREE.Group();
  private npcMeshes: THREE.Group[] = [];
  private npcYaw: number[] = [];
  private breakableGroup = new THREE.Group();
  private breakableMeshes: THREE.Group[] = [];
  private readonly tiltAxis = new THREE.Vector3();
  private readonly disguises: { col: number; row: number; secret: boolean; parts: DisguiseParts; open: number; rattle: number }[] = [];
  private readonly sun: THREE.DirectionalLight;
  private readonly player: THREE.Group;
  private playerYaw = 0;
  private readonly aisleField: Float32Array;
  private lastTime = performance.now();

  /** thumbnails: item id → picture URL, for the price tags. */
  constructor(
    container: HTMLElement,
    private readonly level: ParsedLevel,
    private readonly thumbnails: ReadonlyMap<string, string> = new Map(),
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(COLORS.background);
    this.scene.add(new THREE.HemisphereLight(0xffffff, COLORS.shadowTint, 1.6));

    this.sun = new THREE.DirectionalLight(0xffffff, 1.8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = -16; s.right = 16; s.top = 16; s.bottom = -16; s.near = 1; s.far = 60;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(buildLevel(level));
    for (const d of level.disguises) {
      const { group, parts } = buildDisguise(d.look);
      // Models run their passage along local z; turn them if the wall runs north-south.
      const wallAlongX = isSolid(level.grid, d.col - 1, d.row) && isSolid(level.grid, d.col + 1, d.row);
      group.position.set(d.col + 0.5, 0, d.row + 0.5);
      group.rotation.y = wallAlongX ? 0 : Math.PI / 2;
      this.scene.add(group);
      this.disguises.push({ col: d.col, row: d.row, secret: tileAt(level.grid, d.col, d.row) === Tile.Secret, parts, open: 0, rattle: 0 });
    }
    this.player = buildPlayer();
    this.scene.add(this.player);
    this.scene.add(this.itemsGroup);

    this.aisleField = computeSmoothAisle(level.grid);
    this.cam = new AisleCamera(1);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Call when a new run starts: rebuilds shelf stock and snaps the camera. */
  resetRun(world: World): void {
    this.scene.remove(this.itemsGroup);
    this.tags.forEach((t) => t.dispose());
    this.itemsGroup = new THREE.Group();
    this.tags = world.shelves.map((s, i) => {
      const tag = new PriceTag(this.thumbnails);
      tag.sprite.position.set(s.col + 0.5, TAG_HEIGHT[this.level.shelves[i]?.display ?? 'pedestal'], s.row + 0.5);
      this.itemsGroup.add(tag.sprite);
      return tag;
    });
    this.shelfItemIds = world.shelves.map((s) => [...s.stock]);
    this.shelfItems = world.shelves.map((s, i) => {
      const slots = displaySlots(this.level.shelves[i]?.display ?? 'pedestal', s.stock.length, s.row * world.grid.width + s.col + 1);
      return s.stock.map((id, k) => {
        const slot = slots[k];
        // Wrapper holds the slot's placement; the item keeps its own size scale.
        const holder = new THREE.Group();
        holder.position.set(s.col + 0.5 + slot.x, slot.y, s.row + 0.5 + slot.z);
        holder.rotation.set(slot.tiltX, slot.rotY, slot.tiltZ);
        holder.scale.setScalar(slot.scale);
        holder.add(buildItem(id));
        this.itemsGroup.add(holder);
        return holder;
      });
    });
    this.scene.add(this.itemsGroup);

    this.scene.remove(this.npcGroup);
    this.npcGroup = new THREE.Group();
    this.npcMeshes = world.npcs.map((n) => {
      const m = buildNpc(n.look, n.radius, n.kind);
      this.npcGroup.add(m);
      return m;
    });
    this.npcYaw = world.npcs.map((n) => -n.facing);
    this.scene.add(this.npcGroup);

    this.scene.remove(this.breakableGroup);
    this.breakableGroup = new THREE.Group();
    this.breakableMeshes = world.breakables.map((b, i) => {
      const m = buildBreakable(b.kind, i + 1);
      m.position.set(b.pos.x, 0, b.pos.y);
      m.rotation.y = i * 1.7;
      this.breakableGroup.add(m);
      return m;
    });
    this.scene.add(this.breakableGroup);

    this.cam = new AisleCamera(window.innerWidth / window.innerHeight);
    this.playerYaw = -world.player.facing;
  }

  /** alpha in [0, 1): how far we are between the previous and current sim step. */
  render(world: World, alpha: number): void {
    this.updateShelves(world);

    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    const p = world.player;
    const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
    const z = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
    this.player.position.set(x, 0, z);

    // Sim facing is atan2(y, x) in the ground plane; three's yaw is about +Y, which flips the sign.
    const targetYaw = -p.facing;
    this.playerYaw += shortestAngle(this.playerYaw, targetYaw) * (1 - Math.exp(-dt * 18));
    this.player.rotation.y = this.playerYaw;
    this.player.rotation.z = p.stagger > 0 ? Math.min(0.5, p.stagger * 1.2) : 0; // knocked back

    const turn = 1 - Math.exp(-dt * 8);
    world.npcs.forEach((n, i) => {
      const m = this.npcMeshes[i];
      m.visible = n.active;
      if (!n.active) return;
      m.position.set(n.prevPos.x + (n.pos.x - n.prevPos.x) * alpha, 0, n.prevPos.y + (n.pos.y - n.prevPos.y) * alpha);
      this.npcYaw[i] += shortestAngle(this.npcYaw[i], -n.facing) * turn;
      m.rotation.y = this.npcYaw[i];
      // Stumbling shoppers lean back and wobble.
      const lean = m.children[0];
      lean.rotation.z = n.stumble > 0 ? Math.min(0.7, n.stumble) : lean.rotation.z * (1 - turn);
      lean.rotation.x = n.stumble > 0 ? Math.sin(n.stumble * 25) * 0.15 : 0;
    });

    this.renderBreakables(world);
    this.renderDisguises(x, z, dt);

    this.cam.update(x, z, sampleAisleAngle(world.grid, this.aisleField, x, z), dt);
    const f = this.cam.focus;
    this.sun.position.set(f.x - 8, 20, f.z + 6);
    this.sun.target.position.copy(f);

    this.renderer.render(this.scene, this.cam.camera);
  }

  /** Show what's on each display (taken items vanish, returned ones reappear) and keep its tag current. */
  private updateShelves(world: World): void {
    world.shelves.forEach((s, i) => {
      const holders = this.shelfItems[i];
      const ids = this.shelfItemIds[i];
      if (!holders || !ids) return;
      holders.forEach((h, slot) => {
        const id = s.stock[slot];
        h.visible = id !== undefined;
        if (id !== undefined && id !== ids[slot]) {
          h.clear();
          h.add(buildItem(id));
          ids[slot] = id;
        }
      });
      const top = s.stock[s.stock.length - 1];
      this.tags[i]?.draw(top ?? s.initial?.[0] ?? '', top === undefined);
    });
  }

  /** React to sim events that have a visual (decoys rattle when you thud into them). */
  onEvent(e: SimEvent): void {
    if (e.type !== 'thud') return;
    const d = this.disguises.find((d) => d.col === e.col && d.row === e.row);
    if (d) d.rattle = 1;
  }

  /** Real passages swing open as you step into them; decoys only ever rattle. */
  private renderDisguises(px: number, pz: number, dt: number): void {
    const t = performance.now() / 1000;
    for (const d of this.disguises) {
      const near = Math.hypot(px - (d.col + 0.5), pz - (d.row + 0.5)) < 0.8;
      const target = d.secret && near ? 1 : 0;
      d.open += (target - d.open) * (1 - Math.exp(-dt * 10));
      d.rattle = Math.max(0, d.rattle - dt * 2.5);
      poseDisguise(d.parts, d.open, d.rattle, t);
    }
  }

  private renderBreakables(world: World): void {
    const time = world.tick * SIM_DT;
    world.breakables.forEach((b, i) => {
      const root = this.breakableMeshes[i];
      if (!root) return;
      const [pivot, shards] = root.children;
      // Undo the root's decorative spin so knock directions are in world space.
      const kx = Math.cos(b.knockDir);
      const kz = Math.sin(b.knockDir);
      const cos = Math.cos(-root.rotation.y);
      const sin = Math.sin(-root.rotation.y);
      const lx = kx * cos + kz * sin;
      const lz = -kx * sin + kz * cos;
      if (b.broken) {
        pivot.visible = false;
        shards.visible = true;
        animateShards(shards, (world.tick - b.brokenTick) * SIM_DT, lx, lz);
        return;
      }
      // Rock about the base, tipping along the knock direction.
      this.tiltAxis.set(lz, 0, -lx);
      pivot.quaternion.setFromAxisAngle(this.tiltAxis, b.wobble * 0.3 * Math.sin(time * 22));
    });
  }

  /** The camera's current look direction in the sim plane, for camera-relative controls. */
  get cameraYaw(): number {
    return this.cam.yaw;
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.cam.setAspect(w / h);
  }
}

