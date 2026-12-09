import * as THREE from 'three';
import { COLORS } from '../palette';

/**
 * Chunky little shopper: capsule body, round head, nose to show facing (+x).
 * The root is placed and turned by the view; its only child is the "pose"
 * pivot (at the feet) that leans, bobs and squashes.
 */
export function buildPlayer(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'player';
  const pose = new THREE.Group();
  root.add(pose);

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.35, 4, 12), new THREE.MeshLambertMaterial({ color: COLORS.playerBody }));
  body.position.y = 0.5;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshLambertMaterial({ color: COLORS.playerHead }));
  head.position.y = 1.05;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshLambertMaterial({ color: COLORS.playerBody }));
  nose.position.set(0.21, 1.05, 0);

  for (const m of [body, head, nose]) m.castShadow = true;
  pose.add(body, head, nose);
  return root;
}
