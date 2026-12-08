import type { InputFrame } from '../sim/input';
import type { LocalMove } from './keyboard';

/**
 * Convert camera-relative movement into a sim-space InputFrame.
 * cameraYaw is the sim-plane angle the camera looks along: atan2(dy, dx), +y south.
 * The sim only ever sees world-space input, so it stays camera-agnostic.
 */
export function toWorldInput(move: LocalMove, cameraYaw: number): InputFrame {
  const fx = Math.cos(cameraYaw);
  const fy = Math.sin(cameraYaw);
  // Screen-right is forward rotated 90° clockwise on the map (+y is south).
  const rx = -fy;
  const ry = fx;
  return {
    moveX: fx * move.forward + rx * move.right,
    moveY: fy * move.forward + ry * move.right,
  };
}
