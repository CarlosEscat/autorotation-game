import { AIRCRAFT_TYPES, AircraftId, AircraftSpec, GRAVITY, M_TO_FT, MS_TO_KT } from '../sim/aircraft';
import { ARCADE_TUNING, ArcadeGuard, ArcadeSurroundings, newArcadeMotion, stepArcade } from '../sim/arcadeModel';
import { SIM_DT, failEngine, rotorAero, stepFlight, trimmedState, updateDerived } from '../sim/flightModel';
import { ControlInputs, FlightEnvironment, HelicopterState } from '../sim/state';
import { DEG, Vec3, bodyAxes, clamp, hlen, scale, smoothstep, sub, v3 } from '../sim/vec';
import { TrickKind, newTrick } from '../sim/tricks';
import { World } from '../world/world';
import {
  GroundContact,
  Outcome,
  StrikeResult,
  TouchdownReport,
  checkGroundContact,
  checkObstacleStrike,
  classify,
  describeStrike,
  evaluateTouchdown,
  rotorTouches,
} from './landing';
import { Fire, FireSpec, dropEffect, waterFall } from './fire';
import { FlareModel } from './flareModel';
import { FlightRecorder, ScoreResult, computeScore } from './scoring';

export type Difficulty = 'easy' | 'normal';

export interface FlightConfig {
  altitudeFt: number;
  airspeedKt: number;
  windKt: number;
  /** Direction the wind blows FROM, degrees (0 = north). */
  windFromDeg: number;
  failureDelay: number; // s of normal flight before the failure
  /** 'easy' adds arcade assists: slower NR decay, auto-cushion near the ground, wider touchdown limits. */
  difficulty?: Difficulty;
  /** 'arcade' flies the simple hover-when-you-let-go model; 'direct' (the default) works the real controls. */
  controls?: 'direct' | 'arcade';
  /**
   * Arcade flight only: what it steers clear of for the player. 'full' (the default) never crashes; with 'ground',
   * hitting a tree or a building fast is a crash; with 'none', so is flying into the ground or the water.
   */
  guard?: ArcadeGuard;
  /** Where the flight starts; defaults to START. `autorotating` starts already in a power-off glide. */
  start?: StartOverride;
  /** Set false to turn off easy mode's auto-cushion (the slower NR decay stays). */
  cushion?: boolean;
  /** Multiplier on touchdown limits; defaults to 2.5 in easy mode, 1 otherwise. */
  leniency?: number;
  /** Fly around: the engine never fails and a safe touchdown leaves you on the skids, free to lift off again. */
  freeFlight?: boolean;
  /** A fire burning somewhere on the map, to be put out with dropped water. */
  fire?: FireSpec;
  /** Helicopter type to fly; the light trainer by default. */
  aircraft?: AircraftId;
  /** Moonlit night: changes what is seen, never how it flies. */
  night?: boolean;
}

export interface StartOverride {
  x: number;
  z: number;
  yaw: number;
  autorotating?: { sinkMs: number; collective: number };
  /**
   * Powered starts near the ground (use with `freeFlight`, `airspeedKt: 0`):
   * 'skids' sits on the ground with the collective down; 'hover' sets the collective to hold height in ground effect.
   */
  settle?: 'skids' | 'hover';
}

/** Parked at the airport (use with `altitudeFt: 0`): on the runway near its south end, facing up its length. */
export const AIRPORT_START: StartOverride = { x: -180, z: -250, yaw: 0, settle: 'skids' };

export const DEFAULT_CONFIG: FlightConfig = { altitudeFt: 1000, airspeedKt: 70, windKt: 8, windFromDeg: 0, failureDelay: 4 };
/** Touchdown limits are multiplied by this in easy mode. */
const EASY_LENIENCY = 2.5;

/** The snorkel reaches the water from this height (m, wheels above the surface), at up to this ground speed (m/s). */
export const SNORKEL_REACH = 8;
export const SNORKEL_MAX_SPEED = 6;

/** Arcade flight: how hard an obstacle shoves the helicopter away (m/s), and the least time between two bumps (s). */
const BUMP_PUSH = 8;
const BUMP_LIFT = 6;
const BUMP_GAP = 1;
/** Crashable arcade flight: the fastest it may touch an obstacle, or the ground or water, and get away with it (m/s). */
const SAFE_BUMP = 8;
const SAFE_TOUCH = 12;

