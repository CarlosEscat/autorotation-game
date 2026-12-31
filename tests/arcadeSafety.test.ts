import { describe, expect, it } from 'vitest';
import { checkObstacleStrike } from '../src/game/landing';
import { DEFAULT_CONFIG, FlightSession } from '../src/game/session';
import { AIRCRAFT_IDS, AIRCRAFT_TYPES } from '../src/sim/aircraft';
import { ARCADE_TUNING, newArcadeMotion, stepArcade } from '../src/sim/arcadeModel';
import { SIM_DT, trimmedState } from '../src/sim/flightModel';
import { neutralControls } from '../src/sim/state';
import { v3 } from '../src/sim/vec';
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

describe('ground guard, flat out and low', () => {
  const surface = (x: number, z: number) => (world.surfaceAt(x, z) === 'water' ? world.waterLevel : world.heightAt(x, z));
  const isWater = (x: number, z: number) => world.surfaceAt(x, z) === 'water';
  // Nothing but bare ground: what stands on it is the player's to avoid.
  const bare = { surface, isWater, topNear: () => -Infinity };
  for (const aircraft of AIRCRAFT_IDS)
    it(`${aircraft}: never touches the ground at speed`, () => {
      const spec = AIRCRAFT_TYPES[aircraft].spec;
      const touched: string[] = [];
      for (const climb of [0, -1])
        for (let k = 0; k < 100; k++) {
          const a = k * 2.399, r = 80 + k * 9, x = Math.cos(a) * r, z = Math.sin(a) * r;
          const s = trimmedState({ x, y: surface(x, z) + spec.skidHeight + 10, z, yaw: k * 1.7, airspeed: 0, wind: v3(), aircraft: spec });
          const m = newArcadeMotion();
          for (let t = 0; t < 20; t += SIM_DT) {
            const low = stepArcade(s, m, { forward: 1, turn: Math.sin(t * 0.7 + k), climb }, ARCADE_TUNING[aircraft], bare, SIM_DT, 'ground');
            if (low && Math.abs(m.speed) > 12 && !isWater(s.pos.x, s.pos.z)) {
              touched.push(`flight ${k}, climb ${climb}, ${m.speed.toFixed(0)} m/s`);
              break;
            }
          }
        }
      expect(touched).toEqual([]);
    }, 30_000);
});
