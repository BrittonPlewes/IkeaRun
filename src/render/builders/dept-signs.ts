import * as THREE from 'three';
import type { ParsedLevel } from '../../level/loader';
import { DIR_VECTORS, Dir, Tile, flowAt, isSolid, tileAt, zoneAt, type DirKind } from '../../sim/grid';
import type { DeptIcon } from '../../level/schema';
import { drawDeptIcon } from '../dept-icons';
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
    const sign = makeSign(def.name, `#${colors.shelf.toString(16).padStart(6, '0')}`, def.icon);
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

/**
 * Over the exit: where it leads ("Exit to Store 2 / The Showroom"), facing shoppers
 * as they walk up to it. One per run of exit tiles.
 */
export function buildExitSigns(level: ParsedLevel, nextStore: string): THREE.Group {
  const { grid } = level;
  const group = new THREE.Group();
  const [first, rest] = nextStore.includes(':') ? nextStore.split(/:\s*/, 2) : ['', nextStore];
  const placed: { col: number; row: number }[] = [];
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      if (tileAt(grid, c, r) !== Tile.Exit || placed.some((p) => Math.abs(p.col - c) + Math.abs(p.row - r) < 3)) continue;
      // The way in: the open neighbour that isn't another exit tile.
      const inward = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).find(
        ([dx, dy]) => !isSolid(grid, c + dx, r + dy) && tileAt(grid, c + dx, r + dy) !== Tile.Exit,
      );
      if (!inward) continue;
      placed.push({ col: c, row: r });
      const sign = makeExitSign(first ? `Exit to ${first}` : 'Exit to', rest);
      // Hang just inside the doorway, facing back toward the shopper walking up to it.
      sign.position.set(c + 0.5 + inward[0] * 0.6, HANG + 0.1, r + 0.5 + inward[1] * 0.6);
      sign.rotation.order = 'YXZ';
      sign.rotation.y = Math.atan2(inward[0], inward[1]);
      sign.rotation.x = -0.55;
      group.add(sign);
    }
  }
  return group;
}

function makeExitSign(top: string, name: string): THREE.Group {
  const W = 512;
  const H = 176;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#078a68';
  ctx.beginPath();
  ctx.roundRect(4, 4, W - 8, H - 8, 28);
  ctx.fill();
  ctx.fillStyle = '#fffaf2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 38px ${FONT}`;
  ctx.fillText(`→ ${top.toUpperCase()}`, W / 2, 46, W - 50);
  ctx.font = `900 64px ${FONT}`;
  ctx.fillText(name, W / 2, 116, W - 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.825), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })));
  const wireMat = new THREE.MeshBasicMaterial({ color: COLORS.curtainRod });
  for (const x of [-0.9, 0.9]) {
    const wire = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.2, 0.02), wireMat);
    wire.position.set(x, 1.0, 0);
    g.add(wire);
  }
  return g;
}

function makeSign(text: string, bg: string, icon?: DeptIcon): THREE.Group {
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
  if (icon) {
    // Pictogram in a cream badge on the left, the name centred in what's left.
    ctx.beginPath();
    ctx.arc(70, H / 2, 46, 0, Math.PI * 2);
    ctx.fill();
    drawDeptIcon(ctx, icon, 70, H / 2, 62, bg, '#fffaf2');
    ctx.fillStyle = '#fffaf2';
    ctx.fillText(text, (130 + W - 24) / 2, H / 2 + 4, W - 170);
  } else {
    ctx.fillText(text, W / 2, H / 2 + 4, W - 60);
  }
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
