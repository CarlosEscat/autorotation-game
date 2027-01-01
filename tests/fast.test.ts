import { describe, expect, it } from 'vitest';
import { AIRCRAFT, AIRCRAFT_TYPES, AircraftSpec, FAST, HEAVY, MS_TO_KT } from '../src/sim/aircraft';
import { ARCADE_TUNING, newArcadeMotion, stepArcade } from '../src/sim/arcadeModel';
import { SIM_DT, stepFlight, trimmedState } from '../src/sim/flightModel';
import { neutralControls } from '../src/sim/state';
import { DEG, clamp, v3 } from '../src/sim/vec';
import { emptyLogbook, totalSeconds } from '../src/game/logbook';
import { newPilot, normalizePilot } from '../src/game/pilot';
import { DEFAULT_SETTINGS, configFromSettings, normalizeSettings } from '../src/ui/screens';

const env = { wind: v3(), groundHeight: () => -1e5 };

/** Fastest level flight on the realistic model, kt: the best of several nose-down attitudes that still hold height. */
function topSpeed(A: AircraftSpec): number {
  let best = 0;
  for (let deg = -4; deg >= -20; deg--) {
    const s = trimmedState({ x: 0, y: 3000, z: 0, yaw: 0, airspeed: 40, wind: env.wind, aircraft: A });
    const c = neutralControls(s.collective);
    for (let t = 0; t < 120; t += SIM_DT) {
      s.pitchCmd = deg * DEG;
      c.collective = clamp(0.5 + (3000 - s.pos.y) * 0.02 - s.vel.y * 0.1, 0, 1);
      stepFlight(s, c, env);
    }
    if (Math.abs(s.vel.y) < 1 && s.rpmPct > 97) best = Math.max(best, s.airspeed * MS_TO_KT);
  }
  return best;
}

describe('the Arrow', () => {
  it('reaches about 250 kt on the realistic model, faster than all the others', () => {
    const top = topSpeed(FAST);
    expect(top).toBeGreaterThan(240);
    expect(top).toBeLessThan(265);
    for (const A of [AIRCRAFT, HEAVY]) expect(top).toBeGreaterThan(topSpeed(A) * 1.3);
  });

  it('reaches 250 kt in Arcade and stops when let go', () => {
    const s = trimmedState({ x: 0, y: 300, z: 1300, yaw: 0, airspeed: 0, wind: v3(), aircraft: FAST });
    const m = newArcadeMotion();
    const air = { surface: () => 0, isWater: () => false, topNear: () => -Infinity };
    const go = (forward: number, seconds: number) => {
      for (let t = 0; t < seconds; t += SIM_DT) stepArcade(s, m, { forward, turn: 0, climb: 0 }, ARCADE_TUNING.fast, air, SIM_DT, 'none');
    };
    go(1, 9);
    expect(s.airspeed * MS_TO_KT).toBeCloseTo(250, 0);
    go(0, 6);
    expect(s.groundSpeed).toBeLessThan(0.3);
    for (const id of ['light', 'heavy'] as const) expect(ARCADE_TUNING.fast.top).toBeGreaterThan(ARCADE_TUNING[id].top * 2);
  });

  it('is remembered as the chosen helicopter and starts faster', () => {
    expect(normalizeSettings({ aircraft: 'fast' }).aircraft).toBe('fast');
    expect(configFromSettings({ ...DEFAULT_SETTINGS, difficulty: 'normal', aircraft: 'fast' })).toMatchObject({ aircraft: 'fast', airspeedKt: 200 });
    expect(AIRCRAFT_TYPES.fast.facts).toEqual({ Speed: 'Very high', Agility: 'Medium', 'Drops water': 'No' });
  });

  it('has its own flight time, which older saves start at zero', () => {
    const old = normalizePilot({ ...newPilot(), logbook: { ...emptyLogbook(), airSeconds: { light: 60, heavy: 30 } } });
    expect(old.logbook.airSeconds).toEqual({ light: 60, heavy: 30, fast: 0, stunt: 0, ufo: 0 });
    old.logbook.airSeconds.fast = 10;
    expect(totalSeconds(old.logbook)).toBe(100);
    expect(normalizePilot(old).logbook.airSeconds.fast).toBe(10);
  });
});
