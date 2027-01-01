import { describe, expect, it } from 'vitest';
import { RESCUE, RescueRun, rescueConfig } from '../src/game/rescue';
import { RescuePrompts, loadText } from '../src/game/rescuePrompts';
import { FlightSession } from '../src/game/session';
import { SIM_DT, trimmedState } from '../src/sim/flightModel';
import { neutralControls } from '../src/sim/state';
import { v3 } from '../src/sim/vec';
import { createWorld } from '../src/world/world';

const at = (x: number, y: number, z: number) => trimmedState({ x, y, z, yaw: 0, airspeed: 0, wind: v3() });

describe('first-run prompts', () => {
  it('ask to move, then change height, then hover in a ring, then fill the seats, then stop', () => {
    const run = new RescueRun(1), p = new RescuePrompts();
    const move = p.update(at(0, 10, 0), run, 'keyboard')!;
    expect(move).toMatch(/↑ ← →/);
    expect(p.update(at(5, 10, 0), run, 'keyboard')).toBe(move);
    const height = p.update(at(11, 10, 0), run, 'keyboard')!;
    expect(height).toMatch(/\bW\b.*\bS\b/);
    expect(p.update(at(40, 13, 0), run, 'keyboard')).toBe(height);
    const hover = p.update(at(40, 15.5, 0), run, 'keyboard')!;
    expect(hover).toMatch(/ring/);
    run.aboard = 1;
    expect(p.update(at(40, 15, 0), run, 'keyboard')).toMatch(/Fill all 3 seats/);
    run.aboard = 0;
    run.rescued = 1;
    expect(p.update(at(40, 15, 0), run, 'keyboard')).toBeNull();
  });

  it('only counts height changed after that prompt is up', () => {
    const run = new RescueRun(1), p = new RescuePrompts();
    p.update(at(0, 10, 0), run, 'keyboard');
    const height = p.update(at(11, 30, 0), run, 'keyboard');
    expect(p.update(at(11, 31, 0), run, 'keyboard')).toBe(height);
  });

  it('names the touch controls on a phone', () => {
    const run = new RescueRun(1), p = new RescuePrompts();
    expect(p.update(at(0, 10, 0), run, 'touch')).toMatch(/right stick/i);
    expect(p.update(at(11, 10, 0), run, 'touch')).toMatch(/left lever/i);
  });

  it('someone already delivered needs no more prompts', () => {
    const run = new RescueRun(1);
    run.rescued = 1;
    expect(new RescuePrompts().update(at(0, 10, 0), run, 'keyboard')).toBeNull();
  });
});

const world = createWorld();

describe('the prompt about full loads', () => {
  const at = (aboard: number, rescued = 0, aircraft: 'light' | 'heavy' = 'light') => {
    const run = new RescueRun(1, aircraft);
    Object.assign(run, { aboard, rescued });
    return new RescuePrompts().update(new FlightSession(world, rescueConfig(run, true)).state, run, 'keyboard');
  };
  it('shows from the first pickup, with the numbers of the helicopter', () => {
    expect(at(1)).toBe('Fill all 3 seats: a full load pays 450, one person pays 100.');
    expect(at(2)).toBe(loadText(3));
    expect(at(1, 0, 'heavy')).toContain('5 seats: a full load pays 1000');
  });
  it('makes way for "FULL", and is gone after the first delivery', () => {
    expect(at(3)).toBeNull();
    expect(at(0, 1)).toBeNull();
    expect(at(1, 1)).toBeNull();
  });
});

describe('the height Play asks for before a loop', () => {
  it('is enough even coming down at full rate, hovering or fast', () => {
    for (let seed = 0; seed < 20; seed++)
      for (const cyclicPitch of [0, -1]) {
        const run = new RescueRun(seed, 'stunt');
        const f = new FlightSession(world, { ...rescueConfig(run, false), altitudeFt: 300 });
        const fly = { ...neutralControls(), cyclicPitch, climb: -1 };
        for (let t = 0; t < 20 && f.state.agl > RESCUE.loopHeight + 0.2; t += SIM_DT) f.step(fly);
        expect(f.startTrick('loop')).toBe(true);
        for (let t = 0; t < 8 && f.trick; t += SIM_DT) f.step(neutralControls());
        expect(f.crashReason ?? '').not.toContain('Too low');
      }
  });
  it('is above where a run begins, so the first press never ends it', () => {
    const f = new FlightSession(world, rescueConfig(new RescueRun(1, 'stunt'), false));
    expect(f.state.agl).toBeLessThan(RESCUE.loopHeight);
    for (const kind of ['rollLeft', 'rollRight'] as const) {
      expect(f.startTrick(kind)).toBe(true);
      for (let t = 0; t < 5 && f.trick; t += SIM_DT) f.step(neutralControls());
      expect(f.crashed).toBe(false);
    }
  });
});
