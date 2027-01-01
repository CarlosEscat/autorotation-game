import * as THREE from 'three';

/** Nothing to see but the outline; or that outline with its lamps glowing. */
export type Shape = 'dark' | 'lit';

const DARK = new THREE.MeshBasicMaterial({ color: 0x020305 });
const LAMP = new THREE.Color(0x6ff5d2);
const lamps = new THREE.MeshBasicMaterial();

/** Hides what a model is: every part turns black, and lamps (the parts that light themselves) may glow. Null undoes it. */
export function silhouette(model: THREE.Object3D, shape: Shape | null): void {
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const own = (o.userData.own ??= o.material) as THREE.Material;
    o.material = !shape ? own : shape === 'lit' && own instanceof THREE.MeshBasicMaterial ? lamps : DARK;
  });
}

/** A slow breath of the lamps, `t` in seconds; steady for players who want less motion. */
export function pulse(t: number, calm: boolean): void {
  lamps.color.copy(LAMP).multiplyScalar(calm ? 0.7 : 0.55 + 0.45 * Math.sin(t * 2));
}
