import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../world/rng';

/** What stands in the hangar's last place until the UFO is won: a sealed crate, dark inside or with something glowing. */
export type Secret = 'shut' | 'glowing';

/** Width and height, m. Nothing about it may hint at what there is to win. */
export const CRATE = { width: 3.2, height: 2.9 } as const;
const BOARDS = 5, GAP = 0.09, THICK = 0.1;
const INSIDE = new THREE.Color(0x070504), LAMP = new THREE.Color(0xffc861);

const tinted = (g: THREE.BufferGeometry, hex: number, shade: number) => {
  const c = new THREE.Color(hex).multiplyScalar(shade), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(col, 3));
};

/** A painted question mark, about 1.5 m tall, facing +Z. */
function questionMark(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.RingGeometry(0.25, 0.45, 28, 1, -Math.PI / 2, Math.PI * 1.5).translate(0, 0.35, 0),
    new THREE.PlaneGeometry(0.2, 0.42).translate(0, -0.2, 0),
    new THREE.CircleGeometry(0.14, 20).translate(0, -0.66, 0),
  ])!;
}

/** The crate, standing on its origin. */
export class SecretCrate {
  readonly group = new THREE.Group();
  private inside = new THREE.MeshBasicMaterial();

  constructor() {
    const { width: w, height: h } = CRATE, random = mulberry32(5), wood: THREE.BufferGeometry[] = [];
    const plank = (x: number, y: number, z: number) => tinted(new THREE.BoxGeometry(x, y, z), 0xa9794a, 0.82 + random() * 0.3);
    const beam = (x: number, y: number, z: number) => tinted(new THREE.BoxGeometry(x, y, z), 0x7c5530, 0.95 + random() * 0.1);
    const side = h / BOARDS, top = w / BOARDS;
    for (let k = 0; k < 4; k++) {
      const turn = (k * Math.PI) / 2;
      for (let i = 0; i < BOARDS; i++) wood.push(plank(w - 0.1, side - GAP, THICK).translate(0, side * (i + 0.5), w / 2).rotateY(turn));
      for (const x of [-1, 1]) wood.push(beam(0.28, h, 0.1).translate(x * (w / 2 - 0.1), h / 2, w / 2 + 0.08).rotateY(turn));
      for (const y of [0.14, h - 0.14]) wood.push(beam(w - 0.45, 0.28, 0.08).translate(0, y, w / 2 + 0.08).rotateY(turn));
    }
    for (let i = 0; i < BOARDS; i++) wood.push(plank(top - GAP, THICK, w + 0.1).translate(top * (i + 0.5) - w / 2, h, 0));
    const marks = [0, 1, 2, 3].map((k) => questionMark().translate(0, h / 2, w / 2 + THICK / 2 + 0.012).rotateY((k * Math.PI) / 2));
    this.group.add(
      new THREE.Mesh(mergeGeometries(wood)!, new THREE.MeshLambertMaterial({ vertexColors: true })),
      new THREE.Mesh(mergeGeometries(marks)!, new THREE.MeshLambertMaterial({ color: 0xf1e6cf })),
      new THREE.Mesh(new THREE.BoxGeometry(w - 0.16, h - 0.1, w - 0.16).translate(0, h / 2, 0), this.inside),
    );
    this.group.traverse((o) => (o.castShadow = true));
    this.update('shut', 0, true);
  }

  /** `t` in seconds: what is inside breathes slowly, or glows steadily for players who want less motion. */
  update(secret: Secret, t: number, calm: boolean) {
    this.inside.color.copy(INSIDE);
    if (secret === 'glowing') this.inside.color.lerp(LAMP, calm ? 0.8 : 0.55 + 0.45 * Math.sin(t * 2));
  }
}
