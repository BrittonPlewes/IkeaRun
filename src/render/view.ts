import * as THREE from 'three';
import type { ParsedLevel } from '../level/loader';
import { PLAYER_TUNING } from '../sim/entities';
import type { World } from '../sim/world';
import type { SimEvent } from '../sim/events';
import { Tile, isSolid, tileAt } from '../sim/grid';
import { buildDisguise, poseDisguise, type DisguiseParts } from './builders/disguises';
import { buildItem } from './builders/items';
import { PriceTag, TAG_HEIGHT } from './builders/price-tags';
import { buildNpc } from './builders/npc';
import { buildLevel } from './builders/level';
import { displaySlots } from './builders/displays';
import { buildPlayer } from './builders/player';
import { buildStaff, setAlert, type StaffMesh } from './builders/staff';
import { computeSmoothAisle, sampleAisleAngle } from '../sim/aisle';
import { AisleCamera, shortestAngle } from './camera';
import { COLORS } from './palette';
import { applyOcclusionCutaway, updateOcclusion } from './occlusion';

/** An item flying between a display and the player (pickups and returns). */
interface Flight {
  obj: THREE.Object3D;
  from: THREE.Vector3;
  /** null: fly to the player. */
  to: THREE.Vector3 | null;
  age: number;
}
const FLIGHT_TIME = 0.35;
const CARRY_HEIGHT = 1.35;

