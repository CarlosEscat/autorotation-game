import { describe, expect, it } from 'vitest';
import { emptyLogbook } from '../src/game/logbook';
import { newPilot, normalizePilot } from '../src/game/pilot';
import { FlightConfig, FlightSession } from '../src/game/session';
import { AIRCRAFT_TYPES, MS_TO_KT, STUNT } from '../src/sim/aircraft';
import { SIM_DT, stepFlight, trimmedState } from '../src/sim/flightModel';
import { HelicopterState, neutralControls } from '../src/sim/state';
import { TrickKind } from '../src/sim/tricks';
import { DEG, bodyAxes, clamp, dot, eulerOf, v3 } from '../src/sim/vec';
import { DEFAULT_SETTINGS, configFromSettings } from '../src/ui/screens';
import { createWorld } from '../src/world/world';

const env = { wind: v3(), groundHeight: () => -1e5 };
const world = createWorld();
const upOf = (s: HelicopterState) => bodyAxes(s.yaw, s.pitch, s.roll).up.y;
const cruise = (airspeed = 60) => trimmedState({ x: 0, y: 1000, z: 0, yaw: 0.7, airspeed, wind: v3(), aircraft: STUNT });

/** Flies until `done`, checking that the body never jumps; returns the time taken. */
function fly(s: HelicopterState, control: (t: number) => { pitch?: number; roll?: number; collective?: number }, done: (t: number) => boolean, limit = 30) {
  const c = neutralControls(s.collective);
  for (let t = 0; t < limit; t += SIM_DT) {
    const i = control(t);
    c.cyclicPitch = i.pitch ?? 0;
    c.cyclicRoll = i.roll ?? 0;
    c.collective = i.collective ?? c.collective;
    const a = bodyAxes(s.yaw, s.pitch, s.roll);
    stepFlight(s, c, env);
    const b = bodyAxes(s.yaw, s.pitch, s.roll);
    expect(Math.min(dot(a.up, b.up), dot(a.forward, b.forward))).toBeGreaterThan(0.995);
    expect(s.rpmPct).toBeGreaterThan(90);
    expect(s.rpmPct).toBeLessThan(115);
    if (done(t)) return t;
  }
  throw new Error('never finished');
}

describe('attitude angles', () => {
  it('come back from the body axes, straight up and upside down included', () => {
    for (const pitch of [-90, -60, 0, 45, 89.999, 90])
      for (const roll of [-170, -90, 0, 30, 180]) {
        const a = bodyAxes(1.1, pitch * DEG, roll * DEG);
        const e = eulerOf(a);
        const b = bodyAxes(e.yaw, e.pitch, e.roll);
        for (const k of ['up', 'forward', 'right'] as const) expect(dot(a[k], b[k])).toBeCloseTo(1, 5);
      }
  });
});

describe('the BO 105 in Realistic', () => {
  it('loops with the stick held back', () => {
    const s = cruise();
    let inverted = false, low = s.pos.y, high = s.pos.y;
    const t = fly(s, () => ({ pitch: 1 }), () => {
      inverted ||= upOf(s) < -0.95;
      low = Math.min(low, s.pos.y);
      high = Math.max(high, s.pos.y);
      return inverted && upOf(s) > 0.98 && Math.abs(s.pitch) < 5 * DEG;
    });
    expect(t).toBeGreaterThan(4);
    expect(t).toBeLessThan(12);
    expect(high - 1000).toBeGreaterThan(25);
    expect(1000 - low).toBeLessThan(60);
  });

  it('rolls right round with the stick held to a side, and keeps most of its height', () => {
    for (const roll of [-1, 1]) {
      const s = cruise();
      let inverted = false;
      const t = fly(s, () => ({ roll }), () => {
        inverted ||= upOf(s) < -0.9;
        return inverted && Math.abs(s.roll) < 5 * DEG;
      });
      expect(t).toBeLessThan(4);
      expect(s.pitch).toBeGreaterThan(-20 * DEG);
      expect(1000 - s.pos.y).toBeLessThan(60);
    }
  });

  it('levels its bank and holds its nose when the stick is let go near level', () => {
    const s = cruise(40);
    const nose = s.pitch;
    let peak = 0;
    fly(s, (t) => ({ roll: t < 0.3 ? 1 : 0 }), (t) => {
      peak = Math.max(peak, s.roll);
      return t > 6;
    });
    expect(peak).toBeGreaterThan(15 * DEG);
    expect(Math.abs(s.roll)).toBeLessThan(3 * DEG);
    expect(Math.abs(s.pitch - nose)).toBeLessThan(4 * DEG);
  });

  it('reaches about 145 kt', () => {
    let best = 0;
    for (let deg = -4; deg >= -16; deg--) {
      const s = cruise(40);
      const c = neutralControls(s.collective);
      for (let t = 0; t < 90; t += SIM_DT) {
        s.pitchCmd = deg * DEG;
        c.collective = clamp(0.5 + (1000 - s.pos.y) * 0.02 - s.vel.y * 0.1, 0, 1);
        stepFlight(s, c, env);
      }
      if (Math.abs(s.vel.y) < 1 && s.rpmPct > 97) best = Math.max(best, s.airspeed * MS_TO_KT);
    }
    expect(best).toBeGreaterThan(135);
    expect(best).toBeLessThan(155);
  });

  it('crashes when it comes down on its rotor', () => {
    const f = new FlightSession(world, { ...configFromSettings({ ...DEFAULT_SETTINGS, difficulty: 'normal', wind: 'calm', aircraft: 'stunt' }), freeFlight: true });
    f.state.pos.y = world.heightAt(f.state.pos.x, f.state.pos.z) + 5;
    f.state.roll = Math.PI;
    f.state.vel = v3();
    for (let t = 0; t < 2 && !f.crashed; t += SIM_DT) f.step(neutralControls());
    expect(f.crashed).toBe(true);
  });

  it('takes off from the airport and sets down again without tipping over', () => {
    const f = new FlightSession(world, { ...configFromSettings({ ...DEFAULT_SETTINGS, difficulty: 'normal', wind: 'calm', altitudeFt: 0, aircraft: 'stunt' }), freeFlight: true });
    const c = neutralControls(0.15);
    for (let t = 0; t < 40; t += SIM_DT) {
      const vy = t < 6 ? 2 : Math.max(-1.5, -0.3 - f.state.agl * 0.3);
      c.collective = clamp(c.collective + (vy - f.state.vel.y) * 0.4 * SIM_DT, 0, 1);
      f.step(c);
      if (t > 5 && t < 5.1) expect(f.onSkids).toBe(false);
    }
    expect(f.crashed).toBe(false);
    expect(f.onSkids).toBe(true);
  });
});