export const START = { x: 0, z: 1100, yaw: 0 };

export type Phase = 'cruise' | 'autorotation' | 'ground' | 'done';

export interface FlightEvent {
  type: 'failure' | 'touchdown' | 'strike' | 'crash' | 'stopped' | 'lowG' | 'assist' | 'bump';
  text: string;
}

export interface FlightResult {
  outcome: Outcome;
  damage: number;
  touchdown: TouchdownReport | null;
  crashReason: string | null;
  score: ScoreResult;
  flightTime: number;
}

/**
 * One flight attempt: owns the helicopter state, advances it in fixed steps and
 * applies the game rules (failure trigger, collisions, touchdown, scoring).
 * It has no knowledge of rendering or input devices.
 */
export class FlightSession {
  readonly state: HelicopterState;
  readonly aircraft: AircraftSpec;
  readonly env: FlightEnvironment;
  readonly wind: Vec3;
  readonly rec = new FlightRecorder();
  phase: Phase = 'cruise';
  /** Airframe damage accumulated in flight (overspeed, low-G). */
  flightDamage = 0;
  touchdown: TouchdownReport | null = null;
  crashed = false;
  crashReason: string | null = null;
  /** How it was moving at the moment of the crash, before it is put on the ground: height and vertical and total speed. */
  impact: { y: number; vy: number; speed: number } | null = null;
  result: FlightResult | null = null;
  events: FlightEvent[] = [];
  /** Continuous time spent below 0.2 g at speed (mast-bumping risk). */
  private lowGRun = 0;
  /** Visual-only: roll angle of a helicopter that tipped over. */
  tipOver = 0;
  private groundTime = 0;
  /** Free flight only: resting on the skids with the engine running. */
  private landed = false;
  private assistAnnounced = false;
  /** What the water tank holds, kg; 0 without one. */
  private readonly tank: number;
  /** Water on board, kg (always 0 for a type without a tank). Flights start with a full tank. */
  water: number;
  /** The fire its water lands on, if there is one. A Rescue run puts a new one here each time. */
  fire: Fire | null;
  /** Water is leaving the tank this step. */
  dropping = false;
  /** The snorkel is drawing water from the lake this step. */
  filling = false;
  private flare = new FlareModel();
  private motion = newArcadeMotion();
  private surroundings: ArcadeSurroundings;
  private lastBump = -Infinity;
  /** Arcade flight: as low as it goes, on the ground or just over the water. */
  private low = false;

  constructor(
    readonly world: World,
    readonly config: FlightConfig,
  ) {
    this.aircraft = AIRCRAFT_TYPES[config.aircraft ?? 'light'].spec;
    this.tank = this.aircraft.waterCapacity;
    this.water = this.tank;
    this.fire = config.fire ? new Fire(config.fire) : null;
    const from = config.windFromDeg * DEG;
    // Air moves toward the opposite of where it comes from. North = -Z, east = +X.
    this.wind = scale(v3(-Math.sin(from), 0, Math.cos(from)), config.windKt / MS_TO_KT);
    this.env = { wind: this.wind, groundHeight: world.heightAt };
    this.surroundings = {
      surface: (x, z) => (world.surfaceAt(x, z) === 'water' ? world.waterLevel : world.heightAt(x, z)),
      isWater: (x, z) => world.surfaceAt(x, z) === 'water',
      topNear: (x, z, radius) => world.obstaclesNear(x, z, radius).reduce((top, o) => Math.max(top, o.base + o.height), -Infinity),
    };
    const start = config.start ?? START;
    const ground = this.arcade ? this.surroundings.surface(start.x, start.z) : world.heightAt(start.x, start.z);
    this.state = trimmedState({
      x: start.x,
      y: ground + this.aircraft.skidHeight + config.altitudeFt / M_TO_FT,
      z: start.z,
      yaw: start.yaw,
      airspeed: config.airspeedKt / MS_TO_KT,
      wind: this.wind,
      aircraft: this.aircraft,
    });
    updateDerived(this.state, this.arcade ? { wind: v3(), groundHeight: this.surroundings.surface } : this.env);
    this.rec.start(this.state);
    if (config.start?.autorotating) this.enterAutorotation(config.start.autorotating);
    if (config.start?.settle === 'skids') {
      this.state.collective = 0.15;
      this.landed = true;
      // The trimmed start drifts with the wind; on the ground it stands still.
      this.state.vel = v3();
      updateDerived(this.state, this.env);
    } else if (config.start?.settle === 'hover') this.trimHover();
  }

