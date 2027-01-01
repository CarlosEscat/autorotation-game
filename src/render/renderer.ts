import * as THREE from 'three';
import { AIRCRAFT, AIRCRAFT_IDS, AIRCRAFT_TYPES, AircraftId, AircraftSpec, UFO } from '../sim/aircraft';
import { ControlInputs, HelicopterState } from '../sim/state';
import { wrapAngle } from '../sim/vec';
import { LandingArea, World } from '../world/world';
import { HelicopterModel, buildHelicopter } from './helicopterModel';
import { WaterSpray } from './waterSpray';
import { FireFx } from './fireFx';
import { ColourId } from '../game/progress';
import { bodyMaterial, clearGrey, greyOut, paintBody } from './bodyPaint';
import { CrashFx, CrashImpact } from './crashFx';
import { LANDING_LIGHT_POWER } from './heliLights';
import { RescueFx } from './rescueFx';
import { CRATE, Secret, SecretCrate } from './secretCrate';
import { VisitorFx } from './visitorFx';
import { FAREWELL } from '../game/farewell';
import { VISITOR, VisitorMission } from '../game/visitor';
import { HELIPAD, Person, RESCUE, RescueRun } from '../game/rescue';
import { Fire } from '../game/fire';
import { Gate, Pad, gateY } from '../game/levels';
import { StatsOverlay } from './statsOverlay';
import { horizonColour, installHeightFog } from './atmosphere';
import { MOON_DIR, NIGHT, buildNightSky, buildWorldLights, mistOnLights } from './night';
import { LIGHT, nightLights } from '../world/nightLights';
import { buildAreaMarkers, buildClouds, buildGate, buildPad, buildObstacles, buildRunways, buildSky, buildTargetBeacon } from './worldMesh';
import { buildDistantMountains, buildTerrain, buildWater, groundColourAt } from './terrainMesh';
import { GrassField, windTime } from './vegetation';
import { pavedPatches } from './airportLayout';
import { SHOWROOM_TILT, showroomDistance, showroomFov, showroomRoom } from './showroom';

export type CameraMode = 'cockpit' | 'chase' | 'showroom';

const HAZE = 0xe6dcc6;
const FOG_NEAR = 1500, FOG_FAR = 4600;
/** Where the mist of the final mission starts to hide things, m from the eye. */
const MIST_NEAR = 15;
/** How long and how far the camera shakes after a bump, s and m. */
const SHAKE = 0.3, SHAKE_SIZE = 0.7;
const DAY = { hemiSky: 0xbcd4f0, hemiGround: 0x4f5a3c, hemi: 1.0, sun: 0xffdcb0, sunPower: 2.4, cloud: 0xffffff, beacon: 0xffe14d, blobShadow: 0.3, environment: 0.9 };
/** Exposure under tone mapping, tuned so the scene is as bright as it was without it. */
const TONE_EXPOSURE = 1.0;
const SUN_DIR = new THREE.Vector3(-0.6, 0.45, 0.4).normalize();
const ENDS = [-1, 1] as const;
const FAREWELL_VIEW = 32; // m from the helicopter and the UFO to the camera that sees it off
const SPINNER_RATE = 1.4; // rad/s of the UFO's rim lights
const DOWN = new THREE.Vector3(0, -1, 0);
const SWEEP_RATE = 12; // rad/s of the cockpit rotor sweep at 100 % NR

/**
 * A tiny pre-filtered environment map of the day sky (blue above, warm haze at the horizon, green-brown ground),
 * built once on the GPU: no image is downloaded.
 */
function buildSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const p = geo.attributes.position, colors: number[] = [];
  const top = new THREE.Color(0x5b8fd0), horizon = new THREE.Color(HAZE), ground = new THREE.Color(0x4a5236), sun = new THREE.Color(0xfff0d0), c = new THREE.Color(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 10;
    if (y >= 0) c.copy(horizon).lerp(top, Math.pow(y, 0.6));
    else c.copy(horizon).lerp(ground, Math.min(1, -y * 4));
    c.lerp(sun, 0.8 * Math.pow(Math.max(0, v.fromBufferAttribute(p, i).normalize().dot(SUN_DIR)), 24));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  geo.dispose();
  return tex;
}

const idOf = (spec: AircraftSpec): AircraftId => AIRCRAFT_IDS.find((id) => AIRCRAFT_TYPES[id].spec === spec) ?? 'light';

