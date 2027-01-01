import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RESCUE } from '../game/rescue';
import { farewellPose } from '../game/farewell';
import { VISITOR, VisitorMission } from '../game/visitor';
import { UFO } from '../sim/aircraft';
import { World } from '../world/world';
import { buildUfoExterior } from './ufoModel';

/** One place per cell, and the last one for the wreck. */
const PLACES = VISITOR.cells + 1;
const WRECK = VISITOR.cells;
const DASHES = 32;
/** The wreck lies just outside its ring, so nobody hovers into it, m. */
const WRECK_ASIDE = 20;
/** Larger than life, so they read from the air, like the people of a Rescue run. */
const PILOT_SCALE = 1.5, CELL_SCALE = 1.6;

const TEAL = new THREE.Color(0x35e8c0), VIOLET = new THREE.Color(0xb07cff), WHITE = new THREE.Color(0xffffff), OFF = new THREE.Color(0x000000);

const painted = (g: THREE.BufferGeometry, hex: number) => {
  const out = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = out.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  return out.setAttribute('color', new THREE.BufferAttribute(col, 3));
};

/** A small green visitor with a big head and dark eyes, feet at the origin, facing +Z. */
function pilotGeometry(): THREE.BufferGeometry {
  const eye = (x: number) => painted(new THREE.SphereGeometry(0.1, 12, 8).scale(0.75, 1.2, 0.5).rotateZ(x * 3).translate(x, 1.3, 0.25), 0x0b1512);
  const leg = (x: number) => painted(new THREE.CapsuleGeometry(0.06, 0.4, 3, 8).translate(x, 0.28, 0), 0x4fae52);
  const arm = (side: number) => painted(new THREE.CapsuleGeometry(0.045, 0.45, 3, 8).translate(0, 0.25, 0).rotateZ(-side * 0.7).translate(side * 0.17, 0.88, 0), 0x6fd66b);
  return mergeGeometries([
    leg(-0.09), leg(0.09), arm(-1), arm(1),
    painted(new THREE.CapsuleGeometry(0.15, 0.32, 4, 12).translate(0, 0.72, 0), 0xc9d4da),
    painted(new THREE.SphereGeometry(0.3, 20, 14).scale(1, 0.95, 0.9).translate(0, 1.3, 0), 0x6fd66b),
    eye(-0.12), eye(0.12),
  ])!;
}

/** A glowing rod between two dark caps. */
const cellGeometry = () =>
  mergeGeometries([
    painted(new THREE.CylinderGeometry(0.22, 0.22, 0.9, 16).translate(0, 0.75, 0), 0xb07cff),
    ...[0.2, 1.3].map((y) => painted(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 16).translate(0, y, 0), 0x2b2f38)),
  ])!;

/** Clear, fairly level ground beside the ring: off to one side as the player flies in, where the helicopter hides nothing. */
function besideRing({ start, wreck }: VisitorMission, world: World) {
  const ahead = Math.atan2(wreck.x - start.x, wreck.z - start.z), level = world.heightAt(wreck.x, wreck.z);
  const spots = [60, -60, 80, -80, 40, -40, 110, -110, 140, -140, 0, 180].map((deg, i) => {
    const side = ahead + (deg * Math.PI) / 180, x = wreck.x + Math.sin(side) * WRECK_ASIDE, z = wreck.z + Math.cos(side) * WRECK_ASIDE;
    return { x, z, side, cost: i + Math.abs(world.heightAt(x, z) - level) * 3 + world.obstaclesNear(x, z, 7).length * 100 };
  });
  return spots.reduce((a, b) => (b.cost < a.cost ? b : a));
}

/**
 * Draws the final mission: the wreck with its pilot, the glowing cells, and for whatever comes next a light column
 * and a dashed ring that fills as the hover completes. Nothing points to the wreck until the mission does.
 */