/** Owns the three.js scene. Reads sim state; never writes it. Sim (x, y) maps to world (x, 0, y). */
export class GameView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private cam: AisleCamera;
  /** Per shelf, one holder per stock slot (slot i shows stock[i]); the item mesh is its only child. */
  private shelfItems: THREE.Object3D[][] = [];
  /** Which item each holder currently shows (returns can change it on mixed displays). */
  private shelfItemIds: string[][] = [];
  private tags: PriceTag[] = [];
  private itemsGroup = new THREE.Group();
  private npcGroup = new THREE.Group();
  private npcMeshes: THREE.Group[] = [];
  private npcYaw: number[] = [];
  private floorGroup = new THREE.Group();
  /** Per floor item: the pivot it rocks about (its root is the pivot's parent). */
  private floorPivots: THREE.Group[] = [];
  private readonly tiltAxis = new THREE.Vector3();
  private flights: Flight[] = [];
  private readonly flightGroup = new THREE.Group();
  /** Player juice: squash spring, forward lean, running bob. */
  private squash = 0;
  private squashVel = 0;
  private lean = 0;
  private bobPhase = 0;
  private shake = 0;
  private staffGroup = new THREE.Group();
  private staffMeshes: (StaffMesh & { yaw: number; age: number })[] = [];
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

    const store = buildLevel(level);
    applyOcclusionCutaway(store);
    this.scene.add(store);
    for (const d of level.disguises) {
      const { group, parts } = buildDisguise(d.look);
      // Models run their passage along local z; turn them if the wall runs north-south.
      const wallAlongX = isSolid(level.grid, d.col - 1, d.row) && isSolid(level.grid, d.col + 1, d.row);
      group.position.set(d.col + 0.5, 0, d.row + 0.5);
      group.rotation.y = wallAlongX ? 0 : Math.PI / 2;
      applyOcclusionCutaway(group);
      this.scene.add(group);
      this.disguises.push({ col: d.col, row: d.row, secret: tileAt(level.grid, d.col, d.row) === Tile.Secret, parts, open: 0, rattle: 0 });
    }
    this.player = buildPlayer();
    this.scene.add(this.player);
    this.scene.add(this.itemsGroup, this.flightGroup);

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

    this.scene.remove(this.floorGroup);
    this.floorGroup = new THREE.Group();
    const box = new THREE.Box3();
    this.floorPivots = world.floorItems.map((f, i) => {
      const root = new THREE.Group();
      const pivot = new THREE.Group();
      const item = buildItem(f.itemId);
      item.rotation.y = i * 1.7;
      pivot.add(item);
      root.add(pivot);
      root.position.set(f.pos.x, 0, f.pos.y);
      // Loose items are for sale too: same tag as the displays, just over the item's head.
      const tag = new PriceTag(this.thumbnails);
      tag.draw(f.itemId, false);
      tag.sprite.position.y = box.setFromObject(item).max.y + 0.4;
      this.tags.push(tag);
      root.add(tag.sprite);
      this.floorGroup.add(root);
      return pivot;
    });
    this.scene.add(this.floorGroup);

    this.scene.remove(this.staffGroup);
    this.staffGroup = new THREE.Group();
    this.staffMeshes = [];
    this.scene.add(this.staffGroup);

    this.flights.forEach((f) => this.flightGroup.remove(f.obj));
    this.flights = [];
    this.squash = this.squashVel = this.lean = this.shake = 0;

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
    this.posePlayer(world, dt);

    const turn = 1 - Math.exp(-dt * 8);
    world.npcs.forEach((n, i) => {
      const m = this.npcMeshes[i];
      m.visible = n.active;
      if (!n.active) return;
      m.position.set(n.prevPos.x + (n.pos.x - n.prevPos.x) * alpha, 0, n.prevPos.y + (n.pos.y - n.prevPos.y) * alpha);
      // Hard-shoved shoppers spin as they stumble; otherwise they turn to face where they're going.
      if (n.stumble > 0.35) this.npcYaw[i] += (n.look % 2 ? 1 : -1) * n.stumble * 12 * dt;
      else this.npcYaw[i] += shortestAngle(this.npcYaw[i], -n.facing) * turn;
      m.rotation.y = this.npcYaw[i];
      // Stumbling shoppers lean back and wobble.
      const lean = m.children[0];
      lean.rotation.z = n.stumble > 0 ? Math.min(0.7, n.stumble) : lean.rotation.z * (1 - turn);
      lean.rotation.x = n.stumble > 0 ? Math.sin(n.stumble * 25) * 0.15 : 0;
    });

    this.renderStaff(world, alpha, dt, now / 1000);
    this.renderFloorItems(world, now / 1000);
    this.renderFlights(x, z, dt);
    this.renderDisguises(x, z, dt);

    this.cam.update(x, z, sampleAisleAngle(world.grid, this.aisleField, x, z), dt);
    if (this.shake > 0.001) {
      const a = this.shake * 0.3;
      this.cam.camera.position.x += (Math.random() - 0.5) * a;
      this.cam.camera.position.y += (Math.random() - 0.5) * a;
      this.cam.camera.position.z += (Math.random() - 0.5) * a;
      this.shake *= Math.exp(-dt * 9);
    }
    updateOcclusion(this.cam.camera, x, z);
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

  /** React to sim events that have a visual. */
  onEvent(e: SimEvent): void {
    switch (e.type) {
      case 'thud': {
        const d = this.disguises.find((d) => d.col === e.col && d.row === e.row);
        if (d) d.rattle = 1;
        this.kickSquash(-2);
        break;
      }
      case 'itemPicked':
        this.launch(e.itemId, new THREE.Vector3(e.x, e.from === 'floor' ? 0.2 : 0.7, e.y), null);
        break;
      case 'itemReturned': {
        const from = this.player.position.clone().setY(CARRY_HEIGHT);
        this.launch(e.itemId, from, new THREE.Vector3(e.x, 0.7, e.y));
        this.kickSquash(1.5);
        break;
      }
      case 'bump':
        this.shake = Math.max(this.shake, Math.min(1, e.strength / 5));
        this.kickSquash(-Math.min(4, e.strength));
        break;
      case 'runStarted':
        this.kickSquash(3);
        break;
      case 'staffSpotted':
        this.shake = Math.max(this.shake, 0.35);
        break;
      case 'caught':
        this.shake = Math.max(this.shake, 0.8);
        this.kickSquash(-4);
        break;
    }
  }

  private kickSquash(v: number): void {
    this.squashVel += v;
  }

  private launch(itemId: string, from: THREE.Vector3, to: THREE.Vector3 | null): void {
    const obj = new THREE.Group();
    obj.add(buildItem(itemId));
    obj.position.copy(from);
    this.flightGroup.add(obj);
    this.flights.push({ obj, from, to, age: 0 });
  }

  /** Items arc into (or out of) the player's arms, shrinking as they go. */
  private renderFlights(px: number, pz: number, dt: number): void {
    const target = new THREE.Vector3();
    this.flights = this.flights.filter((f) => {
      f.age += dt;
      const t = Math.min(1, f.age / FLIGHT_TIME);
      const ease = 1 - (1 - t) * (1 - t);
      const to = f.to ?? target.set(px, CARRY_HEIGHT, pz);
      f.obj.position.lerpVectors(f.from, to, ease);
      f.obj.position.y += Math.sin(t * Math.PI) * 0.9;
      f.obj.rotation.y = t * 5;
      f.obj.scale.setScalar(f.to ? 0.35 + 0.65 * t : 1 - 0.7 * t);
      if (t < 1) return true;
      this.flightGroup.remove(f.obj);
      if (!f.to) this.kickSquash(-2.5); // caught it
      return false;
    });
  }

  /** Lean into the run, bob with each step, squash on catches and bumps; stagger back when knocked. */
  private posePlayer(world: World, dt: number): void {
    const p = world.player;
    const pose = this.player.children[0];
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const run = Math.min(1, speed / PLAYER_TUNING.maxSpeed);

    const leanGoal = p.stagger > 0 ? -Math.min(0.5, p.stagger * 1.2) : run * 0.2;
    this.lean += (leanGoal - this.lean) * (1 - Math.exp(-dt * 12));
    pose.rotation.z = -this.lean; // the model faces +x: negative z-rotation tips it forward

    this.bobPhase += speed * dt * 2.4;
    pose.position.y = Math.abs(Math.sin(this.bobPhase)) * 0.08 * Math.min(1, speed / 2);

    // Damped spring; squash < 0 is squashed down, > 0 stretched up.
    this.squashVel += (-140 * this.squash - 11 * this.squashVel) * dt;
    this.squash = Math.max(-0.35, Math.min(0.35, this.squash + this.squashVel * dt));
    pose.scale.set(1 - this.squash * 0.5, 1 + this.squash, 1 - this.squash * 0.5);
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

  /** Staff pop in when they arrive, stride (faster when chasing) and wear their mood over their heads. */
  private renderStaff(world: World, alpha: number, dt: number, time: number): void {
    while (this.staffMeshes.length < world.staff.length) {
      const s = world.staff[this.staffMeshes.length];
      const mesh = buildStaff();
      this.staffGroup.add(mesh.root);
      this.staffMeshes.push({ ...mesh, yaw: -s.facing, age: 0 });
    }
    const turn = 1 - Math.exp(-dt * 10);
    world.staff.forEach((s, i) => {
      const m = this.staffMeshes[i];
      m.age += dt;
      m.root.position.set(s.prevPos.x + (s.pos.x - s.prevPos.x) * alpha, 0, s.prevPos.y + (s.pos.y - s.prevPos.y) * alpha);
      m.yaw += shortestAngle(m.yaw, -s.facing) * turn;
      m.root.rotation.y = m.yaw;
      // Arrival: spring up out of the floor.
      const grow = Math.min(1, m.age / 0.35);
      m.root.scale.setScalar(grow < 1 ? 1 - Math.pow(1 - grow, 3) * 1.0 + Math.sin(grow * Math.PI) * 0.15 : 1);
      const speed = Math.hypot(s.vel.x, s.vel.y);
      const chasing = s.state === 'chase';
      m.pose.rotation.z = -Math.min(0.25, speed * 0.05);
      m.pose.position.y = Math.abs(Math.sin(time * (chasing ? 14 : 8) + i)) * 0.06 * Math.min(1, speed / 1.5);
      setAlert(m, chasing);
      m.alert.scale.setScalar(0.55 * (chasing ? 1 + Math.sin(time * 12) * 0.12 : 1));
    });
  }

  /** Taken floor items vanish; standing ones rock about their base when knocked. */
  private renderFloorItems(world: World, time: number): void {
    world.floorItems.forEach((f, i) => {
      const pivot = this.floorPivots[i];
      if (!pivot?.parent) return;
      pivot.parent.visible = !f.taken;
      if (f.taken) return;
      this.tiltAxis.set(Math.sin(f.knockDir), 0, -Math.cos(f.knockDir));
      pivot.quaternion.setFromAxisAngle(this.tiltAxis, f.wobble * 0.3 * Math.sin(time * 22));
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

