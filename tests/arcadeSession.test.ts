import { describe, expect, it } from 'vitest';
import { checkObstacleStrike } from '../src/game/landing';
import { DEFAULT_CONFIG, FlightConfig, FlightSession } from '../src/game/session';
import { SIM_DT } from '../src/sim/flightModel';
import { ControlInputs, neutralControls } from '../src/sim/state';
import { LAKE, createWorld } from '../src/world/world';

const world = createWorld();
const arcade = (cfg: Partial<FlightConfig> = {}) =>
  new FlightSession(world, { ...DEFAULT_CONFIG, controls: 'arcade', difficulty: 'easy', freeFlight: true, failureDelay: 1e9, airspeedKt: 0, windKt: 0, altitudeFt: 100, ...cfg });
const MEADOW = { x: -380, z: 360, yaw: 0 };

function hold(f: FlightSession, c: Partial<ControlInputs>, seconds: number) {
  const events: string[] = [];
  for (let n = Math.round(seconds / SIM_DT); n > 0; n--) {
    f.step({ ...neutralControls(), ...c });
    events.push(...f.events.splice(0).map((e) => e.type));
  }
  return events;
}

describe('arcade flights', () => {
  it('are off by default: climb does nothing on the real flight model', () => {
    const a = new FlightSession(world, DEFAULT_CONFIG), b = new FlightSession(world, DEFAULT_CONFIG);
    expect(a.arcade).toBe(false);
    hold(a, {}, 6);
    hold(b, { climb: 1 }, 6);
    expect(b.state).toEqual(a.state);
  });

  it('reads the stick: forward is forward cyclic, turning is bank or pedal', () => {
    const f = arcade({ start: MEADOW });
    hold(f, { cyclicPitch: -1 }, 1);
    expect(f.state.vel.z).toBeLessThan(-5);
    const heading = (c: Partial<ControlInputs>) => {
      const g = arcade({ start: MEADOW });
      hold(g, c, 0.5);
      return g.state.heading;
    };
    expect(heading({ pedal: 1 })).toBeCloseTo(heading({ cyclicRoll: 1 }), 5);
    expect(heading({ pedal: 1, cyclicRoll: 1 })).toBeCloseTo(heading({ cyclicRoll: 1 }), 5);
    expect(heading({ cyclicRoll: 1 })).toBeGreaterThan(5);
  });

  it('lands on its skids once and lifts off again', () => {
    const f = arcade({ start: MEADOW });
    const events = hold(f, { climb: -1 }, 20);
    expect(f.onSkids).toBe(true);
    expect(events.filter((e) => e === 'touchdown')).toHaveLength(1);
    hold(f, { climb: 1 }, 1);
    expect(f.onSkids).toBe(false);
    expect(f.state.agl).toBeGreaterThan(3);
    expect(f.crashed).toBe(false);
  });

  it('hovers over the lake without landing, and the heavy refills there', () => {
    const f = arcade({ aircraft: 'heavy', start: { x: LAKE.x + 70, z: LAKE.z, yaw: 0 } });
    f.water = 0;
    hold(f, { climb: -1 }, 25);
    expect(f.onSkids).toBe(false);
    expect(f.crashed).toBe(false);
    expect(f.water).toBeGreaterThan(1000);
  });

  it('wind does not move it', () => {
    const f = arcade({ start: MEADOW, windKt: 15 });
    const { x, y, z } = f.state.pos;
    hold(f, {}, 10);
    expect(Math.hypot(f.state.pos.x - x, f.state.pos.y - y, f.state.pos.z - z)).toBeLessThan(0.01);
  });
});

describe('unguarded arcade flights', () => {
  const forest = world.obstacles.find((o) => o.kind === 'tree' && world.obstaclesNear(o.x, o.z, 45).length === 1)!;
  const flight = (cfg: Partial<FlightConfig>) => arcade({ guard: 'none', start: MEADOW, ...cfg });

  it('crash when flown fast into a tree, which a guarded flight climbs over', () => {
    const start = { x: forest.x, z: forest.z + 45, yaw: 0 };
    const f = flight({ start }), guarded = arcade({ start });
    f.state.pos.y = guarded.state.pos.y = forest.base + forest.height * 0.6; // level with its crown, clear of the slope
    expect(hold(f, { cyclicPitch: -1 }, 5)).toContain('crash');
    expect(f.crashReason).toMatch(/tree/);
    hold(guarded, { cyclicPitch: -1 }, 5);
    expect(guarded.crashed).toBe(false);
  });

  it('crash when dived into the ground with the stick held forward', () => {
    const f = flight({});
    hold(f, { cyclicPitch: -1 }, 2);
    hold(f, { cyclicPitch: -1, climb: -1 }, 8);
    expect(f.crashReason).toMatch(/^Flew into the ground at \d+ kt$/);
    hold(f, {}, 6);
    expect(f.result?.outcome).toBe('crash');
  });

  it('crash into the lake at speed', () => {
    const f = flight({ start: { x: LAKE.x, z: LAKE.z + 100, yaw: 0 }, altitudeFt: 40 });
    hold(f, { cyclicPitch: -1, climb: -1 }, 8);
    expect(f.crashReason).toMatch(/water/);
  });

  it('still land safely from full speed when the stick is let go', () => {
    const f = flight({});
    hold(f, { cyclicPitch: -1 }, 2);
    hold(f, { climb: -1 }, 20);
    expect(f.onSkids).toBe(true);
    expect(f.crashed).toBe(false);
  });

  it('only bump when they touch something slowly', () => {
    const f = flight({ start: { x: forest.x, z: forest.z - 6.8, yaw: 0 }, altitudeFt: 6 });
    expect(hold(f, { climb: 1 }, 2)).toContain('bump');
    expect(f.crashed).toBe(false);
  });

  it('may push forward on the ground, or low over the lake, without blowing up', () => {
    const f = flight({});
    hold(f, { climb: -1 }, 20);
    hold(f, { cyclicPitch: -1 }, 3);
    expect(f.crashed).toBe(false);
    expect(f.state.groundSpeed).toBeLessThan(7);
    const g = flight({ start: { x: LAKE.x, z: LAKE.z + 60, yaw: 0 } });
    hold(g, { climb: -1 }, 25);
    hold(g, { cyclicPitch: -1 }, 2);
    expect(g.crashed).toBe(false);
  });
});

