import * as THREE from 'three';
import { Cockpit, mat } from './helicopterModel';
import { V, bothFaces, mergeByMaterial, roundBox, tube } from './modelKit';

const SILL_RADIUS = 0.024;
const DASH_HALF = 0.47;

/** The right half of the canopy sill, from behind the seat to the tip of the nose, relative to the eye. */
const SILL: [x: number, y: number, z: number][] = [[0.62, -0.36, 0.6], [0.64, -0.38, 0], [0.6, -0.45, -0.5], [0.45, -0.56, -0.9], [0.22, -0.64, -1.13]];
const NOSE: [number, number, number] = [0, -0.66, -1.2];

/** The canopy sill as one smooth U round the pilot, right side to left. */
function sillCurve(): THREE.CatmullRomCurve3 {
  const right = SILL.map((p) => V(...p)), left = SILL.map(([x, y, z]) => V(-x, y, z)).reverse();
  return new THREE.CatmullRomCurve3([...right, V(...NOSE), ...left], false, 'centripetal');
}

/** The tub the pilot sits in: walls curving inwards and down from the sill, seen from inside. */
function tub(sill: THREE.CatmullRomCurve3): THREE.BufferGeometry {
  const across = 60, down = 8, pos: number[] = [], idx: number[] = [];
  sill.getSpacedPoints(across).forEach((p) => {
    for (let k = 0; k <= down; k++) {
      const a = (k / down) * (Math.PI / 2), inward = 0.15 + 0.85 * Math.cos(a);
      pos.push(p.x * inward, p.y - 0.6 * Math.sin(a), p.z * (0.35 + 0.65 * Math.cos(a)));
    }
  });
  for (let i = 0; i < across; i++)
    for (let k = 0; k < down; k++) {
      const a = i * (down + 1) + k, b = a + down + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return bothFaces(geo);
}

/** A canopy hoop: a round arch over the pilot, standing on the sill at `x`, `y`, `z` and leaning by `lean` at the top. */
function hoop(x: number, y: number, z: number, top: number, lean: number): THREE.Vector3[] {
  return Array.from({ length: 17 }, (_, i) => {
    const a = (i / 16) * Math.PI, up = Math.sin(a);
    // Fuller than an ellipse near the sill, like a blown canopy.
    return V(x * Math.cos(a) * (1 + 0.1 * up), y + (top - y) * up, z + lean * up);
  });
}

/** Outline of the dashboard: a broad arch, highest in the middle, on a flat base. */
function dashShape(grow: number): THREE.Shape {
  const w = DASH_HALF + grow, s = new THREE.Shape();
  s.moveTo(-w, -0.3);
  s.lineTo(-w, -0.1);
  s.bezierCurveTo(-w, 0.05 + grow, -w * 0.55, 0.1 + grow, 0, 0.1 + grow);
  s.bezierCurveTo(w * 0.55, 0.1 + grow, w, 0.05 + grow, w, -0.1);
  s.lineTo(w, -0.3);
  s.closePath();
  return s;
}

/**
 * Cockpit of the high-speed helicopter: a narrow, round tub on the centre line under a blown canopy, with a curved
 * dashboard and a side-stick. Built round the eye, which sits at the origin of `inside`.
 */
export function buildFastCockpit(): Cockpit {
  const cockpit = new THREE.Group();
  const inside = new THREE.Group();
  inside.position.set(0, 0.58, -0.72);
  cockpit.add(inside);

  const frameMat = mat(0x2b3440), wall = mat(0x6b727b), dashMat = mat(0x33363c), hoodMat = mat(0x202226);
  const dial = mat(0x111316), ring = mat(0xc9cdd2), needleMat = mat(0xf5b63a), gripMat = mat(0x141518);
  const fixed = new THREE.Group();

  // --- Tub, sill and canopy hoops, joined by a spine overhead ---
  const sill = sillCurve();
  fixed.add(new THREE.Mesh(tub(sill), wall), tube(sill.getSpacedPoints(40), SILL_RADIUS, frameMat, 90, 10));
  const front = hoop(0.6, -0.46, -0.52, 0.43, -0.2), rear = hoop(0.63, -0.37, 0.35, 0.44, 0);
  fixed.add(tube(front, 0.012, frameMat, 64, 10), tube(rear, 0.026, frameMat, 64, 10));
  fixed.add(tube([front[8], V(0, 0.48, -0.2), rear[8]], 0.015, frameMat, 24, 8));

  // --- Dashboard: tilted to face the eye, under a curved hood ---
  const dash = new THREE.Group();
  dash.position.set(0, -0.588, -0.81);
  dash.rotation.x = -Math.atan2(0.588, 0.81);
  dash.add(new THREE.Mesh(new THREE.ExtrudeGeometry(dashShape(0), { depth: 0.05, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -0.05), dashMat));
  const rim = dashShape(0.02);
  rim.holes.push(dashShape(0));
  dash.add(new THREE.Mesh(new THREE.ExtrudeGeometry(rim, { depth: 0.13, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 24 }).translate(0, 0, -0.06), hoodMat));
  // Five round dials following the arch. The middle one sits low, clear of the HUD's horizon just above it.
  [[-0.34, -0.035, 0.044], [-0.18, 0, 0.056], [0, -0.03, 0.054], [0.18, 0, 0.056], [0.34, -0.035, 0.044]].forEach(([x, y, r], i) => {
    const face = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.012, 32).rotateX(Math.PI / 2), dial);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 8, 36), ring);
    face.position.set(x, y, 0.006);
    bezel.position.set(x, y, 0.012);
    dash.add(face, bezel);
    for (let k = 0; k < 9; k++) {
      const a = -0.75 * Math.PI + (k / 8) * 1.5 * Math.PI;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.003, r * 0.16, 0.002).translate(0, r * 0.8, 0).rotateZ(-a), ring);
      tick.position.set(x, y, 0.014);
      dash.add(tick);
    }
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.005, r * 0.72, 0.003).translate(0, r * 0.3, 0).rotateZ(1.1 - i * 0.5), needleMat);
    needle.position.set(x, y, 0.017);
    dash.add(needle);
  });
  fixed.add(dash);

  // --- Rounded side consoles carrying the two levers ---
  for (const sx of [-1, 1]) {
    const console_ = roundBox(0.15, 0.12, 0.6, 0.05, dashMat, 4);
    console_.position.set(sx * 0.44, -0.65, -0.46);
    fixed.add(console_);
  }
  inside.add(mergeByMaterial(fixed));

  const lever = (x: number, z: number) => {
    const g = new THREE.Group();
    g.position.set(x, -0.6, z);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.1, 10).translate(0, 0.05, 0), ring);
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.09, 6, 14).translate(0, 0.14, 0), gripMat);
    g.add(shaft, grip);
    inside.add(g);
    return g;
  };
  const cyclic = lever(0.42, -0.68), collective = lever(-0.42, -0.68);
  cyclic.rotation.order = 'XZY';

  const eye = new THREE.Object3D();
  inside.add(eye);
  return { cockpit, cyclic, collective, eye, glow: { at: dash.position.clone().add(inside.position), tilt: dash.rotation.x, shape: new THREE.ShapeGeometry(dashShape(0), 24).translate(0, 0, 0.022) } };
}
