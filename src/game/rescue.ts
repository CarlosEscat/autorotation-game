import { AircraftId, M_TO_FT } from '../sim/aircraft';
import { HelicopterState } from '../sim/state';
import { TrickKind } from '../sim/tricks';
import { wrapAngle } from '../sim/vec';
import { mulberry32 } from '../world/rng';
import { LAKE } from '../world/world';
import { FlightConfig, StartOverride } from './session';

/** The rules of a Rescue run: everything that shapes how long and how tense it is. */
export const RESCUE = {
  seconds: 90,
  /** Seats aboard each helicopter, and people waiting on the map at any time. */
  seats: { light: 3, heavy: 5, fast: 3, stunt: 3 } as Record<AircraftId, number>,
  waiting: 3,
  /** Hovering this long inside the ring, below this height (m) and speed (m/s), picks up or drops off. */
  holdSeconds: 1.5,
  ringRadius: 14,
  maxHeight: 9,
  maxSpeed: 5,
  /** Points for delivering 0 to 5 people at once. */
  points: [0, 100, 250, 450, 700, 1000],
  /** Points for a finished trick, and how many of them a run pays for, in points and in coins. */
  trickPoints: { rollLeft: 25, rollRight: 25, loop: 50 } as Record<TrickKind, number>,
  paidTricks: 10,
  /** A delivery with this much time left or less is a last-second one, s. */
  lastSeconds: 5,
  /** Seconds won per pickup and per person delivered; one less after every `shrinkEvery` people delivered. */
  pickupSeconds: 12,
  dropSeconds: 8,
  shrinkEvery: 3,
  minSeconds: 4,
  bumpSeconds: 3,
  /** How long a crash is watched before the results, s. */
  crashSeconds: 2,
} as const;

/** Height above the lake at the start of a run, m. */
export const RESCUE_START_AGL = 10;
const START_DISTANCE = 30;
const TICKS = 10;
/** People wait no further than this from the helipad (m): near at first, further with every rescue. */
const reach = (rescued: number) => Math.min(620, 330 + 30 * rescued);
/** The first person of a run is within this distance. */
const FIRST_REACH = 350;

export const HELIPAD = { x: LAKE.x, z: LAKE.z };

/** Open, fairly flat ground clear of trees, 280 to 620 m from the helipad (tests check each one against the map). */
export const RESCUE_SPOTS: readonly { x: number; z: number }[] = [
  [351, 366], [129, 531], [-239, 230], [129, -11], [25, 608], [-291, 378], [-229, 29], [5, -106], [382, 187], [311, 609], [-180, 676],
  [-159, -167], [270, -149], [464, 407], [171, 809], [-433, 425], [-360, -111], [-129, -257], [572, 59], [534, 474], [-271, 772], [444, -175],
].map(([x, z]) => ({ x, z }));

export interface Person {
  id: number;
  x: number;
  z: number;
}

export type RescueEvent =
  | { type: 'pickup'; seconds: number }
  | { type: 'dropoff'; people: number; points: number; seconds: number }
  | { type: 'trick'; points: number }
  | { type: 'bump'; seconds: number }
  | { type: 'tick' }
  | { type: 'over' };

/** Somewhere worth flying to. `bearing` is in radians, positive to the right of the nose. */
export interface GuidePoint {
  kind: 'person' | 'pad';
  x: number;
  z: number;
  distance: number;
  bearing: number;
}

/** What happened in a run, for the high scores, coins and goals. */
export interface RunReport {
  score: number;
  rescued: number;
  /** Deliveries with every seat taken. */
  fullLoads: number;
  bumps: number;
  tricks: number;
  /** Deliveries made as the clock was about to run out. */
  lastSecond: number;
  ended: 'time' | 'crash' | null;
}

type Point = { x: number; z: number };
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The flight a run is flown in: its helicopter on the arcade model, by day and without a water tank. A protected run, for players who
 * have not rescued anyone yet, steers clear of everything and cannot crash.
 */
