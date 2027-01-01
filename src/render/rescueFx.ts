import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HELIPAD, Person, RESCUE, RescueRun } from '../game/rescue';
import { World } from '../world/world';

const PEOPLE = RESCUE.waiting;
/** One place per person, and the last one for the helipad. */
const PLACES = PEOPLE + 1;
const DASHES = 32;
const SMOKE = 240;
const SMOKE_LIFE = 5; // s
/** People are drawn larger than life, so they read from the air. */
const PERSON_SCALE = 1.7;

const ORANGE = new THREE.Color(0xff8a1f);
/** The columns glow (they add light), so theirs is deeper to still read as orange against the sky. */
const COLUMN_ORANGE = new THREE.Color(0xff5a08);
const GREEN = new THREE.Color(0x35e27a);
const WHITE = new THREE.Color(0xffffff);

function coloured(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color), n = geo.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** A soft round puff, so smoke seen from close up is not made of squares. */
export function puffTexture(): THREE.DataTexture {
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x - (n - 1) / 2, y - (n - 1) / 2) / (n / 2);
      data.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 1.3], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(data, n, n);
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A person in an orange vest, feet at the origin, without arms (they wave). */
function personGeometry(): THREE.BufferGeometry {
  const leg = (x: number) => coloured(new THREE.CapsuleGeometry(0.11, 0.6, 3, 8).translate(x, 0.42, 0), 0x2f3b52);
  return mergeGeometries([
    leg(-0.13),
    leg(0.13),
    coloured(new THREE.CapsuleGeometry(0.24, 0.4, 4, 12).translate(0, 1.12, 0), 0xff7a1a),
    coloured(new THREE.SphereGeometry(0.17, 12, 10).translate(0, 1.68, 0), 0xe0ac82),
    coloured(new THREE.SphereGeometry(0.185, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.7, 0), 0x4a3527),
  ])!;
}

/**
 * Draws a Rescue run: people waving in orange smoke, a light column over each, and a dashed ring on the ground
 * that turns green as a pickup or drop-off completes. Six draw calls however many people there are.
 */
