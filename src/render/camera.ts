import * as THREE from 'three';

export const CAMERA_TUNING = {
  fov: 32,
  height: 12,
  /** Distance behind the focus point, along the aisle direction. */
  back: 10,
  /** Look this many tiles ahead of the player so more of the aisle is visible. */
  lookAhead: 2.5,
  /** How fast the camera follows the player's position (1/s). */
  followRate: 6,
  /** Roughly how long a swivel takes to settle (s). Eases in and out. */
  swivelTime: 0.7,
} as const;

/**
 * Chase camera aligned to the current aisle. It sits behind and above the
 * player and swivels with a critically damped spring, so turns ease in and
 * out instead of starting at full speed.
 */
export class AisleCamera {
  readonly camera: THREE.PerspectiveCamera;
  private readonly focusPos = new THREE.Vector3();
  /** Current yaw in the sim plane: atan2(dy, dx). */
  private yawNow = 0;
  private yawGoal = 0;
  private yawVel = 0;
  private initialized = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA_TUNING.fov, aspect, 0.5, 200);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Yaw the player sees right now, for camera-relative controls. */
  get yaw(): number {
    return this.yawNow;
  }

  get focus(): THREE.Vector3 {
    return this.focusPos;
  }

  /**
   * x/z: player position on the ground. aisleYaw: desired direction, or null
   * to keep the current one. dt: real frame time in seconds.
   */
  update(x: number, z: number, aisleYaw: number | null, dt: number): void {
    const t = CAMERA_TUNING;
    if (!this.initialized) {
      this.initialized = true;
      this.focusPos.set(x, 0, z);
      if (aisleYaw !== null) this.yawNow = this.yawGoal = aisleYaw;
    }
    if (aisleYaw !== null) this.yawGoal = aisleYaw;

    const next = smoothDampAngle(this.yawNow, this.yawGoal, this.yawVel, t.swivelTime, dt);
    this.yawNow = next.value;
    this.yawVel = next.velocity;

    const k = 1 - Math.exp(-dt * t.followRate);
    this.focusPos.x += (x - this.focusPos.x) * k;
    this.focusPos.z += (z - this.focusPos.z) * k;

    const fx = Math.cos(this.yawNow);
    const fz = Math.sin(this.yawNow);
    this.camera.position.set(this.focusPos.x - fx * t.back, t.height, this.focusPos.z - fz * t.back);
    this.camera.lookAt(this.focusPos.x + fx * t.lookAhead, 0, this.focusPos.z + fz * t.lookAhead);
  }
}

/** Critically damped spring toward `target` along the shortest arc. */
export function smoothDampAngle(current: number, target: number, velocity: number, smoothTime: number, dt: number) {
  const omega = 2 / Math.max(smoothTime, 1e-4);
  const x = omega * dt;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = -shortestAngle(current, target); // current - target, wrapped
  const temp = (velocity + omega * change) * dt;
  return {
    value: current - change + (change + temp) * decay,
    velocity: (velocity - omega * temp) * decay,
  };
}

export function shortestAngle(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
