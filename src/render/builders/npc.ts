import * as THREE from 'three';
import { KIND_TUNING, type NpcKind } from '../../sim/entities';
import { COLORS } from '../palette';

/** Muted-but-cheerful shirts so the player's coral stays the standout colour. */
const SHIRTS = [0x8ecae6, 0x90be6d, 0xf9c74f, 0x577590, 0xcdb4db, 0xf8961e, 0x43aa8b, 0xb5838d, 0x6d6875, 0xa3c4f3];
const SKIN = [0xffe0c2, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524];
const HAIR = [0x2b2d42, 0x6f4e37, 0xe9c46a, 0xb23a48];
const GREY = 0xe6e6e6;

const bodyGeo = new THREE.CapsuleGeometry(0.28, 0.35, 4, 10);
const headGeo = new THREE.SphereGeometry(0.22, 12, 10);
const hairGeo = new THREE.SphereGeometry(0.23, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
const noseGeo = new THREE.SphereGeometry(0.07, 8, 6);
const matCache = new Map<number, THREE.MeshLambertMaterial>();
const mat = (c: number) => {
  let m = matCache.get(c);
  if (!m) matCache.set(c, (m = new THREE.MeshLambertMaterial({ color: c })));
  return m;
};

/** Bjorn, the same in every store: blond, and dressed like you. */
export const buildYourKid = (radius: number): THREE.Group => buildNpc(100, radius, 'child', COLORS.playerBody, true);

/**
 * A shopper. Built at the player's proportions (radius 0.3) then scaled.
 * Returns the root (positioned/yawed by the view) whose first child is the
 * "lean" pivot used for stumbling. nose: give them one, so you can tell where
 * they're looking.
 */
export function buildNpc(look: number, radius: number, kind: NpcKind, shirt = SHIRTS[look % SHIRTS.length], nose = false): THREE.Group {
  const root = new THREE.Group();
  const lean = new THREE.Group();
  root.add(lean);

  const body = new THREE.Mesh(bodyGeo, mat(shirt));
  body.position.y = 0.5;
  const head = new THREE.Mesh(headGeo, mat(SKIN[Math.floor(look / 10) % SKIN.length]));
  head.position.y = 1.05;
  const hairColor = kind === 'elder' ? GREY : HAIR[Math.floor(look / 50) % HAIR.length];
  const hair = new THREE.Mesh(hairGeo, mat(hairColor));
  hair.position.y = 1.08;
  hair.rotation.z = 0.35; // swept back from the face (+x)
  for (const m of [body, head, hair]) m.castShadow = true;
  lean.add(body, head, hair);
  if (nose) {
    const n = new THREE.Mesh(noseGeo, mat(0xe76f51));
    n.position.set(0.22, 1.03, 0);
    lean.add(n);
  }

  const s = radius / 0.3;
  const height = KIND_TUNING[kind].height * (0.95 + 0.1 * ((look % 7) / 6));
  root.scale.set(s, s * height, s);
  return root;
}
