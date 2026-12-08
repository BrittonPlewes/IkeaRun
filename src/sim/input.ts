/** Device-independent input for one sim step. */
export interface InputFrame {
  /** Desired move direction in sim space, length <= 1. +y is south. */
  moveX: number;
  moveY: number;
}

export const NO_INPUT: InputFrame = { moveX: 0, moveY: 0 };
