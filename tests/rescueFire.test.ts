import { describe, expect, it } from 'vitest';
import { HELIPAD, RESCUE, RESCUE_SPOTS, RescueRun, bankRescue, fireAt, normalizeRescue, rescueConfig } from '../src/game/rescue';
import { FlightSession } from '../src/game/session';
import { HEAVY } from '../src/sim/aircraft';
import { ARCADE_TUNING } from '../src/sim/arcadeModel';
import { SIM_DT, trimmedState } from '../src/sim/flightModel';
import { ControlInputs, neutralControls } from '../src/sim/state';
import { clamp, v3, wrapAngle } from '../src/sim/vec';
import { createWorld } from '../src/world/world';

const world = createWorld();
const far = trimmedState({ x: 0, y: 200, z: -1300, yaw: 0, airspeed: 0, wind: v3() });
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const douse = (run: RescueRun, n: number) => run.fire!.cells.filter((c) => c.heat > 0).slice(0, n).forEach((c) => (c.heat = 0));
const step = (run: RescueRun, seconds = 0.01) => {
  for (let t = 0; t < seconds - 1e-9; t += 0.01) run.step(far, false, 0.01);
  return run.events.splice(0);
};

describe('fires in a rescue run', () => {
  it('burn for the heavy only, in six sections, clear of everyone waiting', () => {
    for (const id of ['light', 'fast', 'stunt'] as const) expect(new RescueRun(1, id).fire).toBeNull();
    for (let seed = 0; seed < 200; seed++) {
      const run = new RescueRun(seed, 'heavy');
      expect(run.fire!.burning).toBe(6);
      for (const p of run.waiting) for (const c of run.fire!.cells) expect(apart(p, c)).toBeGreaterThan(40);
      // The same people wait in the same places as for any other helicopter.
      expect(run.waiting).toEqual(new RescueRun(seed, 'light').waiting);
    }
  });

  it('never burn in the lake or among trees, whichever spot and direction', () => {
    for (const p of RESCUE_SPOTS)
      for (let a = 0; a < Math.PI; a += 0.2)
        for (const c of fireAt(p, a)) {
          expect(world.surfaceAt(c.x, c.z)).not.toBe('water');
          expect(world.obstaclesNear(c.x, c.z, 1)).toEqual([]);
        }
  });

  it('pay 10 points and 3 seconds a section, and 100 more for the whole fire', () => {
    const run = new RescueRun(1, 'heavy');
    run.timeLeft = 50;
    douse(run, 1);
    expect(step(run)).toEqual([{ type: 'fire', points: 10, seconds: 3, full: false, out: false }]);
    expect([run.score, run.timeLeft]).toEqual([10, 53]);
    expect(step(run)).toEqual([]);
    douse(run, 2);
    expect(step(run)).toEqual([{ type: 'fire', points: 20, seconds: 6, full: false, out: false }]);
    douse(run, 3);
    expect(step(run)).toEqual([{ type: 'fire', points: 130, seconds: 9, full: false, out: true }]);
    expect([run.score, run.timeLeft, run.sectionsOut, run.firesOut]).toEqual([160, 68, 6, 1]);
  });

  it('start again elsewhere once the smoke has cleared', () => {
    for (let seed = 0; seed < 50; seed++) {
      const run = new RescueRun(seed, 'heavy'), first = run.fire!;
      douse(run, 6);
      step(run);
      step(run, RESCUE.fireGap - 0.5);
      expect(run.fire).toBe(first);
      step(run, 1);
      expect(run.fire!.burning).toBe(6);
      expect(apart(run.fire!.cells[0], first.cells[0])).toBeGreaterThan(40);
    }
  });

  it('pay nothing once the run is over, and keep what was earned after a crash', () => {
    const run = new RescueRun(1, 'heavy');
    douse(run, 2);
    step(run);
    run.crash('a tree');
    douse(run, 4);
    step(run);
    expect(run.report()).toMatchObject({ score: 20, ended: 'crash' });
  });

  it('have an arrow until they are out', () => {
    const run = new RescueRun(1, 'heavy');
    expect(run.guide(far).map((g) => g.kind)).toEqual(['person', 'fire']);
    douse(run, 6);
    expect(run.guide(far).map((g) => g.kind)).toEqual(['person']);
  });

  it('putting out a section retires the hint', () => {
    const save = normalizeRescue({});
    bankRescue(save, { score: 0, rescued: 0, sectionsOut: 0 });
    expect(save.fireHintSeen).toBe(false);
    bankRescue(save, { score: 10, rescued: 0, sectionsOut: 1 });
    expect(normalizeRescue(save).fireHintSeen).toBe(true);
  });
});

