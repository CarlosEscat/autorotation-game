import { describe, expect, it } from 'vitest';
import { FlightSession } from '../src/game/session';
import { SIM_DT } from '../src/sim/flightModel';
import { ControlInputs, neutralControls } from '../src/sim/state';
import { AIRPORT_START } from '../src/game/session';
import { DEFAULT_SETTINGS, Settings, configFromSettings, flightSummary, normalizeSettings } from '../src/ui/screens';
import { createWorld } from '../src/world/world';

const world = createWorld();
const airport: Settings = { ...DEFAULT_SETTINGS, altitudeFt: 0 };

describe('Airport as the start of a free flight', () => {
  it('is remembered, and an old or damaged save still starts in the air', () => {
    expect(normalizeSettings({ altitudeFt: 0 }).altitudeFt).toBe(0);
    expect(normalizeSettings({ altitudeFt: 200 }).altitudeFt).toBe(700);
    for (const bad of [undefined, null, 'x', NaN]) expect(normalizeSettings({ altitudeFt: bad as never }).altitudeFt).toBe(700);
  });

  it('is named in the summary, with wind but no airspeed', () => {
    expect(flightSummary(airport)).toBe('Airport · Arcade · Day');
    expect(flightSummary({ ...airport, difficulty: 'normal' })).toBe('Airport · 15 kt from NNW · Realistic · Day');
  });

  it('is on the runway, with room ahead', () => {
    const rwy = world.areas.find((a) => a.id === 'runway')!;
    expect(AIRPORT_START.x).toBe(rwy.cx);
    expect(AIRPORT_START.z).toBeLessThan(rwy.cz + rwy.halfLength - 20);
    expect(AIRPORT_START.z).toBeGreaterThan(rwy.cz + 100);
  });

  for (const aircraft of ['light', 'heavy', 'fast', 'stunt'] as const)
    for (const difficulty of ['easy', 'normal'] as const)
      it(`${aircraft}, ${difficulty}: waits on the ground, then takes off without a scratch`, () => {
        const f = new FlightSession(world, { ...configFromSettings({ ...airport, aircraft, difficulty }), freeFlight: true });
        const c: ControlInputs = { ...neutralControls(), collective: f.state.collective };
        const seen: string[] = [];
        // `lift` pulls the collective up smoothly, per second.
        const hold = (s: number, lift = 0) => {
          for (let n = 0; n < s / SIM_DT; n++) {
            c.collective = Math.min(0.85, c.collective + lift * SIM_DT);
            f.step(c);
            seen.push(...f.events.splice(0).map((e) => e.type));
          }
        };
        const { x, z } = f.state.pos;
        expect(f.onSkids).toBe(true);
        hold(10);
        expect(f.onSkids).toBe(true);
        expect(Math.hypot(f.state.pos.x - x, f.state.pos.z - z)).toBeLessThan(0.1);
        c.climb = 1;
        for (let t = 0; t < 40 && f.state.agl < 15; t++) hold(0.25, 0.2);
        expect(f.state.agl).toBeGreaterThan(15);
        expect(f.onSkids).toBe(false);
        expect(f.crashed).toBe(false);
        expect(seen).toEqual([]);
      });
});
