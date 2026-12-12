import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CATALOG } from '../../level/catalog';
import type { Bay, ParsedLevel } from '../../level/loader';
import { carCentre, fobLit, slip, type Cargo, type Lot } from '../../sim/parking';
import type { World } from '../../sim/world';
import { BoxBatch } from './batch';
import { BASKET } from './cart';
import { seeded } from './displays';
import { makeSpeechBubble } from './float-text';
import { buildItem } from './items';
import { WALL_HEIGHT } from './level-constants';
import { buildNpc } from './npc';

/** The parking lot: parked cars, painted bays, your car's blinkers, and the pile on your cart. */
export const LOT_LOOK = {
  grass: 0x8fbf7f,
  paint: 0xf4efe6,
  roof: 0x3d5a80,
  roofTrim: 0xffd166,
  glass: 0x2b3350,
  tyre: 0x23252f,
  headlight: 0xfff3c4,
  taillight: 0xd62246,
  amber: 0xffa62b,
  colors: [0xfffaf2, 0x9aa5b8, 0x3d5a80, 0xe9c46a, 0x2a9d8f, 0xb5838d, 0x264653, 0xc8553d, 0x8ecae6, 0x6d6875],
  /** Cars on the move: brighter than the parked ones. */
  driven: [0xe63946, 0xffd166, 0x06d6a0, 0xff8c42, 0x118ab2],
  /** Seconds to hop back onto the cart, or off it into the car. */
  hopTime: 0.35,
  /** Seconds between things going into the car at the end. */
  loadGap: 0.14,
  /** Things about to slide off lean out this far (radians). */
  lean: 0.45,
} as const;

/** Side view of each kind of car: length, body height, and the cabin's foot and roof (from the middle, nose +x). */
const MODELS = [
  { length: 2.5, width: 1.5, body: 0.46, cabin: [-1.2, 0.5], roof: [-1.05, 0.05], height: 0.46 }, // hatchback
  { length: 2.8, width: 1.55, body: 0.44, cabin: [-0.95, 0.65], roof: [-0.6, 0.15], height: 0.42 }, // saloon
  { length: 2.85, width: 1.55, body: 0.48, cabin: [-1.35, 0.6], roof: [-1.2, 0.15], height: 0.46 }, // estate
  { length: 2.85, width: 1.65, body: 0.55, cabin: [-1.38, 1.15], roof: [-1.32, 0.7], height: 0.75 }, // van
  { length: 2.9, width: 1.6, body: 0.5, cabin: [-0.35, 0.75], roof: [-0.25, 0.35], height: 0.5 }, // pick-up
] as const;
type Model = (typeof MODELS)[number];
const BODY_BOTTOM = 0.2;

/** Cars look the same every visit: which one is yours is the mystery. */
function lookOf(b: Bay): { model: Model; color: number; nudge: number } {
  const rand = seeded(b.x * 31 + b.y * 97 + 5);
  return { model: MODELS[Math.floor(rand() * MODELS.length)], color: LOT_LOOK.colors[Math.floor(rand() * LOT_LOOK.colors.length)], nudge: (rand() - 0.5) * 0.08 };
}

