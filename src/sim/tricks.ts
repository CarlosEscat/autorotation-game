import { HelicopterState } from './state';
import { DEG, clamp, v3, wrapAngle } from './vec';

/** Arcade stunts: one press flies the whole trick along a set path, then hands the controls back. */

export type TrickKind = 'rollLeft' | 'rollRight' | 'loop';

export interface Trick {
  kind: TrickKind;
  /** How far round it is, rad: 0 to a full turn. */
  angle: number;
  /** Speed to reach during the trick, m/s, and the radius of the circle flown at that speed, m. */
  speed: number;
  radius: number;
  /** The lean it began with, which fades out during the first part. */
  pitch: number;
  roll: number;
}

const TURN = 2 * Math.PI;
const LOOP_SECONDS = 4.5;
/** Slowest a loop is flown, m/s: from a hover it speeds up to this as it goes round. */
const LOOP_SPEED = 28;
const LOOP_ACCEL = 25; // m/s²
/** Share of the speed lost at the top. */
const LOOP_SLOWING = 0.35;
/** A loop comes out this much lower than it went in, m: begun too low, it ends in the ground. */
const LOOP_SINK = 12;
const ROLL_RATE = 260 * DEG;
/** A barrel roll circles round a line this far above the way in, m. */
const ROLL_RADIUS = 3;

export function newTrick(kind: TrickKind, s: HelicopterState, speed: number): Trick {
  const loop = kind === 'loop';
  const v = loop ? Math.max(speed, LOOP_SPEED) : speed;
  return { kind, angle: 0, speed: v, radius: loop ? (v * LOOP_SECONDS * (1 - LOOP_SLOWING / 2)) / TURN : ROLL_RADIUS, pitch: s.pitch, roll: s.roll };
}

/** Sets the velocity and attitude for one step of the trick; returns whether that was the last one. */
export function stepTrick(s: HelicopterState, m: { speed: number; climbRate: number; turnRate: number; pushX: number; pushZ: number }, t: Trick, dt: number): boolean {
  const fade = Math.exp(-4 * dt);
  m.climbRate *= fade;
  m.pushX *= fade;
  m.pushZ *= fade;
  m.turnRate = 0;
  m.speed += clamp(t.speed - m.speed, -LOOP_ACCEL * dt, LOOP_ACCEL * dt);

  const from = t.angle;
  const lead = Math.max(0, 1 - from / (Math.PI / 2));
  let ahead = m.speed, across = 0, up = m.climbRate;
  if (t.kind === 'loop') {
    const v = m.speed * (1 - (LOOP_SLOWING * (1 - Math.cos(from))) / 2);
    const rate = Math.max(v, 1) / t.radius;
    t.angle = Math.min(TURN, from + rate * dt);
    ahead = v * Math.cos(from);
    up += v * Math.sin(from);
    if (from > Math.PI) up += (LOOP_SINK / 2) * Math.sin(from) * rate;
    s.pitch = wrapAngle(t.angle + t.pitch * lead);
    s.roll = t.roll * lead;
  } else {
    const side = t.kind === 'rollRight' ? 1 : -1;
    const rate = ROLL_RATE * (0.35 + 0.65 * Math.sin(from / 2));
    t.angle = Math.min(TURN, from + rate * dt);
    across = side * t.radius * Math.cos(from) * rate;
    up += t.radius * Math.sin(from) * rate;
    s.roll = wrapAngle(side * t.angle + t.roll * lead);
    s.pitch = t.pitch * lead;
  }
  s.pitchCmd = s.pitch;
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  s.vel = v3(-sin * ahead + cos * across + m.pushX, up, -cos * ahead - sin * across + m.pushZ);
  return t.angle >= TURN;
}
