import * as THREE from 'three';
import type { ParsedLevel } from '../../level/loader';
import { Tile, isSolid, tileAt } from '../../sim/grid';
import { COLORS } from '../palette';

/**
 * Double glass doors: open ones across each exit (green frame, leaves swung out),
 * and closed ones on the inside face of the entrance ("N" tiles) by the spawn.
 */

export const DOOR_STYLE = {
  /** The exit frame stands proud of the walls so it reads from across the store. */
  exitHeight: 1.75,
  entranceHeight: 1.75,
  post: 0.14,
  /** How far the exit leaves swing out (radians). */
  exitSwing: 1.25,
  glass: 0xbfe6f0,
  entranceFrame: 0x5c5470,
  /** Bright "daylight" floor just outside an exit, so the opening and its doors read from afar. */
  daylight: 0xfff3c4,
  daylightDepth: 2.2,
  doormat: 0x3d5a80,
} as const;

type Run = { cx: number; cz: number; len: number; inward: readonly [number, number] };

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Runs of adjacent tiles matching `is`, with the open side they face. */
function runsOf(level: ParsedLevel, is: (c: number, r: number) => boolean): Run[] {
  const { grid } = level;
  const seen = new Set<number>();
  const out: Run[] = [];
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      if (!is(c, r) || seen.has(r * grid.width + c)) continue;
      // Facing: a walkable neighbour that isn't part of the doorway.
      const inward = SIDES.find(([dx, dy]) => !is(c + dx, r + dy) && !isSolid(grid, c + dx, r + dy) && tileAt(grid, c + dx, r + dy) !== undefined);
      if (!inward) continue;
      // Extend along the wall (perpendicular to inward).
      const [ax, ay] = [inward[1] !== 0 ? 1 : 0, inward[0] !== 0 ? 1 : 0];
      let len = 0;
      while (is(c + ax * len, r + ay * len)) {
        seen.add((r + ay * len) * grid.width + c + ax * len);
        len++;
      }
      out.push({ cx: c + (ax * len) / 2 + (ay ? 0.5 : 0), cz: r + (ay * len) / 2 + (ax ? 0.5 : 0), len, inward });
    }
  }
  return out;
}

export function buildDoors(level: ParsedLevel): THREE.Group {
  const { grid } = level;
  const group = new THREE.Group();
  const entrances = new Set(level.entrances.map((e) => e.row * grid.width + e.col));
  for (const run of runsOf(level, (c, r) => tileAt(grid, c, r) === Tile.Exit)) group.add(doorway(run, true));
  for (const run of runsOf(level, (c, r) => entrances.has(r * grid.width + c))) group.add(doorway(run, false));
  return group;
}

function doorway(run: Run, open: boolean): THREE.Group {
  const S = DOOR_STYLE;
  const W = run.len;
  const H = open ? S.exitHeight : S.entranceHeight;
  const frameMat = new THREE.MeshLambertMaterial({ color: open ? COLORS.exit : S.entranceFrame });
  const glassMat = new THREE.MeshLambertMaterial({ color: S.glass, transparent: true, opacity: 0.55, depthWrite: false });

  // Local frame: x along the wall, +z into the store.
  const g = new THREE.Group();
  const shadow = (m: THREE.Mesh) => ((m.castShadow = true), m);
  const depth = 0.3;
  for (const s of [-1, 1]) {
    const post = shadow(new THREE.Mesh(new THREE.BoxGeometry(S.post, H, depth), frameMat));
    post.position.set(s * (W / 2 - S.post / 2), H / 2, 0);
    g.add(post);
  }
  const lintel = shadow(new THREE.Mesh(new THREE.BoxGeometry(W, S.post * 1.4, depth), frameMat));
  lintel.position.set(0, H - S.post * 0.7, 0);
  g.add(lintel);

  // Two leaves, hinged at the posts.
  const leafW = W / 2 - S.post;
  const leafH = H - S.post * 1.6;
  for (const s of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(s * (W / 2 - S.post), 0, 0);
    // Open: swung out of the store (−z). Closed: flat across the doorway.
    if (open) hinge.rotation.y = -s * S.exitSwing;
    const leaf = new THREE.Group();
    leaf.position.x = -s * (leafW / 2);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH - 0.12, 0.03), glassMat);
    glass.position.y = leafH / 2 + 0.04;
    const rail = (y: number, h: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.06), frameMat);
      m.position.y = y;
      return m;
    };
    // Kick plate at the bottom, a rail at the top, stiles up both sides, and a push bar.
    leaf.add(glass, rail(0.06, 0.12), rail(leafH, 0.06), rail(leafH * 0.48, 0.05));
    for (const e of [-1, 1]) {
      const stile = new THREE.Mesh(new THREE.BoxGeometry(0.05, leafH, 0.06), frameMat);
      stile.position.set(e * (leafW / 2 - 0.025), leafH / 2, 0);
      leaf.add(stile);
    }
    hinge.add(leaf);
    g.add(hinge);
  }

  // Daylight outside (under the swung-open leaves, or seen through the closed glass).
  const out = new THREE.Mesh(new THREE.PlaneGeometry(W + 1.2, S.daylightDepth), new THREE.MeshBasicMaterial({ color: S.daylight }));
  out.rotation.x = -Math.PI / 2;
  out.position.set(0, -0.02, -0.5 - S.daylightDepth / 2);
  g.add(out);
  if (!open) {
    // A doormat just inside the way you came in.
    const mat = new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.02, 0.7), new THREE.MeshLambertMaterial({ color: S.doormat }));
    mat.position.set(0, 0.012, 0.55);
    mat.receiveShadow = true;
    g.add(mat);
  }

  const [ix, iz] = run.inward;
  g.rotation.y = Math.atan2(ix, iz);
  // Both sit in their gap in the wall.
  g.position.set(run.cx, 0, run.cz);
  return g;
}
