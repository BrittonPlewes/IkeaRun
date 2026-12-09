import * as THREE from 'three';
import { COLORS } from '../palette';

/**
 * Store staff: dark shirt, hi-vis orange vest and cap, so they read at a
 * glance among the shoppers. root → pose (lean/bob) → body parts, plus an
 * "alert" sprite over the head: "!" while chasing, "?" while searching.
 */
export interface StaffMesh {
  root: THREE.Group;
  pose: THREE.Group;
  alert: THREE.Sprite;
}

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
const shirt = lambert(COLORS.staffShirt);
const vest = lambert(COLORS.staffVest);
const skin = lambert(COLORS.staffSkin);
const bodyGeo = new THREE.CapsuleGeometry(0.28, 0.4, 4, 12);
const vestGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.34, 14);
const headGeo = new THREE.SphereGeometry(0.21, 14, 10);
const capGeo = new THREE.SphereGeometry(0.22, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
const brimGeo = new THREE.BoxGeometry(0.18, 0.03, 0.26);

const alertTextures = new Map<string, THREE.Texture>();
/** A round speech-bubble badge with a mark in it. */
function alertTexture(mark: '!' | '?'): THREE.Texture {
  let tex = alertTextures.get(mark);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = mark === '!' ? '#d62246' : '#ffd23f';
  ctx.strokeStyle = '#fffaf2';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(64, 60, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = mark === '!' ? '#fffaf2' : '#2b2d42';
  ctx.font = "900 72px ui-rounded, 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(mark, 64, 64);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  alertTextures.set(mark, tex);
  return tex;
}

export function buildStaff(): StaffMesh {
  const root = new THREE.Group();
  root.name = 'staff';
  const pose = new THREE.Group();
  root.add(pose);

  const body = new THREE.Mesh(bodyGeo, shirt);
  body.position.y = 0.55;
  const band = new THREE.Mesh(vestGeo, vest);
  band.position.y = 0.6;
  const head = new THREE.Mesh(headGeo, skin);
  head.position.y = 1.15;
  const cap = new THREE.Mesh(capGeo, vest);
  cap.position.y = 1.17;
  const brim = new THREE.Mesh(brimGeo, vest);
  brim.position.set(0.2, 1.18, 0); // faces +x, like everyone else
  for (const m of [body, band, head, cap, brim]) m.castShadow = true;
  pose.add(body, band, head, cap, brim);

  const alert = new THREE.Sprite(new THREE.SpriteMaterial({ map: alertTexture('?'), depthTest: false, transparent: true }));
  alert.renderOrder = 10;
  alert.position.y = 1.85;
  alert.scale.setScalar(0.55);
  root.add(alert);
  return { root, pose, alert };
}

/** Switch the bubble between "!" (chasing) and "?" (searching). */
export function setAlert(mesh: StaffMesh, chasing: boolean): void {
  const map = alertTexture(chasing ? '!' : '?');
  const mat = mesh.alert.material;
  if (mat.map !== map) {
    mat.map = map;
    mat.needsUpdate = true;
  }
}
