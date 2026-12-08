import * as THREE from 'three';
import type { ParsedLevel } from '../../level/loader';
import { DIR_VECTORS, Dir, flowAt, isSolid, zoneAt, type DirKind } from '../../sim/grid';
import { COLORS, ZONE_COLORS } from '../palette';

const FONT = "ui-rounded, 'SF Pro Rounded', 'Segoe UI', system-ui, sans-serif";
const HANG = 2.1;

/** Where the arrows cross into a new department. One per crossing. */
export function findDepartmentEntrances(level: ParsedLevel): { col: number; row: number; dir: DirKind; zone: string }[] {
  const { grid } = level;
  const out: { col: number; row: number; dir: DirKind; zone: string }[] = [];
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      const dir = flowAt(grid, c, r);
      if (dir === Dir.None) continue;
      const [dx, dy] = DIR_VECTORS[dir];
      const nc = c + dx;
      const nr = r + dy;
      if (isSolid(grid, nc, nr)) continue;
      const from = zoneAt(grid, c, r);
      const to = zoneAt(grid, nc, nr);
      if (!to || to === from) continue;
      if (out.some((e) => e.zone === to && Math.abs(e.col - nc) + Math.abs(e.row - nr) < 4)) continue;
      out.push({ col: nc, row: nr, dir, zone: to });
    }
  }
  return out;
}

/** Big hanging department signs, facing shoppers as they arrive. */
export function buildDepartmentSigns(level: ParsedLevel): THREE.Group {
  const group = new THREE.Group();
  for (const e of findDepartmentEntrances(level)) {
    const def = level.data.zoneDefs[e.zone];
    if (!def) continue;
    const colors = ZONE_COLORS[def.palette];
    const sign = makeSign(def.name, `#${colors.shelf.toString(16).padStart(6, '0')}`);
    const [dx, dy] = DIR_VECTORS[e.dir];
    sign.position.set(e.col + 0.5, HANG, e.row + 0.5);
    // Face back toward where people come from, tipped up toward the chase cam.
    sign.rotation.order = 'YXZ';
    sign.rotation.y = Math.atan2(-dx, -dy);
    sign.rotation.x = -0.55;
    group.add(sign);
  }
  return group;
}

function makeSign(text: string, bg: string): THREE.Group {
  const W = 512;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(4, 4, W - 8, H - 8, 28);
  ctx.fill();
  ctx.fillStyle = '#fffaf2';
  ctx.font = `900 72px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2 + 4, W - 60);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const g = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
  g.add(panel);
  // Two wires up to the ceiling.
  const wireMat = new THREE.MeshBasicMaterial({ color: COLORS.curtainRod });
  for (const x of [-0.9, 0.9]) {
    const wire = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.2, 0.02), wireMat);
    wire.position.set(x, 0.9, 0);
    g.add(wire);
  }
  return g;
}
