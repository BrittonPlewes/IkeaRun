import * as THREE from 'three';

/**
 * Cut-away for tall things between the camera and the player. Patched store
 * materials skip their pixels inside a cone along the line of sight (from the
 * camera, widening toward the player), with a screen-door dither so the
 * outline of what's cut still reads. Floors and things right beside the
 * player are left alone.
 */
export const OCCLUSION_TUNING = {
  /** Radius of the cut at the player's end of the cone, in tiles. */
  radius: 1.1,
  /** Height on the player that the line of sight aims at. */
  aimHeight: 0.7,
  /** Fraction of the camera→player distance beyond which nothing is cut (so walls next to you stay). */
  maxDepth: 0.93,
} as const;

const uniforms = {
  uOccCam: { value: new THREE.Vector3() },
  uOccTarget: { value: new THREE.Vector3() },
  uOccRadius: { value: OCCLUSION_TUNING.radius },
  uOccMaxDepth: { value: OCCLUSION_TUNING.maxDepth },
};

/** Call once per frame before rendering. */
export function updateOcclusion(camera: THREE.Camera, playerX: number, playerZ: number): void {
  camera.getWorldPosition(uniforms.uOccCam.value);
  uniforms.uOccTarget.value.set(playerX, OCCLUSION_TUNING.aimHeight, playerZ);
}

const patched = new WeakSet<THREE.Material>();

/** Make every mesh material under `root` cut away when it blocks the view of the player. */
export function applyOcclusionCutaway(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) patch(m);
  });
}

function patch(material: THREE.Material): void {
  if (patched.has(material)) return;
  if (!(material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshBasicMaterial)) return;
  patched.add(material);
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOccWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 occWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          occWorld = instanceMatrix * occWorld;
        #endif
        vOccWorld = (modelMatrix * occWorld).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vOccWorld;
        uniform vec3 uOccCam;
        uniform vec3 uOccTarget;
        uniform float uOccRadius;
        uniform float uOccMaxDepth;`,
      )
      .replace(
        'void main() {',
        `void main() {
        {
          vec3 seg = uOccTarget - uOccCam;
          float t = dot(vOccWorld - uOccCam, seg) / dot(seg, seg);
          if (t > 0.0 && t < uOccMaxDepth && vOccWorld.y > 0.03) {
            float r = uOccRadius * t;
            float d = distance(vOccWorld, uOccCam + seg * t);
            float inside = 1.0 - smoothstep(r * 0.55, r, d);
            vec2 px = mod(floor(gl_FragCoord.xy), 2.0);
            // Fully inside: keep 1 pixel in 4. Edge: keep half (checkerboard).
            if (inside > 0.75 && (px.x + px.y) > 0.5) discard;
            if (inside > 0.25 && mod(px.x + px.y, 2.0) > 0.5) discard;
          }
        }`,
      );
  };
  material.customProgramCacheKey = () => `occlusion-cutaway:${material.type}`;
  material.needsUpdate = true;
}
