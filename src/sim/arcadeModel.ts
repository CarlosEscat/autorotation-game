import { AircraftId } from './aircraft';
import { updateDerived } from './flightModel';
import { HelicopterState } from './state';
import { Trick, stepTrick } from './tricks';
import { DEG, clamp, lerp, v3, wrapAngle } from './vec';

/**
 * The arcade flight model: the helicopter does what the player asks, and hovers when they ask for nothing.
 * It moves the same `HelicopterState` as the real flight model, but involves no aerodynamics: speed, turn and
 * climb each ease toward what the controls ask, and the tilt of the body is only for looks.
 */

/** What the player asks for, each -1..1. `turn` +1 is right, `climb` +1 is up. */
export interface ArcadeInput {
  forward: number;
  turn: number;
  climb: number;
}

export interface ArcadeMotion {
  /** Along the nose, m/s; negative backs up. */
  speed: number;
  climbRate: number;
  /** rad/s, positive turns right. */
  turnRate: number;
  /** Sideways shove from bumping into something, m/s in the world frame. Fades by itself. */
  pushX: number;
  pushZ: number;
  /** The trick being flown, which the controls cannot change. */
  trick: Trick | null;
}

/** The world as this model sees it. */
export interface ArcadeSurroundings {
  /** Height of the ground, or of the lake where there is water. */
  surface(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  /** Top of the tallest obstacle within `radius`, or -Infinity. */
  topNear(x: number, z: number, radius: number): number;
}

/** What the helicopter steers clear of by itself: everything, only the ground, or nothing. */
export type ArcadeGuard = 'full' | 'ground' | 'none';

export interface ArcadeTuning {
  top: number; // m/s forward
  back: number; // m/s backward
  accel: number; // m/s²
  brake: number; // m/s²
  climb: number; // m/s
  descend: number; // m/s
  turnHover: number; // rad/s standing still
  turnFast: number; // rad/s at top speed
}

export const ARCADE_TUNING: Record<AircraftId, ArcadeTuning> = {
  light: { top: 45, back: 12, accel: 14, brake: 18, climb: 12, descend: 10, turnHover: 80 * DEG, turnFast: 45 * DEG },
  heavy: { top: 60, back: 12, accel: 12, brake: 16, climb: 12, descend: 10, turnHover: 60 * DEG, turnFast: 32 * DEG },
  fast: { top: 128.6, back: 12, accel: 18, brake: 28, climb: 15, descend: 12, turnHover: 70 * DEG, turnFast: 30 * DEG }, // 250 kt
  stunt: { top: 74.6, back: 14, accel: 20, brake: 24, climb: 15, descend: 12, turnHover: 110 * DEG, turnFast: 60 * DEG }, // 145 kt
  ufo: { top: 95, back: 14, accel: 22, brake: 28, climb: 15, descend: 12, turnHover: 110 * DEG, turnFast: 60 * DEG }, // 185 kt
};

/** The helicopter stays within this distance of the middle of the map, and below this height above sea level (m). */
const MAP_RADIUS = 1400;
const CEILING = 800;
/** Over water it settles this high (m): low enough for the snorkel, never in the lake. */
const WATER_GAP = 1;

// Ground avoidance: how far ahead it looks, and how much room it leaves.
const LOOK_AHEAD = 3; // s
const LOOK_STEPS = 10;
const AVOID_ABOVE = 3; // m/s; slower than this the player may set it down anywhere
const GROUND_ROOM = 4; // m
const GROUND_LOOK = 8; // m between two points looked at
const OBSTACLE_ROOM = 3; // m
const AVOID_CLIMB = 22; // m/s
const CLIMB_ACCEL = 25; // m/s²
// With only the ground to avoid, the faster helicopters climb harder for it, or they would skim the hillsides.
const GROUND_CLIMB = 0.4; // share of the forward speed
const GROUND_CLIMB_ACCEL = 60; // m/s²
/** Without the guard, skids drag on the ground: sliding along it is no faster than this, m/s. */
const SLIDE = 6;

export const newArcadeMotion = (): ArcadeMotion => ({ speed: 0, climbRate: 0, turnRate: 0, pushX: 0, pushZ: 0, trick: null });

const toward = (cur: number, target: number, step: number) => cur + clamp(target - cur, -step, step);
const ease = (rate: number, dt: number) => Math.min(1, rate * dt);

/** Skid height needed to clear everything along the path of the next few seconds. */
function clearHeight(s: HelicopterState, m: ArcadeMotion, w: ArcadeSurroundings, obstacles: boolean): number {
  const radius = s.aircraft.rotorRadius + 4;
  // A fast helicopter would step right over a ridge, so with only the ground to avoid it looks at closer points.
  const steps = obstacles ? LOOK_STEPS : Math.max(LOOK_STEPS, Math.ceil((Math.abs(m.speed) * LOOK_AHEAD) / GROUND_LOOK));
  const dt = LOOK_AHEAD / steps;
  let { x, z } = s.pos;
  let yaw = s.yaw;
  let need = -Infinity;
  for (let i = 0; i <= steps; i++) {
    need = Math.max(need, w.surface(x, z) + (i > 1 ? GROUND_ROOM : 0), obstacles ? w.topNear(x, z, radius) + OBSTACLE_ROOM : -Infinity);
    yaw -= m.turnRate * dt;
    x -= Math.sin(yaw) * m.speed * dt;
    z -= Math.cos(yaw) * m.speed * dt;
  }
  return need;
}

const floorAt = (w: ArcadeSurroundings, x: number, z: number) => w.surface(x, z) + (w.isWater(x, z) ? WATER_GAP : 0);

/** Moves by the velocity, within the map and above the ground; returns whether it is as low as it goes. */
function move(s: HelicopterState, m: ArcadeMotion, w: ArcadeSurroundings, dt: number, ceiling: number): boolean {
  let x = s.pos.x + s.vel.x * dt;
  let z = s.pos.z + s.vel.z * dt;
  const out = Math.hypot(x, z) / MAP_RADIUS;
  if (out > 1) {
    x /= out;
    z /= out;
  }
  let y = Math.min(ceiling, s.pos.y + s.vel.y * dt);
  const floor = floorAt(w, x, z) + s.aircraft.skidHeight;
  const down = y <= floor;
  if (down) {
    y = floor;
    m.climbRate = Math.max(0, m.climbRate);
    s.vel.y = m.climbRate;
  }
  s.pos = v3(x, y, z);
  return down;
}

function settle(s: HelicopterState, w: ArcadeSurroundings, dt: number) {
  s.omega = s.aircraft.rotorOmega0;
  s.collective = 0.5;
  s.time += dt;
  updateDerived(s, { wind: v3(), groundHeight: w.surface });
}

/**
 * Advance the helicopter by one fixed step. Mutates `s` and `m`; returns whether it is down on the ground (or as low
 * as it goes over water). Guarded flight climbs over what lies ahead ('ground': only the land itself) and always slows
 * down to land; without a guard, a player who keeps pushing the stick flies into things.
 */
export function stepArcade(s: HelicopterState, m: ArcadeMotion, i: ArcadeInput, t: ArcadeTuning, w: ArcadeSurroundings, dt: number, guard: ArcadeGuard = 'full'): boolean {
  if (m.trick) {
    if (stepTrick(s, m, m.trick, dt)) m.trick = null;
    const down = move(s, m, w, dt, Infinity); // it may top the ceiling for a moment
    settle(s, w, dt);
    return down;
  }
  const guarded = guard !== 'none';
  const skid = s.aircraft.skidHeight;
  const height = s.pos.y - skid - floorAt(w, s.pos.x, s.pos.z);
  const lowering = i.climb < 0;
  // It lands itself gently, unless an unguarded player keeps pushing forward: that is a dive.
  const landing = lowering && (guarded || Math.abs(i.forward) < 0.5);

  // Along the nose. Holding down near the ground slows it to a stop, so it lands instead of skimming.
  let want = i.forward * (i.forward > 0 ? t.top : t.back);
  if (landing && height < 15) want = clamp(want, -0.7 * height, 0.7 * height);
  if (!guarded && height < 0.01 && !w.isWater(s.pos.x, s.pos.z)) want = clamp(want, -SLIDE, SLIDE);
  const slowing = Math.abs(want) < Math.abs(m.speed) || want * m.speed < 0;
  m.speed = toward(m.speed, want, (slowing ? t.brake : t.accel) * dt);
  const fast = clamp(Math.abs(m.speed) / t.top, 0, 1);
  m.turnRate += (i.turn * lerp(t.turnHover, t.turnFast, fast) - m.turnRate) * ease(6, dt);
  s.yaw = wrapAngle(s.yaw - m.turnRate * dt);

  // Up and down: a slower descent close to the ground, a gentle stop at the ceiling.
  let climb = landing ? Math.max(i.climb * t.descend, -(0.8 + 0.6 * Math.max(0, height))) : i.climb * (lowering ? t.descend : t.climb);
  let climbAccel = CLIMB_ACCEL;
  if (guarded && Math.abs(m.speed) > AVOID_ABOVE) {
    const short = clearHeight(s, m, w, guard === 'full') + skid - s.pos.y;
    if (short > 0) {
      const most = guard === 'ground' ? Math.max(AVOID_CLIMB, GROUND_CLIMB * Math.abs(m.speed)) : AVOID_CLIMB;
      climb = Math.max(climb, Math.min(most, 2 * short));
      if (guard === 'ground') climbAccel = GROUND_CLIMB_ACCEL;
    }
  }
  climb = Math.min(climb, CEILING - s.pos.y);
  m.climbRate = toward(m.climbRate, climb, climbAccel * dt);

  const fade = Math.exp(-4 * dt);
  m.pushX *= fade;
  m.pushZ *= fade;

  s.vel = v3(-Math.sin(s.yaw) * m.speed + m.pushX, m.climbRate, -Math.cos(s.yaw) * m.speed + m.pushZ);
  const down = move(s, m, w, dt, CEILING);

  // Looks only: lean into speed changes and turns.
  const push = clamp((want - m.speed) / 5, -1, 1);
  const pitch = -(push * 14 + fast * Math.sign(m.speed) * 8) * DEG;
  const roll = (m.turnRate / t.turnHover) * Math.min(1, Math.abs(m.speed) / 15) * 30 * DEG;
  s.pitch += (pitch - s.pitch) * ease(5, dt);
  s.pitchCmd = s.pitch;
  s.roll += (roll - s.roll) * ease(5, dt);

  settle(s, w, dt);
  return down;
}
