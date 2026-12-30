import { describe, expect, it } from 'vitest';
import { pavedPatches } from '../src/render/airportLayout';
import { parkedPose, showroomDistance, showroomFov, showroomReach, showroomRoom, showroomSpot } from '../src/render/showroom';
import { AIRCRAFT, AIRCRAFT_TYPES, FAST, HEAVY, STUNT, stepAircraft } from '../src/sim/aircraft';
import { createWorld } from '../src/world/world';

const world = createWorld();

describe('switching helicopters', () => {
  it('goes round in both directions', () => {
    expect(stepAircraft('light', 1)).toBe('heavy');
    expect(stepAircraft('heavy', 1)).toBe('fast');
    expect(stepAircraft('fast', 1)).toBe('stunt');
    expect(stepAircraft('stunt', 1)).toBe('light');
    expect(stepAircraft('light', -1)).toBe('stunt');
    expect(stepAircraft('stunt', -1)).toBe('fast');
    expect(stepAircraft('fast', -1)).toBe('heavy');
    expect(stepAircraft('heavy', -1)).toBe('light');
  });
  it('describes each one in words', () => {
    expect(AIRCRAFT_TYPES.light.facts).toEqual({ Speed: 'Medium', Agility: 'High', 'Drops water': 'No' });
    expect(AIRCRAFT_TYPES.heavy.facts).toEqual({ Speed: 'High', Agility: 'Low', 'Drops water': 'Yes' });
  });
});

describe('the parking spot', () => {
  const spot = showroomSpot(world);
  it('is on the concrete apron, with room for the biggest rotor', () => {
    const onApron = pavedPatches(world).some((p) => p.surface === 'concrete' && Math.abs(spot.x - p.cx) < p.hw - HEAVY.rotorRadius && Math.abs(spot.z - p.cz) < p.hl - HEAVY.rotorRadius);
    expect(onApron).toBe(true);
  });
  it('rests every wheel and skid on the sloping apron', () => {
    const yaw = -2.5;
    for (const spec of [AIRCRAFT, HEAVY, FAST, STUNT]) {
      const { y, pitch, roll } = parkedPose(world, spot, yaw, spec);
      for (const [right, ahead] of [[-spec.gearHalfTrack, spec.gearFront], [spec.gearHalfTrack, spec.gearFront], [-spec.gearRearHalfTrack, -spec.gearRear], [spec.gearRearHalfTrack, -spec.gearRear]]) {
        const x = spot.x + right * Math.cos(yaw) - ahead * Math.sin(yaw), z = spot.z - right * Math.sin(yaw) - ahead * Math.cos(yaw);
        const gear = y - spec.skidHeight + ahead * Math.tan(pitch) - right * Math.tan(roll);
        expect(Math.abs(gear - world.heightAt(x, z))).toBeLessThan(0.04);
      }
    }
  });
  it('knows how far the camera can stand back before it meets something', () => {
    const nearest = Math.min(...world.obstacles.map((o) => Math.hypot(o.x - spot.x, o.z - spot.z) - o.radius));
    expect(showroomRoom(world)).toBeLessThan(nearest);
  });
});

describe('framing', () => {
  // Window, then the part of it left free for the helicopter.
  const cases = { desktop: [1280, 800, 1240, 480], portrait: [375, 812, 375, 420], narrow: [320, 900, 320, 480], landscape: [812, 375, 480, 290] };
  for (const [name, [winW, winH, w, h]] of Object.entries(cases)) {
    const focal = winH / 2 / Math.tan((showroomFov(winW, winH) * Math.PI) / 360);
    it(`fits every type in a ${name} window without backing into anything`, () => {
      for (const spec of [AIRCRAFT, HEAVY, FAST, STUNT]) {
        const d = showroomDistance(spec, focal, w, h);
        const reach = showroomReach(spec);
        expect((reach * focal) / Math.sqrt(d * d - reach * reach)).toBeLessThan(w / 2);
        expect(d).toBeLessThan(showroomRoom(world));
      }
    });
    it(`shows the Heavy bigger in a ${name} window`, () => {
      const size = (s: typeof HEAVY) => showroomReach(s) / showroomDistance(s, focal, w, h);
      expect(size(HEAVY)).toBeGreaterThan(size(AIRCRAFT) * 1.08);
    });
  }
});
