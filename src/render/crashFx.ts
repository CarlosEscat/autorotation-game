import * as THREE from 'three';
import { AircraftSpec } from '../sim/aircraft';
import { HelicopterState } from '../sim/state';
import { FxParticles } from './fxParticles';
import { PALETTE } from './materials';

/** How the helicopter was moving when it crashed. */
export interface CrashImpact {
  /** Height of its reference point, m. */
  y: number;
  /** Vertical speed, m/s, positive up. */
  vy: number;
  /** Total speed, m/s. */
  speed: number;
}

export interface CrashScene {
  state: HelicopterState;
  exterior: THREE.Object3D;
  /** The body's colour, for the debris. */
  paint: THREE.Color;
  impact: CrashImpact;
  wind: { x: number; z: number };
  night: boolean;
  /** Prefers less motion: no flash and no slow motion. */
  calm: boolean;
  /** Height of the ground, or of the lake. */
  floorAt(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
}

const G = 9.81;
/** A gentle crash (a roll-over) tips the helicopter first and blows up after this long, s. */
const FUSE = 0.7;
const GENTLE = 7; // m/s
/** The first instants of the explosion run slowly. */
const SLOW_FOR = 0.6, SLOW = 0.35;
/** The fuel tank goes this long after the wreck has come down, s. */
const SECOND_BLAST = 1.0;
const SHARDS = 30;
/** How many of the shards burn and trail smoke. */
const BURNING_SHARDS = 6;
const TERMINAL = 45; // m/s
const SCORCH_R = 7;

const SOOT = new THREE.Color(0x2b2725), ASH = new THREE.Color(0x59524b), DUST = new THREE.Color(0x9c8763), SPRAY = new THREE.Color(0xdcecf4);
/** How far a paint goes toward soot when it burns. */
const SOOTINESS = 0.82;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** A piece thrown clear: tumbles, bounces and comes to rest; in the lake it sinks. */
interface Piece {
  object: THREE.Object3D;
  vel: THREE.Vector3;
  axis: THREE.Vector3;
  spin: number;
  /** Half its thickness: how far above the ground it comes to rest. */
  clearance: number;
  burning: boolean;
  resting: boolean;
  smokeOwed: number;
}

/** The part of `geo` behind (`behind`) or ahead of the plane at `z`, cut cleanly through its triangles and moved so that `origin` is at zero. */
export function cutGeometry(geo: THREE.BufferGeometry, z: number, behind: boolean, origin: THREE.Vector3): THREE.BufferGeometry {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const attributes = Object.entries(src.attributes);
  const out = attributes.map(() => [] as number[]);
  const p = src.attributes.position;
  /** How far a corner lies on the side that is kept. */
  const inside = (i: number) => (behind ? p.getZ(i) - z : z - p.getZ(i));
  for (let i = 0; i < p.count; i += 3) {
    // Corners of what is left of this triangle, each a point `t` of the way from corner a to corner b.
    const corners: [a: number, b: number, t: number][] = [];
    for (let k = 0; k < 3; k++) {
      const a = i + k, b = i + ((k + 1) % 3), da = inside(a), db = inside(b);
      if (da >= 0) corners.push([a, a, 0]);
      if (da >= 0 !== db >= 0) corners.push([a, b, da / (da - db)]);
    }
    for (let k = 1; k + 1 < corners.length; k++) {
      for (const [a, b, t] of [corners[0], corners[k], corners[k + 1]]) {
        attributes.forEach(([, at], n) => {
          for (let c = 0; c < at.itemSize; c++) out[n].push(THREE.MathUtils.lerp(at.getComponent(a, c), at.getComponent(b, c), t));
        });
      }
    }
  }
  const cut = new THREE.BufferGeometry();
  attributes.forEach(([name, at], n) => cut.setAttribute(name, new THREE.Float32BufferAttribute(out[n], at.itemSize)));
  return cut.translate(-origin.x, -origin.y, -origin.z);
}

/**
 * Everything seen of a crash: the explosion, the burnt-out cabin, the tail boom, blades and shards thrown clear,
 * then fire and a column of smoke. A helicopter that breaks up in the air falls burning and explodes again below.
 * Runs on frame time, so it carries on behind the result screen. Visual only; it never changes the flight.
 */
export class CrashFx {
  readonly group = new THREE.Group();
  /** Middle of the wreck, for the camera. */
  readonly focus = new THREE.Vector3();
  /** Called at each explosion; `size` is 1 for a full one. */
  onBlast: (size: number, water: boolean) => void = () => {};
  /** Seconds of real time since the helicopter blew up; negative before that. */
  sinceBlast = -1;
  private scene: CrashScene | null = null;
  private particles = new FxParticles(720);
  private wrecks = new Map<AircraftSpec, { cabin: THREE.Group; tail: THREE.Group; tailAt: THREE.Vector3; blades: THREE.Mesh[] }>();
  private charred = new Map<THREE.Material, THREE.Material>();
  private shards: THREE.InstancedMesh;
  private scorch: THREE.Mesh;
  private pieces: Piece[] = [];
  private cabin: THREE.Group | null = null;
  private fuse = 0;
  private vy = 0;
  private falling = false;
  private sunk = 0;
  /** Time since the wreck came down, on the effect's own clock. */
  private down = 0;
  private second = false;
  private flameOwed = 0;
  private smokeOwed = 0;
  private spinAxis = new THREE.Vector3();
  private rest = new THREE.Quaternion();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private shade = new THREE.Color();

