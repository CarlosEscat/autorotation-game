import { describe, expect, it } from 'vitest';
import { checkObstacleStrike } from '../src/game/landing';
import { DEFAULT_CONFIG, FlightSession } from '../src/game/session';
import { SIM_DT } from '../src/sim/flightModel';
import { neutralControls } from '../src/sim/state';
import { createWorld } from '../src/world/world';

const world = createWorld();

describe('flying low and flat out', () => {
  for (const aircraft of ['light', 'heavy'] as const)
    it(`${aircraft}: never hits anything`, () => {
      let flights = 0, bumps = 0;
      for (let k = 0; k < 100; k++) {
        const a = k * 2.399, r = 80 + k * 9;
        const f = new FlightSession(world, {
          ...DEFAULT_CONFIG, aircraft, controls: 'arcade', difficulty: 'easy', freeFlight: true, failureDelay: 1e9, airspeedKt: 0, windKt: 0,
          altitudeFt: 98, start: { x: Math.cos(a) * r, z: Math.sin(a) * r, yaw: k * 1.7 },
        });
        if (checkObstacleStrike(f.state, world)) continue;
        flights++;
        for (let t = 0; t < 20; t += SIM_DT) f.step({ ...neutralControls(), cyclicPitch: -1, cyclicRoll: Math.sin(t * 0.7 + k) });
        bumps += f.events.filter((e) => e.type === 'bump').length;
        expect(f.crashed).toBe(false);
      }
      expect(flights).toBeGreaterThan(80);
      expect(bumps).toBe(0);
    }, 30_000);
});