  /** Collective that makes thrust equal weight at the current height, ground effect included. */
  private trimHover() {
    const s = this.state;
    const axes = bodyAxes(s.yaw, s.pitch, s.roll);
    const vAir = sub(s.vel, this.wind);
    const hubAgl = s.agl + this.aircraft.skidHeight + this.aircraft.hubHeight;
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (rotorAero(s.omega, mid, vAir, axes, s.inducedVel, hubAgl, this.aircraft).thrust > this.aircraft.mass * GRAVITY) hi = mid;
      else lo = mid;
    }
    s.collective = lo;
  }

  /** Arcade flight: this helicopter does tricks and is free to start one. */
  get canTrick(): boolean {
    return this.arcade && this.aircraft.rollRateMax > 0 && this.phase === 'cruise' && !this.landed && !this.motion.trick;
  }

  /** Arcade flight: begins a trick, if it can. */
  startTrick(kind: TrickKind): boolean {
    const m = this.motion;
    if (!this.canTrick) return false;
    m.trick = newTrick(kind, this.state, m.speed);
    return true;
  }

  /** The trick being flown, if any. */
  get trick(): TrickKind | null {
    return this.motion.trick?.kind ?? null;
  }

  /** Free flight only: resting on the skids with the engine running. */
  get onSkids(): boolean {
    return this.landed;
  }

  /** Start in a settled power-off glide instead of powered cruise. */
  private enterAutorotation(e: NonNullable<StartOverride['autorotating']>) {
    const s = this.state;
    failEngine(s);
    s.engineAvail = 0;
    s.yawKick = 0;
    s.collective = e.collective;
    s.vel.y = -e.sinkMs;
    updateDerived(s, this.env);
    this.rec.onFailure(s);
    this.rec.reactionTime = 0;
    this.phase = 'autorotation';
  }

  /** Flying the simple arcade model instead of the real one. */
  get arcade(): boolean {
    return this.config.controls === 'arcade';
  }

  get easy(): boolean {
    return this.config.difficulty === 'easy';
  }

  private get leniency(): number {
    return this.config.leniency ?? (this.easy ? EASY_LENIENCY : 1);
  }

  get timeSinceFailure(): number {
    return this.rec.failureTime < 0 ? -1 : this.state.time - this.rec.failureTime;
  }

  step(c: ControlInputs, dt = SIM_DT): void {
    if (this.phase === 'done') return;
    if (this.phase === 'ground') return this.stepGround(dt);
    if (this.arcade) return this.stepArcadeFlight(c, dt);

    const s = this.state;
    if (this.phase === 'cruise' && !this.config.freeFlight && s.time >= this.config.failureDelay) {
      failEngine(s);
      this.rec.onFailure(s);
      this.phase = 'autorotation';
      this.events.push({ type: 'failure', text: 'ENGINE FAILURE' });
    }

    const omegaBefore = s.omega;
    const vyBefore = s.vel.y;
    stepFlight(s, c, this.env, dt);
    // Easy: the rotor loses RPM more slowly while descending (climbing spends it at the real rate).
    if (this.easy && s.omega < omegaBefore && s.vel.y < 0) s.omega = omegaBefore + (s.omega - omegaBefore) * 0.35;
    if (this.phase === 'autorotation') {
      this.flare.apply(s, this.wind, vyBefore, omegaBefore, this.easy, dt);
      updateDerived(s, this.env);
      if (this.easy && this.config.cushion !== false) this.autoCushion(dt);
    }
    this.rec.record(s, dt);
    this.stepWater(c, dt);

    // In-flight structural limits.
    if (s.rpmPct > 115) this.flightDamage += (s.rpmPct > 125 ? 25 : 8) * dt;
    if (s.loadFactor < 0.2 && s.airspeed > 15 && this.phase === 'autorotation') {
      this.lowGRun += dt;
      this.flightDamage += 6 * dt;
      if (this.lowGRun > 0.3 && this.lowGRun - dt <= 0.3) this.events.push({ type: 'lowG', text: 'LOW-G! Ease the cyclic back' });
    } else if (s.loadFactor > 0.35) this.lowGRun = 0;
    if (this.lowGRun > 1.6 && !this.easy) return this.crash('Mast bumping after a sustained low-G push-over: the rotor separated');
    if (s.rpmPct < 40) return this.crash(`Rotor RPM decayed to ${s.rpmPct.toFixed(0)}%: the blades stalled`);

    const strike = checkObstacleStrike(s, this.world);
    if (strike) return this.onStrike(strike);

    const contact = checkGroundContact(s, this.world);
    if (contact && this.config.freeFlight && this.phase === 'cruise') this.onPoweredContact(contact, dt);
    else if (contact) this.onTouchdown(contact);
    else this.landed = false;
  }

  /**
   * Arcade flight: no engine trouble. Obstacles shove the helicopter away, and it may land anywhere dry.
   * Only a flight without the full guard can end in a crash, by hitting something fast.
   */
  private stepArcadeFlight(c: ControlInputs, dt: number) {
    const s = this.state;
    const m = this.motion;
    const input = { forward: clamp(-c.cyclicPitch, -1, 1), turn: clamp(c.cyclicRoll + c.pedal, -1, 1), climb: clamp(c.climb ?? 0, -1, 1) };
    const guard = this.config.guard ?? 'full';
    const wasLow = this.low;
    const trick = m.trick;
    this.low = stepArcade(s, m, input, ARCADE_TUNING[this.config.aircraft ?? 'light'], this.surroundings, dt, guard);

    const strike = checkObstacleStrike(s, this.world);
    if (trick) {
      // No bumping off things in the middle of a trick.
      if (strike) return this.onStrike(strike);
      if (this.low || rotorTouches(s, this.surroundings.surface)) return this.crash(trick.kind === 'loop' ? 'Too low for a loop' : 'Too low for a barrel roll');
    }
    // Its own speed only: the shove of an earlier bump, or climbing out of a tree, never makes a crash.
    if (guard !== 'full' && strike && Math.hypot(m.speed, Math.min(0, m.climbRate)) > SAFE_BUMP) return this.onStrike(strike);
    if (guard === 'none') {
      const water = this.surroundings.isWater(s.pos.x, s.pos.z);
      // Speeding up low over the water is fine; coming down on it fast is not.
      if (this.low && Math.abs(m.speed) > SAFE_TOUCH && !(water && wasLow)) {
        this.crash(`Flew into the ${water ? 'water' : 'ground'} at ${Math.round(Math.abs(m.speed) * MS_TO_KT)} kt`);
        // The impact takes most of the speed, so the wreck stays near its explosion.
        const left = water ? 0.12 : 0.35;
        s.vel.x *= left;
        s.vel.z *= left;
        return;
      }
    }
    if (strike) {
      // Away from its middle, and up, for as long as they touch: in a thicket, up is always a way out.
      const dx = s.pos.x - strike.obstacle.x, dz = s.pos.z - strike.obstacle.z;
      const d = Math.hypot(dx, dz) || 1;
      m.speed = 0;
      m.pushX = (dx / d) * BUMP_PUSH;
      m.pushZ = (dz / d) * BUMP_PUSH;
      m.climbRate = Math.max(m.climbRate, BUMP_LIFT);
      if (s.time - this.lastBump >= BUMP_GAP) {
        this.lastBump = s.time;
        this.events.push({ type: 'bump', text: 'BUMP' });
      }
    }

    this.rec.record(s, dt);
    this.stepWater(c, dt);
    const down = s.agl < 0.01 && s.vel.y <= 0 && !this.surroundings.isWater(s.pos.x, s.pos.z);
    if (down && !this.landed) this.events.push({ type: 'touchdown', text: 'TOUCHDOWN' });
    this.landed = down;
  }

  /**
   * Water tank: holding the drop control empties it at a steady rate; hovering low and slow over
   * open water refills it through the snorkel. The water's weight is not modelled.
   */
  private stepWater(c: ControlInputs, dt: number) {
    const A = this.aircraft;
    const s = this.state;
    this.dropping = !!c.dropWater && this.water > 0 && !this.landed;
    if (this.dropping) {
      const kg = Math.min(this.water, A.waterDropRate * dt);
      this.water -= kg;
      if (this.fire) {
        // Where and when this water lands: it carries forward with the helicopter's speed as it falls.
        const height = s.pos.y - A.skidHeight - this.world.heightAt(s.pos.x, s.pos.z);
        const fall = waterFall(height);
        this.fire.release(s.pos.x + s.vel.x * fall.carry, s.pos.z + s.vel.z * fall.carry, s.time + fall.time, kg * dropEffect(height));
      }
    }
    this.fire?.step(s.time, dt);
    const overWater = s.pos.y - A.skidHeight - this.world.waterLevel;
    this.filling =
      !this.dropping && !c.dropWater && this.water < this.tank && overWater < SNORKEL_REACH && s.groundSpeed < SNORKEL_MAX_SPEED &&
      this.world.surfaceAt(s.pos.x, s.pos.z) === 'water';
    if (this.filling) this.water = Math.min(this.tank, this.water + A.waterFillRate * dt);
  }

  /** Share of the tank that is full, 0..1, or null for a type without a tank. */
  get waterLevel(): number | null {
    return this.tank > 0 ? this.water / this.tank : null;
  }

  /** Free flight: a touchdown that would not crash leaves the helicopter sitting on its skids. */
  private onPoweredContact(contact: GroundContact, dt: number) {
    const s = this.state;
    if (!this.landed) {
      const td = evaluateTouchdown(s, this.world, contact, this.wind, this.leniency);
      if (td.rollover || td.surface === 'water' || td.damage + this.flightDamage >= 60) return this.onTouchdown(contact);
      this.landed = true;
      this.touchdown = td;
      this.events.push({ type: 'touchdown', text: 'TOUCHDOWN' });
    }
    // Sit on the skids: no sinking into the ground, skid friction, level attitude.
    // Both scale with the weight still on the skids, so a helicopter made light with the
    // collective can slide forward and tilt (a running takeoff or landing).
    const load = clamp(1 - (s.thrust * Math.cos(s.pitch) * Math.cos(s.roll)) / (this.aircraft.mass * GRAVITY), 0, 1);
    // Lifting off: the rotor carries all the weight, let it climb clear of the ground.
    if (load === 0 && s.vel.y > 0) return;
    s.pos.y = this.world.heightAt(s.pos.x, s.pos.z) + this.aircraft.skidHeight;
    s.vel.y = Math.max(0, s.vel.y);
    const gs = hlen(s.vel);
    if (gs > 0) {
      const dv = Math.min(gs, 0.55 * GRAVITY * load * dt);
      s.vel.x -= (s.vel.x / gs) * dv;
      s.vel.z -= (s.vel.z / gs) * dv;
    }
    const level = Math.min(1, dt * 6 * load);
    s.pitch -= s.pitch * level;
    s.pitchCmd = s.pitch;
    s.roll -= s.roll * level;
    s.pitchRate -= s.pitchRate * level;
    s.rollRate -= s.rollRate * level;
    updateDerived(s, this.env);
  }

  /** Easy-mode landing assist: limits the sink rate, bleeds off ground speed and levels the skids. */
  private autoCushion(dt: number) {
    const s = this.state;
    const agl = s.agl;

    if (agl > 20) return;
    if (!this.assistAnnounced) {
      this.assistAnnounced = true;
      this.events.push({ type: 'assist', text: 'LANDING ASSIST' });
    }
    const t = 1 - agl / 20; // 0 at 20 m, 1 at the ground
    // Only a healthy rotor can hold the sink back: the help fades out between 85 % and 75 % NR.
    const rotorHelp = smoothstep(75, 85, s.rpmPct);
    const maxSink = 1 + agl * 0.35;
    if (-s.vel.y > maxSink) s.vel.y += (-maxSink - s.vel.y) * Math.min(1, dt * 4) * rotorHelp;
    const brake = Math.exp(-dt * 0.9 * t);
    s.vel.x = this.wind.x + (s.vel.x - this.wind.x) * brake;
    s.vel.z = this.wind.z + (s.vel.z - this.wind.z) * brake;
    if (agl < 6) {
      const level = Math.min(1, dt * 3 * (1 - agl / 6));
      s.pitchCmd += (clamp(s.pitchCmd, -3 * DEG, 6 * DEG) - s.pitchCmd) * level;
      s.pitch += (clamp(s.pitch, -3 * DEG, 6 * DEG) - s.pitch) * level;
      s.roll -= s.roll * level;
    }
  }

  private onStrike(strike: StrikeResult) {
    const text = describeStrike(strike);
    this.events.push({ type: 'strike', text });
    this.crash(text);
    // Whatever it hit stops it: the wreck drops there instead of sliding on through.
    this.state.vel.x *= 0.15;
    this.state.vel.z *= 0.15;
  }

  private crash(reason: string) {
    this.crashed = true;
    this.crashReason = reason;
    this.events.push({ type: 'crash', text: 'CRASH' });
    if (!this.touchdown) {
      // Still record what the helicopter looked like at impact for the debrief.
      const contact = { tailFirst: false };
      this.touchdown = evaluateTouchdown(this.state, this.world, contact, this.wind, this.leniency);
    }
    this.toGround();
  }

  private onTouchdown(contact: GroundContact) {
    this.rec.onTouchdown(this.state);
    this.touchdown = evaluateTouchdown(this.state, this.world, contact, this.wind, this.leniency);
    if (this.touchdown.rollover || this.touchdown.surface === 'water' || this.touchdown.damage + this.flightDamage >= 60) {
      this.crashed = true;
      this.crashReason = this.touchdown.damageReasons[0]?.text ?? 'Impact';
      this.events.push({ type: 'crash', text: 'CRASH' });
    } else {
      this.events.push({ type: 'touchdown', text: 'TOUCHDOWN' });
    }
    this.toGround();
  }

  private toGround() {
    const v = this.state.vel;
    if (this.crashed) this.impact = { y: this.state.pos.y, vy: v.y, speed: Math.hypot(v.x, v.y, v.z) };
    this.phase = 'ground';
    this.groundTime = 0;
    const s = this.state;
    s.vel.y = 0;
    s.pos.y = this.world.heightAt(s.pos.x, s.pos.z) + this.aircraft.skidHeight;
  }

  /** Simple post-touchdown slide: skid friction, obstacles, rotor run-down. */
  private stepGround(dt: number) {
    const s = this.state;
    this.groundTime += dt;
    const surface = this.world.surfaceAt(s.pos.x, s.pos.z);
    const mu = surface === 'rough' ? 0.8 : surface === 'strip' ? 0.45 : surface === 'paved' ? 0.4 : surface === 'water' ? 1.5 : 0.55;
    const gs = hlen(s.vel);
    if (gs > 0) {
      const dv = Math.min(gs, mu * 9.81 * dt);
      s.vel.x -= (s.vel.x / gs) * dv;
      s.vel.z -= (s.vel.z / gs) * dv;
    }
    s.pos.x += s.vel.x * dt;
    s.pos.z += s.vel.z * dt;
    const ground = this.world.heightAt(s.pos.x, s.pos.z);
    s.pos.y = surface === 'water' ? Math.max(ground + this.aircraft.skidHeight - 1.5, s.pos.y - dt * 0.6) : ground + this.aircraft.skidHeight;
    s.pitch += (0 - s.pitch) * Math.min(1, dt * 4);
    s.pitchCmd = s.pitch;
    if (!this.crashed) s.roll += (0 - s.roll) * Math.min(1, dt * 4);
    else this.tipOver = clamp(this.tipOver + dt * 1.8, 0, Math.PI / 2 - 0.15);
    s.omega = Math.max(0, s.omega - dt * (this.crashed ? 20 : 2.5));

    if (!this.crashed && gs > 1) {
      const strike = checkObstacleStrike(s, this.world);
      if (strike && strike.obstacle.kind !== 'rock') {
        this.touchdown?.damageReasons.unshift({ amount: 100, text: `Slid into ${describeStrike(strike).split(' struck ')[1]}` });
        return this.crash(`${describeStrike(strike)} during the ground slide`);
      }
    }
    updateDerived(s, this.env);
    s.agl = 0;

    if (this.groundTime > 2.5 && hlen(s.vel) < 0.2) this.finish();
  }

  private finish() {
    this.phase = 'done';
    const td = this.touchdown;
    const damage = this.crashed ? 100 : Math.min(100, (td?.damage ?? 0) + this.flightDamage);
    if (td && this.flightDamage >= 1) {
      td.damageReasons.push({ amount: this.flightDamage, text: 'In-flight overstress (rotor overspeed / low-G)' });
      td.damageReasons.sort((a, b) => b.amount - a.amount);
    }
    const outcome = classify(damage, this.crashed, td);
    const score = computeScore({
      rec: this.rec,
      touchdown: td,
      damage,
      outcome,
      crashReason: this.crashReason,
      windSpeed: hlen(this.wind),
    });
    this.result = { outcome, damage, touchdown: td, crashReason: this.crashReason, score, flightTime: this.state.time };
    this.events.push({ type: 'stopped', text: 'STOPPED' });
  }
}
