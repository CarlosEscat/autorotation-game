import { Action, InputManager } from './input';

/** The keys for Play and Arcade, as the help screen lists them. */
export const ARCADE_KEYS: { keys: string; action: string }[] = [
  { keys: '↑ / ↓', action: 'Fly forward / backward' },
  { keys: '← / →', action: 'Turn left / right' },
  { keys: 'W / S', action: 'Go up / down' },
  { keys: 'A / D', action: 'Turn on the spot, optional' },
  { keys: 'Space', action: 'Drop water (heavy helicopter, hold)' },
  { keys: 'Q / E', action: 'Barrel roll left / right (BO 105)' },
  { keys: 'F', action: 'Loop (BO 105)' },
];

/** The keys for Realistic and Training, and the ones that always work, as the help screen lists them. */
export const KEY_BINDINGS: { keys: string; action: string }[] = [
  { keys: 'W / S', action: 'Collective up / down' },
  { keys: '↑ / ↓', action: 'Cyclic forward (nose down) / aft (nose up)' },
  { keys: '← / →', action: 'Cyclic left / right (bank)' },
  { keys: 'A / D', action: 'Pedals (yaw), optional' },
  { keys: 'Space', action: 'Drop water (heavy helicopter, hold)' },
  { keys: 'T', action: 'Select next landing area ahead' },
  { keys: 'C', action: 'Cockpit / chase camera' },
  { keys: 'Mouse drag', action: 'Look around' },
  { keys: 'P / Esc', action: 'Pause' },
  { keys: 'M', action: 'Sound on / off' },
];

const TRICK_KEYS: Record<string, Action> = { KeyQ: 'rollLeft', KeyE: 'rollRight', KeyF: 'loop' };

export function attachKeyboard(input: InputManager, target: Window = window) {
  const held = new Set<string>();
  const axis = (neg: string[], pos: string[]) => (pos.some((k) => held.has(k)) ? 1 : 0) - (neg.some((k) => held.has(k)) ? 1 : 0);

  const refresh = () => {
    input.keyCollective = axis(['KeyS'], ['KeyW']);
    // ArrowUp pushes the cyclic forward: nose down (negative pitch input).
    input.keyPitch = axis(['ArrowUp', 'KeyI'], ['ArrowDown', 'KeyK']);
    input.keyRoll = axis(['ArrowLeft', 'KeyJ'], ['ArrowRight', 'KeyL']);
    input.keyPedal = axis(['KeyA'], ['KeyD']);
    input.keyDrop = held.has('Space');
  };

  const flightKeys = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyI', 'KeyJ', 'KeyK', 'KeyL', 'Space']);

  target.addEventListener('keydown', (e) => {
    const at = e.target as HTMLElement | null;
    if (at?.tagName === 'SELECT') return;
    // On a key of an open screen, Enter and Space press that key: the browser does it, so nothing else may happen.
    const onKey = !!at?.closest?.('.screen button');
    if (flightKeys.has(e.code) && !(onKey && e.code === 'Space')) e.preventDefault();
    // Held down, Enter would press it over and over.
    if (onKey && e.code === 'Enter' && e.repeat) e.preventDefault();
    input.mode = 'keyboard';
    // With a modifier these belong to the browser (find, quit).
    const trick = TRICK_KEYS[e.code];
    if (trick && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) input.emit(trick);
    if (!e.repeat) {
      switch (e.code) {
        case 'KeyT':
          input.emit('cycleTarget');
          break;
        case 'KeyC':
          input.emit('camera');
          break;
        case 'KeyP':
        case 'Escape':
          input.emit('pause');
          break;
        case 'KeyR':
          input.emit('restart');
          break;
        case 'KeyM':
          input.emit('mute');
          break;
        case 'Enter':
          if (!onKey) input.emit('confirm');
          break;
      }
    }
    held.add(e.code);
    refresh();
  });
  target.addEventListener('keyup', (e) => {
    held.delete(e.code);
    refresh();
  });
  target.addEventListener('blur', () => {
    held.clear();
    refresh();
  });
}
