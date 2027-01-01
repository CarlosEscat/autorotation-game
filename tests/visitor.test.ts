import { describe, expect, it } from 'vitest';
import { FlightSession } from '../src/game/session';
import { RESCUE } from '../src/game/rescue';
import { VISITOR, VisitorMission, signal, visitorConfig } from '../src/game/visitor';
import { ARCADE_TUNING } from '../src/sim/arcadeModel';
import { AircraftId, HELICOPTER_IDS } from '../src/sim/aircraft';
import { SIM_DT } from '../src/sim/flightModel';
import { HelicopterState, neutralControls } from '../src/sim/state';
import { clamp } from '../src/sim/vec';
import { createWorld } from '../src/world/world';

const world = createWorld();
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const HOLD = RESCUE.holdSeconds + 0.1;

/** A mission and a state to put anywhere, for the rules alone. */
function mission(seed = 1, aircraft: AircraftId = 'light') {
  const m = new VisitorMission(seed, aircraft);
  const s = new FlightSession(world, visitorConfig(m)).state;
  const go = (p: { x: number; z: number }, seconds = HOLD, agl = 5) => {
    Object.assign(s.pos, { x: p.x, z: p.z });
    Object.assign(s, { agl, groundSpeed: 0 });
    for (let t = 0; t < seconds; t += SIM_DT) m.step(s, true, SIM_DT);
  };
  const types = () => m.events.splice(0).map((e) => e.type);
  return { m, s, go, types };
}

describe('the places of the mission', () => {
  it('hides the wreck far from the start, with three cells around it', () => {
    const wrecks = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      const { start, wreck, cells } = new VisitorMission(seed, 'light');
      wrecks.add(`${wreck.x},${wreck.z}`);
      expect(apart(start, wreck)).toBeGreaterThanOrEqual(VISITOR.wreckFrom);
      expect(new Set(cells.map((c) => `${c.x},${c.z}`)).size).toBe(3);
      for (const c of cells) {
        expect(apart(c, wreck)).toBeGreaterThanOrEqual(VISITOR.cellFrom);
        expect(apart(c, wreck)).toBeLessThanOrEqual(VISITOR.cellTo);
      }
    }
    expect(wrecks.size).toBeGreaterThan(8);
  });

  it('starts parked at the airport, out of sight of the wreck', () => {
    const { m, s } = mission();
    expect(s.agl).toBeLessThan(1);
    expect(s.groundSpeed).toBe(0);
    expect(apart(s.pos, m.wreck)).toBeGreaterThan(VISITOR.sight * 2);
  });
});

describe('the signal', () => {
  const at = { x: 0, z: -500 };
  const from = (z: number, yaw: number) => signal({ pos: { x: 0, y: 0, z }, yaw }, at);
  it('grows closer to the wreck, and with the nose toward it', () => {
    expect(from(0, 0)).toBeGreaterThan(from(300, 0));
    expect(from(-300, 0)).toBeGreaterThan(from(0, 0));
    for (const yaw of [0.5, 1, 1.5, 2, 2.5, 3]) expect(from(0, yaw)).toBeLessThan(from(0, yaw - 0.5));
    expect(from(0, 0.7)).toBeCloseTo(from(0, -0.7));
  });

  it('changes by at least a bar and a half between facing it and facing away, from anywhere it can be, and never dies', () => {
    for (const z of [0, 300, 600]) expect(from(z, 0) - from(z, Math.PI)).toBeGreaterThan(0.3);
    expect(from(2000, Math.PI)).toBeGreaterThan(0);
    expect(from(-500, 0)).toBeLessThanOrEqual(1);
  });
});

