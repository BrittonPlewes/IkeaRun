/** Device-independent input for one sim step. */
export interface InputFrame {
  /** Desired move direction in sim space, length <= 1. +y is south. */
  moveX: number;
  moveY: number;
  /**
   * Raw key axes (-1..1) for driving a cart in cart-space: forward pushes
   * (negative brakes, then reverses), turn swings the heading (+1 = right).
   * Without it, a pushed cart steers toward moveX/moveY instead.
   */
  drive?: { forward: number; turn: number };
  /** Grab or let go of a cart (pressed this step). */
  grab?: boolean;
}

export const NO_INPUT: InputFrame = { moveX: 0, moveY: 0 };
