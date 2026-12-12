import * as THREE from 'three';
import type { Painter } from './props';
import { buildNpc } from './npc';

/** The play place: climbing gear standing in the balls, the railing round them, benches, and the kiosk. */

const RED = 0xef476f;
const YELLOW = 0xffd166;
const BLUE = 0x118ab2;
const GREEN = 0x06d6a0;
const WOOD = 0xe8b878;
const ROPE = 0xfffaf2;
const STEEL = 0xb8c0cc;
const BRIGHT = [RED, YELLOW, BLUE, GREEN];
/** Gear in the pit stands on its floor, under the balls. */
const PIT_FLOOR = -0.55;

const lambert = (color: number, opts: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...opts });

/** Puts a separate mesh at a local spot in the prop's frame. */
function put(p: Painter, extras: THREE.Group, o: THREE.Object3D, x: number, y: number, z: number): void {
  const [wx, wz] = p.world(x, z);
  const g = new THREE.Group();
  g.position.set(wx, y, wz);
  g.rotation.y = p.yaw;
  g.add(o);
  g.traverse((m) => {
    if (m instanceof THREE.Mesh) m.castShadow = true;
  });
  extras.add(g);
}

/** A padded two-storey tower with a peaked roof, rungs up the sides. */
export function climbTower(p: Painter, extras: THREE.Group, k: number): void {
  const w = p.W - 0.5;
  const d = p.D - 0.5;
  const c = (i: number) => BRIGHT[(i + k) % 4];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box((sx * w) / 2, PIT_FLOOR, (sz * d) / 2, 0.18, 2.35, 0.18, c(0));
  p.box(0, 0.45, 0, w + 0.1, 0.12, d + 0.1, WOOD);
  p.box(0, 1.1, 0, w + 0.1, 0.12, d + 0.1, WOOD);
  // Rungs on two sides, a padded rail round the top deck.
  for (const y of [-0.05, 0.2, 0.75, 0.95]) for (const s of [-1, 1]) p.box(0, y, (s * d) / 2, w, 0.06, 0.06, c(1));
  for (const s of [-1, 1]) {
    p.box(0, 1.4, (s * d) / 2, w, 0.1, 0.1, c(2));
    p.box((s * w) / 2, 1.4, 0, 0.1, 0.1, d, c(2));
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 0.7, 4), lambert(c(3)));
  roof.rotation.y = Math.PI / 4;
  roof.scale.z = d / w;
  put(p, extras, roof, 0, 2.12, 0);
}

/** Rope netting slung between padded posts. */
export function climbNet(p: Painter, k: number): void {
  const w = p.W - 0.35;
  const d = p.D - 0.35;
  const c = (i: number) => BRIGHT[(i + k) % 4];
  const y = 0.85;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box((sx * w) / 2, PIT_FLOOR, (sz * d) / 2, 0.2, y - PIT_FLOOR + 0.2, 0.2, c(0));
  for (const s of [-1, 1]) {
    p.box(0, y, (s * d) / 2, w, 0.12, 0.12, c(1));
    p.box((s * w) / 2, y, 0, 0.12, 0.12, d, c(1));
  }
  const step = 0.28;
  for (let x = -w / 2 + step; x < w / 2 - 0.1; x += step) p.box(x, y, 0, 0.04, 0.04, d, ROPE);
  for (let z = -d / 2 + step; z < d / 2 - 0.1; z += step) p.box(0, y, z, w, 0.04, 0.04, ROPE);
}

/** A fat crawl-through tube, half sunk in the balls. */
export function playTunnel(p: Painter, extras: THREE.Group, k: number): void {
  const rings = Math.max(2, Math.round(p.W * 2));
  const len = (p.W - 0.1) / rings;
  for (let i = 0; i < rings; i++) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, len, 16, 1, true), lambert(BRIGHT[(k + (i % 2)) % 4], { side: THREE.DoubleSide }));
    tube.rotation.z = Math.PI / 2;
    put(p, extras, tube, -(p.W - 0.1) / 2 + len * (i + 0.5), 0.3, 0);
  }
}

