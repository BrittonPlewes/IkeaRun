export interface Vec2 {
  x: number;
  y: number;
}

export const vec = (x = 0, y = 0): Vec2 => ({ x, y });
export const copyVec = (v: Vec2): Vec2 => ({ x: v.x, y: v.y });
export const lengthOf = (v: Vec2): number => Math.hypot(v.x, v.y);