export const rescueConfig = (run: RescueRun, protectedRun: boolean): FlightConfig => ({
  aircraft: run.aircraft,
  tank: false,
  controls: 'arcade',
  guard: protectedRun ? 'full' : 'ground',
  difficulty: 'easy',
  freeFlight: true,
  failureDelay: 1e9,
  altitudeFt: RESCUE_START_AGL * M_TO_FT,
  airspeedKt: 0,
  windKt: 0,
  windFromDeg: 0,
  start: run.start,
});

/** One Rescue run. Watches the helicopter each fixed step; it never moves it. */
export class RescueRun {
  /** Hovering beside the helipad, facing the first person. */
  readonly start: StartOverride;
  timeLeft: number = RESCUE.seconds;
  /** The clock starts with the player's first input. */
  started = false;
  over = false;
  /** What ended the run; null while it is under way. */
  ended: 'time' | 'crash' | null = null;
  crashReason: string | null = null;
  score = 0;
  rescued = 0;
  bestLoad = 0;
  aboard = 0;
  /** How many people fit in this helicopter. */
  readonly seats: number;
  private fullLoads = 0;
  private bumps = 0;
  private tricks = 0;
  private lastSecond = 0;
  waiting: Person[] = [];
  /** The pickup or drop-off under way. */
  hold: { kind: 'person' | 'pad'; progress: number } | null = null;
  /** Inside a ring, but too high or too fast for anyone to climb in or out. */
  blocked: 'high' | 'fast' | null = null;
  events: RescueEvent[] = [];
  private held = 0;
  private holdId = -1;
  private nextId = 0;
  private random: () => number;

  constructor(
    seed: number,
    readonly aircraft: AircraftId = 'light',
  ) {
    this.seats = RESCUE.seats[aircraft];
    this.random = mulberry32(seed);
    this.addPerson((p) => apart(p, HELIPAD) <= FIRST_REACH);
    const first = this.waiting[0];
    const yaw = Math.atan2(HELIPAD.x - first.x, HELIPAD.z - first.z);
    this.start = { x: HELIPAD.x - Math.sin(yaw) * START_DISTANCE, z: HELIPAD.z - Math.cos(yaw) * START_DISTANCE, yaw };
    // The person straight ahead is also the nearest, so the first arrow points where the player already looks.
    const start = this.start;
    while (this.waiting.length < RESCUE.waiting) this.addPerson((p) => apart(p, HELIPAD) <= FIRST_REACH + 50 && apart(p, start) > apart(first, start));
  }

  private addPerson(wanted: (p: Point) => boolean) {
    const free = RESCUE_SPOTS.filter((p) => !this.waiting.some((w) => w.x === p.x && w.z === p.z));
    const near = free.filter(wanted);
    const from = near.length ? near : free;
    this.waiting.push({ id: this.nextId++, ...from[Math.floor(this.random() * from.length)] });
  }

  private bonus(base: number) {
    return Math.max(RESCUE.minSeconds, base - Math.floor(this.rescued / RESCUE.shrinkEvery));
  }

  step(s: HelicopterState, anyInput: boolean, dt: number): void {
    if (this.over) return;
    if (anyInput) this.started = true;
    if (this.started) {
      const before = Math.ceil(this.timeLeft - 1e-9);
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      const left = Math.ceil(this.timeLeft - 1e-9);
      if (left < before && left < TICKS) this.events.push({ type: 'tick' });
      if (this.timeLeft <= 1e-9) {
        this.timeLeft = 0;
        this.end('time');
        return;
      }
    }
    this.stepHold(s, dt);
  }

  private end(how: 'time' | 'crash') {
    this.over = true;
    this.ended = how;
    this.hold = null;
    this.events.push({ type: 'over' });
  }

  /** The helicopter is lost, and with it the points for anyone still aboard. */
  crash(reason: string): void {
    if (this.over) return;
    this.crashReason = reason;
    this.aboard = 0;
    this.end('crash');
  }