  constructor() {
    // A bent sliver of skin rather than a box: a flattened tetrahedron.
    const sliver = new THREE.TetrahedronGeometry(0.5).scale(1, 0.22, 0.6);
    this.shards = new THREE.InstancedMesh(sliver, new THREE.MeshLambertMaterial(), SHARDS);
    this.shards.frustumCulled = false;
    this.shards.castShadow = true;
    this.colourShards(new THREE.Color(PALETTE.paintRed));

    // Scorched ground, laid over the terrain when it is needed.
    const disc = new THREE.RingGeometry(0.01, SCORCH_R, 24, 6).rotateX(-Math.PI / 2);
    const p = disc.attributes.position, rgba: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getZ(i)) / SCORCH_R;
      rgba.push(0.03, 0.025, 0.02, 0.88 * (1 - THREE.MathUtils.smoothstep(r + 0.12 * Math.sin(i * 2.3), 0.35, 1)));
    }
    disc.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
    this.scorch = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    this.scorch.frustumCulled = false;
    this.group.add(this.scorch, this.shards, this.particles.mesh);
  }

  /** Debris is part body paint, part what lies under it. */
  private colourShards(body: THREE.Color) {
    const paints = [body, ...[PALETTE.trim, PALETTE.metal, SOOT.getHex(), PALETTE.paintWhite].map((c) => new THREE.Color(c))];
    for (let i = 0; i < SHARDS; i++) this.shards.setColorAt(i, this.shade.copy(paints[i % paints.length]).multiplyScalar(0.6));
    this.shards.instanceColor!.needsUpdate = true;
  }

  /** Whether this flight has crashed and its helicopter has blown up, so the intact model must not be drawn. */
  wrecked(s: HelicopterState): boolean {
    return this.scene?.state === s && this.sinceBlast >= 0;
  }

  start(scene: CrashScene) {
    this.scene = scene;
    this.colourShards(scene.paint);
    this.sinceBlast = -1;
    this.falling = false;
    this.down = this.sunk = this.flameOwed = this.smokeOwed = 0;
    this.second = false;
    this.pieces = [];
    this.particles.clear();
    this.particles.light = scene.night ? 0.16 : 1;
    this.scorch.visible = this.shards.visible = false;
    for (const w of this.wrecks.values()) for (const o of [w.cabin, w.tail, ...w.blades]) o.visible = false;
    const s = scene.state;
    const height = scene.impact.y - s.aircraft.skidHeight - scene.floorAt(s.pos.x, s.pos.z);
    this.fuse = scene.impact.speed < GENTLE && height < 1.5 ? FUSE : 0;
  }

  /** Cuts up a type's model ahead of time, so its first crash does not stall. */
  prepare(A: AircraftSpec, exterior: THREE.Object3D) {
    this.wreckOf(A, exterior);
  }

  /** `body` is the intact model, whose place and attitude the wreck takes over. */
  update(frameDt: number, s: HelicopterState, body: THREE.Object3D) {
    const scene = this.scene;
    const mine = !!scene && scene.state === s;
    this.group.visible = mine;
    if (!scene || !mine || frameDt <= 0) return;
    if (this.sinceBlast < 0) {
      this.fuse -= frameDt;
      if (this.fuse > 0) return;
      this.explode(scene, body);
    }
    this.sinceBlast += frameDt;
    const dt = !scene.calm && this.sinceBlast < SLOW_FOR ? frameDt * SLOW : frameDt;
    this.moveWreck(scene, dt);
    for (const p of this.pieces) this.movePiece(scene, p, dt);
    for (let i = 0; i < SHARDS; i++) {
      const o = this.pieces[i].object;
      o.updateMatrix();
      this.shards.setMatrixAt(i, o.matrix);
    }
    this.shards.instanceMatrix.needsUpdate = true;
    this.burn(scene, dt);
    this.particles.update(dt, scene.wind);
  }

  private explode(scene: CrashScene, body: THREE.Object3D) {
    const s = scene.state, A = s.aircraft;
    this.sinceBlast = 0;
    const w = this.wreckOf(A, scene.exterior);
    this.cabin = w.cabin;
    const floor = scene.floorAt(s.pos.x, s.pos.z);
    this.focus.set(s.pos.x, Math.max(scene.impact.y, floor + A.skidHeight * 0.6), s.pos.z);
    w.cabin.position.copy(this.focus);
    w.cabin.quaternion.copy(body.quaternion);
    w.cabin.visible = true;
    // The blast throws the cabin up a little, whatever it was doing.
    this.vy = Math.max(4.5, scene.impact.vy * 0.3 + 3);
    this.falling = true;
    this.spinAxis.set(rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)).normalize();
    this.rest.setFromEuler(new THREE.Euler(0.07, s.yaw + rand(-0.4, 0.4), -0.38, 'YXZ'));

    const size = A.rotorRadius / 5;
    const carry = this.v.set(s.vel.x, 0, s.vel.z).multiplyScalar(0.35).clone();
    const thrown = (out: number, up: number) => {
      const a = rand(0, Math.PI * 2);
      return new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out).add(carry);
    };
    const throwPiece = (object: THREE.Object3D, vel: THREE.Vector3, spin: number, clearance: number, burning: boolean) =>
      this.pieces.push({ object, vel, spin, clearance, burning, axis: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), resting: false, smokeOwed: 0 });

    for (let i = 0; i < SHARDS; i++) {
      const o = new THREE.Object3D();
      o.position.copy(this.focus).add(this.v.set(rand(-1, 1), rand(0, 1), rand(-1, 1)));
      o.scale.setScalar(rand(0.5, 1.6) * Math.min(1.4, size));
      const burning = i < BURNING_SHARDS;
      throwPiece(o, thrown(burning ? rand(8, 15) : rand(4, 20), rand(6, burning ? 19 : 16)), rand(4, 16), 0.1, burning);
    }
    this.shards.visible = true;
    // The tail boom breaks off and goes backwards.
    w.tail.position.copy(w.tailAt).applyQuaternion(body.quaternion).add(this.focus);
    w.tail.quaternion.copy(body.quaternion);
    w.tail.visible = true;
    throwPiece(w.tail, new THREE.Vector3(Math.sin(s.yaw) * 6 + rand(-2, 2), 8, Math.cos(s.yaw) * 6 + rand(-2, 2)).add(carry), rand(1.8, 3), 0.35, true);
    w.blades.forEach((b, i) => {
      const a = (i / w.blades.length) * Math.PI * 2 + rand(0, 1);
      b.position.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(A.rotorRadius * 0.4).add(this.focus);
      b.position.y += A.hubHeight;
      b.rotation.set(0, -a, 0);
      b.visible = true;
      throwPiece(b, new THREE.Vector3(Math.cos(a) * rand(10, 17), rand(7, 14), Math.sin(a) * rand(10, 17)).add(carry), rand(7, 12), 0.08, false);
    });
    this.blast(scene, 1);
  }

  /** The burnt cabin, the tail boom and the blades of a type, cut from its own model on first use. */
  private wreckOf(A: AircraftSpec, exterior: THREE.Object3D) {
    const made = this.wrecks.get(A);
    if (made) return made;
    const cut = A.tailBoomLength * 0.48;
    const tailAt = new THREE.Vector3(0, 0.5, (cut + A.tailBoomLength) / 2);
    const cabin = new THREE.Group(), tail = new THREE.Group();
    exterior.updateWorldMatrix(true, true);
    const inv = exterior.matrixWorld.clone().invert();
    exterior.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      const material = this.char(o.material as THREE.Material);
      for (const [part, behind, origin] of [[cabin, false, new THREE.Vector3()], [tail, true, tailAt]] as const) {
        const g = cutGeometry(geo, cut, behind, origin);
        if (g.attributes.position.count) part.add(new THREE.Mesh(g, material));
      }
      geo.dispose();
    });
    // The cabin sags where it burnt.
    cabin.scale.set(1.05, 0.82, 1);
    const bladeGeo = new THREE.BoxGeometry(A.rotorRadius * 0.85, 0.05, A.bladeChord);
    const bladeMat = new THREE.MeshLambertMaterial({ color: PALETTE.blade });
    const blades = Array.from({ length: A.bladeCount * (A.coaxialGap ? 2 : 1) }, () => new THREE.Mesh(bladeGeo, bladeMat));
    for (const o of [cabin, tail, ...blades]) {
      o.traverse((m) => (m.castShadow = true));
      o.visible = false;
      this.group.add(o);
    }
    const w = { cabin, tail, tailAt, blades };
    this.wrecks.set(A, w);
    return w;
  }

  /** A sooty copy of a paint: nearly black, no gloss left, a hint of the colour. */
  private char(m: THREE.Material): THREE.Material {
    let c = this.charred.get(m);
    if (!c) {
      const burnt = m.clone() as THREE.MeshStandardMaterial;
      burnt.color.lerp(SOOT, SOOTINESS);
      burnt.roughness = 1;
      burnt.metalness = 0;
      burnt.side = THREE.DoubleSide; // the torn end shows the inside
      this.charred.set(m, (c = burnt));
    }
    return c;
  }

  /** A body has a new colour: the wreck already made from it follows. */
  repaint(body: THREE.MeshStandardMaterial) {
    (this.charred.get(body) as THREE.MeshStandardMaterial | undefined)?.color.copy(body.color).lerp(SOOT, SOOTINESS);
  }

  private moveWreck(scene: CrashScene, dt: number) {
    const s = scene.state, cabin = this.cabin!;
    const water = scene.isWater(s.pos.x, s.pos.z);
    const floor = scene.floorAt(s.pos.x, s.pos.z) + s.aircraft.skidHeight * 0.6;
    this.focus.x = s.pos.x;
    this.focus.z = s.pos.z;
    if (this.falling) {
      this.vy = Math.max(-TERMINAL, this.vy - G * dt);
      this.focus.y += this.vy * dt;
      cabin.quaternion.premultiply(this.q.setFromAxisAngle(this.spinAxis, 1.3 * dt));
      if (this.focus.y <= floor && this.vy < 0) {
        this.falling = false;
        this.focus.y = floor;
        // It fell some way: that is an explosion of its own.
        if (this.vy < -10) this.blast(scene, 1);
        if (!water) this.burnGround(scene);
      }
    } else {
      this.down += dt;
      cabin.quaternion.slerp(this.rest, Math.min(1, dt * 7));
      this.focus.y = floor;
      // The scorch mark goes with a wreck that is still sliding.
      if (!water && Math.hypot(this.focus.x - this.scorch.position.x, this.focus.z - this.scorch.position.z) > 0.3) this.burnGround(scene);
      if (water) this.sunk = Math.min(6, this.sunk + dt * 0.9);
      else if (!this.second && this.down > SECOND_BLAST) {
        this.second = true;
        this.blast(scene, 0.55);
      }
    }
    cabin.position.copy(this.focus);
    cabin.position.y -= this.sunk;
  }

  private movePiece(scene: CrashScene, p: Piece, dt: number) {
    const o = p.object;
    if (!p.resting) {
      p.vel.y = Math.max(-TERMINAL, p.vel.y - G * dt);
      o.position.addScaledVector(p.vel, dt);
      o.quaternion.premultiply(this.q.setFromAxisAngle(p.axis, p.spin * dt));
      const floor = scene.floorAt(o.position.x, o.position.z) + p.clearance;
      if (o.position.y < floor && scene.isWater(o.position.x, o.position.z)) {
        this.splash(o.position.x, floor, o.position.z, 3, 0.4);
        o.position.y = floor - 60; // gone to the bottom
        p.resting = true;
        p.burning = false;
      } else if (o.position.y < floor) {
        o.position.y = floor;
        p.vel.set(p.vel.x * 0.55, Math.abs(p.vel.y) * 0.3, p.vel.z * 0.55);
        p.spin *= 0.5;
        if (p.vel.length() < 1.2) {
          p.resting = true;
          // Long pieces end up lying down instead of standing on an end.
          const lie = new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ');
          o.rotation.set(rand(-0.08, 0.08), lie.y, rand(-0.08, 0.08), 'YXZ');
        }
      }
    }
    if (!p.burning) return;
    // Burning pieces draw arcs of flame and smoke through the air, then smoulder for a while.
    if (p.resting && this.sinceBlast > 14) return;
    p.smokeOwed += dt * (p.resting ? 3 : 26);
    for (; p.smokeOwed >= 1; p.smokeOwed--) {
      const { x, y, z } = o.position;
      this.particles.add({ x, y, z, vx: rand(-0.4, 0.4), vy: rand(0.5, 1.6), vz: rand(-0.4, 0.4), life: rand(0.9, 1.7), from: 0.35, to: rand(0.9, 1.5), heat: 1.1, cooling: 3, color: ASH, opacity: 0.55, gravity: -0.6, drag: 1 });
    }
  }

  private blast(scene: CrashScene, size: number) {
    const { x, y, z } = this.focus;
    const big = size * Math.min(1.5, scene.state.aircraft.rotorRadius / 5);
    const floor = scene.floorAt(x, z);
    const low = y - floor < 5;
    const water = low && scene.isWater(x, z);
    const P = this.particles;
    if (!scene.calm) P.add({ x, y: y + 1, z, vx: 0, vy: 0, vz: 0, life: 0.13, from: 7 * big, to: 11 * big, heat: 2.6, cooling: 0.5, color: DUST, opacity: 0.9, gravity: 0, drag: 0 });
    // The fireball: puffs flung outwards that stop, rise and cool into black smoke.
    const balls = Math.round((water ? 22 : 52) * size);
    for (let i = 0; i < balls; i++) {
      const a = rand(0, Math.PI * 2), up = rand(low ? 0.05 : -0.8, 1), out = Math.sqrt(1 - up * up), v = rand(4, 19) * big;
      P.add({
        x: x + Math.cos(a) * out, y: y + up, z: z + Math.sin(a) * out,
        vx: Math.cos(a) * out * v, vy: up * v * 0.9, vz: Math.sin(a) * out * v,
        life: rand(1.3, 3.4), from: rand(0.8, 1.7) * big, to: rand(2.4, 4.6) * big,
        heat: rand(1.1, 1.8), cooling: rand(1.8, 3.2), color: i % 3 ? SOOT : ASH, opacity: 0.85, gravity: -2.6, drag: 2.6,
      });
    }
    for (let i = 0; i < 60 * size; i++) {
      const a = rand(0, Math.PI * 2), v = rand(6, 26);
      P.add({ x, y: y + 0.5, z, vx: Math.cos(a) * v, vy: rand(4, 24), vz: Math.sin(a) * v, life: rand(0.8, 2), from: 0.13, to: 0.06, heat: 2.4, cooling: 0.4, color: SOOT, opacity: 1, gravity: 9, drag: 0.5 });
    }
    if (water) this.splash(x, floor, z, 70, big);
    else if (low) {
      // A ring of dust racing out along the ground.
      const n = Math.round(44 * size);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(0, 0.1), v = rand(20, 28) * big;
        P.add({ x: x + Math.cos(a) * 2, y: floor + 0.6, z: z + Math.sin(a) * 2, vx: Math.cos(a) * v, vy: rand(0, 1), vz: Math.sin(a) * v, life: rand(1.2, 2.2), from: 0.8, to: rand(2.2, 3.4) * big, heat: 0, cooling: 1, color: DUST, opacity: 0.42, gravity: -0.3, drag: 2.2 });
      }
    }
    this.onBlast(size, water);
  }

  /** Water thrown up in a column. */
  private splash(x: number, y: number, z: number, drops: number, big: number) {
    for (let i = 0; i < drops; i++) {
      const a = rand(0, Math.PI * 2), out = rand(0, 7) * big;
      this.particles.add({ x: x + Math.cos(a) * big, y, z: z + Math.sin(a) * big, vx: Math.cos(a) * out, vy: rand(5, 21) * Math.sqrt(big), vz: Math.sin(a) * out, life: rand(1.4, 2.8), from: 0.4 * big, to: rand(1, 2.4) * big, heat: 0, cooling: 1, color: SPRAY, opacity: 0.7, gravity: 9, drag: 0.35 });
    }
  }

  /** Flames and the smoke column over the wreck; only steam once it is in the lake. */
  private burn(scene: CrashScene, dt: number) {
    const { x, y, z } = this.focus;
    const P = this.particles;
    const water = !this.falling && scene.isWater(x, z);
    if (water) {
      if (this.down > 7) return;
      this.smokeOwed += dt * 7;
      for (; this.smokeOwed >= 1; this.smokeOwed--)
        P.add({ x: x + rand(-1.5, 1.5), y: y - 0.5, z: z + rand(-1.5, 1.5), vx: 0, vy: rand(1.5, 3), vz: 0, life: rand(2, 3.5), from: 0.8, to: rand(2, 3.2), heat: 0, cooling: 1, color: SPRAY, opacity: 0.35, gravity: -0.2, drag: 0.6 });
      return;
    }
    this.flameOwed += dt * (this.falling ? 45 : 24);
    for (; this.flameOwed >= 1; this.flameOwed--) {
      P.add({ x: x + rand(-1.1, 1.1), y: y + rand(-0.6, 0.5), z: z + rand(-1.4, 1.4), vx: 0, vy: rand(2, 4.5), vz: 0, life: rand(0.6, 1.2), from: rand(0.7, 1.1), to: 0.35, heat: rand(1, 1.4), cooling: 1.1, color: SOOT, opacity: 0.8, gravity: -1.5, drag: 0.8 });
    }
    this.smokeOwed += dt * (this.falling ? 22 : 11);
    for (; this.smokeOwed >= 1; this.smokeOwed--) {
      P.add({ x: x + rand(-0.9, 0.9), y: y + rand(0.8, 1.8), z: z + rand(-0.9, 0.9), vx: rand(-0.5, 0.5), vy: rand(4, 6.5), vz: rand(-0.5, 0.5), life: rand(6, 9), from: 1, to: rand(4, 6.5), heat: 0.55, cooling: 14, color: SOOT, opacity: 0.6, gravity: -0.5, drag: 0.25 });
    }
  }

  private burnGround(scene: CrashScene) {
    const p = this.scorch.geometry.attributes.position as THREE.BufferAttribute;
    this.scorch.position.set(this.focus.x, 0, this.focus.z);
    for (let i = 0; i < p.count; i++) p.setY(i, scene.floorAt(this.focus.x + p.getX(i), this.focus.z + p.getZ(i)) + 0.12);
    p.needsUpdate = true;
    this.scorch.visible = true;
  }
}
