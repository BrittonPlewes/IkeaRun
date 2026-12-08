import * as THREE from 'three';
import { buildItem } from './builders/items';

/**
 * Render each item once to a small PNG (data URL) for the HUD's shopping list.
 * Uses its own throwaway renderer so it never disturbs the main scene.
 */
export function renderItemThumbnails(ids: readonly string[], size = 96): Map<string, string> {
  const out = new Map<string, string>();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6d6a8f, 1.8));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-1, 2, 1.5);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  const box = new THREE.Box3();
  const centre = new THREE.Vector3();
  const extent = new THREE.Vector3();

  for (const id of new Set(ids)) {
    const item = buildItem(id);
    item.rotation.y = 0.6;
    scene.add(item);
    // Frame the item: three-quarter view from above, distance fitted to its size.
    box.setFromObject(item);
    box.getCenter(centre);
    const radius = box.getSize(extent).length() / 2;
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.05;
    camera.position.set(centre.x + dist * 0.55, centre.y + dist * 0.6, centre.z + dist * 0.58);
    camera.lookAt(centre);
    renderer.render(scene, camera);
    out.set(id, renderer.domElement.toDataURL('image/png'));
    scene.remove(item);
  }

  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
