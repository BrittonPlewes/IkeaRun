import * as THREE from 'three';

interface Box {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: number;
  rotY: number;
}

/**
 * Collects lots of static coloured boxes (shelf posts, bins, filler stock)
 * and turns them into a single instanced mesh: one draw call for the lot.
 */
export class BoxBatch {
  private readonly boxes: Box[] = [];

  /** (x, y, z) is the box's centre. */
  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number, rotY = 0): void {
    this.boxes.push({ x, y, z, w, h, d, color, rotY });
  }

  /** Box resting on y = bottom. */
  addOnFloor(x: number, bottom: number, z: number, w: number, h: number, d: number, color: number, rotY = 0): void {
    this.add(x, bottom + h / 2, z, w, h, d, color, rotY);
  }

  build(): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, this.boxes.length));
    mesh.count = this.boxes.length;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    this.boxes.forEach((b, i) => {
      m.compose(p.set(b.x, b.y, b.z), q.setFromAxisAngle(up, b.rotY), s.set(b.w, b.h, b.d));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setHex(b.color));
    });
    return mesh;
  }
}
