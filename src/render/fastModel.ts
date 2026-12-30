import * as THREE from 'three';
import { AircraftSpec } from '../sim/aircraft';
import { wheel } from './heavyModel';
import { Airframe, HELI, tailRotorBlades } from './helicopterModel';
import { V, loft, mergeByMaterial, outline, panel, rod, slab, withWhite } from './modelKit';

/**
 * Airframe of the high-speed compound helicopter: a slim body with two seats in line under one long canopy, a tall
 * fairing round the mast of the two stacked rotors, a tailplane with a fin at each end, and a pusher propeller
 * where others have a tail rotor. Origin at the reference point under the mast.
 */
export function buildFastExterior(A: AircraftSpec): Airframe {
  const parts = new THREE.Group();
  const { blue, white, yellow, trimHeavy: dark, glass, metal } = HELI;
  const T = A.tailBoomLength;

  // --- Fuselage: a pointed nose flowing into a slim body that tapers to the propeller ---
  parts.add(loft(
    [[-3.75, 0.06, -0.36, -0.24], [-3.4, 0.26, -0.52, -0.06], [-2.6, 0.5, -0.68, 0.2], [-1.4, 0.64, -0.76, 0.42], [0.6, 0.66, -0.74, 0.62], [2.0, 0.5, -0.5, 0.66], [3.4, 0.3, -0.08, 0.62], [T - 0.2, 0.16, 0.18, 0.52]],
    0.34, blue, 5, 7,
  ));
  // White belly, a hair proud of the body.
  parts.add(loft([[-3.0, 0.2, -0.64, -0.42], [-1.4, 0.5, -0.79, -0.5], [0.6, 0.52, -0.77, -0.5], [2.0, 0.3, -0.53, -0.36]], 0.14, white, 4));

  // --- One long canopy over both seats, with a frame between them ---
  parts.add(loft([[-2.75, 0.14, 0.02, 0.2], [-2.2, 0.38, 0.1, 0.62], [-1.5, 0.47, 0.15, 0.92], [-0.7, 0.47, 0.2, 0.98], [0.0, 0.34, 0.3, 0.86]], 0.32, glass, 5, 7));
  parts.add(loft([[-1.22, 0.485, 0.15, 0.965], [-1.13, 0.485, 0.15, 0.972]], 0.33, dark, 1, 7));

  // --- Engine cowling and the tall, narrow fairing round the mast ---
  parts.add(loft([[-0.55, 0.2, 0.5, 0.94], [0.1, 0.42, 0.45, 1.1], [1.3, 0.42, 0.45, 1.08], [2.7, 0.18, 0.4, 0.74]], 0.24, blue, 5, 7));
  const low = A.hubHeight - A.coaxialGap;
  parts.add(loft([[-0.42, 0.06, 0.9, low - 0.12], [-0.1, 0.17, 0.9, low - 0.08], [0.35, 0.15, 0.9, low - 0.1], [0.75, 0.04, 0.9, low - 0.22]], 0.12, white, 4));
  // A streamlined sail between the rotors, and a rounded fairing on each hub.
  parts.add(loft([[-0.3, 0.05, low, A.hubHeight], [-0.05, 0.13, low, A.hubHeight], [0.38, 0.04, low, A.hubHeight]], 0.05, dark, 4));
  for (const y of [low, A.hubHeight]) {
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 12), dark);
    hub.scale.y = 0.36;
    hub.position.set(0, y, 0);
    parts.add(hub);
  }

  for (const sx of [-1, 1]) {
    // Air intake and exhaust on each side, and a yellow flash along the flank.
    const intake = panel(0.5, 0.22, 0.1, 0.06, dark);
    intake.position.set(sx * 0.41, 0.8, 0.25);
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.5, 16, 1, true).rotateX(Math.PI / 2), dark);
    exhaust.position.set(sx * 0.3, 0.76, 2.1);
    exhaust.rotation.y = sx * 0.25;
    const flash = panel(2.3, 0.09, 0.04, 0.04, yellow);
    flash.position.set(sx * 0.65, -0.12, -0.3);
    parts.add(intake, exhaust, flash);
    // Swept fin at each end of the tailplane.
    const fin = outline([[T - 1.25, 0.42], [T - 1.1, -0.35], [T - 0.72, -0.35], [T - 0.55, 0.42], [T - 0.3, 1.2], [T - 0.72, 1.2]], 0.07, blue);
    fin.position.x = sx * 1.4;
    const tip = outline([[T - 0.745, 1.06], [T - 0.345, 1.06], [T - 0.3, 1.22], [T - 0.72, 1.22]], 0.08, yellow);
    tip.position.x = sx * 1.4;
    parts.add(fin, tip);
    // Main wheels on short struts under the body.
    const x = sx * A.gearHalfTrack, gy = -A.skidHeight;
    parts.add(...wheel(x, gy + 0.24, -A.gearFront, 0.24, 0.17));
    parts.add(rod(V(x - sx * 0.12, gy + 0.26, -A.gearFront), V(sx * 0.45, -0.55, -A.gearFront + 0.15), 0.045, metal));
  }
  const tailplane = slab(2.8, 0.62, 0.12, 0.07, white);
  tailplane.position.set(0, 0.42, T - 0.85);
  parts.add(tailplane);
  parts.add(...wheel(0, -A.skidHeight + 0.15, A.gearRear, 0.15, 0.11));
  parts.add(rod(V(0, -A.skidHeight + 0.17, A.gearRear), V(0, 0, A.gearRear - 0.35), 0.04, metal));

  const exterior = mergeByMaterial(parts, { occlusion: { low: -1.1, high: 0.9, dark: 0.62 } });

  // --- Pusher propeller: six blades. Its mount is turned so the propeller's own X axis points along the body. ---
  const PROP_RADIUS = 1;
  const prop = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const pair = tailRotorBlades(PROP_RADIUS * 2, 0.2, 0.05, HELI.blade, false);
    pair.rotation.x = (i * Math.PI) / 3;
    prop.add(pair);
  }
  const spinner = new THREE.Mesh(withWhite(new THREE.SphereGeometry(0.17, 18, 12)), HELI.bladeTip);
  spinner.scale.x = 2;
  const blades = mergeByMaterial(prop);
  const tailRotor = new THREE.Group();
  tailRotor.add(blades, spinner);
  const mount = new THREE.Group();
  mount.position.set(0, 0.35, T);
  mount.rotation.y = Math.PI / 2;
  mount.add(tailRotor);
  exterior.add(mount);
  return { exterior, tailRotor, propeller: { blades, at: mount.position, radius: PROP_RADIUS } };
}