/** Owns the Three.js scene. Reads simulation state; never changes it. */
export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** One model per helicopter type, built on first use; `heli` is the one on screen. */
  private models = new Map<AircraftSpec, HelicopterModel>();
  /** The crate that stands in for the UFO while it is a secret. */
  private crate: SecretCrate | null = null;
  private secret: Secret | null = null;
  private heli: HelicopterModel;
  private heliSpec: AircraftSpec = AIRCRAFT;
  private beacon: THREE.Group;
  private beaconColumn: THREE.MeshBasicMaterial;
  private markers: THREE.Group | null = null;
  private gates: THREE.Mesh[] = [];
  private pads: THREE.Group[] = [];
  private sky: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private clouds: THREE.MeshBasicMaterial;
  private mist = 0;
  private nightSky: THREE.Mesh | null = null;
  private worldLights: ReturnType<typeof buildWorldLights> | null = null;
  private towerLight: THREE.Object3D | undefined;
  private runway: LandingArea | undefined;
  /** Moonlit night instead of the late-afternoon day. Changes only what is seen. */
  private night = false;
  private lightDir = SUN_DIR;
  private shadow: THREE.Mesh;
  private chasePos = new THREE.Vector3();
  /** The heading the chase camera stands behind, rad. */
  private chaseYaw = 0;
  // Scratch vectors, reused every frame so the render loop allocates nothing.
  private outlet = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private projected = new THREE.Vector3();
  /** Cap on the pixel ratio; lowered by `lowerQuality` on devices that cannot keep up. */
  private maxPixelRatio = 1.5;
  /** Height of the surface a water drop lands on: the ground, or the lake. */
  private surfaceHeight = (x: number, z: number) => Math.max(this.world.heightAt(x, z), this.world.surfaceAt(x, z) === 'water' ? this.world.waterLevel : -1e9);
  private spray = new WaterSpray();
  private dropping = false;
  private fireFx: FireFx | null = null;
  /** Built on the first Rescue run. */
  private rescueFx: RescueFx | null = null;
  /** Only while the final mission is flown. */
  private visitorFx: VisitorFx | null = null;
  /** Seconds into the farewell that ends the mission, seen by a camera of its own; null before it. */
  farewell: number | null = null;
  private farewellLook = new THREE.Vector3();
  private farewellView: { from: THREE.Vector3; at: THREE.Vector3 } | null = null;
  private crashFx = new CrashFx();
  /** Who or what a tractor beam is working on; null when there is none. */
  private beamAt: { x: number; z: number } | null = null;
  private beamTo = new THREE.Vector3();
  /** Seconds left of the current shake, how long it lasts in all, and its size, m. */
  private shakeFor = 0;
  private shakeTime = SHAKE;
  private shakeSize = SHAKE_SIZE;
  /** Told of every explosion of a crash as it is seen, so the sound matches; `size` is 1 for a full one. */
  onBlast: (size: number, water: boolean) => void = () => {};
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  private rotorAngle = 0;
  private tailAngle = 0;
  private sweepAngle = 0;
  private stats: StatsOverlay | null;
  private grass: GrassField;
  mode: CameraMode = 'chase';
  /** Showroom camera: where it stands round the helicopter, rad, and the part of the window left free for it. */
  showroomAngle = 0;
  private showroomStage = { left: 0, top: 0, width: 1, height: 1 };
  private showroomLimit = 0;
  /** Real shadow map under the helicopter; when off, a blob shadow is drawn instead. */
  shadows = true;

  constructor(
    private container: HTMLElement,
    private world: World,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.domElement.className = 'view';
    // Smooth upscaling where the pixel ratio cap is below the device's (overrides the retro CSS).
    this.renderer.domElement.style.imageRendering = 'auto';
    container.appendChild(this.renderer.domElement);
    // Neutral tone mapping rolls off highlights without shifting hues, so colours stay as authored.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = TONE_EXPOSURE;
    this.stats = StatsOverlay.fromUrl(container);
    // Only the helicopter's paint reads the environment: soft sky reflections on a glossy body.
    this.scene.environment = buildSkyEnvironment(this.renderer);
    this.scene.environmentIntensity = DAY.environment;

    this.camera = new THREE.PerspectiveCamera(70, 1, 0.08, 6000);
    // Low, warm late-afternoon sun with a soft sky fill and warm haze.
    // Height fog (atmosphere.ts) does the near haze; this linear range only dissolves the far edge of the world.
    installHeightFog();
    this.scene.fog = new THREE.Fog(HAZE, FOG_NEAR, FOG_FAR);
    this.scene.background = horizonColour(new THREE.Color(HAZE));
    this.hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemi);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(DAY.sun, DAY.sunPower);
    this.sun.position.copy(SUN_DIR);
    this.scene.add(this.sun, this.sun.target);

    // One small shadow map that follows the helicopter: only the helicopter casts.
    this.renderer.shadowMap.enabled = true;
    // Plain PCF: three.js has dropped PCFSoftShadowMap and silently swaps it for PCF at the first frame, which made
    // every shader precompiled for the soft type a wasted extra program.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -35;
    sc.right = sc.top = 35;
    sc.near = 1;
    sc.far = 260;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    // Softened edges: a helicopter-sized object under a low sun throws a soft-edged shadow, not a cut-out.
    this.sun.shadow.radius = 3;

    this.sky = buildSky(SUN_DIR, horizonColour(new THREE.Color(HAZE)));
    const ground = [buildTerrain(world), buildRunways(world), buildWater(world)];
    for (const g of ground) g.traverse((o) => (o.receiveShadow = true));
    const clouds = buildClouds();
    this.clouds = (clouds.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    this.scene.add(this.sky, clouds, ...ground, buildDistantMountains(world), buildObstacles(world));
    this.towerLight = this.scene.getObjectByName('towerLight');
    this.runway = world.areas.find((a) => a.id === 'runway');
    this.beacon = buildTargetBeacon();
    this.beaconColumn = (this.beacon.getObjectByName('column') as THREE.Mesh).material as THREE.MeshBasicMaterial;
    this.scene.add(this.beacon, this.spray.points, this.crashFx.group);
    this.crashFx.onBlast = (size, water) => {
      this.shake(2.2 * size, 0.9 * size);
      this.onBlast(size, water);
    };
    // Grass grows on open ground only: not on the airport's hard standing, nor round buildings, tanks and boulders.
    const paved = pavedPatches(world);
    const onPaving = (x: number, z: number) => paved.some((p) => {
      const dx = x - p.cx, dz = z - p.cz, c = Math.cos(p.rot), sn = Math.sin(p.rot);
      return Math.abs(dx * c - dz * sn) < p.hw + 1 && Math.abs(dx * sn + dz * c) < p.hl + 1;
    });
    this.grass = new GrassField(world, groundColourAt, (x, z) => onPaving(x, z) || world.obstaclesNear(x, z, 0.8).some((o) => o.kind !== 'tree'));
    this.scene.add(this.grass.mesh);

    this.heli = this.modelFor(AIRCRAFT);
    this.heli.eye.add(this.camera);
    this.crashFx.prepare(AIRCRAFT, this.heli.exterior);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 10).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: DAY.blobShadow, depthWrite: false }),
    );
    this.scene.add(this.shadow);

    this.resize();
    window.addEventListener('resize', () => this.resize());
    // Compile every shader of the day scene in the background while the menu is up, so the first flight (and the
    // first low pass over the grass) does not stall on it. Hidden-by-default things are shown for the call.
    this.grass.mesh.visible = true;
    this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    this.grass.mesh.visible = false;
    this.crashFx.group.visible = false;
  }

  private modelFor(spec: AircraftSpec): HelicopterModel {
    let m = this.models.get(spec);
    if (!m) {
      const built = (m = buildHelicopter(idOf(spec)));
      built.root.traverse((o) => (o.castShadow = true));
      built.rotorDisc.traverse((o) => (o.castShadow = false));
      built.rotorSweep.traverse((o) => (o.castShadow = false));
      built.lights.group.traverse((o) => (o.castShadow = false));
      if (built.beam) built.beam.castShadow = false;
      // The landing light lights the ground but never casts a shadow.
      built.lights.spot.castShadow = built.lights.panelGlow.castShadow = false;
      this.scene.add(built.root);
      this.models.set(spec, built);
      if (spec === UFO) this.placeCrate(built);
    }
    return m;
  }

  /** Puts the model of the type being flown on screen, moving the cockpit camera with it. */
  private useModel(spec: AircraftSpec) {
    if (spec === this.heliSpec) return;
    this.heli.root.visible = false;
    this.heli = this.modelFor(spec);
    this.heliSpec = spec;
    this.crashFx.prepare(spec, this.heli.exterior);
    this.heli.root.visible = true;
    this.sizeShadow();
    this.syncHeliLights();
    this.setMode(this.mode);
  }

  /** Shows a helicopter in grey, as one still to buy, until a helicopter is painted again. */
  greyOut(id: AircraftId) {
    greyOut(id);
  }

  /** Shows a crate in place of the UFO, while it is a secret; null shows the UFO. */
  setSecret(secret: Secret | null) {
    this.secret = secret;
    const m = this.models.get(UFO);
    if (m) this.placeCrate(m);
    this.sizeShadow();
  }

  private placeCrate(ufo: HelicopterModel) {
    if (this.secret && !this.crate) {
      this.crate = new SecretCrate();
      this.crate.group.position.y = -UFO.skidHeight;
      ufo.root.add(this.crate.group);
    }
    if (this.crate) this.crate.group.visible = !!this.secret;
  }

  /** The soft shadow is as wide as what stands on it. */
  private sizeShadow() {
    const crated = this.secret && this.heliSpec === UFO;
    this.shadow.scale.setScalar((crated ? CRATE.width * 0.7 : this.heliSpec.rotorRadius) / AIRCRAFT.rotorRadius);
  }

  /** Paints a helicopter's body, and the wreck it would leave; null gives back its own colour. */
  setPaint(id: AircraftId, c: ColourId | null) {
    clearGrey();
    paintBody(id, c);
    this.crashFx.repaint(bodyMaterial(id));
  }

  /** Only the helicopter being flown shows lights, and only at night. */
  private syncHeliLights() {
    for (const m of this.models.values()) {
      const on = this.night && m === this.heli;
      m.lights.spot.visible = m.lights.panelGlow.visible = on;
      m.lights.group.visible = on;
    }
  }

  /** Shows the fire of the current flight (null clears it). */
  setFire(fire: Fire | null) {
    if (this.fireFx) {
      this.scene.remove(this.fireFx.group);
      this.fireFx.dispose();
    }
    this.fireFx = fire ? new FireFx(fire, this.world) : null;
    if (this.fireFx) this.scene.add(this.fireFx.group);
  }

  /** Whether water is leaving the tank; the spray is drawn by the next `render`. */
  setWaterDrop(on: boolean) {
    this.dropping = on;
  }

  /**
   * Day or moonlit night. Every value is set outright in both branches, so going back to day restores it exactly.
   * The sun doubles as the moon; its shadow map is off at night.
   */
  setNight(on: boolean) {
    if (on === this.night) return;
    this.night = on;
    if (on && !this.nightSky) this.scene.add((this.nightSky = buildNightSky(MOON_DIR)));
    if (this.nightSky) this.nightSky.visible = on;
    if (on && !this.worldLights) this.scene.add((this.worldLights = buildWorldLights(nightLights(this.world))).group);
    if (this.worldLights) this.worldLights.group.visible = on;
    if (this.towerLight) this.towerLight.visible = true;
    this.syncHeliLights();
    this.sky.visible = !on;
    this.applyAir();
    this.hemi.color.setHex(on ? NIGHT.hemiSky : DAY.hemiSky);
    this.hemi.groundColor.setHex(on ? NIGHT.hemiGround : DAY.hemiGround);
    this.hemi.intensity = on ? NIGHT.hemi : DAY.hemi;
    this.scene.environmentIntensity = on ? NIGHT.environment : DAY.environment;
    this.sun.color.setHex(on ? NIGHT.moon : DAY.sun);
    this.sun.intensity = on ? NIGHT.moonPower : DAY.sunPower;
    this.sun.castShadow = !on;
    this.lightDir = on ? MOON_DIR : SUN_DIR;
    this.clouds.color.setHex(on ? NIGHT.cloud : DAY.cloud);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = on ? NIGHT.blobShadow : DAY.blobShadow;
    this.beacon.traverse((o) => ((o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)?.color.setHex(DAY.beacon).multiplyScalar(on ? NIGHT.unlit : 1));
    this.compileHidden();
  }

  /** Night mist, from 0 (a clear night) to 1 (as thick as the final mission has it). */
  private setMist(amount: number) {
    if (amount === this.mist) return;
    this.mist = amount;
    this.applyAir();
  }

  /** How far one can see, and the colour it all fades into. The mist hides the sky as well, like low cloud. */
  private applyAir() {
    const m = this.mist, fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(this.night ? NIGHT.horizon : HAZE);
    if (m) fog.color.lerp(new THREE.Color(NIGHT.mist), m);
    // By ratios, so lifting mist recedes evenly rather than all at the end.
    fog.near = FOG_NEAR * (MIST_NEAR / FOG_NEAR) ** m;
    fog.far = FOG_FAR * (VISITOR.sight / FOG_FAR) ** m;
    (this.scene.background as THREE.Color).copy(horizonColour(fog.color));
    mistOnLights.value = (m * 3) / VISITOR.sight;
    this.nightSky?.traverse((o) => ((o as THREE.Mesh).material as THREE.Material).opacity = 1 - m);
  }

  /** Other lighting means other shaders: builds them now for what is still hidden, so an explosion does not stall on them. */
  private compileHidden() {
    this.renderer.shadowMap.enabled = this.shadows && !this.night;
    this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
  }

  /** Windsocks depend on the wind of the current flight. */
  setWind(fromDeg: number, kt: number) {
    if (this.markers) {
      this.scene.remove(this.markers);
      this.markers.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.markers = buildAreaMarkers(this.world, fromDeg, kt);
    this.scene.add(this.markers);
  }

  setTarget(area: LandingArea | null) {
    this.beacon.visible = !!area;
    if (area) this.beacon.position.set(area.cx, area.elevation, area.cz);
  }

  /** Shows the gates of a gate level; gates before `next` are hidden, the next one is yellow. */
  setGates(gates: Gate[], next: number) {
    if (this.gates.length !== gates.length) {
      for (const m of this.gates) this.scene.remove(m);
      this.gates = gates.map((g, i) => {
        const m = buildGate(g.radius);
        const to = gates[i + 1] ?? g;
        const from = gates[i + 1] ? g : (gates[i - 1] ?? g);
        m.position.set(g.x, gateY(g, this.world), g.z);
        m.rotation.y = g.facing ?? Math.atan2(to.x - from.x, to.z - from.z);
        this.scene.add(m);
        return m;
      });
    }
    this.gates.forEach((m, i) => {
      m.visible = gates[i].hiddenUntilNext ? i === next : i >= next;
      (m.material as THREE.MeshBasicMaterial).color.set(i === next ? 0xffd23a : 0xffffff);
    });
  }

  /** Paints the landing spots of a level on the ground (an empty list clears them). */
  setPads(pads: Pad[]) {
    for (const m of this.pads) this.scene.remove(m);
    this.pads = pads.map((p) => {
      const m = buildPad(p.radius, p.kind);
      m.position.set(p.x, this.world.heightAt(p.x, p.z), p.z);
      this.scene.add(m);
      return m;
    });
  }

  /** People waiting, the helipad ring and the pickup under way; null clears them all. */
  setRescue(people: Person[] | null, padActive: boolean, hold: RescueRun['hold']) {
    if (people && !this.rescueFx) {
      this.rescueFx = new RescueFx(this.world);
      this.scene.add(this.rescueFx.group);
    }
    this.rescueFx?.set(people, padActive, hold);
    const at = this.heli.root.position;
    this.beamAt = !hold ? null : hold.kind === 'pad' ? HELIPAD : (people?.find((p) => Math.hypot(p.x - at.x, p.z - at.z) <= RESCUE.ringRadius) ?? null);
  }

  /** Shows a try at the final mission, which is then drawn as it stands; null clears it. */
  setVisitor(m: VisitorMission | null) {
    this.farewell = this.farewellView = null;
    if (this.visitorFx) {
      this.scene.remove(this.visitorFx.group);
      this.visitorFx.dispose();
    }
    this.visitorFx = m && new VisitorFx(m, this.world, this.calm.matches);
    if (this.visitorFx) this.scene.add(this.visitorFx.group);
    this.setMist(m ? 1 : 0);
  }

  /** A short jolt of the chase camera, unless the player prefers less motion. */
  shake(size = SHAKE_SIZE, seconds = SHAKE) {
    if (this.calm.matches) return;
    this.shakeFor = this.shakeTime = seconds;
    this.shakeSize = size;
  }

  /** The helicopter of this flight has crashed: blows it up, watched from outside. */
  crash(s: HelicopterState, impact: CrashImpact, wind: { x: number; z: number }) {
    this.useModel(s.aircraft);
    if (this.mode === 'cockpit') this.setMode('chase');
    this.crashFx.start({
      state: s, impact, wind, exterior: this.heli.exterior, paint: bodyMaterial(idOf(s.aircraft)).color, night: this.night, calm: this.calm.matches,
      floorAt: this.surfaceHeight,
      isWater: (x, z) => this.world.surfaceAt(x, z) === 'water',
    });
  }

  /** The free part of the window, px: the showroom camera centres the helicopter there. */
  setShowroomStage(r: { left: number; top: number; width: number; height: number }) {
    this.showroomStage = r;
  }

  /**
   * Stands to one side of the helicopter and the wreck, far enough to see the UFO go round, then looks up after it.
   * With reduced motion it is there at once and never moves.
   */
  private placeFarewellCamera(t: number, heli: THREE.Vector3, dt: number) {
    const { from, at } = this.visitorFx!.farewell(t, heli), calm = this.calm.matches;
    // The mist lifts, and there are the stars.
    this.setMist(1 - THREE.MathUtils.smoothstep(t, 0.5, FAREWELL.leaveAt - 1));
    if (!this.farewellView) {
      const middle = heli.clone().lerp(from, 0.4), across = Math.atan2(from.x - heli.x, from.z - heli.z);
      // Of the two sides, the one with fewer trees in the way.
      const sides = [1, -1].map((k) => {
        const a = across + (k * Math.PI) / 2, x = middle.x + Math.sin(a) * FAREWELL_VIEW, z = middle.z + Math.cos(a) * FAREWELL_VIEW;
        const trees = this.world.obstaclesNear(x, z, 9).length * 3 + this.world.obstaclesNear((x + middle.x) / 2, (z + middle.z) / 2, 12).length;
        return { trees, spot: new THREE.Vector3(x, Math.max(this.world.heightAt(x, z) + 7, middle.y + 9), z) };
      });
      this.farewellView = { from: (sides[1].trees < sides[0].trees ? sides[1] : sides[0]).spot, at: middle.setY(middle.y + 4) };
      if (calm) this.camera.position.copy(this.farewellView.from);
      this.farewellLook.copy(calm ? this.farewellView.at : heli);
    }
    const view = this.farewellView;
    if (!calm) {
      this.camera.position.lerp(view.from, Math.min(1, dt * 2));
      this.farewellLook.lerp(t > FAREWELL.leaveAt ? at : view.at, Math.min(1, dt * (t > FAREWELL.leaveAt ? 5 : 2)));
    }
    this.camera.lookAt(this.farewellLook);
  }

  private placeShowroomCamera(s: HelicopterState) {
    const { left, top, width, height } = this.showroomStage;
    const w = this.container.clientWidth || window.innerWidth, h = this.container.clientHeight || window.innerHeight;
    const focal = h / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.showroomLimit ||= showroomRoom(this.world);
    const d = Math.min(showroomDistance(s.aircraft, focal, Math.max(80, width), Math.max(80, height)), this.showroomLimit);
    const flat = d * Math.cos(SHOWROOM_TILT);
    // Aim at the middle of the machine, between the landing gear and the rotor hub.
    const y = s.pos.y + (s.aircraft.hubHeight - s.aircraft.skidHeight) / 2;
    this.camera.position.set(s.pos.x + Math.sin(this.showroomAngle) * flat, y + d * Math.sin(SHOWROOM_TILT), s.pos.z + Math.cos(this.showroomAngle) * flat);
    this.camera.lookAt(s.pos.x, y, s.pos.z);
    // Slide the picture so that point lands in the middle of the free area.
    this.camera.setViewOffset(w, h, w / 2 - (left + width / 2), h / 2 - (top + height / 2), w, h);
  }

  setMode(mode: CameraMode) {
    if (mode !== 'showroom') this.camera.clearViewOffset();
    this.mode = mode;
    if (mode === 'cockpit') this.heli.eye.add(this.camera);
    else this.scene.add(this.camera);
    this.chasePos.set(Number.NaN, 0, 0);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    // Native resolution, capped at 1.5x so retina screens don't pay for 4x the pixels;
    // the same on every window size, unlike the old area-based downscale.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Portrait screens get a wider vertical FOV so the horizon stays usable.
    this.camera.fov = this.mode === 'showroom' ? showroomFov(w, h) : h > w * 1.15 ? 88 : this.mode === 'cockpit' ? 72 : 60;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Trades looks for speed, one step per call: first the grass round the helicopter goes, then the real shadow
   * gives way to the blob shadow, then the picture is drawn at the screen's base resolution. Returns false once nothing is left to drop.
   */
  lowerQuality(): boolean {
    // Grass goes first: it is the least missed.
    if (this.grass.enabled) {
      this.grass.enabled = false;
      return true;
    }
    // At night the shadow map is already off: dropping it would cost the day its shadow and save nothing now.
    if (this.shadows && !this.night) {
      this.shadows = false;
      this.compileHidden();
    } else if (this.maxPixelRatio > 1) {
      this.maxPixelRatio = 1;
      this.resize();
    } else return false;
    return true;
  }

  render(s: HelicopterState, c: ControlInputs, look: { yaw: number; pitch: number }, frameDt: number, tipOver = 0) {
    this.useModel(s.aircraft);
    const A = s.aircraft;
    const h = this.heli;
    h.root.position.set(s.pos.x, s.pos.y, s.pos.z);
    h.root.rotation.set(s.pitch, s.yaw, -s.roll - tipOver);

    // Water leaves the belly tank, just below the reference point.
    const outlet = h.root.localToWorld(this.outlet.set(0, -A.skidHeight + 0.4, -0.4));
    this.spray.update(frameDt, this.dropping, outlet, this.velocity.set(s.vel.x, s.vel.y, s.vel.z), this.surfaceHeight);

    this.fireFx?.update(frameDt);
    this.rescueFx?.update(frameDt, s.pos);
    this.visitorFx?.update(frameDt, s.pos);
    this.crashFx.update(frameDt, s, h.root);
    const wrecked = this.crashFx.wrecked(s);

    this.rotorAngle += s.omega * frameDt;
    this.tailAngle += s.omega * 5.5 * frameDt;
    h.rotor.rotation.y = this.rotorAngle;
    h.tailRotor.rotation.x = this.tailAngle;

    const crated = this.secret !== null && A === UFO;
    if (crated) this.crate?.update(this.secret!, performance.now() / 1000, this.calm.matches);
    if (h.spinner && !this.calm.matches) h.spinner.rotation.y += SPINNER_RATE * frameDt;
    if (h.beam) {
      h.beam.visible = !!this.beamAt && !wrecked;
      if (this.beamAt) {
        const to = h.root.worldToLocal(this.beamTo.set(this.beamAt.x, this.world.heightAt(this.beamAt.x, this.beamAt.z), this.beamAt.z));
        h.beam.position.set(0, -0.6, 0);
        h.beam.scale.y = to.sub(h.beam.position).length();
        h.beam.quaternion.setFromUnitVectors(DOWN, to.normalize());
      }
    }

    h.cyclic.rotation.x = c.cyclicPitch * 0.28;
    h.cyclic.rotation.z = -c.cyclicRoll * 0.28;
    h.collective.rotation.x = c.collective * 0.4 - 0.1;

    const cockpit = this.mode === 'cockpit';
    // Per-frame blade steps strobe at speed, so blades fade into a soft disc as NR builds.
    // Blades are only visible while the rotor is slow, which doubles as a low-NR cue.
    const spin = Math.min(1, s.omega / A.rotorOmega0);
    const blur = THREE.MathUtils.smoothstep(spin, 0.4, 0.85);
    h.rotor.visible = blur < 0.7;
    if (h.propBlades) h.propBlades.visible = h.rotor.visible;
    (h.rotorDisc.material as THREE.MeshBasicMaterial).opacity = 0.14 * blur + 0.03;
    // From below, the flat disc reads as a static band across the top of the view, so the
    // cockpit gets faint blade sweeps instead. They turn at a capped, NR-proportional rate
    // (about 2 rev/s at 100 %) that steps smoothly at 60 fps; slow blades use the same angle.
    this.sweepAngle += SWEEP_RATE * spin * Math.min(frameDt, 1 / 30);
    h.rotorDisc.visible = !cockpit;
    h.rotorSweep.visible = cockpit && blur > 0.01;
    h.rotorSweep.rotation.y = this.sweepAngle;
    ((h.rotorSweep.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.2 * blur;
    if (cockpit) h.rotor.rotation.y = this.sweepAngle;
    // Turned back twice as far as its parent turns, the lower rotor goes round the other way.
    for (const r of h.counterRotors) r.rotation.y = -2 * r.parent!.rotation.y;
    h.cockpit.visible = cockpit;
    h.exterior.visible = !cockpit && !crated;
    // The moon is too dim to cast a shadow worth its cost.
    const realShadow = this.shadows && !this.night;
    h.shadowProxy.visible = cockpit && realShadow;
    if (wrecked) h.exterior.visible = h.rotor.visible = h.rotorDisc.visible = false;
    // Switched off by brightness: hiding a light would recompile every shader mid-explosion.
    h.lights.spot.intensity = wrecked ? 0 : LANDING_LIGHT_POWER;

    if (cockpit) {
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(look.pitch - 0.08, look.yaw, 0, 'YXZ');
    } else if (this.farewell !== null && this.visitorFx) this.placeFarewellCamera(this.farewell, h.root.position, frameDt);
    else if (this.mode === 'showroom') this.placeShowroomCamera(s);
    else {
      // The chase camera stands further back from a bigger helicopter.
      const size = A.rotorRadius / AIRCRAFT.rotorRadius;
      // After a crash it draws back from the blast, then circles the burning wreck slowly.
      const since = wrecked ? this.crashFx.sinceBlast : 0;
      const away = THREE.MathUtils.smoothstep(since, 0, 2.5);
      const back = (17 + 7 * away) * size;
      const at = wrecked ? this.crashFx.focus : s.pos;
      const fresh = Number.isNaN(this.chasePos.x);
      if (!A.rollRateMax || fresh) this.chaseYaw = s.yaw;
      // Over the top of a loop the heading flips: wait there until it is the right way up, then follow round.
      else if (Math.cos(s.pitch) * Math.cos(s.roll) > 0.4) this.chaseYaw += wrapAngle(s.yaw - this.chaseYaw) * Math.min(1, frameDt * 6);
      const bearing = this.chaseYaw + (this.calm.matches ? 0 : Math.max(0, since - 0.6) * 0.09);
      const desired = this.desired.set(at.x + Math.sin(bearing) * back, at.y + (4.5 + 2 * away) * size, at.z + Math.cos(bearing) * back);
      const ground = this.world.heightAt(desired.x, desired.z) + 2;
      desired.y = Math.max(desired.y, ground);
      if (fresh) this.chasePos.copy(desired);
      this.chasePos.lerp(desired, Math.min(1, frameDt * 4));
      // Trailing behind shows speed, but a very fast helicopter must not shrink into the distance.
      const lag = this.chasePos.distanceTo(desired), most = back * 1.2;
      if (!wrecked && lag > most) this.chasePos.lerp(desired, 1 - most / lag);
      this.camera.position.copy(this.chasePos);
      this.shakeFor = Math.max(0, this.shakeFor - frameDt);
      const jolt = (this.shakeFor / this.shakeTime) ** 2 * this.shakeSize;
      this.camera.position.x += Math.sin(this.shakeFor * 90) * jolt;
      this.camera.position.y += Math.cos(this.shakeFor * 110) * jolt;
      this.camera.lookAt(at.x, at.y + (1 + 1.5 * away) * size, at.z);
      if (look.yaw || look.pitch) this.camera.rotateY(look.yaw), this.camera.rotateX(look.pitch);
    }

    this.renderer.shadowMap.enabled = realShadow;
    this.sun.target.position.set(s.pos.x, s.pos.y, s.pos.z);
    this.sun.position.copy(this.lightDir).multiplyScalar(120).add(this.sun.target.position);
    const gy = this.world.heightAt(s.pos.x, s.pos.z);
    windTime.value = s.time;
    this.grass.update(s.pos.x, s.pos.z, s.pos.y - gy);
    this.shadow.position.set(s.pos.x, gy + 0.15, s.pos.z);
    this.shadow.visible = !realShadow && !cockpit && !wrecked && s.pos.y - gy < 60;

    // The column guides from afar but would wash out the helicopter near the target.
    const bd = Math.hypot(s.pos.x - this.beacon.position.x, s.pos.z - this.beacon.position.z);
    this.beaconColumn.opacity = 0.22 * THREE.MathUtils.smoothstep(bd, 40, 250);
    this.beaconColumn.visible = this.beaconColumn.opacity > 0.005;

    this.sky.position.set(s.pos.x, 0, s.pos.z);
    this.nightSky?.position.set(s.pos.x, 0, s.pos.z);
    if (this.night) this.animateNight(s);
    this.renderer.render(this.scene, this.camera);
    this.stats?.frame(this.renderer, `grass ${this.grass.enabled ? 'on' : 'off'}  shadow ${this.shadows ? 'real' : 'blob'}`);
  }

  /** Flashing and direction-dependent lights. Flashes follow simulation time, so a paused game shows them frozen. */
  private animateNight(s: HelicopterState) {
    if (this.towerLight) this.towerLight.visible = s.time % 2 < 1.2;
    // From the pilot's seat the glows would hang in the cabin; the landing light still shines.
    const l = this.heli.lights;
    l.group.visible = this.mode !== 'cockpit' && !this.crashFx.wrecked(s);
    l.beacon.visible = s.time % 1 < 0.15;
    const rw = this.runway, wl = this.worldLights;
    if (!rw || !wl) return;
    // A runway end shows green to a pilot approaching it from outside, red to one already past it.
    const along = (s.pos.x - rw.cx) * Math.sin(rw.rotation) + (s.pos.z - rw.cz) * Math.cos(rw.rotation);
    for (const end of ENDS) {
      const color = (wl.ends[end].material as THREE.PointsMaterial).color, want = along * end > rw.halfLength ? LIGHT.green : LIGHT.red;
      if (color.getHex() !== want) color.setHex(want);
    }
  }

  /** Screen position of a world point (for HUD markers), or null when behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = this.projected.set(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }
}
