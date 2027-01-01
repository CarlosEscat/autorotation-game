import { describe, expect, it } from 'vitest';
import { HELIPAD, RESCUE, RESCUE_SPOTS, RescueRun, rescueConfig } from '../src/game/rescue';
import { HEAVY } from '../src/sim/aircraft';
import { trimmedState } from '../src/sim/flightModel';
import { HelicopterState } from '../src/sim/state';
import { v3 } from '../src/sim/vec';
import { LAKE, createWorld } from '../src/world/world';

const world = createWorld();
const DT = 1 / 120;
const PAD = { x: LAKE.x, z: LAKE.z };
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** A helicopter hovering low over a point. */
function over(p: { x: number; z: number }, o: Partial<HelicopterState> = {}): HelicopterState {
  return { ...trimmedState({ x: p.x, y: 0, z: p.z, yaw: 0, airspeed: 0, wind: v3() }), agl: 5, groundSpeed: 0, ...o };
}
const FAR = { x: 0, z: -1300 };
function wait(run: RescueRun, s: HelicopterState, seconds: number, input = true) {
  for (let n = Math.round(seconds / DT); n > 0; n--) run.step(s, input, DT);
  return run.events.splice(0);
}
const collect = (run: RescueRun, n = 1) => {
  for (let k = 0; k < n; k++) wait(run, over(run.waiting[0]), 1.6);
};
const deliver = (run: RescueRun) => wait(run, over(PAD), 1.6);

describe('rescue spots', () => {
  it('are open, flat, dry and within reach', () => {
    expect(RESCUE_SPOTS.length).toBeGreaterThanOrEqual(20);
    for (const p of RESCUE_SPOTS) {
      expect(dist(p, PAD)).toBeGreaterThanOrEqual(250);
      expect(dist(p, PAD)).toBeLessThanOrEqual(620);
      expect(['water', 'rough']).not.toContain(world.surfaceAt(p.x, p.z));
      expect(world.slopeAt(p.x, p.z)).toBeLessThanOrEqual(0.12);
      expect(world.obstaclesNear(p.x, p.z, RESCUE.ringRadius)).toEqual([]);
    }
  });
});

describe('rescue clock', () => {
  it('waits for the first input', () => {
    const run = new RescueRun(1);
    wait(run, over(FAR), 5, false);
    expect(run.timeLeft).toBe(90);
    wait(run, over(FAR), 1);
    wait(run, over(FAR), 1, false);
    expect(run.timeLeft).toBeCloseTo(88, 5);
  });

  it('ticks through the last ten seconds, ends once, and then nothing changes', () => {
    const run = new RescueRun(1);
    const events = wait(run, over(FAR), 91);
    expect(events.filter((e) => e.type === 'tick')).toHaveLength(10);
    expect(events.filter((e) => e.type === 'over')).toHaveLength(1);
    expect(run.over).toBe(true);
    expect(run.timeLeft).toBe(0);
    expect(wait(run, over(run.waiting[0]), 3)).toEqual([]);
    expect(run.aboard).toBe(0);
  });

  it('a bump costs three seconds, never below zero', () => {
    const run = new RescueRun(1);
    wait(run, over(FAR), 1);
    run.bump();
    expect(run.timeLeft).toBeCloseTo(86, 5);
    expect(run.events.splice(0)).toEqual([{ type: 'bump', seconds: 3 }]);
    wait(run, over(FAR), 85);
    run.bump();
    expect(run.timeLeft).toBe(0);
  });
});

describe('people', () => {
  it('starts with three, the first one near and straight ahead', () => {
    for (let seed = 0; seed < 50; seed++) {
      const run = new RescueRun(seed);
      expect(run.waiting).toHaveLength(3);
      const first = run.waiting[0];
      expect(dist(first, PAD)).toBeGreaterThanOrEqual(250);
      expect(dist(first, PAD)).toBeLessThanOrEqual(350);
      const { x, z, yaw } = run.start;
      expect(dist({ x, z }, PAD)).toBeCloseTo(30, 5);
      const [ahead] = run.guide(over({ x, z }, { yaw }));
      expect(dist(ahead, first)).toBe(0);
      expect(Math.abs(ahead.bearing)).toBeLessThan(0.01);
    }
  });

  it('a new one appears after each pickup, never two at one spot', () => {
    const run = new RescueRun(3);
    for (let k = 0; k < 12; k++) {
      collect(run);
      expect(run.waiting).toHaveLength(3);
      expect(new Set(run.waiting.map((p) => `${p.x},${p.z}`)).size).toBe(3);
      expect(new Set(run.waiting.map((p) => p.id)).size).toBe(3);
      deliver(run);
    }
  });

  it('climbs aboard after 1.5 s low and slow in the ring', () => {
    const run = new RescueRun(1);
    const p = run.waiting[0];
    wait(run, over(p), 1.4);
    expect(run.aboard).toBe(0);
    expect(run.hold!.kind).toBe('person');
    expect(run.hold!.progress).toBeCloseTo(1.4 / 1.5, 2);
    expect(wait(run, over(p), 0.2)).toEqual([{ type: 'pickup', seconds: 12, full: true }]);
    expect(run.aboard).toBe(1);
  });

  it('starts over when the helicopter leaves, climbs or speeds up', () => {
    for (const o of [{ agl: 9.5 }, { groundSpeed: 5.5 }, { pos: v3(FAR.x, 0, FAR.z) }]) {
      const run = new RescueRun(1);
      const p = run.waiting[0];
      wait(run, over(p), 1.4);
      wait(run, over(p, o), 0.1);
      expect(run.hold).toBeNull();
      wait(run, over(p), 1.4);
      expect(run.aboard).toBe(0);
    }
  });

  it('three fit aboard, no more', () => {
    const run = new RescueRun(1);
    collect(run, 3);
    expect(run.aboard).toBe(3);
    collect(run);
    expect(run.aboard).toBe(3);
    expect(run.hold).toBeNull();
  });
});