/** Everything that stays put. */
export function buildLot(level: ParsedLevel): THREE.Group {
  const group = new THREE.Group();
  const { width, height } = level.grid;
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(width + 80, height + 80), new THREE.MeshLambertMaterial({ color: LOT_LOOK.grass }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(width / 2, -0.12, height / 2);
  grass.receiveShadow = true;
  group.add(grass);

  const boxes = new BoxBatch();
  // The store you've just come out of: a big flat roof behind the south wall.
  boxes.addOnFloor(width / 2, 0, height + 15, width, WALL_HEIGHT, 30, LOT_LOOK.roof);
  boxes.addOnFloor(width / 2, WALL_HEIGHT, height + 0.2, width, 0.12, 0.4, LOT_LOOK.roofTrim);
  // Bay lines: down each side (neighbours share one).
  const lines = new Set<string>();
  const line = (x: number, z: number, w: number, d: number) => {
    const key = `${x},${z}`;
    if (!lines.has(key)) boxes.add(x, 0.004, z, w, 0.012, d, LOT_LOOK.paint);
    lines.add(key);
  };
  for (const b of level.bays) {
    const m = carCentre(b);
    for (const s of [-1, 1]) {
      if (b.w < b.h) line(m.x + s * 1.5, m.y, 0.08, b.h);
      else line(m.x, m.y + s * 1.5, b.w, 0.08);
    }
  }
  group.add(boxes.build());

  const cars = level.bays.filter((b) => b.car).map((b) => ({ heading: b.heading, at: carCentre(b), ...lookOf(b) }));
  type Car = (typeof cars)[number];
  const paint = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const glass = new THREE.MeshLambertMaterial({ color: LOT_LOOK.glass });
  const up = new THREE.Vector3(0, 1, 0);
  /** A spot on a car (nose +x), in the world. */
  const on = (car: Car, x: number, y: number, z: number): THREE.Matrix4 => {
    const c = Math.cos(car.heading);
    const s = Math.sin(car.heading);
    const side = z + car.nudge;
    return new THREE.Matrix4().compose(
      new THREE.Vector3(car.at.x + c * x - s * side, y, car.at.y + s * x + c * side),
      new THREE.Quaternion().setFromAxisAngle(up, -car.heading),
      new THREE.Vector3(1, 1, 1),
    );
  };
  const color = new THREE.Color();
  const instances = (geo: THREE.BufferGeometry, mat: THREE.Material, where: THREE.Matrix4[], colors?: number[]) => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, where.length));
    mesh.count = where.length;
    mesh.castShadow = mesh.receiveShadow = true;
    where.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      if (colors) mesh.setColorAt(i, color.setHex(colors[i]));
    });
    group.add(mesh);
  };
  for (const model of MODELS) {
    const these = cars.filter((c) => c.model === model);
    if (!these.length) continue;
    const top = BODY_BOTTOM + model.body;
    const colors = these.map((c) => c.color);
    const [r0, r1] = model.roof;
    instances(new RoundedBoxGeometry(model.length, model.body, model.width, 3, 0.14), paint, these.map((c) => on(c, 0, BODY_BOTTOM + model.body / 2, 0)), colors);
    instances(cabinGeometry(model), glass, these.map((c) => on(c, 0, top - 0.03, 0)));
    instances(new RoundedBoxGeometry(r1 - r0 + 0.12, 0.09, model.width - 0.18, 2, 0.04), paint, these.map((c) => on(c, (r0 + r1) / 2, top + model.height - 0.02, 0)), colors);
  }
  const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;
  const wheel = new THREE.CylinderGeometry(0.24, 0.24, 0.2, 14);
  wheel.rotateX(Math.PI / 2);
  instances(wheel, new THREE.MeshLambertMaterial({ color: LOT_LOOK.tyre }), cars.flatMap((c) => corners.map(([x, z]) => on(c, x * c.model.length * 0.31, 0.24, z * (c.model.width / 2 - 0.06)))));
  const lamps = cars.flatMap((c) =>
    corners.map(([x, z]) => ({ m: on(c, x * (c.model.length / 2 - 0.02), BODY_BOTTOM + c.model.body * 0.62, z * (c.model.width / 2 - 0.3)), color: x > 0 ? LOT_LOOK.headlight : LOT_LOOK.taillight })),
  );
  instances(new THREE.BoxGeometry(0.08, 0.13, 0.3), paint, lamps.map((l) => l.m), lamps.map((l) => l.color));
  return group;
}

/** One car by itself, nose +x, with its headlights on: those are the ones to watch. */
function buildMovingCar(i: number): THREE.Group {
  const model = MODELS[(i * 3 + 1) % MODELS.length];
  const g = new THREE.Group();
  const body = new THREE.MeshLambertMaterial({ color: LOT_LOOK.driven[i % LOT_LOOK.driven.length] });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
  };
  const top = BODY_BOTTOM + model.body;
  const [r0, r1] = model.roof;
  add(new RoundedBoxGeometry(model.length, model.body, model.width, 3, 0.14), body, 0, BODY_BOTTOM + model.body / 2, 0);
  add(cabinGeometry(model), new THREE.MeshLambertMaterial({ color: LOT_LOOK.glass }), 0, top - 0.03, 0);
  add(new RoundedBoxGeometry(r1 - r0 + 0.12, 0.09, model.width - 0.18, 2, 0.04), body, (r0 + r1) / 2, top + model.height - 0.02, 0);
  const wheel = new THREE.CylinderGeometry(0.24, 0.24, 0.2, 14);
  wheel.rotateX(Math.PI / 2);
  const tyre = new THREE.MeshLambertMaterial({ color: LOT_LOOK.tyre });
  const lamp = new THREE.BoxGeometry(0.08, 0.15, 0.32);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      add(wheel, tyre, x * model.length * 0.31, 0.24, z * (model.width / 2 - 0.06));
      add(lamp, new THREE.MeshBasicMaterial({ color: x > 0 ? LOT_LOOK.headlight : LOT_LOOK.taillight }), x * (model.length / 2 - 0.02), BODY_BOTTOM + model.body * 0.62, z * (model.width / 2 - 0.3));
    }
  }
  // Light thrown on the ground ahead: a wedge, brightest at the bumper.
  const beam = new THREE.BufferGeometry();
  const near = model.length / 2;
  beam.setAttribute('position', new THREE.Float32BufferAttribute([near, 0.04, -0.5, near, 0.04, 0.5, near + 3.4, 0.04, -1.3, near + 3.4, 0.04, 1.3], 3));
  beam.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.93, 0.7, 1, 0.93, 0.7, 0, 0, 0, 0, 0, 0], 3));
  beam.setIndex([0, 1, 2, 2, 1, 3]);
  g.add(new THREE.Mesh(beam, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })));
  return g;
}

