import { ARCADE_TUNING } from '../src/sim/arcadeModel';
import { ControlInputs, HelicopterState, neutralControls } from '../src/sim/state';
import { clamp } from '../src/sim/vec';
import { RescueRun } from '../src/game/rescue';

/**
 * Scripted player for tests. `skill` 0..1 sets how hard it pushes the stick and how long it dawdles after each stop;
 * `load` is how many people it collects before heading back.
 */
export function rescueBot(skill: number, load: number) {
  let wait = 0;
  let aboard = 0;
  let loading = true;
  return (s: HelicopterState, run: RescueRun, dt: number): ControlInputs => {
    const c = neutralControls();
    if (run.aboard !== aboard) {
      aboard = run.aboard;
      wait = 2 * (1 - skill);
    }
    if (aboard === 0) loading = true;
    if (aboard >= load) loading = false;
    if ((wait -= dt) > 0) return c;
    const guide = run.guide(s);
    const to = guide.find((g) => g.kind === (loading ? 'person' : 'pad'));
    if (!to) return c;
    const d = to.distance;
    const stop = s.groundSpeed ** 2 / (2 * ARCADE_TUNING.light.brake) + s.groundSpeed * (1.2 - 0.8 * skill) + 4;
    const go = d < 5 || (Math.abs(to.bearing) > 0.6 && d > 6) || d < stop ? 0 : d < 30 ? 0.2 : 0.45 + 0.5 * skill;
    c.cyclicPitch = -go;
    c.cyclicRoll = d > 4 ? clamp(to.bearing * 2, -1, 1) : 0;
    c.climb = d < 30 && s.agl > 6 ? -1 : 0;
    return c;
  };
}
