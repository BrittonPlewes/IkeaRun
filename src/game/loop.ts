export interface LoopCallbacks {
  /** Advance the simulation by exactly one fixed step. */
  step(dt: number): void;
  /** Draw; alpha in [0, 1) is the fraction of a step since the last one. */
  render(alpha: number): void;
}

const MAX_FRAME = 0.25; // seconds; avoids a "spiral of death" after a tab switch

/** Fixed-timestep simulation with interpolated rendering. Returns a stop function. */
export function startLoop(cb: LoopCallbacks, dt: number): () => void {
  let last = performance.now();
  let acc = 0;
  let handle = 0;

  const frame = (now: number) => {
    acc += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    while (acc >= dt) {
      cb.step(dt);
      acc -= dt;
    }
    cb.render(acc / dt);
    handle = requestAnimationFrame(frame);
  };
  handle = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(handle);
}
