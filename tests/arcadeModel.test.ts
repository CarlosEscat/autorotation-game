import { describe, expect, it } from 'vitest';
import { ARCADE_TUNING, ArcadeInput, ArcadeSurroundings, newArcadeMotion, stepArcade } from '../src/sim/arcadeModel';
import { AIRCRAFT_TYPES, AircraftId } from '../src/sim/aircraft';
import { SIM_DT, trimmedState } from '../src/sim/flightModel';
import { hlen, v3 } from '../src/sim/vec';

const FLAT: ArcadeSurroundings = { surface: () => 0, isWater: () => false, topNear: () => -Infinity };
const IDLE: ArcadeInput = { forward: 0, turn: 0, climb: 0 };

function fly(agl: number, surroundings = FLAT, id: AircraftId = 'light') {
  const A = AIRCRAFT_TYPES[id].spec;
  const s = trimmedState({ x: 0, y: agl + A.skidHeight, z: 0, yaw: 0, airspeed: 0, wind: v3(), aircraft: A });
  const m = newArcadeMotion();
  const go = (input: Partial<ArcadeInput>, seconds: number, each?: () => boolean | void) => {
    for (let n = Math.round(seconds / SIM_DT); n > 0; n--) {
      stepArcade(s, m, { ...IDLE, ...input }, ARCADE_TUNING[id], surroundings, SIM_DT);
      if (each?.()) return;
    }
  };
  return { s, m, go };
}

describe('arcade flight model', () => {
  it('letting go stops and holds height', () => {
    const inputs: Partial<ArcadeInput>[] = [
      { forward: 1 }, { forward: -1 }, { turn: 1 }, { climb: 1 }, { climb: -1 },
      { forward: 1, turn: -1 }, { forward: 1, climb: 1, turn: 1 }, { forward: -1, climb: -1 },
    ];
    for (const id of ['light', 'heavy', 'fast', 'stunt'] as const)
      for (const input of inputs) {
        const { s, go } = fly(100, FLAT, id);
        go(input, 2);
        go({}, 4);
        expect(s.groundSpeed).toBeLessThan(0.3);
        const y = s.pos.y;
        go({}, 5);
        expect(Math.abs(s.pos.y - y)).toBeLessThan(0.2);
      }
  });

  it('forward follows the nose', () => {
    const { s, go } = fly(50);
    go({ forward: 1 }, 1);
    expect(s.vel.z).toBeLessThan(-5);
    expect(Math.abs(s.vel.x)).toBeLessThan(0.01);
  });

  it('turn +1 turns right, also in a hover', () => {
    const { s, go } = fly(50);
    go({ turn: 1 }, 1);
    expect(s.heading).toBeGreaterThan(60);
    expect(s.heading).toBeLessThan(90);
    expect(hlen(s.pos)).toBeLessThan(0.01);
  });

  it('holding down lands softly from any height', () => {
    for (const agl of [5, 60, 450]) {
      const { s, go } = fly(agl);
      let sink = 0;
      go({ climb: -1 }, 90, () => {
        if (s.agl <= 0.001) return true;
        sink = -s.vel.y;
      });
      expect(s.agl).toBeLessThanOrEqual(0.001);
      expect(sink).toBeLessThan(1.2);
    }
  });

  it('down near the ground limits forward speed', () => {
    const { s, go } = fly(100);
    go({ forward: 1 }, 5);
    s.pos.y = 10 + s.aircraft.skidHeight;
    let touched = false;
    // The ground avoidance keeps it up while it is fast; it must still slow, settle and touch gently.
    go({ forward: 1, climb: -1 }, 40, () => (touched = s.agl <= 0.001));
    expect(touched).toBe(true);
    expect(s.groundSpeed).toBeLessThan(3);
  });

  it('climbs over what is ahead, even holding down', () => {
    const wall: ArcadeSurroundings = { ...FLAT, topNear: (_x, z, r) => (z - r < -200 && z + r > -220 ? 40 : -Infinity) };
    const { s, go } = fly(20, wall);
    let lowest = Infinity;
    go({ forward: 1, climb: 0 }, 12, () => void (s.pos.z < -200 && s.pos.z > -220 && (lowest = Math.min(lowest, s.agl))));
    expect(lowest).toBeGreaterThan(40);
    expect(lowest).toBeLessThan(Infinity);

    const fast = fly(60, wall);
    lowest = Infinity;
    fast.go({ forward: 1, climb: -1 }, 12, () => void (fast.s.pos.z < -200 && fast.s.pos.z > -220 && (lowest = Math.min(lowest, fast.s.agl))));
    expect(lowest).toBeGreaterThan(40);
  });

  it('stays above water', () => {
    const { s, go } = fly(40, { ...FLAT, isWater: () => true });
    go({ climb: -1 }, 30);
    expect(s.agl).toBeCloseTo(1, 1);
  });

  it('stops at the map edge and ceiling, still controllable', () => {
    const { s, go } = fly(50);
    go({ forward: 1 }, 120);
    expect(hlen(s.pos)).toBeLessThanOrEqual(1400.01);
    go({ forward: -1 }, 5);
    expect(hlen(s.pos)).toBeLessThan(1390);
    go({ climb: 1 }, 120);
    expect(s.pos.y).toBeLessThanOrEqual(800);
    go({ climb: -1 }, 5);
    expect(s.pos.y).toBeLessThan(790);
  });

  it('banks into a turn with a healthy rotor', () => {
    const { s, go } = fly(50);
    go({ forward: 1, turn: 1 }, 1, () => void expect(s.rpmPct).toBeCloseTo(100, 5));
    expect(s.roll).toBeGreaterThan(0.2);
  });
});
