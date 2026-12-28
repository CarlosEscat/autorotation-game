import { describe, expect, it } from 'vitest';
import { RescueRun } from '../src/game/rescue';
import { RescuePrompts } from '../src/game/rescuePrompts';
import { trimmedState } from '../src/sim/flightModel';
import { v3 } from '../src/sim/vec';

const at = (x: number, y: number, z: number) => trimmedState({ x, y, z, yaw: 0, airspeed: 0, wind: v3() });

describe('first-run prompts', () => {
  it('ask to move, then change height, then hover in a ring, then stop', () => {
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
    expect(p.update(at(40, 15, 0), run, 'keyboard')).toBeNull();
    run.aboard = 0;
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

  it('someone already picked up needs no more prompts', () => {
    const run = new RescueRun(1);
    run.aboard = 1;
    expect(new RescuePrompts().update(at(0, 10, 0), run, 'keyboard')).toBeNull();
  });
});
