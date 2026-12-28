import { describe, expect, it } from 'vitest';
import { InputManager } from '../src/input/input';

const DT = 1 / 120;
const run = (i: InputManager, seconds: number) => {
  for (let n = Math.round(seconds / DT); n > 0; n--) i.update(DT);
};

describe('climb input', () => {
  it('ramps in while W is held and drops out at once on release', () => {
    const i = new InputManager();
    i.keyCollective = 1;
    run(i, 0.1);
    expect(i.controls.climb).toBeGreaterThan(0);
    expect(i.controls.climb).toBeLessThan(1);
    run(i, 0.3);
    expect(i.controls.climb).toBe(1);
    i.keyCollective = 0;
    run(i, 0.15);
    expect(i.controls.climb).toBe(0);
  });

  it('the touch lever wins over the keys', () => {
    const i = new InputManager();
    i.keyCollective = 1;
    i.touchClimb = -0.5;
    run(i, 0.5);
    expect(i.controls.climb).toBe(-0.5);
  });

  it('reset clears it', () => {
    const i = new InputManager();
    i.touchClimb = 1;
    run(i, 0.1);
    i.reset(0.4);
    expect(i.touchClimb).toBe(0);
    expect(i.controls.climb).toBe(0);
  });
});