/** A see-through fence: posts, two rails and a padded top. */
export function railing(p: Painter): void {
  const posts = Math.max(1, Math.round(p.W));
  for (let i = 0; i <= posts; i++) p.box(-p.W / 2 + 0.06 + ((p.W - 0.12) * i) / posts, 0, 0, 0.1, 0.72, 0.1, BLUE);
  for (const y of [0.2, 0.42]) p.box(0, y, 0, p.W, 0.05, 0.05, ROPE);
  p.box(0, 0.68, 0, p.W, 0.12, 0.16, YELLOW);
}

export function bench(p: Painter): void {
  const w = p.W - 0.15;
  for (const s of [-1, 1]) p.box(s * (w / 2 - 0.12), 0, 0, 0.08, 0.36, 0.42, STEEL);
  p.box(0, 0.36, 0.02, w, 0.08, 0.5, WOOD);
  p.box(0, 0.55, -0.24, w, 0.26, 0.06, WOOD);
}

/** The kiosk: striped awning, a big sign, trays of meatballs and cinnamon buns, someone behind the counter. */
export function kiosk(p: Painter, extras: THREE.Group): void {
  const w = p.W - 0.1;
  const front = p.D / 2 - 0.45;
  const back = -p.D / 2 + 0.2;
  p.box(0, 0, back, w, 1.75, 0.12, 0xf4efe6);
  p.box(0, 0, front, w, 0.72, 0.55, BLUE);
  p.box(0, 0.72, front, w + 0.08, 0.07, 0.68, WOOD);
  for (const s of [-1, 1]) p.box(s * (w / 2 - 0.05), 0, front + 0.22, 0.1, 1.8, 0.1, ROPE);

  // Awning: stripes, tipped toward the customers.
  const stripes = 9;
  const awning = new THREE.Group();
  for (let i = 0; i < stripes; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry((w + 0.2) / stripes, 0.07, 0.95), lambert(i % 2 ? ROPE : RED));
    m.position.x = -(w + 0.2) / 2 + ((w + 0.2) / stripes) * (i + 0.5);
    awning.add(m);
  }
  awning.rotation.x = 0.32;
  put(p, extras, awning, 0, 1.85, front);

  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.96, (w * 0.96) / 5), new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, side: THREE.DoubleSide }));
  sign.rotation.x = -0.4;
  put(p, extras, sign, 0, 2.4, front - 0.35);

  // Left of the till: a plate piled with meatballs. Right: a tray of cinnamon buns.
  const meat = lambert(0x8a4b2a);
  const ball = new THREE.SphereGeometry(0.085, 10, 8);
  for (const px of [-w / 2 + 0.55, -w / 2 + 1.15]) {
    p.box(px, 0.79, front + 0.05, 0.5, 0.03, 0.46, 0xffffff);
    [[-0.11, 0, -0.09], [0.06, 0, -0.1], [-0.05, 0, 0.07], [0.12, 0, 0.06], [0, 0.12, -0.02]].forEach(([x, y, z]) => put(p, extras, new THREE.Mesh(ball, meat), px + x, 0.89 + y, front + 0.05 + z));
  }
  const bun = new THREE.TorusGeometry(0.075, 0.05, 8, 14);
  const dough = lambert(0xd99a4e);
  const swirl = lambert(0x7a4420);
  for (const px of [w / 2 - 1.2, w / 2 - 0.6]) {
    p.box(px, 0.79, front + 0.05, 0.54, 0.03, 0.46, STEEL);
    for (const x of [-0.13, 0.13]) {
      for (const z of [-0.11, 0.12]) {
        const g = new THREE.Group();
        const outer = new THREE.Mesh(bun, dough);
        const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.09, 10), swirl);
        outer.rotation.x = Math.PI / 2;
        g.add(outer, inner);
        put(p, extras, g, px + x, 0.86, front + 0.05 + z);
      }
    }
  }
  p.box(0, 0.79, front, 0.3, 0.2, 0.26, 0x2b2d42); // till

  const clerk = buildNpc(51, 0.29, 'adult', 0xfffaf2);
  clerk.rotation.y = -Math.PI / 2;
  put(p, extras, clerk, 0.15, 0, back + 0.55);
}

