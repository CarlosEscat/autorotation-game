import { describe, expect, it } from 'vitest';
import { InputManager } from '../src/input/input';
import { attachKeyboard } from '../src/input/keyboard';

/** A key press aimed at a key of an open screen, or at the page itself. */
function setup() {
  const input = new InputManager(), done: string[] = [];
  let down = (_: unknown) => {};
  attachKeyboard(input, { addEventListener: (type: string, f: typeof down) => type === 'keydown' && (down = f) } as unknown as Window);
  input.on('confirm', () => done.push('confirm'));
  const press = (code: string, onKey: boolean, repeat = false) => {
    let prevented = false;
    down({ code, repeat, target: { tagName: onKey ? 'BUTTON' : 'BODY', closest: () => (onKey ? {} : null) }, preventDefault: () => (prevented = true) });
    return prevented;
  };
  return { done, press };
}

describe('Enter and Space on the keys of a screen', () => {
  it('Enter presses the key in focus and nothing else', () => {
    const { done, press } = setup();
    expect(press('Enter', true)).toBe(false);
    expect(done).toEqual([]);
    press('Enter', false);
    expect(done).toEqual(['confirm']);
  });
  it('Enter held down does not press it again and again', () => {
    expect(setup().press('Enter', true, true)).toBe(true);
  });
  it('Space presses the key in focus, and otherwise is kept for the flight', () => {
    const { press } = setup();
    expect(press('Space', true)).toBe(false);
    expect(press('Space', false)).toBe(true);
  });
});
