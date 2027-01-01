import { HelicopterState } from '../sim/state';
import { RESCUE } from './rescue';

/** Hovering inside a ring, low and slow, for long enough that someone can climb in or out. */
export class HoverHold {
  /** How far the hold has got, 0 to 1; null when there is none under way. */
  progress: number | null = null;
  /** Inside a ring, but too high or too fast for it to count. */
  blocked: 'high' | 'fast' | null = null;
  private held = 0;
  private id = NaN;

  /** `ring` names the ring the helicopter is in, or is null outside them all. Returns true when a hold completes. */
  step(s: HelicopterState, ring: number | null, maxHeight: number, dt: number): boolean {
    this.blocked = ring === null ? null : s.agl > maxHeight ? 'high' : s.groundSpeed > RESCUE.maxSpeed ? 'fast' : null;
    if (ring === null || this.blocked) {
      this.reset();
      return false;
    }
    if (this.progress === null || ring !== this.id) this.held = 0;
    this.id = ring;
    this.held += dt;
    this.progress = Math.min(1, this.held / RESCUE.holdSeconds);
    if (this.held < RESCUE.holdSeconds) return false;
    this.reset();
    return true;
  }

  reset() {
    this.progress = null;
    this.held = 0;
  }
}