/** Signpost: a big arrow board pointing left (as you read it) to the kiosk, with what's on offer piled on top. */
export function kioskSign(p: Painter, extras: THREE.Group): void {
  p.box(0, 0, 0, 0.6, 0.1, 0.6, STEEL);
  p.box(0, 0.1, 0, 0.12, 1.5, 0.12, ROPE);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.56), new THREE.MeshBasicMaterial({ map: arrowTexture(), transparent: true, side: THREE.DoubleSide }));
  board.rotation.x = -0.5;
  put(p, extras, board, -0.1, 1.85, 0.1);
  for (const [treat, x] of [['meatballs', -0.45], ['bun', 0.5]] as const) {
    const t = buildTreat(treat);
    t.scale.setScalar(1.7);
    t.rotation.x = 0.35;
    put(p, extras, t, x, 2.65, -0.3);
  }
}

/** A treat from the kiosk, as carried: a paper tray of meatballs, or one big cinnamon bun. */
export function buildTreat(treat: 'meatballs' | 'bun'): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, lambert(color));
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  if (treat === 'meatballs') {
    add(new THREE.BoxGeometry(0.42, 0.07, 0.42), ROPE, 0, 0, 0);
    const ball = new THREE.SphereGeometry(0.1, 10, 8);
    for (const [x, y, z] of [[-0.1, 0.1, -0.1], [0.1, 0.1, -0.1], [-0.1, 0.1, 0.1], [0.1, 0.1, 0.1], [0, 0.22, 0]]) add(ball, 0x8a4b2a, x, y, z);
  } else {
    add(new THREE.TorusGeometry(0.16, 0.09, 8, 18), 0xd99a4e, 0, 0.06, 0).rotation.x = Math.PI / 2;
    add(new THREE.TorusGeometry(0.07, 0.04, 8, 14), 0x7a4420, 0, 0.11, 0).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 10), 0xd99a4e, 0, 0.08, 0);
  }
  return g;
}

function arrowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 520;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  for (const [x, y] of [[20, 260], [230, 20], [230, 70], [980, 70], [980, 450], [230, 450], [230, 500]]) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 28;
  ctx.strokeStyle = '#ffd166';
  ctx.stroke();
  ctx.fillStyle = '#d62246';
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fffaf2';
  ctx.font = "900 112px ui-rounded, 'Segoe UI', system-ui, sans-serif";
  ctx.fillText('MEATBALLS', 580, 150, 740);
  ctx.fillStyle = '#ffd166';
  ctx.font = "900 86px ui-rounded, 'Segoe UI', system-ui, sans-serif";
  ctx.fillText('& cinnamon buns', 580, 258, 740);
  ctx.fillStyle = '#fffaf2';
  ctx.font = "italic 900 84px ui-rounded, 'Segoe UI', system-ui, sans-serif";
  ctx.fillText('Kids can’t resist!', 580, 372, 740);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function signTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 200;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d62246';
  ctx.beginPath();
  ctx.roundRect(6, 6, 988, 188, 40);
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#ffd166';
  ctx.stroke();
  ctx.fillStyle = '#fffaf2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = "900 66px ui-rounded, 'Segoe UI', system-ui, sans-serif";
  ctx.fillText('KÖTTBULLAR & KANELBULLAR', 500, 74, 920);
  ctx.font = "800 50px ui-rounded, 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = '#ffd166';
  ctx.fillText('meatballs · cinnamon buns', 500, 148, 920);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