describe('the steps of the mission', () => {
  it('goes from search to pilot to cells, in any order, and back to the wreck', () => {
    const { m, go, types } = mission();
    expect(m.phase).toBe('search');
    go(m.cells[1]); // not yet: nobody has said what they are
    expect([m.aboard, m.cells.length]).toEqual([0, 3]);
    go(m.wreck);
    expect(m.phase).toBe('cells');
    expect(types()).toEqual(['found', 'pilot']);
    go(m.cells[2]);
    go(m.cells[0]);
    expect([m.phase, m.aboard]).toEqual(['cells', 2]);
    go(m.cells[0]);
    expect([m.phase, m.aboard]).toEqual(['return', 3]);
    go(m.wreck);
    expect(m.phase).toBe('won');
    expect(types()).toEqual(['cell', 'cell', 'cell', 'won']);
  });

  it('takes nobody aboard too high or too fast', () => {
    const { m, s, go } = mission();
    go(m.wreck, HOLD, 12);
    expect([m.phase, m.blocked]).toEqual(['pilot', 'high']);
    s.agl = 5;
    s.groundSpeed = 9;
    m.step(s, true, SIM_DT);
    expect(m.blocked).toBe('fast');
  });

  it('shows no arrow while searching, until it is close or a good while has gone', () => {
    const { m, s, go } = mission();
    m.step(s, true, SIM_DT);
    expect(m.guide(s)).toEqual([]);
    go({ x: m.start.x, z: m.start.z }, VISITOR.arrowAfter - 1);
    expect(m.guide(s)).toEqual([]);
    go({ x: m.start.x, z: m.start.z }, 2);
    expect(m.guide(s).map((g) => g.kind)).toEqual(['ship']);
    const near = mission();
    near.go({ x: near.m.wreck.x + VISITOR.arrowWithin - 5, z: near.m.wreck.z }, SIM_DT);
    expect(near.m.guide(near.s).map((g) => g.kind)).toEqual(['ship']);
    near.go(near.m.wreck);
    expect(near.m.guide(near.s).map((g) => g.kind)).toEqual(['cell', 'cell', 'cell']);
  });
});

describe('how the mission ends', () => {
  it('runs out of time once, and the clock waits for the first input', () => {
    const { m, s, types } = mission();
    for (let t = 0; t < 5; t += SIM_DT) m.step(s, false, SIM_DT);
    expect(m.timeLeft).toBe(VISITOR.seconds);
    for (let t = 0; t < VISITOR.seconds + 2; t += SIM_DT) m.step(s, true, SIM_DT);
    expect([m.phase, m.timeLeft, m.crashReason]).toEqual(['lost', 0, null]);
    m.crash('Hit a tree');
    expect(m.crashReason).toBeNull();
    expect(types().filter((e) => e === 'lost')).toHaveLength(1);
  });

  it('a crash loses it, and a bump costs three seconds', () => {
    const { m, types } = mission();
    m.bump();
    expect(m.timeLeft).toBe(VISITOR.seconds - 3);
    m.crash('Hit a tree');
    expect([m.phase, m.crashReason]).toEqual(['lost', 'Hit a tree']);
    expect(types()).toEqual(['bump', 'lost']);
  });

  it('a last delivery as the clock reaches zero still wins', () => {
    const ready = () => {
      const { m, s, go } = mission();
      go(m.wreck);
      while (m.cells.length) go(m.cells[0]);
      go(m.wreck, SIM_DT / 2); // the first step of the delivery
      return { m, step: () => m.step(s, true, SIM_DT) };
    };
    let steps = 0;
    for (const t = ready(); t.m.phase !== 'won'; steps++) t.step();
    const { m, step } = ready();
    for (let n = 1; n < steps; n++) step();
    expect(m.phase).toBe('return');
    m.timeLeft = SIM_DT / 2;
    step();
    expect(m.phase).toBe('won');
  });
});

