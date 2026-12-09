const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
/** Every movement key. */
export const MOVE_KEYS = [...FORWARD, ...BACK, ...LEFT, ...RIGHT];
const HANDLED = new Set([...MOVE_KEYS, 'Space']);

/** Movement relative to the camera: forward is "up the screen". Length <= 1. */
export interface LocalMove {
  forward: number;
  right: number;
}

export class Keyboard {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (HANDLED.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.held.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.held.delete(e.code));
    target.addEventListener('blur', () => this.held.clear());
  }

  move(): LocalMove {
    const any = (codes: string[]) => codes.some((c) => this.held.has(c));
    let forward = (any(FORWARD) ? 1 : 0) - (any(BACK) ? 1 : 0);
    let right = (any(RIGHT) ? 1 : 0) - (any(LEFT) ? 1 : 0);
    if (forward !== 0 && right !== 0) {
      forward *= Math.SQRT1_2;
      right *= Math.SQRT1_2;
    }
    return { forward, right };
  }

  /** True once per physical key press (key repeat is ignored). */
  consumePress(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** True if any of these keys was pressed (consumes them all). */
  consumeAny(codes: readonly string[]): boolean {
    let any = false;
    for (const c of codes) any = this.pressed.delete(c) || any;
    return any;
  }

  /** Forget presses nobody asked about yet (e.g. movement presses from the last run). */
  clearPresses(): void {
    this.pressed.clear();
  }
}