export class VisitorFx {
  readonly group = new THREE.Group();
  private wreck: THREE.Object3D;
  private lamps: THREE.MeshBasicMaterial[] = [];
  /** Where the wreck lies, and the way it is turned. */
  private readonly lies: THREE.Vector3;
  private readonly side: number;
  private pilot: THREE.Mesh;
  private cells: THREE.InstancedMesh;
  private columns: THREE.InstancedMesh;
  private dashes: THREE.InstancedMesh;
  private places: THREE.Vector3[];
  private time = 0;
  private o = new THREE.Object3D();
  private colour = new THREE.Color();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    private mission: VisitorMission,
    private world: World,
    private calm: boolean,
  ) {
    const at = (p: { x: number; z: number }) => new THREE.Vector3(p.x, world.heightAt(p.x, p.z), p.z);
    this.places = [...mission.cells.map(at), at(mission.wreck)];

    const ring = this.places[WRECK], { x, z, side } = besideRing(mission, world);
    this.wreck = buildUfoExterior(UFO).exterior;
    this.wreck.position.set(x, world.heightAt(x, z) + 0.75, z);
    this.wreck.rotation.set(0.3, side, 0.16, 'YXZ');
    this.lies = this.wreck.position.clone();
    this.side = side;
    this.wreck.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) this.lamps.push(o.material);
    });

    this.pilot = new THREE.Mesh(pilotGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a6b3c, emissiveIntensity: 0.6 }));
    this.pilot.position.copy(ring);
    this.pilot.scale.setScalar(PILOT_SCALE);

    this.cells = new THREE.InstancedMesh(cellGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), VISITOR.cells);
    this.columns = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(2.5, 2.5, 150, 12, 1, true).translate(0, 75, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
      PLACES,
    );
    this.dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 0.35, 0.7), new THREE.MeshBasicMaterial(), PLACES * DASHES);
    for (let i = 0; i < PLACES; i++) this.columns.setColorAt(i, WHITE);
    for (let i = 0; i < PLACES * DASHES; i++) this.dashes.setColorAt(i, WHITE);
    for (const m of [this.cells, this.columns, this.dashes]) m.frustumCulled = false;
    this.group.add(this.wreck, this.pilot, this.cells, this.columns, this.dashes);
  }

  /** The UFO `t` seconds into its farewell flight round the helicopter; returns where it lay, and where it is. */
  farewell(t: number, heli: THREE.Vector3): { from: THREE.Vector3; at: THREE.Vector3 } {
    const p = farewellPose(t, this.lies, heli), lies = 1 - p.level;
    this.wreck.position.set(p.x, p.y, p.z);
    this.wreck.rotation.set(0.3 * lies - 0.28 * p.lean, this.side + p.turned, 0.16 * lies, 'YXZ');
    return { from: this.lies, at: this.wreck.position };
  }

  /** `eye` is the helicopter: columns fade as it gets close, and the ring under it fills. */
  update(dt: number, eye: { x: number; z: number }) {
    this.time += dt;
    const { mission: m, o, time: t } = this, { phase } = m;
    // A slow, uneven glow, like something about to give out; never a flash.
    const glow = this.calm ? 0.6 : 0.5 + 0.3 * Math.sin(t * 1.7) * Math.sin(t * 0.6 + 1);
    for (const l of this.lamps) l.color.copy(l.vertexColors ? WHITE : TEAL).multiplyScalar(phase === 'won' ? 1 : glow);

    this.pilot.visible = phase === 'search' || phase === 'pilot';
    const ring = this.places[WRECK];
    this.pilot.position.y = ring.y + (this.calm ? 0 : Math.abs(Math.sin(t * 3)) * 0.3);
    this.pilot.rotation.y = Math.atan2(eye.x - ring.x, eye.z - ring.z);

    for (let i = 0; i < PLACES; i++) {
      const p = this.places[i], away = Math.hypot(p.x - eye.x, p.z - eye.z);
      const shown = i === WRECK ? phase === 'pilot' || phase === 'return' : phase === 'cells' && m.cells.some((c) => c.id === i);
      const base = i === WRECK ? TEAL : VIOLET;
      o.position.copy(p);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      this.columns.setMatrixAt(i, shown ? o.matrix : this.hidden);
      this.columns.setColorAt(i, this.colour.copy(base).lerp(OFF, 1 - THREE.MathUtils.smoothstep(away, 25, 140) * Math.exp(-away / VISITOR.sight)));
      if (i !== WRECK) {
        o.position.y += this.calm ? 0.4 : 0.5 + Math.sin(t * 2 + i) * 0.2;
        o.rotation.set(0.25, this.calm ? 0 : t * 1.2, 0);
        o.scale.setScalar(CELL_SCALE);
        o.updateMatrix();
        this.cells.setMatrixAt(i, shown ? o.matrix : this.hidden);
      }
      const lit = shown && m.hold !== null && away <= RESCUE.ringRadius ? m.hold * DASHES : 0;
      for (let k = 0; k < DASHES; k++) {
        const j = i * DASHES + k, a = (k / DASHES) * Math.PI * 2;
        if (shown) {
          // Each dash sits on the ground under it, so the ring follows a slope.
          const x = p.x + Math.sin(a) * RESCUE.ringRadius, z = p.z - Math.cos(a) * RESCUE.ringRadius;
          o.position.set(x, this.world.heightAt(x, z) + 0.3, z);
          o.rotation.set(0, -a, 0);
          o.scale.setScalar(1);
          o.updateMatrix();
        }
        this.dashes.setMatrixAt(j, shown ? o.matrix : this.hidden);
        this.dashes.setColorAt(j, k < lit ? WHITE : base);
      }
    }
    for (const mesh of [this.cells, this.columns, this.dashes]) mesh.instanceMatrix.needsUpdate = true;
    this.columns.instanceColor!.needsUpdate = this.dashes.instanceColor!.needsUpdate = true;
  }

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      // The hull's paints are shared with the UFO itself.
      if (!(o.material instanceof THREE.MeshStandardMaterial)) (o.material as THREE.Material).dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  }
}