describe('scoring', () => {
  it('pays more for people delivered together', () => {
    for (const [n, points] of [[1, 100], [2, 250], [3, 450]]) {
      const run = new RescueRun(2);
      collect(run, n);
      run.events.length = 0;
      run.timeLeft = 50;
      expect(deliver(run)).toEqual([{ type: 'dropoff', people: n, points, seconds: 8 * n, full: false }]);
      expect([run.score, run.rescued, run.bestLoad, run.aboard]).toEqual([points, n, n, 0]);
    }
  });

  it('an empty helicopter gets nothing at the pad', () => {
    const run = new RescueRun(2);
    expect(deliver(run)).toEqual([]);
    expect(run.hold).toBeNull();
  });

  it('time bonuses shrink after every three delivered, down to four seconds', () => {
    const run = new RescueRun(4);
    const bonus: number[][] = [];
    for (let k = 0; k < 10; k++) {
      run.timeLeft = 90;
      const up = wait(run, over(run.waiting[0]), 1.6)[0] as { seconds: number };
      collect(run, 2);
      run.events.length = 0;
      const down = deliver(run)[0] as { seconds: number };
      bonus.push([up.seconds, down.seconds / 3]);
    }
    expect(bonus.slice(0, 5)).toEqual([[12, 8], [11, 7], [10, 6], [9, 5], [8, 4]]);
    expect(bonus[9]).toEqual([4, 4]);
  });
});

describe('the clock is never fuller than it began', () => {
  it('time won past the limit is lost, and the event says so', () => {
    const run = new RescueRun(1);
    run.timeLeft = 60;
    expect(wait(run, over(run.waiting[0]), 1.6)).toEqual([{ type: 'pickup', seconds: 12, full: false }]);
    expect(run.timeLeft).toBeCloseTo(70.4, 1);
    run.timeLeft = 85;
    expect(deliver(run)).toMatchObject([{ type: 'dropoff', seconds: 8, full: true }]);
    expect(run.timeLeft).toBeGreaterThan(89.8);
    expect(run.timeLeft).toBeLessThanOrEqual(RESCUE.maxSeconds);
  });
});

describe('guide', () => {
  const kinds = (n: number) => {
    const run = new RescueRun(1);
    collect(run, n);
    return run.guide(over(PAD)).map((g) => g.kind);
  };
  it('shows a person, then both, then only the pad', () => {
    expect(kinds(0)).toEqual(['person']);
    expect(kinds(1)).toEqual(['person', 'pad']);
    expect(kinds(2)).toEqual(['person', 'pad']);
    expect(kinds(3)).toEqual(['pad']);
  });
  it('points at the nearest person, positive to the right', () => {
    const run = new RescueRun(1);
    const p = run.waiting[2];
    const g = run.guide(over({ x: p.x - 50, z: p.z }))[0];
    expect(g.distance).toBeCloseTo(50, 5);
    expect(g.bearing).toBeCloseTo(Math.PI / 2, 5);
  });
});

it('the same seed gives the same people', () => {
  const people = (seed: number) => {
    const run = new RescueRun(seed);
    collect(run, 3);
    return run.waiting;
  };
  expect(people(7)).toEqual(people(7));
  expect(people(7)).not.toEqual(people(8));
});

describe('why nobody is climbing aboard', () => {
  const after = (run: RescueRun, s: HelicopterState) => {
    run.step(s, true, DT);
    return run.blocked;
  };
  it('says too high or too fast inside a ring, and nothing otherwise', () => {
    const run = new RescueRun(3);
    const p = run.waiting[0];
    expect(after(run, over(p, { agl: 19 }))).toBe('high');
    expect(after(run, over(p, { groundSpeed: 9 }))).toBe('fast');
    expect(after(run, over(p))).toBeNull();
    expect(after(run, over(FAR, { agl: 19 }))).toBeNull();
  });
  it('is quiet over a person when full, and over the pad with nobody aboard', () => {
    const run = new RescueRun(3);
    expect(after(run, over(PAD, { agl: 19 }))).toBeNull();
    collect(run, 3);
    expect(after(run, over(run.waiting[0], { agl: 19 }))).toBeNull();
    expect(after(run, over(PAD, { agl: 19 }))).toBe('high');
  });
});

