import { HelicopterState } from '../sim/state';
import { Mode } from './hints';
import { RESCUE, RescueRun } from './rescue';

const TEXT: Record<Mode, [string, string, string]> = {
  keyboard: [
    'Fly with ↑ ← →. Let go and it stops by itself.',
    'Hold W to go up, S to go down.',
    'Follow the arrow. Hover low inside the ring to pick them up.',
  ],
  touch: [
    'Push the right stick to fly. Let go and it stops by itself.',
    'Slide the left lever to go up or down.',
    'Follow the arrow. Hover low inside the ring to pick them up.',
  ],
};
const MOVED = 10; // m
const CLIMBED = 5; // m

/** Shown from the first pickup until the seats are full or someone is delivered. */
export const loadText = (seats: number) => `Fill all ${seats} seats: a full load pays ${RESCUE.points[seats]}, one person pays ${RESCUE.points[1]}.`;

/** What a first-time player learns: three things to do, each shown until they have done it, then why to fill the seats. */
export class RescuePrompts {
  private step = 0;
  /** Where the helicopter was when the current prompt appeared. */
  private from: { x: number; y: number; z: number } | null = null;

  update(s: HelicopterState, run: RescueRun, mode: Mode): string | null {
    if (run.rescued > 0) return null;
    if (run.aboard > 0) {
      this.step = 3;
      return run.aboard < run.seats ? loadText(run.seats) : null;
    }
    this.from ??= s.pos;
    const done = this.step === 0 ? Math.hypot(s.pos.x - this.from.x, s.pos.z - this.from.z) > MOVED : this.step === 1 && Math.abs(s.pos.y - this.from.y) > CLIMBED;
    if (done) {
      this.step++;
      this.from = s.pos;
    }
    return TEXT[mode][this.step] ?? null;
  }
}

/** Shown in the Heavy until the player has put out a section of fire. */
export const FIRE_HINT: Record<Mode, string> = {
  keyboard: 'Fires score too: fly low over one and hold Space.',
  touch: 'Fires score too: fly low over one and hold H₂O.',
};

export const DANGER_TEXT = 'Careful now: hitting a tree or a building at speed ends the run.';
const DANGER_SECONDS = 6;

/** Shown once, in the first run where a crash counts, until a few seconds after the first input. */
export class DangerWarning {
  private left = DANGER_SECONDS;

  get done() {
    return this.left <= 0;
  }

  update(started: boolean, dt: number): string | null {
    if (started) this.left -= dt;
    return this.done ? null : DANGER_TEXT;
  }
}
