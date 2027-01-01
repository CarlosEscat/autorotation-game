import { describe, expect, it } from 'vitest';
import { FAREWELL, farewellPose } from '../src/game/farewell';
import { HELICOPTER_IDS, AIRCRAFT_TYPES, UFO } from '../src/sim/aircraft';

const wreck = { x: 100, y: 20, z: -50 };
const times = Array.from({ length: FAREWELL.seconds * 30 + 1 }, (_, i) => i / 30);

describe('the farewell of the visitor', () => {
  it('starts as the wreck lies, never sinks, and ends far up in the sky', () => {
    const heli = { x: 112, y: 25, z: -40 }, path = times.map((t) => farewellPose(t, wreck, heli));
    expect(path[0]).toMatchObject({ ...wreck, level: 0, turned: 0 });
    for (let i = 1; i < path.length; i++) expect(path[i].y).toBeGreaterThanOrEqual(path[i - 1].y - 1e-9);
    expect(path[path.length - 1].y - wreck.y).toBeGreaterThan(300);
    expect(path[path.length - 1].level).toBe(1);
  });

  it('goes once round the helicopter, smoothly, and never touches it', () => {
    const widest = Math.max(...HELICOPTER_IDS.map((id) => AIRCRAFT_TYPES[id].spec.rotorRadius)) + UFO.rotorRadius;
    // Anywhere in the ring: near the wreck, and across from it; high or low.
    for (const away of [12, 20, 30]) for (const up of [2, 10]) {
      const heli = { x: wreck.x + away, y: wreck.y + up, z: wreck.z }, path = times.map((t) => farewellPose(t, wreck, heli));
      expect(path[path.length - 1].turned).toBeCloseTo(Math.PI * 2);
      path.forEach((p, i) => {
        const apart = Math.hypot(p.x - heli.x, p.y - heli.y, p.z - heli.z);
        expect(apart).toBeGreaterThan(Math.min(away, widest) - 1e-6);
        if (i && times[i] < FAREWELL.leaveAt) expect(Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y, p.z - path[i - 1].z)).toBeLessThan(2);
      });
    }
  });
});