  private stepHold(s: HelicopterState, dt: number) {
    const inRing = (p: Point) => apart(s.pos, p) <= RESCUE.ringRadius;
    const person = this.aboard < this.seats ? this.waiting.find(inRing) : undefined;
    const pad = this.aboard > 0 && inRing(HELIPAD);
    this.blocked = !person && !pad ? null : s.agl > RESCUE.maxHeight ? 'high' : s.groundSpeed > RESCUE.maxSpeed ? 'fast' : null;
    if ((!person && !pad) || this.blocked) {
      this.hold = null;
      this.held = 0;
      return;
    }
    const id = person ? person.id : -1;
    if (!this.hold || id !== this.holdId) this.held = 0;
    this.holdId = id;
    this.held += dt;
    this.hold = { kind: person ? 'person' : 'pad', progress: Math.min(1, this.held / RESCUE.holdSeconds) };
    if (this.held < RESCUE.holdSeconds) return;
    this.hold = null;
    this.held = 0;
    if (person) this.pickUp(person);
    else this.dropOff();
  }

  private pickUp(p: Person) {
    const seconds = this.bonus(RESCUE.pickupSeconds);
    this.aboard++;
    this.timeLeft += seconds;
    // The new person is placed while the old one still counts, so nobody reappears on the same spot at once.
    const within = reach(this.rescued);
    this.addPerson((q) => apart(q, HELIPAD) <= within);
    this.waiting = this.waiting.filter((w) => w !== p);
    this.events.push({ type: 'pickup', seconds });
  }

  private dropOff() {
    const people = this.aboard;
    const points = RESCUE.points[people];
    const seconds = this.bonus(RESCUE.dropSeconds) * people;
    if (people === this.seats) this.fullLoads++;
    if (this.timeLeft <= RESCUE.lastSeconds) this.lastSecond++;
    this.aboard = 0;
    this.rescued += people;
    this.score += points;
    this.bestLoad = Math.max(this.bestLoad, people);
    this.timeLeft += seconds;
    this.events.push({ type: 'dropoff', people, points, seconds });
  }

  /** The helicopter touched something: it costs time, never the run itself. */
  bump(): void {
    if (this.over) return;
    this.bumps++;
    this.timeLeft = Math.max(0, this.timeLeft - RESCUE.bumpSeconds);
    this.events.push({ type: 'bump', seconds: RESCUE.bumpSeconds });
  }

  /** A barrel roll or loop was flown to its end. */
  trickDone(kind: TrickKind): void {
    if (this.over || ++this.tricks > RESCUE.paidTricks) return;
    const points = RESCUE.trickPoints[kind];
    this.score += points;
    this.events.push({ type: 'trick', points });
  }

  report(): RunReport {
    const { score, rescued, fullLoads, bumps, tricks, lastSecond, ended } = this;
    return { score, rescued, fullLoads, bumps, tricks, lastSecond, ended };
  }

  /** Where to go next, most important first. */
  guide(s: HelicopterState): GuidePoint[] {
    const point = (kind: GuidePoint['kind'], p: Point): GuidePoint => ({
      kind,
      x: p.x,
      z: p.z,
      distance: apart(s.pos, p),
      bearing: -wrapAngle(Math.atan2(s.pos.x - p.x, s.pos.z - p.z) - s.yaw),
    });
    const out: GuidePoint[] = [];
    if (this.aboard < this.seats) out.push(point('person', this.waiting.reduce((a, b) => (apart(s.pos, b) < apart(s.pos, a) ? b : a))));
    if (this.aboard > 0) out.push(point('pad', HELIPAD));
    return out;
  }
}

/** The Rescue run part of a save: anything from storage in, valid values out. */
export function normalizeRescue(raw: { rescueBest?: unknown; rescuePromptsSeen?: unknown; rescueDangerSeen?: unknown }): { rescueBest: number; rescuePromptsSeen: boolean; rescueDangerSeen: boolean } {
  const best = raw.rescueBest;
  return {
    rescueBest: typeof best === 'number' && Number.isFinite(best) && best > 0 ? Math.floor(best) : 0,
    rescuePromptsSeen: raw.rescuePromptsSeen === true,
    rescueDangerSeen: raw.rescueDangerSeen === true,
  };
}

/** Writes what a run has earned so far into the save. Safe to call at any moment, any number of times. */
export function bankRescue(save: { rescueBest: number; rescuePromptsSeen: boolean }, run: { score: number; rescued: number }) {
  save.rescueBest = Math.max(save.rescueBest, run.score);
  if (run.rescued > 0) save.rescuePromptsSeen = true;
}
