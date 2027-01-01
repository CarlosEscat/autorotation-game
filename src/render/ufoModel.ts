import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AircraftSpec } from '../sim/aircraft';
import { Airframe, HELI } from './helicopterModel';
import { V, mergeByMaterial, rod } from './modelKit';

const RIM_LIGHTS = 24;
/** The glow of the lights and the beam: nothing else in the game is this colour. */
const GLOW = 0x6ff5d2;
const BEAM_TOP = 0.8, BEAM_FOOT = 3.2; // m

/** Turned about the vertical axis from (radius, height) points, smoothed between them. */
function turned(points: [r: number, y: number][], material: THREE.Material, steps = 30): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(([r, y]) => V(r, y, 0)), false, 'centripetal');
  return new THREE.Mesh(new THREE.LatheGeometry(curve.getSpacedPoints(steps).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), 56), material);
}

/** Small lamps round the rim, fading from one to the next: turned slowly, the bright ones seem to chase each other. */
function rimLights(radius: number, y: number): THREE.Mesh {
  const lit = new THREE.Color(GLOW), c = new THREE.Color();
  const lamps = Array.from({ length: RIM_LIGHTS }, (_, i) => {
    const a = (i / RIM_LIGHTS) * Math.PI * 2, g = new THREE.SphereGeometry(0.12, 10, 8).translate(Math.cos(a) * radius, y, Math.sin(a) * radius).toNonIndexed();
    g.deleteAttribute('uv');
    c.copy(lit).multiplyScalar(0.12 + 0.88 * ((i % (RIM_LIGHTS / 3)) / (RIM_LIGHTS / 3 - 1)) ** 2);
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) c.toArray(col, k * 3);
    return g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  });
  return new THREE.Mesh(mergeGeometries(lamps)!, new THREE.MeshBasicMaterial({ vertexColors: true }));
}

/**
 * A cone of light one metre long, hanging from its origin; the renderer aims and stretches it. Cones within cones, so
 * it is brightest down the middle and soft at the edges.
 */
function tractorBeam(): THREE.Mesh {
  const g = mergeGeometries([1, 0.82, 0.64, 0.46, 0.28].map((k) => new THREE.CylinderGeometry(BEAM_TOP * k, BEAM_FOOT * k, 1, 32, 1, true).translate(0, -0.5, 0)))!;
  const p = g.attributes.position, rgba: number[] = [];
  for (let i = 0; i < p.count; i++) rgba.push(1, 1, 1, p.getY(i) > -0.5 ? 1 : 0.35);
  g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
  const beam = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: GLOW, vertexColors: true, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  beam.visible = false;
  beam.frustumCulled = false;
  return beam;
}

/**
 * The UFO: a saucer with a glass dome, lamps round the rim and a glowing underside, standing on three legs.
 * Origin at the reference point, in the middle of the saucer.
 */
export function buildUfoExterior(A: AircraftSpec): Airframe {
  const R = A.rotorRadius, parts = new THREE.Group();
  const { hull, trim, silver, glass } = HELI;

  parts.add(turned([[0, -0.6], [1.5, -0.58], [3.0, -0.3], [R - 0.22, 0], [R, 0.14], [R - 0.2, 0.28], [3.1, 0.56], [1.95, 0.86], [1.6, 1.0]], hull));
  // A dark groove round the rim, where the lamps sit, and a bright collar holding the dome.
  const groove = new THREE.Mesh(new THREE.TorusGeometry(R - 0.03, 0.09, 10, 72).rotateX(Math.PI / 2), trim);
  groove.position.y = 0.14;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.1, 10, 48).rotateX(Math.PI / 2), silver);
  collar.position.y = 1.0;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.55, 36, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  dome.scale.y = 0.8;
  dome.position.y = 1.0;
  parts.add(groove, collar, dome);
  // Seams that divide the upper hull into panels.
  for (let i = 0; i < 9; i++) {
    const a = ((i + 0.5) / 9) * Math.PI * 2, at = (r: number, y: number) => V(Math.sin(a) * r, y, Math.cos(a) * r);
    parts.add(rod(at(1.95, 0.87), at(3.1, 0.57), 0.02, trim, 6), rod(at(3.1, 0.57), at(R - 0.25, 0.28), 0.02, trim, 6));
  }
  // Three legs, one of them at the front, ending in round feet on the ground plane.
  for (let i = 0; i < 3; i++) {
    const a = Math.PI + (i * Math.PI * 2) / 3, out = V(Math.sin(a), 0, Math.cos(a));
    parts.add(rod(out.clone().multiplyScalar(1.5).setY(-0.5), out.clone().multiplyScalar(2.1).setY(-A.skidHeight + 0.08), 0.07, trim, 10));
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 0.1, 20), silver);
    foot.position.copy(out.multiplyScalar(2.1)).setY(-A.skidHeight + 0.05);
    parts.add(foot);
  }

  const exterior = mergeByMaterial(parts, { occlusion: { low: -1.0, high: 0.4, dark: 0.6 } });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.15, 32, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: GLOW }));
  lamp.geometry.scale(1, 0.2, 1).translate(0, -0.56, 0);
  const spinner = rimLights(R + 0.03, 0.14);
  exterior.add(lamp, spinner);
  return { exterior, tailRotor: new THREE.Group(), spinner, beam: tractorBeam() };
}
