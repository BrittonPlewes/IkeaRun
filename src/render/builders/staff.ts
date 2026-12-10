import * as THREE from 'three';
import { COLORS } from '../palette';

/**
 * Store staff: dark shirt, hi-vis orange vest and cap, so they read at a
 * glance among the shoppers. root → pose (lean/bob) → body parts. On the cap
 * a siren: flashing and sweeping red while they can see you, dark once they
 * lose you. A "?" badge floats over them while they search.
 */
export interface StaffMesh {
  root: THREE.Group;
  pose: THREE.Group;
  alert: THREE.Sprite;
  siren: Siren;
}

interface Siren {
  dome: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  beams: THREE.Group;
  halo: THREE.Sprite;
  floor: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  on: boolean;
}

export const SIREN_TUNING = {
  /** Beam sweeps per second (radians/s). */
  spin: 9,
  domeOn: 0xff2a3d,
  domeOff: 0x5a1a24,
  haloSize: 1.4,
  floorRadius: 1.3,
} as const;

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
const shirt = lambert(COLORS.staffShirt);
const vest = lambert(COLORS.staffVest);
const skin = lambert(COLORS.staffSkin);
const bodyGeo = new THREE.CapsuleGeometry(0.28, 0.4, 4, 12);
const vestGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.34, 14);
const headGeo = new THREE.SphereGeometry(0.21, 14, 10);
const capGeo = new THREE.SphereGeometry(0.22, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
const brimGeo = new THREE.BoxGeometry(0.18, 0.03, 0.26);
const beaconBaseGeo = new THREE.CylinderGeometry(0.1, 0.11, 0.05, 12);
const domeGeo = new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
/** A beam: a flat strip from the beacon outward, bright at the base and fading out. */
const beamGeo = new THREE.PlaneGeometry(1.1, 0.22).translate(0.55, 0, 0);
const floorGeo = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
const beaconBase = lambert(0x2b2d42);

let glowTex: THREE.Texture | undefined;
/** Soft round glow, white in the middle; tinted by the material. */
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

let beamTex: THREE.Texture | undefined;
function beamTexture(): THREE.Texture {
  if (beamTex) return beamTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const along = ctx.createLinearGradient(0, 0, 128, 0);
  along.addColorStop(0, 'rgba(255,255,255,0.9)');
  along.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = along;
  ctx.fillRect(0, 0, 128, 32);
  // Soft top and bottom edges.
  ctx.globalCompositeOperation = 'destination-in';
  const across = ctx.createLinearGradient(0, 0, 0, 32);
  across.addColorStop(0, 'rgba(0,0,0,0)');
  across.addColorStop(0.5, 'rgba(0,0,0,1)');
  across.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = across;
  ctx.fillRect(0, 0, 128, 32);
  beamTex = new THREE.CanvasTexture(c);
  return beamTex;
}

/** Red light. Plain (not additive) blending, so it reads red on the pale floors instead of washing out to pink. */
const redGlow = (map: THREE.Texture, opacity: number) =>
  new THREE.MeshBasicMaterial({ map, color: SIREN_TUNING.domeOn, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });

function buildSiren(pose: THREE.Group, root: THREE.Group): Siren {
  const top = 1.36;
  const base = new THREE.Mesh(beaconBaseGeo, beaconBase);
  base.position.y = top + 0.02;
  const dome = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ color: SIREN_TUNING.domeOff }));
  dome.position.y = top + 0.045;
  pose.add(base, dome);

  // Two beams back to back, sweeping round like a rotating beacon.
  const beams = new THREE.Group();
  beams.position.y = top + 0.09;
  const beamMat = redGlow(beamTexture(), 0.9);
  for (const a of [0, Math.PI]) {
    const b = new THREE.Mesh(beamGeo, beamMat);
    b.rotation.y = a;
    beams.add(b);
  }
  pose.add(beams);

  // A halo that pulses each time a beam swings past, drawn over walls so you can tell where they are.
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: SIREN_TUNING.domeOn, transparent: true, depthWrite: false, depthTest: false }));
  halo.position.y = top + 0.1;
  halo.renderOrder = 8;
  halo.scale.setScalar(SIREN_TUNING.haloSize);
  pose.add(halo);

  // Red light spilling on the floor around them.
  const floor = new THREE.Mesh(floorGeo, redGlow(glowTexture(), 0.5));
  floor.position.y = 0.025;
  floor.scale.setScalar(SIREN_TUNING.floorRadius);
  root.add(floor);

  const siren: Siren = { dome, beams, halo, floor, on: true };
  setSiren({ siren }, false, 0);
  return siren;
}

/** Siren on (they can see you: flashing, sweeping) or off (dark dome, no light). time in seconds. */
export function setSiren(mesh: Pick<StaffMesh, 'siren'>, on: boolean, time: number): void {
  const s = mesh.siren;
  if (on !== s.on) {
    s.on = on;
    s.dome.material.color.setHex(on ? SIREN_TUNING.domeOn : SIREN_TUNING.domeOff);
    s.beams.visible = s.halo.visible = s.floor.visible = on;
  }
  if (!on) return;
  const angle = time * SIREN_TUNING.spin;
  s.beams.rotation.y = angle;
  // Two beams: a flash every half turn.
  const flash = Math.pow(Math.abs(Math.cos(angle)), 6);
  (s.halo.material as THREE.SpriteMaterial).opacity = 0.3 + 0.5 * flash;
  s.halo.scale.setScalar(SIREN_TUNING.haloSize * (0.85 + 0.3 * flash));
  s.floor.material.opacity = 0.22 + 0.3 * flash;
}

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
  const siren = buildSiren(pose, root);
  return { root, pose, alert, siren };
}

/** Switch the bubble between "!" (chasing) and "?" (searching). With the siren, the view only shows it while searching. */
export function setAlert(mesh: StaffMesh, chasing: boolean): void {
  const map = alertTexture(chasing ? '!' : '?');
  const mat = mesh.alert.material;
  if (mat.map !== map) {
    mat.map = map;
    mat.needsUpdate = true;
  }
}
