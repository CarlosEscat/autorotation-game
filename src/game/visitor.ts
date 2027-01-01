import { AircraftId } from '../sim/aircraft';
import { HelicopterState } from '../sim/state';
import { clamp, wrapAngle } from '../sim/vec';
import { mulberry32 } from '../world/rng';
import { HoverHold } from './hover';
import { GuidePoint, RESCUE, RESCUE_SPOTS, guideTo, pickupHeight, rescueConfig } from './rescue';
import { AIRPORT_START, FlightConfig, StartOverride } from './session';

/** The final mission: a search for a crashed UFO, on a night of low cloud and mist. Everything that shapes how hard it is. */
export const VISITOR = {
  /** One clock for the whole mission, which gains no time. */
  seconds: 180,
  bumpSeconds: 3,
  /** The wreck lies at least this far from the start, m. */
  wreckFrom: 700,
  /** Power cells, and how far from the wreck they were thrown, m. */
  cells: 3,
  cellFrom: 150,
  cellTo: 400,
  /** An arrow shows the way once the wreck is this close (m), or the search has lasted this long (s). */
  arrowWithin: 60,
  arrowAfter: 100,
  /** How far the signal carries before it is at its weakest, m. */
  signalRange: 2000,
  /** How far anyone can see in the mist, m. */
  sight: 320,
} as const;

type Point = { x: number; z: number };
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const TICKS = 10;

/** How strong the wreck's signal is, 0 to 1: stronger closer to it, and much stronger with the nose toward it. */
export function signal(s: { pos: Point & { y: number }; yaw: number }, at: Point): number {
  const near = clamp(1 - apart(s.pos, at) / VISITOR.signalRange, 0.15, 1);
  // 1 facing it, 0 facing away, and changing all the way round, so every turn tells the player something.
  const facing = (1 + Math.cos(wrapAngle(Math.atan2(s.pos.x - at.x, s.pos.z - at.z) - s.yaw))) / 2;
  return near * (0.3 + 0.7 * facing ** 2);
}

export type VisitorPhase = 'search' | 'pilot' | 'cells' | 'return' | 'won' | 'lost';

export type VisitorEvent = { type: 'found' | 'pilot' | 'cell' | 'bump' | 'tick' | 'won' | 'lost' };

export interface Cell extends Point {
  id: number;
}

/** The flight of the mission: crash rules as in a normal run, at night, from the runway. */
export const visitorConfig = (m: VisitorMission): FlightConfig => ({ ...rescueConfig(m, false), altitudeFt: 0, night: true });

/** One try at the final mission. Watches the helicopter each fixed step; it never moves it. */
export class VisitorMission {
  readonly start: StartOverride = AIRPORT_START;
  readonly wreck: Point;
  /** Cells still lying about. */
  cells: Cell[];
  /** Cells aboard. */
  aboard = 0;
  phase: VisitorPhase = 'search';
  timeLeft: number = VISITOR.seconds;
  /** The clock starts with the player's first input. */
  started = false;
  crashReason: string | null = null;
  events: VisitorEvent[] = [];
  private readonly maxHeight: number;
  private hover = new HoverHold();

  constructor(
    seed: number,
    readonly aircraft: AircraftId,
  ) {
    const random = mulberry32(seed);
    const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];
    this.maxHeight = pickupHeight(aircraft);
    const round = (w: Point) => RESCUE_SPOTS.filter((p) => apart(p, w) >= VISITOR.cellFrom && apart(p, w) <= VISITOR.cellTo);
    this.wreck = pick(RESCUE_SPOTS.filter((p) => apart(p, this.start) >= VISITOR.wreckFrom && round(p).length >= VISITOR.cells));
    const free = round(this.wreck);
    this.cells = Array.from({ length: VISITOR.cells }, (_, id) => ({ id, ...free.splice(Math.floor(random() * free.length), 1)[0] }));
  }

  get over() {
    return this.phase === 'won' || this.phase === 'lost';
  }

  /** How far a pickup or a delivery under way has got, 0 to 1. */
  get hold() {
    return this.hover.progress;
  }

  get blocked() {
    return this.hover.blocked;
  }

  /** The wreck has been found, or the player has searched long enough to be shown the way. */
  private get known() {
    return this.phase !== 'search' || this.timeLeft <= VISITOR.seconds - VISITOR.arrowAfter;
  }

  step(s: HelicopterState, anyInput: boolean, dt: number): void {
    if (this.over) return;
    if (anyInput) this.started = true;
    if (this.phase === 'search' && apart(s.pos, this.wreck) <= VISITOR.arrowWithin) this.enter('pilot', 'found');
    // Before the clock: a delivery in its very last moment counts.
    this.stepHold(s, dt);
    if (!this.over && this.started) this.stepClock(dt);
  }

  private stepHold(s: HelicopterState, dt: number) {
    const inRing = (p: Point) => apart(s.pos, p) <= RESCUE.ringRadius;
    const cell = this.phase === 'cells' ? this.cells.find(inRing) : undefined;
    const atWreck = (this.phase === 'pilot' || this.phase === 'return') && inRing(this.wreck);
    if (!this.hover.step(s, cell ? cell.id : atWreck ? -1 : null, this.maxHeight, dt)) return;
    if (this.phase === 'pilot') this.enter('cells', 'pilot');
    else if (this.phase === 'return') this.enter('won', 'won');
    else {
      this.cells = this.cells.filter((c) => c !== cell);
      this.aboard++;
      this.enter(this.cells.length ? 'cells' : 'return', 'cell');
    }
  }

  private stepClock(dt: number) {
    const before = Math.ceil(this.timeLeft - 1e-9);
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    const left = Math.ceil(this.timeLeft - 1e-9);
    if (left < before && left < TICKS) this.events.push({ type: 'tick' });
    if (this.timeLeft > 1e-9) return;
    this.timeLeft = 0;
    this.enter('lost', 'lost');
  }

  private enter(phase: VisitorPhase, type: VisitorEvent['type']) {
    this.phase = phase;
    this.events.push({ type });
    if (this.over) this.hover.reset();
  }

  /** The helicopter touched something: it costs time, and the clock may run out on the next step. */
  bump(): void {
    if (this.over) return;
    this.timeLeft = Math.max(0, this.timeLeft - VISITOR.bumpSeconds);
    this.events.push({ type: 'bump' });
  }

  crash(reason: string): void {
    if (this.over) return;
    this.crashReason = reason;
    this.enter('lost', 'lost');
  }

  /** Where to go next, nearest first; nothing while the signal is the only clue. */
  guide(s: HelicopterState): GuidePoint[] {
    if (!this.known) return [];
    if (this.phase === 'cells') return this.cells.map((c) => guideTo('cell', c, s)).sort((a, b) => a.distance - b.distance);
    return [guideTo('ship', this.wreck, s)];
  }
}
