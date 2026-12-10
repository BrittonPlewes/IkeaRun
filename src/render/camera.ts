import * as THREE from 'three';

export const CAMERA_TUNING = {
  fov: 32,
  height: 12,
  /** Distance behind the focus point, along the aisle direction. */
  back: 10,
  /** Look this many tiles ahead of the player so more of the aisle is visible. */
  lookAhead: 2.5,
  /** How fast the camera follows the player's position (1/s). */
  followRate: 4.5,
  /** Roughly how long a swivel takes to settle (s). Eases in and out. */
  swivelTime: 1,
  /**
   * Leading: the view shifts toward where you're heading. Toward the camera
   * (down the screen) there's less to see, so that way it shifts further.
   */
  leadBackBoost: 1.8,
  /** Most the view shifts, in tiles. */
  leadMax: 5,
  /** Roughly how long the lead takes to settle (s). A spring, so bumps and direction changes don't jolt the view. */
  leadTime: 0.9,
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
  private leadX = 0;
  private leadZ = 0;
  private leadVX = 0;
  private leadVZ = 0;
  private initialized = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(fovFor(aspect), aspect, 0.5, 200);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.fov = fovFor(aspect);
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
   * to keep the current one. dt: real frame time in seconds. leadX/leadZ:
   * where the player is heading, as an offset in tiles (the camera shifts that
   * way, more so when it's toward the camera).
   */
  update(x: number, z: number, aisleYaw: number | null, dt: number, leadX = 0, leadZ = 0): void {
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

    const fx = Math.cos(this.yawNow);
    const fz = Math.sin(this.yawNow);
    // Split the lead into along-camera and sideways parts; boost it when it points back at the camera.
    let along = leadX * fx + leadZ * fz;
    const side = -leadX * fz + leadZ * fx;
    if (along < 0) along *= t.leadBackBoost;
    let gx = fx * along - fz * side;
    let gz = fz * along + fx * side;
    const g = Math.hypot(gx, gz);
    if (g > t.leadMax) {
      gx *= t.leadMax / g;
      gz *= t.leadMax / g;
    }
    const lx = smoothDamp(this.leadX, gx, this.leadVX, t.leadTime, dt);
    const lz = smoothDamp(this.leadZ, gz, this.leadVZ, t.leadTime, dt);
    this.leadX = lx.value;
    this.leadVX = lx.velocity;
    this.leadZ = lz.value;
    this.leadVZ = lz.velocity;

    const k = 1 - Math.exp(-dt * t.followRate);
    this.focusPos.x += (x + this.leadX - this.focusPos.x) * k;
    this.focusPos.z += (z + this.leadZ - this.focusPos.z) * k;

    this.camera.position.set(this.focusPos.x - fx * t.back, t.height, this.focusPos.z - fz * t.back);
    this.camera.lookAt(this.focusPos.x + fx * t.lookAhead, 0, this.focusPos.z + fz * t.lookAhead);
  }
}

/** Critically damped spring toward `target`: eases in and out, never overshoots. */
export function smoothDamp(current: number, target: number, velocity: number, smoothTime: number, dt: number) {
  const omega = 2 / Math.max(smoothTime, 1e-4);
  const x = omega * dt;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity + omega * change) * dt;
  return { value: target + (change + temp) * decay, velocity: (velocity - omega * temp) * decay };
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

/**
 * Vertical field of view for a screen shape. Landscape uses the tuned fov;
 * on a tall (portrait) screen it opens up so you still see as much to the
 * sides as a square screen would.
 */
export function fovFor(aspect: number): number {
  const fov = CAMERA_TUNING.fov;
  if (aspect >= 1) return fov;
  const halfTan = Math.tan(THREE.MathUtils.degToRad(fov / 2)) / aspect;
  return THREE.MathUtils.radToDeg(2 * Math.atan(halfTan));
}