describe('the BO 105 in Arcade', () => {
  const session = (over: Partial<FlightConfig> = {}) =>
    new FlightSession(world, { ...configFromSettings({ ...DEFAULT_SETTINGS, altitudeFt: 1000, aircraft: 'stunt' }), freeFlight: true, ...over });
  const run = (f: FlightSession, seconds: number, forward = 0) => {
    const c = { ...neutralControls(), cyclicPitch: -forward };
    for (let t = 0; t < seconds; t += SIM_DT) f.step(c);
  };
  const KINDS: TrickKind[] = ['rollLeft', 'rollRight', 'loop'];

  it('does each trick with one press, from a hover or at speed, and comes out level', () => {
    for (const kind of KINDS)
      for (const forward of [0, 1]) {
        const f = session();
        run(f, 3, forward);
        const { yaw } = f.state, y = f.state.pos.y, speed = f.state.groundSpeed;
        expect(f.startTrick(kind)).toBe(true);
        let lowest = 1, t = 0;
        while (f.trick && t < 10) {
          run(f, SIM_DT / 2, forward);
          lowest = Math.min(lowest, upOf(f.state));
          t += SIM_DT;
        }
        expect(f.crashed).toBe(false);
        expect(lowest).toBeLessThan(-0.99);
        expect(t).toBeGreaterThan(1);
        expect(t).toBeLessThan(8);
        expect(f.state.yaw).toBeCloseTo(yaw, 5);
        expect(upOf(f.state)).toBeGreaterThan(0.97);
        expect(y - f.state.pos.y).toBeLessThan(kind === 'loop' ? 14 : 2);
        if (forward) expect(f.state.groundSpeed).toBeGreaterThan(speed * 0.8);
      }
  });

  it('rolls the way it is asked', () => {
    for (const [kind, side] of [['rollLeft', -1], ['rollRight', 1]] as const) {
      const f = session();
      f.startTrick(kind);
      run(f, 0.4);
      expect(f.state.roll * side).toBeGreaterThan(0.2);
    }
  });

  it('crashes when a loop is begun too low', () => {
    const f = session();
    f.state.pos.y = world.heightAt(f.state.pos.x, f.state.pos.z) + STUNT.skidHeight + 5;
    f.step(neutralControls());
    f.startTrick('loop');
    run(f, 8);
    expect(f.crashed).toBe(true);
  });

  it('ignores the keys on the ground, during a trick, in Realistic and in other helicopters', () => {
    expect(session(configFromSettings({ ...DEFAULT_SETTINGS, altitudeFt: 0, aircraft: 'stunt' })).startTrick('loop')).toBe(false);
    expect(session({ controls: 'direct' }).startTrick('loop')).toBe(false);
    expect(session({ aircraft: 'light' }).startTrick('loop')).toBe(false);
    const f = session();
    expect(f.startTrick('loop')).toBe(true);
    expect(f.startTrick('rollLeft')).toBe(false);
  });
});

it('is in the hangar with its own flight time', () => {
  expect(AIRCRAFT_TYPES.stunt).toMatchObject({ name: 'BO 105', facts: { Agility: 'Very high' } });
  const old = normalizePilot({ ...newPilot(), logbook: { ...emptyLogbook(), airSeconds: { light: 60, heavy: 30, fast: 5 } } });
  expect(old.logbook.airSeconds).toEqual({ light: 60, heavy: 30, fast: 5, stunt: 0, ufo: 0 });
});
