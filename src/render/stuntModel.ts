import * as THREE from 'three';
import { AircraftSpec } from '../sim/aircraft';
import { Airframe, HELI, tailRotorBlades } from './helicopterModel';
import { V, loft, mergeByMaterial, outline, panel, rod, roundBox, slab, tube } from './modelKit';

/**
 * Airframe of the BO 105 stunt helicopter: a short, rounded cabin with a tall windscreen, a flat engine deck, a
 * boxy rear with clamshell doors, and a slim boom set high so the doors open beneath it. Display colours of our own:
 * navy and silver with red and yellow flashes. Origin at the reference point under the mast.
 */
export function buildStuntExterior(A: AircraftSpec): Airframe {
  const parts = new THREE.Group();
  const { navy, silver, red, yellow, trimHeavy: dark, glass, metal } = HELI;
  const T = A.tailBoomLength;

  // --- Cabin: blunt nose, upright sides, ending in the sloping clamshell doors under the boom ---
  parts.add(loft(
    [[-2.42, 0.2, -0.5, -0.18], [-2.3, 0.46, -0.66, 0.0], [-1.95, 0.66, -0.78, 0.3], [-1.4, 0.76, -0.84, 0.74], [-0.8, 0.79, -0.86, 0.88], [0.9, 0.79, -0.86, 0.88], [1.5, 0.74, -0.7, 0.88], [2.0, 0.58, -0.2, 0.86], [2.35, 0.32, 0.3, 0.8]],
    0.34, navy, 5, 7,
  ));
  // Silver belly, a hair proud, swept up to the doors.
  parts.add(loft([[-2.2, 0.36, -0.68, -0.42], [-1.4, 0.7, -0.875, -0.42], [0.9, 0.735, -0.895, -0.42], [1.5, 0.66, -0.73, -0.4]], 0.24, silver, 4, 7));

  // --- Glass: the big windscreen with a centre post, chin windows, and the side doors ---
  parts.add(loft([[-2.24, 0.3, -0.12, 0.06], [-1.95, 0.58, -0.1, 0.36], [-1.45, 0.72, -0.08, 0.76], [-1.0, 0.7, 0.05, 0.9]], 0.3, glass, 5, 7));
  parts.add(tube([V(0, 0.05, -2.26), V(0, 0.4, -1.95), V(0, 0.79, -1.45), V(0, 0.92, -1.0)], 0.03, navy, 20, 6));
  for (const sx of [-1, 1]) {
    const chin = panel(0.3, 0.2, 0.08, 0.05, glass);
    chin.position.set(sx * 0.42, -0.36, -2.24);
    chin.rotation.y = sx * 1.0;
    const front = panel(0.72, 0.62, 0.14, 0.05, glass);
    front.position.set(sx * 0.785, 0.32, -0.62);
    const rear = panel(0.92, 0.56, 0.14, 0.05, glass);
    rear.position.set(sx * 0.79, 0.34, 0.42);
    // Flashes along the flank: red over yellow, running back to the doors.
    const flash = outline([[-1.5, -0.2], [1.55, -0.02], [1.75, 0.12], [-1.2, -0.08]], 0.03, red);
    flash.position.x = sx * 0.795;
    const under = outline([[-1.5, -0.3], [1.35, -0.16], [1.5, -0.05], [-1.35, -0.23]], 0.03, yellow);
    under.position.x = sx * 0.795;
    parts.add(chin, front, rear, flash, under);
    // Seam and hinge line of the clamshell doors.
    parts.add(rod(V(sx * 0.77, -0.6, 1.36), V(sx * 0.77, 0.7, 1.36), 0.012, dark, 6));
  }
  parts.add(rod(V(0, -0.62, 1.62), V(0, 0.28, 2.34), 0.014, dark, 6));

  // --- Engine deck: twin intakes ahead, twin exhausts behind, and the mast fairing ---
  parts.add(loft([[-1.0, 0.24, 0.8, 0.94], [-0.55, 0.46, 0.8, 1.16], [0.2, 0.54, 0.8, 1.3], [1.3, 0.5, 0.8, 1.28], [2.1, 0.26, 0.76, 1.0]], 0.2, silver, 5, 7));
  for (const sx of [-1, 1]) {
    const intake = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 18).rotateX(Math.PI / 2), dark);
    intake.position.set(sx * 0.3, 1.02, -0.62);
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.45, 16).rotateX(Math.PI / 2), metal);
    exhaust.position.set(sx * 0.34, 1.12, 1.85);
    exhaust.rotation.y = sx * 0.35;
    parts.add(intake, exhaust);
  }
  const stripe = slab(0.2, 1.9, 0.06, 0.04, red);
  stripe.position.set(0, 1.3, 0.75);
  parts.add(stripe);
  parts.add(rod(V(0, 1.2, 0), V(0, A.hubHeight, 0), 0.1, dark, 14));
  // The rigid rotor's solid hub: a stout block with a short arm to each blade.
  const hub = roundBox(0.42, 0.16, 0.42, 0.06, metal);
  hub.position.y = A.hubHeight;
  parts.add(hub);

  // --- Tail: a slim high boom, the stabiliser with its end plates, and the swept fin ---
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.27, T - 1.8, 18).rotateX(Math.PI / 2), navy);
  boom.position.set(0, 0.66, 1.9 + (T - 1.8) / 2);
  parts.add(boom);
  for (const [z, material] of [[3.0, yellow], [3.2, red]] as const) {
    const r = 0.27 - (0.14 * (z - 1.9)) / (T - 1.8) + 0.006;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.14, 18, 1, true).rotateX(Math.PI / 2), material);
    band.position.set(0, 0.66, z);
    parts.add(band);
  }
  const stab = slab(2.5, 0.42, 0.08, 0.06, silver);
  stab.position.set(0, 0.62, 4.8);
  parts.add(stab);
  for (const sx of [-1, 1]) {
    const plate = outline([[4.5, 0.3], [5.1, 0.3], [5.2, 1.05], [4.8, 1.05]], 0.05, red);
    plate.position.x = sx * 1.27;
    parts.add(plate);
  }
  parts.add(outline([[T - 0.62, 0.55], [T - 0.02, 0.5], [T + 0.55, 1.72], [T + 0.16, 1.72]], 0.13, navy));
  parts.add(outline([[T + 0.02, 1.45], [T + 0.424, 1.45], [T + 0.55, 1.73], [T + 0.16, 1.73]], 0.14, yellow));
  // Tail guard under the end of the boom.
  parts.add(tube([V(0, 0.58, T - 0.35), V(0, 0.1, T - 0.05), V(0, -0.02, T + 0.2)], 0.025, dark, 12, 6));

  // --- Skids ---
  const r = 0.05, y = -A.skidHeight + r;
  for (const sx of [-1, 1]) {
    const x = sx * A.gearHalfTrack;
    parts.add(tube([V(x, y, A.gearRear + 0.1), V(x, y, 0), V(x, y, -A.gearFront), V(x, y + 0.08, -A.gearFront - 0.28), V(x, y + 0.26, -A.gearFront - 0.46)], r, dark, 24));
  }
  for (const z of [-1.05, 0.85]) {
    parts.add(tube([V(-A.gearHalfTrack, y, z), V(-1.02, -0.98, z), V(-0.62, -0.84, z), V(0, -0.84, z), V(0.62, -0.84, z), V(1.02, -0.98, z), V(A.gearHalfTrack, y, z)], 0.042, dark, 20));
  }

  const exterior = mergeByMaterial(parts, { occlusion: { low: -1.2, high: 0.9, dark: 0.64 } });
  const tailRotor = new THREE.Group();
  tailRotor.position.set(-0.2, 1.52, T + 0.3);
  tailRotor.add(tailRotorBlades(1.9, 0.18, 0.035, HELI.bladeTip, false));
  exterior.add(tailRotor);
  return { exterior, tailRotor };
}