/** Windows all round: a trapezoid from the side, extruded across. */
function cabinGeometry(m: Model): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(m.cabin[0], 0);
  s.lineTo(m.cabin[1], 0);
  s.lineTo(m.roof[1], m.height);
  s.lineTo(m.roof[0], m.height);
  s.closePath();
  const w = m.width - 0.2;
  const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  geo.translate(0, 0, -w / 2);
  return geo;
}

interface CargoView {
  root: THREE.Group;
  /** Tips over; pivots at its foot. */
  tilt: THREE.Group;
  /** Over it while it's on the ground: the kid's cry, or an arrow pointing at the thing. */
  sign: THREE.Sprite;
  /** Where it last was on the ground, and seconds left of hopping back up. */
  from: THREE.Vector3;
  hop: number;
  loose: boolean;
}

/** What moves: the pile on the cart, whatever fell off it, and your car's lights. */
export class LotView {
  readonly root = new THREE.Group();
  private cargo: CargoView[] = [];
  private readonly blinkers = new THREE.Group();
  private traffic: { mesh: THREE.Group; speed: number }[] = [];
  private readonly arrow = arrowSprite();
  /** Height of the top of the flat-packs. */
  private readonly top: number;
  /** Seconds since you got to the car. */
  private done = 0;

  constructor(level: ParsedLevel) {
    const load = level.parking?.load ?? [];
    this.top = BASKET.top - 0.1 + load.reduce((y, id) => y + (CATALOG[id]?.box?.[1] ?? 0.2) + 0.01, 0);
    const map = glowTexture();
    const glowing = { map, color: LOT_LOOK.amber, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.36), new THREE.MeshBasicMaterial({ color: 0xffd08a }));
        lamp.position.set(sx * 1.4, 0.5, sz * 0.5);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ ...glowing, depthTest: false }));
        glow.position.set(sx * 1.5, 0.55, sz * 0.55);
        glow.scale.setScalar(2.2);
        this.blinkers.add(lamp, glow);
      }
    }
    // Light spilling over the ground around it.
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(8, 6.5), new THREE.MeshBasicMaterial({ ...glowing, opacity: 0.7 }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.03;
    this.blinkers.add(pool);
    this.root.add(this.blinkers);
  }

  reset(world: World): void {
    for (const v of this.cargo) this.root.remove(v.root, v.sign);
    const lot = world.lot!;
    this.done = 0;
    this.cargo = lot.cargo.map((c, i) => {
      const root = new THREE.Group();
      const tilt = new THREE.Group();
      root.add(tilt);
      let sign: THREE.Sprite;
      if (c.itemId === undefined) {
        tilt.add(buildNpc(13 + c.name.length * 60, 0.2, 'child', 0xffd166, true));
        sign = makeSpeechBubble('Come back!');
      } else {
        const item = buildItem(c.itemId);
        item.rotation.y = i * 1.3;
        tilt.add(item);
        sign = this.arrow.clone();
      }
      sign.visible = false;
      this.root.add(root, sign);
      return { root, tilt, sign, from: new THREE.Vector3(), hop: 0, loose: false };
    });
    while (this.traffic.length < lot.traffic.length) {
      const mesh = buildMovingCar(this.traffic.length);
      this.traffic.push({ mesh, speed: 0 });
      this.root.add(mesh);
    }
    const car = lot.cars[lot.mine];
    const m = carCentre(car);
    this.blinkers.position.set(m.x, 0, m.y);
    this.blinkers.rotation.y = -car.heading;
    this.blinkers.visible = false;
  }

  /** cart: the mesh of the cart you're pushing. */
  update(world: World, cart: THREE.Object3D, alpha: number, dt: number, time: number): void {
    const lot = world.lot!;
    const home = world.outcome === 'home';
    if (home) this.done += dt;
    // At the end they stay lit: there it is.
    this.blinkers.visible = home || fobLit(lot);
    lot.traffic.forEach((c, i) => {
      const v = this.traffic[i];
      v.mesh.position.set(c.prevPos.x + (c.pos.x - c.prevPos.x) * alpha, 0, c.prevPos.y + (c.pos.y - c.prevPos.y) * alpha);
      // Nose down when they stamp on the brakes, up when they floor it.
      v.speed += (c.speed - v.speed) * (1 - Math.exp(-dt * 7));
      v.mesh.rotation.set(0, -(c.prevHeading + (c.heading - c.prevHeading) * alpha), Math.max(-0.09, Math.min(0.09, (c.speed - v.speed) * 0.05)));
    });
    cart.updateMatrixWorld();
    lot.cargo.forEach((c, i) => {
      const v = this.cargo[i];
      if (!v) return;
      if (c.state === 'loose') this.poseLoose(c, v, i, alpha, time);
      else this.poseAboard(lot, c, v, i, cart, dt, time, home);
    });
  }

  /** Up and over the side, then on the ground until you come back for it. */
  private poseLoose(c: Cargo, v: CargoView, i: number, alpha: number, time: number): void {
    const x = c.prevPos.x + (c.pos.x - c.prevPos.x) * alpha;
    const z = c.prevPos.y + (c.pos.y - c.prevPos.y) * alpha;
    const kid = c.itemId === undefined;
    const y = Math.max(0, this.top + 1.2 * c.age - 9 * c.age * c.age);
    const landed = y === 0;
    v.loose = true;
    // The kid lands on their feet, hopping mad; things end up on their side.
    const rest = kid ? Math.abs(Math.sin(time * 7)) * 0.08 : 0.12;
    v.root.position.set(x, landed ? rest : y, z);
    v.root.rotation.y = i * 2.1;
    v.tilt.rotation.set(0, 0, landed ? (kid ? 0 : 1.45) : c.age * 6);
    v.from.copy(v.root.position);
    v.sign.visible = landed;
    v.sign.position.set(x, (kid ? 1.05 : 0.75) + Math.sin(time * 5) * 0.08, z);
  }

  private poseAboard(lot: Lot, c: Cargo, v: CargoView, i: number, cart: THREE.Object3D, dt: number, time: number, home: boolean): void {
    if (v.loose) v.hop = LOT_LOOK.hopTime;
    v.loose = false;
    v.sign.visible = false;
    v.hop = Math.max(0, v.hop - dt);
    // The kid sits: feet tucked into the pile.
    const spot = cart.localToWorld(new THREE.Vector3(c.off.x, this.top - (c.itemId ? 0 : 0.08), c.off.y));
    if (v.hop > 0) {
      const k = 1 - v.hop / LOT_LOOK.hopTime;
      spot.lerpVectors(v.from, spot, k);
      spot.y += Math.sin(k * Math.PI) * 0.7;
    }
    let scale = 1;
    if (home) {
      // Everything hops into the car, the kid last.
      const k = Math.max(0, Math.min(1, (this.done - 0.2 - i * LOT_LOOK.loadGap) / LOT_LOOK.hopTime));
      const m = carCentre(lot.cars[lot.mine]);
      spot.lerp(new THREE.Vector3(m.x, 0.5, m.y), k);
      spot.y += Math.sin(k * Math.PI) * 1.1;
      scale = Math.max(0.001, 1 - k * k);
    }
    v.root.scale.setScalar(scale);
    v.root.position.copy(spot);
    v.root.rotation.y = cart.rotation.y;
    // Leaning the way it's sliding, with a wobble as it nears the edge.
    const s = Math.min(1, slip(c));
    const dx = c.off.x - c.home.x;
    const dy = c.off.y - c.home.y;
    const d = Math.hypot(dx, dy) || 1;
    const lean = s * LOT_LOOK.lean + (s > 0.35 ? Math.sin(time * 22 + i) * 0.08 * s : 0);
    v.tilt.rotation.set((dy / d) * lean, 0, -(dx / d) * lean);
  }
}

/** A soft round glow, white in the middle. */
function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** Bobs over something you dropped: a yellow arrow pointing down at it. */
function arrowSprite(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  for (const [x, y] of [[48, 84], [16, 42], [36, 42], [36, 12], [60, 12], [60, 42], [80, 42]]) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#2b2d42';
  ctx.stroke();
  ctx.fillStyle = '#ffd23f';
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sprite.scale.setScalar(0.6);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 8;
  return sprite;
}