export class RescueFx {
  readonly group = new THREE.Group();
  private bodies: THREE.InstancedMesh;
  private arms: THREE.InstancedMesh;
  private columns: THREE.InstancedMesh;
  private dashes: THREE.InstancedMesh;
  private smoke: THREE.Points;
  private pos = new Float32Array(SMOKE * 3).fill(-1e5);
  private age = new Float32Array(SMOKE).fill(SMOKE_LIFE);
  private next = 0;
  private owed = 0;
  private time = 0;
  /** Where each place is, or null when nothing is shown there. */
  private places: (THREE.Vector3 | null)[] = Array(PLACES).fill(null);
  private shown = '';
  private hold: RescueRun['hold'] = null;
  private o = new THREE.Object3D();
  private colour = new THREE.Color();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private world: World) {
    const vest = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.bodies = new THREE.InstancedMesh(personGeometry(), vest, PEOPLE);
    this.arms = new THREE.InstancedMesh(coloured(new THREE.CapsuleGeometry(0.075, 0.5, 3, 8).translate(0, 0.3, 0), 0xff7a1a), vest, PEOPLE * 2);
    this.columns = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(2.5, 2.5, 150, 12, 1, true).translate(0, 75, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
      PLACES,
    );
    this.dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 0.35, 0.7), new THREE.MeshBasicMaterial(), PLACES * DASHES);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.smoke = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xff8a2a, map: puffTexture(), size: 4.5, sizeAttenuation: true, transparent: true, opacity: 0.5, depthWrite: false }));
    for (const m of [this.bodies, this.arms, this.columns, this.dashes, this.smoke]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    for (let i = 0; i < PLACES; i++) this.columns.setColorAt(i, WHITE);
    for (let i = 0; i < PLACES * DASHES; i++) this.dashes.setColorAt(i, WHITE);
    this.group.visible = false;
  }

  /** What to show; null hides everything. Cheap to call every frame. */
  set(people: Person[] | null, padActive: boolean, hold: RescueRun['hold']) {
    this.group.visible = !!people;
    this.hold = hold;
    if (!people) {
      this.shown = '';
      return;
    }
    const key = `${people.map((p) => p.id).join()}|${padActive}`;
    if (key === this.shown) return;
    this.shown = key;
    const w = this.world;
    for (let i = 0; i < PLACES; i++) {
      const p = i < PEOPLE ? people[i] : padActive ? HELIPAD : undefined;
      this.places[i] = p ? new THREE.Vector3(p.x, w.heightAt(p.x, p.z), p.z) : null;
      for (let k = 0; k < DASHES; k++) {
        const j = i * DASHES + k, place = this.places[i];
        if (!place) {
          this.dashes.setMatrixAt(j, this.hidden);
          continue;
        }
        // Each dash sits on the ground under it, so the ring follows a slope; round the pad it floats level with the deck.
        const a = (k / DASHES) * Math.PI * 2, x = place.x + Math.sin(a) * RESCUE.ringRadius, z = place.z - Math.cos(a) * RESCUE.ringRadius;
        this.o.position.set(x, (i < PEOPLE ? w.heightAt(x, z) : place.y) + 0.3, z);
        this.o.rotation.set(0, -a, 0);
        this.o.scale.setScalar(1);
        this.o.updateMatrix();
        this.dashes.setMatrixAt(j, this.o.matrix);
      }
    }
    this.dashes.instanceMatrix.needsUpdate = true;
  }

  /** `eye` is the helicopter: columns fade as it gets close, and only the ring under it fills. */
  update(dt: number, eye: { x: number; z: number }) {
    if (!this.group.visible) return;
    this.time += dt;
    const o = this.o;
    for (let i = 0; i < PLACES; i++) {
      const p = this.places[i];
      const away = p ? Math.hypot(p.x - eye.x, p.z - eye.z) : 0;
      const base = i < PEOPLE ? ORANGE : GREEN;
      if (p) {
        o.position.copy(p);
        o.rotation.set(0, 0, 0);
        o.scale.setScalar(1);
        o.updateMatrix();
      }
      this.columns.setMatrixAt(i, p ? o.matrix : this.hidden);
      this.columns.setColorAt(i, this.colour.copy(i < PEOPLE ? COLUMN_ORANGE : GREEN).multiplyScalar(THREE.MathUtils.smoothstep(away, 25, 140)));

      const holding = this.hold && away <= RESCUE.ringRadius && (this.hold.kind === 'pad') === (i === PEOPLE);
      const lit = holding ? this.hold!.progress * DASHES : 0;
      for (let k = 0; k < DASHES; k++) this.dashes.setColorAt(i * DASHES + k, k < lit ? (i < PEOPLE ? GREEN : WHITE) : base);

      if (i === PEOPLE) continue;
      if (!p) {
        this.bodies.setMatrixAt(i, this.hidden);
        this.arms.setMatrixAt(i * 2, this.hidden);
        this.arms.setMatrixAt(i * 2 + 1, this.hidden);
        continue;
      }
      // Facing the helicopter, bouncing a little, both arms sweeping overhead.
      const beat = this.time * 7 + i * 2;
      const facing = Math.atan2(eye.x - p.x, eye.z - p.z);
      const y = p.y + Math.abs(Math.sin(beat * 0.5)) * 0.25;
      o.position.set(p.x, y, p.z);
      o.rotation.set(0, facing, 0);
      o.scale.setScalar(PERSON_SCALE);
      o.updateMatrix();
      this.bodies.setMatrixAt(i, o.matrix);
      for (const side of [-1, 1]) {
        o.position.set(p.x + Math.cos(facing) * 0.27 * side * PERSON_SCALE, y + 1.36 * PERSON_SCALE, p.z - Math.sin(facing) * 0.27 * side * PERSON_SCALE);
        o.rotation.set(0, facing, -side * (0.55 + 0.45 * Math.sin(beat)), 'YXZ');
        o.updateMatrix();
        this.arms.setMatrixAt(i * 2 + (side + 1) / 2, o.matrix);
      }
      o.rotation.order = 'XYZ';
    }
    for (const m of [this.bodies, this.arms, this.columns]) m.instanceMatrix.needsUpdate = true;
    this.columns.instanceColor!.needsUpdate = this.dashes.instanceColor!.needsUpdate = true;
    this.updateSmoke(dt);
  }

  /** Orange smoke from a flare a few steps from each person, drifting off to one side. */
  private updateSmoke(dt: number) {
    if (dt <= 0) return;
    this.owed += (SMOKE / SMOKE_LIFE) * dt;
    for (; this.owed >= 1; this.owed--) {
      const i = this.next;
      this.next = (this.next + 1) % SMOKE;
      const p = this.places[i % PEOPLE];
      if (!p) continue;
      this.pos[i * 3] = p.x + 4 + Math.random();
      this.pos[i * 3 + 1] = p.y + 0.5;
      this.pos[i * 3 + 2] = p.z + Math.random();
      this.age[i] = 0;
    }
    for (let i = 0; i < SMOKE; i++) {
      if (this.age[i] >= SMOKE_LIFE) continue;
      this.age[i] += dt;
      const k = i * 3;
      this.pos[k] += (0.8 + this.age[i] * 0.6 + ((i % 7) - 3) * 0.2) * dt;
      this.pos[k + 1] += (4.5 - this.age[i] * 0.4) * dt;
      this.pos[k + 2] += ((i % 5) - 2) * 0.35 * dt;
      if (this.age[i] >= SMOKE_LIFE) this.pos[k + 1] = -1e5;
    }
    (this.smoke.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