/** Turns on the spot to where the signal is strongest, flies there, then follows the arrows. */
function pilot(s: HelicopterState, m: VisitorMission, memory: { turned: number; best: number; yaw: number }) {
  const c = neutralControls(), t = ARCADE_TUNING.light;
  const to = m.guide(s)[0];
  if (!to) {
    c.climb = s.agl < 12 ? 1 : 0;
    if (memory.turned < 2 * Math.PI) {
      const v = signal(s, m.wreck);
      if (v > memory.best) Object.assign(memory, { best: v, yaw: s.yaw });
      memory.turned += 0.7 * t.turnHover * SIM_DT;
      c.cyclicRoll = 0.7;
      return c;
    }
    const off = Math.atan2(Math.sin(s.yaw - memory.yaw), Math.cos(s.yaw - memory.yaw));
    c.cyclicRoll = clamp(off * 2, -1, 1);
    c.cyclicPitch = Math.abs(off) < 0.3 ? -0.6 : 0;
    return c;
  }
  const d = to.distance, stop = s.groundSpeed ** 2 / (2 * t.brake) + s.groundSpeed * 0.8 + 4;
  c.cyclicPitch = d < 5 || (Math.abs(to.bearing) > 0.6 && d > 6) || d < stop ? 0 : d < 30 ? -0.2 : -0.7;
  c.cyclicRoll = d > 4 ? clamp(to.bearing * 2, -1, 1) : 0;
  c.climb = d < 30 && s.agl > 6 ? -1 : 0;
  return c;
}

/** Flies a mission with full guard, so the scripted pilot need not look out for trees; returns the time left, or null. */
function flown(seed: number, aircraft: AircraftId): number | null {
  const m = new VisitorMission(seed, aircraft), f = new FlightSession(world, { ...visitorConfig(m), guard: 'full' });
  const memory = { turned: 0, best: -1, yaw: 0 };
  while (m.phase !== 'won' && m.phase !== 'lost') {
    f.step(pilot(f.state, m, memory), SIM_DT);
    m.step(f.state, true, SIM_DT);
  }
  return m.phase === 'won' ? m.timeLeft : null;
}

describe('a careful pilot', () => {
  for (const id of HELICOPTER_IDS)
    it(`can win in the ${id}`, () => {
      const left = Array.from({ length: 20 }, (_, seed) => flown(seed, id));
      expect(left).not.toContain(null);
      const sorted = (left as number[]).sort((a, b) => a - b);
      // It reads the signal perfectly and never looks out for trees: people need far longer.
      expect(sorted[10]).toBeGreaterThan(VISITOR.seconds / 3);
    }, 60_000);
});

describe('the danger of the mission', () => {
  it('flying fast into a tree crashes, and loses it', () => {
    const m = new VisitorMission(3, 'light'), f = new FlightSession(world, visitorConfig(m));
    // A lone tree with level ground before it, which the ground guard would otherwise climb over.
    const { tree, yaw } = world.obstacles
      .filter((o) => o.kind === 'tree' && world.obstaclesNear(o.x, o.z, 30).length === 1)
      .flatMap((tree) => Array.from({ length: 12 }, (_, k) => ({ tree, yaw: (k * Math.PI) / 6 })))
      .find(({ tree: o, yaw }) => Array.from({ length: 14 }, (_, k) => 30 - k * 10).every((d) => world.heightAt(o.x + Math.sin(yaw) * d, o.z + Math.cos(yaw) * d) < o.base + o.height * 0.6 - 6))!;
    Object.assign(f.state.pos, { x: tree.x + Math.sin(yaw) * 30, z: tree.z + Math.cos(yaw) * 30, y: tree.base + tree.height * 0.6 });
    f.state.yaw = yaw;
    for (let t = 0; t < 10 && !f.crashed; t += SIM_DT) f.step({ ...neutralControls(), cyclicPitch: -1 }, SIM_DT);
    expect(f.crashed).toBe(true);
    m.crash(f.crashReason!);
    m.step(f.state, true, SIM_DT);
    expect([m.phase, m.crashReason]).toEqual(['lost', f.crashReason]);
  });
});
