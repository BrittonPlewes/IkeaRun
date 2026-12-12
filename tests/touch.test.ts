import { describe, expect, it } from 'vitest';
import { TOUCH_TUNING, isTap, stickToMove } from '../src/input/touch';
import { CAMERA_TUNING, fovFor } from '../src/render/camera';

describe('tapping the joystick', () => {
  it('a short still touch is a tap; holding or dragging is steering', () => {
    expect(isTap(120, 4)).toBe(true);
    expect(isTap(TOUCH_TUNING.tapTime + 50, 0)).toBe(false);
    expect(isTap(120, TOUCH_TUNING.tapSlop + 5)).toBe(false);
  });
});

describe('touch joystick', () => {
  const R = TOUCH_TUNING.radius;

  it('stands still inside the dead zone', () => {
    expect(stickToMove(R * 0.1, 0)).toEqual({ forward: 0, right: 0 });
  });

  it('drag up is forward, drag right is right, full tilt at the radius and beyond', () => {
    const up = stickToMove(0, -R);
    expect(up.forward).toBeCloseTo(1);
    expect(up.right).toBeCloseTo(0);
    const right = stickToMove(R * 3, 0);
    expect(right.right).toBeCloseTo(1);
  });

  it('is analog: half a drag is a slower walk', () => {
    const half = stickToMove(0, -R * 0.5).forward;
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.6);
  });

  it('never exceeds length 1 on a diagonal', () => {
    const m = stickToMove(R, R);
    expect(Math.hypot(m.forward, m.right)).toBeLessThanOrEqual(1 + 1e-9);
  });
});

describe('portrait camera', () => {
  it('keeps the tuned view on landscape screens', () => {
    expect(fovFor(16 / 9)).toBe(CAMERA_TUNING.fov);
  });

  it('opens up on a tall phone screen so the sides show as much as a square screen', () => {
    const aspect = 390 / 844;
    const fov = fovFor(aspect);
    expect(fov).toBeGreaterThan(CAMERA_TUNING.fov);
    const horizontal = (f: number, a: number) => 2 * Math.atan(Math.tan((f * Math.PI) / 360) * a);
    expect(horizontal(fov, aspect)).toBeCloseTo(horizontal(CAMERA_TUNING.fov, 1));
  });
});