describe('a crash', () => {
  const crashed = () => {
    const run = new RescueRun(2);
    collect(run, 2);
    deliver(run);
    collect(run, 1);
    run.events.length = 0;
    run.crash('Main rotor struck a tree');
    return run;
  };
  it('ends the run, keeps what was delivered and loses whoever was aboard', () => {
    const run = crashed();
    expect([run.score, run.rescued, run.aboard, run.over, run.ended, run.crashReason]).toEqual([250, 2, 0, true, 'crash', 'Main rotor struck a tree']);
    expect(run.events).toEqual([{ type: 'over' }]);
  });
  it('is final', () => {
    const run = crashed();
    run.events.length = 0;
    const left = run.timeLeft;
    run.crash('again');
    expect(deliver(run)).toEqual([]);
    expect([run.timeLeft, run.crashReason, run.score]).toEqual([left, 'Main rotor struck a tree', 250]);
  });
  it('cannot follow the end of the clock', () => {
    const run = new RescueRun(1);
    expect(run.ended).toBeNull();
    wait(run, over(FAR), 91);
    run.crash('late');
    expect([run.ended, run.crashReason, run.events]).toEqual(['time', null, []]);
  });
  it('is only possible once the player is past the protected runs', () => {
    expect(rescueConfig(new RescueRun(1), true).guard).toBe('full');
    expect(rescueConfig(new RescueRun(1), false).guard).toBe('ground');
  });
});

describe('different helicopters', () => {
  it('the heavy carries five, and a load of four or five is worth more', () => {
    const run = new RescueRun(1, 'heavy');
    collect(run, 6);
    expect(run.aboard).toBe(5);
    deliver(run);
    expect([run.score, run.report().fullLoads]).toEqual([1000, 1]);
    collect(run, 4);
    deliver(run);
    expect([run.score, run.report().fullLoads]).toEqual([1700, 1]);
  });
  it('the arrow carries four', () => {
    const run = new RescueRun(1, 'fast');
    collect(run, 5);
    expect(run.aboard).toBe(4);
    deliver(run);
    expect([run.score, run.report().fullLoads]).toEqual([700, 1]);
  });
  it('fly the run in the helicopter it was made for', () => {
    expect(rescueConfig(new RescueRun(1, 'fast'), false).aircraft).toBe('fast');
    expect(rescueConfig(new RescueRun(1), false).aircraft).toBe('light');
  });
  it('have room for the widest rotor anywhere inside a ring', () => {
    for (const p of [...RESCUE_SPOTS, HELIPAD]) expect(world.obstaclesNear(p.x, p.z, RESCUE.ringRadius + HEAVY.rotorRadius)).toEqual([]);
  });
});

describe('what a run is remembered for', () => {
  it('a full load is every seat taken', () => {
    const run = new RescueRun(1);
    collect(run, 3);
    deliver(run);
    collect(run, 2);
    deliver(run);
    expect(run.report()).toEqual({ score: 700, rescued: 5, fullLoads: 1, bumps: 0, tricks: 0, lastSecond: 0, ended: null });
  });
  it('a delivery counts as last-second by the time left before its bonus', () => {
    // The drop-off takes 1.5 s and happens on the first step after that.
    for (const [left, n] of [[4.9, 1], [5.1, 0]]) {
      const run = new RescueRun(1);
      collect(run, 1);
      run.timeLeft = left + 1.5;
      deliver(run);
      expect([run.rescued, run.report().lastSecond]).toEqual([1, n]);
    }
  });
  it('bumps and tricks count until the run is over', () => {
    const run = new RescueRun(1);
    run.bump();
    run.trickDone('loop');
    run.trickDone('rollLeft');
    run.crash('x');
    run.bump();
    run.trickDone('loop');
    expect(run.report()).toMatchObject({ bumps: 1, tricks: 2, score: 75, ended: 'crash' });
  });
  it('a roll scores 25 and a loop 50, at once', () => {
    const run = new RescueRun(1, 'stunt');
    for (const [kind, points, total] of [['rollLeft', 25, 25], ['rollRight', 25, 50], ['loop', 50, 100]] as const) {
      run.trickDone(kind);
      expect(run.score).toBe(total);
      expect(run.events.splice(0)).toEqual([{ type: 'trick', points }]);
    }
  });
  it('only the first ten tricks score, but all are counted', () => {
    const run = new RescueRun(1, 'stunt');
    for (let i = 0; i < 12; i++) run.trickDone('loop');
    expect(run.report()).toMatchObject({ score: 500, tricks: 12 });
    expect(run.events).toHaveLength(10);
  });
});
