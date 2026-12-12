import type { LocalMove } from './keyboard';

/**
 * Phone controls: a floating joystick (put a thumb down anywhere and drag)
 * plus on-screen buttons for what the keys do. Produces the same
 * camera-relative LocalMove as the keyboard, but analog.
 */

export const TOUCH_TUNING = {
  /** Drag distance (CSS px) for full speed. */
  radius: 60,
  /** Fraction of `radius` that counts as standing still. */
  deadzone: 0.15,
  /** A touch this short (ms) that moves no further than this (px) is a tap, not steering. */
  tapTime: 300,
  tapSlop: 16,
} as const;

export type TouchAction = 'start' | 'grab' | 'restart' | 'sound';
export type CartButton = 'hidden' | 'grab' | 'release';

/** A phone or tablet: the main pointer is a finger. `?touch=1` / `?touch=0` in the URL forces it either way. */
export function isTouchDevice(): boolean {
  const force = new URLSearchParams(location.search).get('touch');
  if (force === '1' || force === '0') return force === '1';
  return window.matchMedia('(pointer: coarse)').matches;
}

/** Joystick drag (dx, dy in px, +y down the screen) to camera-relative movement, length <= 1. */
export function stickToMove(dx: number, dy: number, radius: number = TOUCH_TUNING.radius, deadzone: number = TOUCH_TUNING.deadzone): LocalMove {
  const len = Math.hypot(dx, dy);
  const mag = Math.min(1, len / radius);
  if (mag <= deadzone || len === 0) return { forward: 0, right: 0 };
  const k = (mag - deadzone) / (1 - deadzone) / len;
  return { forward: -dy * k, right: dx * k };
}

/** Was a touch that lasted `ms` and strayed at most `travel` px a tap? */
export const isTap = (ms: number, travel: number): boolean => ms <= TOUCH_TUNING.tapTime && travel <= TOUCH_TUNING.tapSlop;

export class TouchControls {
  private readonly pad: HTMLDivElement;
  private readonly ui: HTMLDivElement;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  /** "Tap to grab", mid-screen where no thumb covers it. */
  private readonly tapLabel: HTMLDivElement;
  private readonly cart: HTMLButtonElement;
  /** The car key, over the stick. */
  private readonly fob: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;
  private readonly pressed = new Set<TouchAction>();
  private stick: { id: number; ox: number; oy: number; x: number; y: number; since: number; travel: number } | null = null;
  /** A tap (rather than a drag) means grab. */
  private tappable = false;
  private glowing = false;
  private cartState: CartButton = 'hidden';

  /** onStore: a store button was tapped (its level id). */
  constructor(levels: readonly { id: string; label: string }[], current: string, onStore: (id: string) => void) {
    document.body.classList.add('is-touch');

    // Full-screen pad under the HUD: any touch that isn't on a button steers.
    this.pad = div('touch-pad');
    // Between touches the stick rests in the bottom-right corner, so thumbs know where to go
    // (and stay off the player and the list). A touch anywhere else still works: it floats there.
    this.base = div('touch-stick home');
    this.knob = div('touch-knob');
    this.base.append(this.knob);
    this.pad.append(this.base);
    this.pad.addEventListener('pointerdown', (e) => this.down(e));
    this.pad.addEventListener('pointermove', (e) => this.moveTo(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.pad.addEventListener(type, (e) => this.up(e));

    // Buttons above the HUD.
    this.ui = div('touch-ui');
    const row = div('touch-row');
    row.append(this.button('↻', 'Restart', () => this.pressed.add('restart')));
    this.soundBtn = this.button('♪', 'Sound on/off', () => this.pressed.add('sound'));
    row.append(this.soundBtn);
    for (const l of levels) {
      const b = this.button(l.label, `Store ${l.label}`, () => l.id !== current && onStore(l.id));
      if (l.id === current) b.classList.add('current');
      row.append(b);
    }
    this.cart = this.button('', 'Cart', () => this.pressed.add('grab'));
    this.cart.className = 'touch-cart';
    this.setCart('hidden');
    this.tapLabel = div('touch-tap');
    this.tapLabel.textContent = 'Tap to grab';
    this.fob = this.button('Find car', 'Find my car', () => this.pressed.add('grab'));
    this.fob.className = 'touch-fob';
    this.ui.append(row, this.cart, this.fob, this.tapLabel);

    // After the HUD in the page, so the buttons sit on top; the pad sits under the HUD (which ignores touches).
    const hud = document.getElementById('hud');
    hud?.before(this.pad);
    document.body.append(this.ui);
  }

  /** Current joystick movement (camera-relative, analog). */
  move(): LocalMove {
    if (!this.stick) return { forward: 0, right: 0 };
    return stickToMove(this.stick.x - this.stick.ox, this.stick.y - this.stick.oy);
  }

  /** True once per tap of that button (or, for 'start', any touch). */
  consume(action: TouchAction): boolean {
    return this.pressed.delete(action);
  }

  clearPresses(): void {
    this.pressed.clear();
  }

  /** Show the cart button only when there's something to do with it. */
  setCart(state: CartButton): void {
    if (state === this.cartState) return;
    this.cartState = state;
    this.cart.classList.toggle('show', state !== 'hidden');
    if (state !== 'hidden') this.cart.textContent = state === 'grab' ? 'Grab cart' : 'Let go';
  }

  /** tappable: a tap makes a grab, hit or miss. glow: light the stick red, there's something to grab. */
  setTapToGrab(tappable: boolean, glow: boolean): void {
    this.tappable = tappable;
    if (glow === this.glowing) return;
    this.glowing = glow;
    this.base.classList.toggle('armed', glow);
    this.tapLabel.classList.toggle('show', glow);
  }

  /** In the parking lot: the key fob's button. lit: it's blinking the car's lights. */
  setFob(show: boolean, lit: boolean): void {
    this.fob.classList.toggle('show', show);
    this.fob.classList.toggle('lit', lit);
  }

  setMuted(muted: boolean): void {
    this.soundBtn.classList.toggle('off', muted);
  }

  private down(e: PointerEvent): void {
    e.preventDefault();
    this.pressed.add('start');
    if (this.stick) return;
    try {
      this.pad.setPointerCapture(e.pointerId);
    } catch {
      // Some browsers refuse capture for synthetic or already-ended pointers; moves still arrive on the pad.
    }
    this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, since: performance.now(), travel: 0 };
    this.base.classList.remove('home');
    this.base.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    this.knob.style.transform = '';
  }

  private moveTo(e: PointerEvent): void {
    const s = this.stick;
    if (!s || e.pointerId !== s.id) return;
    s.x = e.clientX;
    s.y = e.clientY;
    // Keep the knob inside the ring.
    const dx = s.x - s.ox;
    const dy = s.y - s.oy;
    const len = Math.hypot(dx, dy);
    s.travel = Math.max(s.travel, len);
    const k = len > TOUCH_TUNING.radius ? TOUCH_TUNING.radius / len : 1;
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  }

  private up(e: PointerEvent): void {
    const s = this.stick;
    if (!s || e.pointerId !== s.id) return;
    if (e.type === 'pointerup' && this.tappable && isTap(performance.now() - s.since, s.travel)) this.pressed.add('grab');
    this.stick = null;
    this.base.style.transform = '';
    this.knob.style.transform = '';
    this.base.classList.add('home');
  }

  private button(text: string, label: string, onTap: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.setAttribute('aria-label', label);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onTap();
    });
    return b;
  }
}

function div(className: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = className;
  return d;
}
