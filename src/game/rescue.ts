import { AIRCRAFT_TYPES, AircraftId, M_TO_FT } from '../sim/aircraft';
import { HelicopterState } from '../sim/state';
import { TrickKind } from '../sim/tricks';
import { wrapAngle } from '../sim/vec';
import { mulberry32 } from '../world/rng';
import { LAKE } from '../world/world';
import { Fire } from './fire';
import { HoverHold } from './hover';
import { FlightConfig, StartOverride } from './session';

/** The rules of a Rescue run: everything that shapes how long and how tense it is. */
export const RESCUE = {
  seconds: 90,
  /** Time won never takes the clock past this, so a good run stays tense. */
  maxSeconds: 90,
  /** Seats aboard each helicopter, and people waiting on the map at any time. */
  seats: { light: 3, heavy: 5, fast: 4, stunt: 3, ufo: 4 } as Record<AircraftId, number>,
  waiting: 3,
  /** Hovering this long inside the ring, below this height (m) and speed (m/s), picks up or drops off. */
  holdSeconds: 1.5,
  ringRadius: 14,
  maxHeight: 9,
  /** The UFO's tractor beam reaches further down than anyone can climb, m. */
  beamHeight: 25,
  maxSpeed: 5,
  /** Points for delivering 0 to 5 people at once. */
  points: [0, 100, 250, 450, 700, 1000],
  /** Points for a finished trick, and how many of them a run pays for, in points and in coins. */
  trickPoints: { rollLeft: 25, rollRight: 25, loop: 50 } as Record<TrickKind, number>,
  paidTricks: 10,
  /** A loop loses 12 m, so one begun below this height is refused, m. */
  loopHeight: 20,
  /** Each section of a fire put out pays points and seconds, and the last one the bonus too. Only helicopters with a water tank get fires. */
  firePoints: 10,
  fireSeconds: 3,
  fireBonus: 100,
  /** Water (kg) that puts out one section when it lands right on it. */
  waterPerSection: 250,
  /** From one fire going out to the next starting: long enough for its smoke to clear, s. */
  fireGap: 11,
  /** Nobody waits closer than this to a fire, m. */
  fireClear: 60,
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

/** Close enough that hovering over the middle reaches every section, if slowly; a pass along the fire is quicker. */
const SECTION_GAP = 9;
/** The six sections of a fire: two rows of three, turned by `rotation`. */
export const fireAt = (p: { x: number; z: number }, rotation: number) => {
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  return [-1, 0, 1].flatMap((i) => [-0.5, 0.5].map((j) => {
    const a = i * SECTION_GAP, b = j * SECTION_GAP;
    return { x: p.x + a * cos - b * sin, z: p.z + a * sin + b * cos };
  }));
};

export interface Person {
  id: number;
  x: number;
  z: number;
}

/** `full`: the clock was too full to take all of the seconds. */
export type RescueEvent =
  | { type: 'pickup'; seconds: number; full: boolean }
  | { type: 'dropoff'; people: number; points: number; seconds: number; full: boolean }
  | { type: 'trick'; points: number }
  /** A section of a fire went out; `out` when it was the last. */
  | { type: 'fire'; points: number; seconds: number; full: boolean; out: boolean }
  | { type: 'bump'; seconds: number }
  | { type: 'tick' }
  | { type: 'over' };

/** Somewhere worth flying to. `bearing` is in radians, positive to the right of the nose. */
export interface GuidePoint {
  /** `ship` and `cell` belong to the final mission (visitor.ts). */
  kind: 'person' | 'pad' | 'fire' | 'ship' | 'cell';
  x: number;
  z: number;
  distance: number;
  bearing: number;
}

export const guideTo = (kind: GuidePoint['kind'], p: { x: number; z: number }, s: HelicopterState): GuidePoint => ({
  kind,
  x: p.x,
  z: p.z,
  distance: Math.hypot(s.pos.x - p.x, s.pos.z - p.z),
  bearing: -wrapAngle(Math.atan2(s.pos.x - p.x, s.pos.z - p.z) - s.yaw),
});

/** How high an aircraft may hover and still take someone aboard, m. */
export const pickupHeight = (id: AircraftId) => (id === 'ufo' ? RESCUE.beamHeight : RESCUE.maxHeight);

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
 * The flight a run is flown in: its helicopter on the arcade model, by day. A protected run, for players who
 * have not rescued anyone yet, steers clear of everything and cannot crash.
 */
export const rescueConfig = (run: Pick<RescueRun, 'aircraft' | 'start'>, protectedRun: boolean): FlightConfig => ({
  aircraft: run.aircraft,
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
  // The UFO only comes out after dark.
  night: run.aircraft === 'ufo',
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
  /** How high it may hover and still take people in or let them out, m above ground. */
  readonly maxHeight: number;
  private fullLoads = 0;
  private bumps = 0;
  private tricks = 0;
  private lastSecond = 0;
  waiting: Person[] = [];
  /** The fire burning now, or the one that just went out; null for a helicopter without a water tank. The flight puts it out. */
  fire: Fire | null = null;
  /** Sections and whole fires put out. */
  sectionsOut = 0;
  firesOut = 0;
  private burning = 0;
  private nextFire = 0;
  private fireSpot: Point | null = null;
  /** The pickup or drop-off under way. */
  hold: { kind: 'person' | 'pad'; progress: number } | null = null;
  /** Inside a ring, but too high or too fast for anyone to climb in or out. */
  blocked: 'high' | 'fast' | null = null;
  events: RescueEvent[] = [];
  private hover = new HoverHold();
  private nextId = 0;
  private random: () => number;
  /** Fires draw their own numbers, so they never change who waits where. */
  private fireRandom: () => number;

  constructor(
    seed: number,
    readonly aircraft: AircraftId = 'light',
  ) {
    this.seats = RESCUE.seats[aircraft];
    this.maxHeight = pickupHeight(aircraft);
    this.random = mulberry32(seed);
    this.fireRandom = mulberry32(seed ^ 0xf19e);
    this.addPerson((p) => apart(p, HELIPAD) <= FIRST_REACH);
    const first = this.waiting[0];
    const yaw = Math.atan2(HELIPAD.x - first.x, HELIPAD.z - first.z);
    this.start = { x: HELIPAD.x - Math.sin(yaw) * START_DISTANCE, z: HELIPAD.z - Math.cos(yaw) * START_DISTANCE, yaw };
    // The person straight ahead is also the nearest, so the first arrow points where the player already looks.
    const start = this.start;
    while (this.waiting.length < RESCUE.waiting) this.addPerson((p) => apart(p, HELIPAD) <= FIRST_REACH + 50 && apart(p, start) > apart(first, start));
    if (AIRCRAFT_TYPES[aircraft].spec.waterCapacity > 0) this.startFire();
  }

  private addPerson(wanted: (p: Point) => boolean) {
    const burning = this.fire && !this.fire.out ? this.fireSpot : null;
    const free = RESCUE_SPOTS.filter((p) => !this.waiting.some((w) => w.x === p.x && w.z === p.z) && !(burning && apart(p, burning) < RESCUE.fireClear));
    const near = free.filter(wanted);
    const from = near.length ? near : free;
    this.waiting.push({ id: this.nextId++, ...from[Math.floor(this.random() * from.length)] });
  }

  private startFire() {
    const free = RESCUE_SPOTS.filter((p) => p !== this.fireSpot && !this.waiting.some((w) => apart(w, p) < RESCUE.fireClear));
    const near = free.filter((p) => apart(p, HELIPAD) <= reach(this.rescued));
    const from = near.length ? near : free;
    const spot = (this.fireSpot = from[Math.floor(this.fireRandom() * from.length)]);
    this.fire = new Fire({ cells: fireAt(spot, this.fireRandom() * Math.PI), waterPerCell: RESCUE.waterPerSection });
    this.burning = this.fire.burning;
  }

  /** Pays for the sections that went out since the last step, and starts the next fire when it is due. */
  private stepFire(dt: number) {
    if (!this.fire) return;
    const gone = this.burning - this.fire.burning;
    if (gone > 0) {
      this.burning -= gone;
      const out = this.burning === 0;
      const points = gone * RESCUE.firePoints + (out ? RESCUE.fireBonus : 0), seconds = gone * RESCUE.fireSeconds;
      this.sectionsOut += gone;
      this.score += points;
      this.events.push({ type: 'fire', points, seconds, full: this.addTime(seconds), out });
      if (out) {
        this.firesOut++;
        this.nextFire = RESCUE.fireGap;
      }
    } else if (this.burning === 0 && (this.nextFire -= dt) <= 0) this.startFire();
  }

  /** Returns whether the clock was too full to take it all. */
  private addTime(seconds: number): boolean {
    const full = this.timeLeft + seconds > RESCUE.maxSeconds;
    this.timeLeft = Math.min(RESCUE.maxSeconds, this.timeLeft + seconds);
    return full;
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
    this.stepFire(dt);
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
    const done = this.hover.step(s, person ? person.id : pad ? -1 : null, this.maxHeight, dt);
    this.blocked = this.hover.blocked;
    this.hold = this.hover.progress === null ? null : { kind: person ? 'person' : 'pad', progress: this.hover.progress };
    if (!done) return;
    if (person) this.pickUp(person);
    else this.dropOff();
  }

  private pickUp(p: Person) {
    const seconds = this.bonus(RESCUE.pickupSeconds);
    this.aboard++;
    const full = this.addTime(seconds);
    // The new person is placed while the old one still counts, so nobody reappears on the same spot at once.
    const within = reach(this.rescued);
    this.addPerson((q) => apart(q, HELIPAD) <= within);
    this.waiting = this.waiting.filter((w) => w !== p);
    this.events.push({ type: 'pickup', seconds, full });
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
    this.events.push({ type: 'dropoff', people, points, seconds, full: this.addTime(seconds) });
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
    const point = (kind: GuidePoint['kind'], p: Point) => guideTo(kind, p, s);
    const out: GuidePoint[] = [];
    if (this.aboard < this.seats) out.push(point('person', this.waiting.reduce((a, b) => (apart(s.pos, b) < apart(s.pos, a) ? b : a))));
    if (this.aboard > 0) out.push(point('pad', HELIPAD));
    const fire = this.fire?.nearestBurning(s.pos.x, s.pos.z);
    if (fire) out.push(point('fire', fire));
    return out;
  }
}

/** The Rescue run part of a save: anything from storage in, valid values out. */
export function normalizeRescue(raw: { rescueBest?: unknown; rescuePromptsSeen?: unknown; rescueDangerSeen?: unknown; fireHintSeen?: unknown }): { rescueBest: number; rescuePromptsSeen: boolean; rescueDangerSeen: boolean; fireHintSeen: boolean } {
  const best = raw.rescueBest;
  return {
    rescueBest: typeof best === 'number' && Number.isFinite(best) && best > 0 ? Math.floor(best) : 0,
    rescuePromptsSeen: raw.rescuePromptsSeen === true,
    rescueDangerSeen: raw.rescueDangerSeen === true,
    fireHintSeen: raw.fireHintSeen === true,
  };
}

/**
 * Writes what a run has earned so far into the save. Safe to call at any moment, any number of times.
 * The best score is for helicopters: the UFO has a board of its own.
 */
export function bankRescue(save: { rescueBest: number; rescuePromptsSeen: boolean; fireHintSeen: boolean }, run: { score: number; rescued: number; sectionsOut: number; aircraft: AircraftId }) {
  if (run.aircraft !== 'ufo') save.rescueBest = Math.max(save.rescueBest, run.score);
  if (run.rescued > 0) save.rescuePromptsSeen = true;
  if (run.sectionsOut > 0) save.fireHintSeen = true;
}
