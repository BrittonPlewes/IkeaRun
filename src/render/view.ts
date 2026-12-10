import * as THREE from 'three';
import { CATALOG } from '../level/catalog';
import type { ParsedLevel } from '../level/loader';
import { heldCart } from '../sim/cart';
import { PLAYER_TUNING } from '../sim/entities';
import type { World } from '../sim/world';
import type { SimEvent } from '../sim/events';
import { Dir, Tile, isSolid, tileAt } from '../sim/grid';
import { buildCart, fillCart, type CartMesh } from './builders/cart';
import { buildDisguise, poseDisguise, type DisguiseParts } from './builders/disguises';
import { buildItem } from './builders/items';
import { PriceTag } from './builders/price-tags';
import { POSTER_TOP, Poster } from './builders/posters';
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
  /** null: fly to the player; an object: into it (a cart's basket). */
  to: THREE.Vector3 | THREE.Object3D | null;
  age: number;
}
const FLIGHT_TIME = 0.35;
const CARRY_HEIGHT = 1.35;

/** Bits of a smashed floor item. */
interface Shard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}
const SHARD_LIFE = 1.4;

/** How far ahead (tiles) the camera leads: per tile/s on foot; with a cart, a base plus per tile/s. */
const LEAD = { footPerSpeed: 0.4, cartBase: 1.5, cartPerSpeed: 0.45 } as const;