/** Fights fires and nothing else, refilling at the lake when dry. `skill` 0..1 sets its speed and how long it dawdles. */
function firefighter(seed: number, skill: number, limit = 900) {
  const run = new RescueRun(seed, 'heavy');
  const flight = new FlightSession(world, rescueConfig(run, true));
  flight.fire = run.fire;
  let filling = false;
  while (!run.over && flight.state.time < limit) {
    const s = flight.state, c: ControlInputs = neutralControls();
    if (flight.water === 0) filling = true;
    if (flight.waterLevel === 1) filling = false;
    const cell = run.fire!.nearestBurning(s.pos.x, s.pos.z);
    // The near shore of the lake, clear of the helipad.
    const shore = Math.atan2(s.pos.x - HELIPAD.x, s.pos.z - HELIPAD.z);
    const to = filling || !cell ? { x: HELIPAD.x + Math.sin(shore) * 110, z: HELIPAD.z + Math.cos(shore) * 110 } : cell;
    const d = apart(s.pos, to);
    const bearing = -wrapAngle(Math.atan2(s.pos.x - to.x, s.pos.z - to.z) - s.yaw);
    const stop = s.groundSpeed ** 2 / (2 * ARCADE_TUNING.heavy.brake) + s.groundSpeed * (1.2 - 0.8 * skill) + 2;
    const close = d < 4;
    c.cyclicPitch = close || d < stop || (Math.abs(bearing) > 0.5 && d > 4) ? 0 : d < 30 ? -0.2 : -(0.45 + 0.5 * skill);
    c.cyclicRoll = close ? 0 : clamp(bearing * 2, -1, 1);
    c.climb = filling && d < 30 && s.agl > 4 ? -1 : 0;
    c.dropWater = !filling && !!cell && d < 6 && s.groundSpeed < 6;
    flight.step(c, SIM_DT);
    for (const e of flight.events.splice(0)) if (e.type === 'bump') run.bump();
    run.step(flight.state, true, SIM_DT);
    flight.fire = run.fire;
  }
  return { run, seconds: flight.state.time };
}

describe('whole runs of firefighting', () => {
  it('hovering over the middle puts out the whole fire on one tank', () => {
    const run = new RescueRun(3, 'heavy');
    const flight = new FlightSession(world, { ...rescueConfig(run, true), altitudeFt: 60 });
    const mid = run.fire!.cells.reduce((t, c) => ({ x: t.x + c.x / 6, z: t.z + c.z / 6 }), { x: 0, z: 0 });
    Object.assign(flight.state.pos, mid, { y: world.heightAt(mid.x, mid.z) + 20 });
    flight.fire = run.fire;
    for (let t = 0; t < 9; t += SIM_DT) flight.step({ ...neutralControls(), dropWater: true }, SIM_DT);
    expect(run.fire!.burning).toBe(0);
  });

  it('fires can be put out with real water, and firefighting alone does not last for ever', () => {
    const line = (r: ReturnType<typeof firefighter>) => `${Math.round(r.seconds)}s/${r.run.firesOut}/${r.run.score}${r.run.over ? '' : '!'}`;
    const seeds = [1, 2, 3, 4, 5];
    const slow = seeds.map((n) => firefighter(n, 0)), good = seeds.map((n) => firefighter(n, 1));
    console.log('slow', slow.map(line).join(' '), '| good', good.map(line).join(' '));
    for (const r of slow) expect(r.run.firesOut).toBeGreaterThanOrEqual(1);
    for (const r of [...slow, ...good]) expect(r.run.over).toBe(true);
    expect(HEAVY.waterCapacity).toBeGreaterThan(6 * RESCUE.waterPerSection);
  }, 60_000);
});