describe('ground-guarded flights', () => {
  // A lone tree, and a way in with no rising ground before or beyond it: a hillside would lift the helicopter over it.
  const crown = (o: (typeof world.obstacles)[number]) => o.base + o.height * 0.7;
  const { forest, yaw } = world.obstacles
    .filter((o) => o.kind === 'tree' && world.obstaclesNear(o.x, o.z, 30).length === 1)
    .flatMap((o) => Array.from({ length: 12 }, (_, k) => ({ forest: o, yaw: (k * Math.PI) / 6 })))
    .find(({ forest: o, yaw }) => Array.from({ length: 14 }, (_, k) => 30 - k * 10).every((d) => world.heightAt(o.x + Math.sin(yaw) * d, o.z + Math.cos(yaw) * d) < crown(o) - 6))!;
  const flight = (cfg: Partial<FlightConfig>) => arcade({ guard: 'ground', start: MEADOW, ...cfg });

  it('crash when flown fast into a tree', () => {
    const f = flight({ start: { x: forest.x + Math.sin(yaw) * 30, z: forest.z + Math.cos(yaw) * 30, yaw } });
    f.state.pos.y = crown(forest);
    expect(hold(f, { cyclicPitch: -1 }, 5)).toContain('crash');
    expect(f.crashReason).toMatch(/tree/);
  });

  it('only bump when they touch a tree slowly', () => {
    const f = flight({ start: { x: forest.x, z: forest.z - 6.8, yaw: 0 }, altitudeFt: 6 });
    expect(hold(f, { climb: 1 }, 2)).toContain('bump');
    expect(f.crashed).toBe(false);
  });

  it('never crash by diving at the ground or the lake', () => {
    for (const start of [MEADOW, { x: LAKE.x, z: LAKE.z + 100, yaw: 0 }]) {
      const f = flight({ start });
      hold(f, { cyclicPitch: -1 }, 1);
      hold(f, { cyclicPitch: -1, climb: -1 }, 3);
      expect(f.crashReason).toBeNull();
    }
  });

  it('crash in a loop begun too low', () => {
    const f = flight({ aircraft: 'stunt', altitudeFt: 15 });
    expect(f.startTrick('loop')).toBe(true);
    hold(f, {}, 6);
    expect(f.crashReason).toBe('Too low for a loop');
  });
});

describe('arcade bumps', () => {
  const tree = world.obstacles.find((o) => o.kind === 'tree' && world.obstaclesNear(o.x, o.z, 45).length === 1)!;

  it('has a lone tree to test with', () => expect(tree).toBeDefined());

  it('frees a tail stuck in a tree within a second', () => {
    const f = arcade({ start: { x: tree.x, z: tree.z - 6.8, yaw: 0 }, altitudeFt: 6 });
    expect(checkObstacleStrike(f.state, world)).not.toBeNull();
    const events = hold(f, {}, 1);
    expect(events).toContain('bump');
    expect(checkObstacleStrike(f.state, world)).toBeNull();
    expect(f.crashed).toBe(false);
  });

  it('bounces off a treetop instead of settling in it, one bump a second at most', () => {
    const f = arcade({ start: { x: tree.x + 0.5, z: tree.z, yaw: 0 }, altitudeFt: 80 });
    const bumps: number[] = [];
    for (let n = 0; n < 20 / SIM_DT; n++) {
      f.step({ ...neutralControls(), climb: -1 });
      for (const e of f.events.splice(0)) if (e.type === 'bump') bumps.push(f.state.time);
    }
    expect(bumps.length).toBeGreaterThan(0);
    bumps.slice(1).forEach((t, i) => expect(t - bumps[i]).toBeGreaterThanOrEqual(0.99));
    hold(f, {}, 1);
    expect(checkObstacleStrike(f.state, world)).toBeNull();
    expect(f.crashed).toBe(false);
  });
});