/** Owns the three.js scene. Reads sim state; never writes it. Sim (x, y) maps to world (x, 0, y). */
export class GameView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private cam: AisleCamera;
  /** Per shelf, one holder per stock slot (slot i shows stock[i]); the item mesh is its only child. */
  private shelfItems: THREE.Object3D[][] = [];
  /** Which item each holder currently shows (returns can change it on mixed displays). */
  private shelfItemIds: string[][] = [];
  /** Price tags over loose floor items. */
  private tags: PriceTag[] = [];
  /** One hanging poster per display, same order as world.shelves. */
  private posters: Poster[] = [];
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
  private cartGroup = new THREE.Group();
  private cartMeshes: (CartMesh & { yaw: number; loaded: string; jolt: number })[] = [];
  private shards: Shard[] = [];
  private readonly shardGroup = new THREE.Group();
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
    this.scene.add(this.itemsGroup, this.flightGroup, this.shardGroup);

    const FACING_DIR = { n: Dir.N, s: Dir.S, e: Dir.E, w: Dir.W } as const;
    const singleAisle = Object.entries(level.data.zoneDefs)
      .filter(([, z]) => z.singleAisle)
      .map(([zone, z]) => ({ zone, dir: typeof z.singleAisle === 'string' ? FACING_DIR[z.singleAisle] : undefined }));
    this.aisleField = computeSmoothAisle(level.grid, singleAisle);
    this.cam = new AisleCamera(1);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Call when a new run starts: rebuilds shelf stock and snaps the camera. */
  resetRun(world: World): void {
    this.scene.remove(this.itemsGroup);
    this.tags.forEach((t) => t.dispose());
    this.tags = [];
    this.posters.forEach((p) => p.dispose());
    this.itemsGroup = new THREE.Group();
    this.posters = world.shelves.map((s, i) => {
      const poster = new Poster(this.thumbnails, s.col + 0.5, POSTER_TOP[this.level.shelves[i]?.display ?? 'pedestal'], s.row + 0.5);
      applyOcclusionCutaway(poster.root);
      this.itemsGroup.add(poster.root);
      return poster;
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

    this.scene.remove(this.cartGroup);
    this.cartGroup = new THREE.Group();
    this.cartMeshes = world.carts.map((c) => {
      const mesh = buildCart();
      this.cartGroup.add(mesh.root);
      return { ...mesh, yaw: -c.heading, loaded: '', jolt: 0 };
    });
    this.scene.add(this.cartGroup);

    this.shards.forEach((s) => this.shardGroup.remove(s.mesh));
    this.shards = [];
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

    this.renderCarts(world, alpha, dt);
    this.renderShards(dt);
    this.renderStaff(world, alpha, dt, now / 1000);
    this.renderFloorItems(world, now / 1000);
    this.renderFlights(x, z, dt);
    this.renderDisguises(x, z, dt);

    const [leadX, leadZ] = this.leadFor(world);
    this.cam.update(x, z, sampleAisleAngle(world.grid, this.aisleField, x, z), dt, leadX, leadZ);
    if (this.shake > 0.001) {
      const a = this.shake * 0.3;
      this.cam.camera.position.x += (Math.random() - 0.5) * a;
      this.cam.camera.position.y += (Math.random() - 0.5) * a;
      this.cam.camera.position.z += (Math.random() - 0.5) * a;
      this.shake *= Math.exp(-dt * 9);
    }
    const fx = Math.cos(this.cam.yaw);
    const fz = Math.sin(this.cam.yaw);
    for (const poster of this.posters) poster.face(fx, fz, now / 1000);
    updateOcclusion(this.cam.camera, x, z);
    const f = this.cam.focus;
    this.sun.position.set(f.x - 8, 20, f.z + 6);
    this.sun.target.position.copy(f);

    this.renderer.render(this.scene, this.cam.camera);
  }

  /** Show what's on each display (taken items vanish, returned ones reappear) and keep its poster current. */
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
      this.posters[i]?.draw(top ?? s.initial?.[0] ?? '', top === undefined, this.level.shelves[i]?.label);
    });
  }

  /** React to sim events that have a visual. */
  onEvent(e: SimEvent, world?: World): void {
    switch (e.type) {
      case 'thud': {
        const d = this.disguises.find((d) => d.col === e.col && d.row === e.row);
        if (d) d.rattle = 1;
        this.kickSquash(-2);
        break;
      }
      case 'itemPicked': {
        // Pushing a cart, it goes in the basket.
        const held = world ? heldCart(world) : undefined;
        const into = held && world ? this.cartMeshes[world.carts.indexOf(held)]?.load ?? null : null;
        this.launch(e.itemId, new THREE.Vector3(e.x, e.from === 'floor' ? 0.2 : 0.7, e.y), into);
        break;
      }
      case 'broke':
        this.smash(e.itemId, e.x, e.y);
        this.shake = Math.max(this.shake, 0.5);
        break;
      case 'cartCrash': {
        this.shake = Math.max(this.shake, Math.min(0.8, e.strength / 7));
        const held = world ? heldCart(world) : undefined;
        const m = held && world ? this.cartMeshes[world.carts.indexOf(held)] : undefined;
        if (m) m.jolt = Math.min(1, e.strength / 5);
        this.kickSquash(-Math.min(3, e.strength * 0.6));
        break;
      }
      case 'cartGrabbed':
        this.kickSquash(2);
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

  private launch(itemId: string, from: THREE.Vector3, to: THREE.Vector3 | THREE.Object3D | null): void {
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
      const intoCart = f.to instanceof THREE.Object3D;
      const to = f.to instanceof THREE.Vector3 ? f.to : intoCart ? (f.to as THREE.Object3D).getWorldPosition(target).setY(1) : target.set(px, CARRY_HEIGHT, pz);
      f.obj.position.lerpVectors(f.from, to, ease);
      f.obj.position.y += Math.sin(t * Math.PI) * 0.9;
      f.obj.rotation.y = t * 5;
      f.obj.scale.setScalar(f.to instanceof THREE.Vector3 ? 0.35 + 0.65 * t : 1 - 0.7 * t);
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
    const pushing = heldCart(world) !== undefined;

    // Pushing a cart: hunched over the handle, leaning harder the faster you go.
    const leanGoal = p.stagger > 0 ? -Math.min(0.5, p.stagger * 1.2) : pushing ? 0.22 + run * 0.15 : run * 0.2;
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

  /**
   * Where the camera should lead: ahead of a pushed cart (always, since it's
   * long and you need to see where its nose is going), otherwise along your
   * running direction.
   */
  private leadFor(world: World): [number, number] {
    const p = world.player;
    const cart = heldCart(world);
    if (cart) {
      const speed = Math.max(0, p.vel.x * Math.cos(cart.heading) + p.vel.y * Math.sin(cart.heading));
      const ahead = LEAD.cartBase + speed * LEAD.cartPerSpeed;
      return [Math.cos(cart.heading) * ahead, Math.sin(cart.heading) * ahead];
    }
    return [p.vel.x * LEAD.footPerSpeed, p.vel.y * LEAD.footPerSpeed];
  }

  /** Carts roll along, jolt on crashes, and show what's in them. */
  private renderCarts(world: World, alpha: number, dt: number): void {
    world.carts.forEach((c, i) => {
      const m = this.cartMeshes[i];
      if (!m) return;
      m.root.position.set(c.prevPos.x + (c.pos.x - c.prevPos.x) * alpha, 0, c.prevPos.y + (c.pos.y - c.prevPos.y) * alpha);
      const heading = c.prevHeading + shortestAngle(c.prevHeading, c.heading) * alpha;
      m.root.rotation.y = -heading;
      const key = c.contents.join(',');
      if (key !== m.loaded) {
        m.loaded = key;
        fillCart(m, c.contents);
      }
      // Rattle with speed; tip forward on a crash.
      const speed = Math.hypot(c.vel.x, c.vel.y);
      m.jolt = Math.max(0, m.jolt - dt * 3);
      m.body.rotation.z = -m.jolt * 0.25 * Math.sin(m.jolt * 20);
      m.body.position.y = speed > 0.5 ? Math.abs(Math.sin(performance.now() / 30 + i)) * 0.012 * Math.min(1, speed / 4) : 0;
    });
  }

  /** A floor item shatters: pieces in its colours fly up, bounce and fade. */
  private smash(itemId: string, x: number, z: number): void {
    const color = CATALOG[itemId]?.color ?? COLORS.shard;
    const geo = new THREE.TetrahedronGeometry(0.07);
    for (let k = 0; k < 16; k++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: k % 3 ? color : COLORS.shard, transparent: true }));
      mesh.position.set(x, 0.3, z);
      mesh.castShadow = true;
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 2.5;
      this.shards.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * s, 2 + Math.random() * 3, Math.sin(a) * s),
        spin: new THREE.Vector3(Math.random() * 20, Math.random() * 20, Math.random() * 20),
        age: 0,
      });
      this.shardGroup.add(mesh);
    }
  }

  private renderShards(dt: number): void {
    this.shards = this.shards.filter((s) => {
      s.age += dt;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.mesh.position.y < 0.035) {
        s.mesh.position.y = 0.035;
        s.vel.y *= -0.3;
        s.vel.x *= 0.6;
        s.vel.z *= 0.6;
        s.spin.multiplyScalar(0.6);
      }
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      (s.mesh.material as THREE.MeshLambertMaterial).opacity = Math.min(1, (SHARD_LIFE - s.age) * 2);
      if (s.age < SHARD_LIFE) return true;
      this.shardGroup.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
      return false;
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

