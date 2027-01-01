import { AIRCRAFT_IDS, AIRCRAFT_TYPES, AircraftId, HELICOPTER_IDS, HelicopterId } from '../sim/aircraft';
import { RESCUE, RunReport } from './rescue';

/** What a player keeps between Rescue runs: coins, goals, helicopters and paint. No browser code. */

export type ColourId = 'white' | 'yellow' | 'orange' | 'green' | 'purple' | 'black';
export const COLOUR_IDS: readonly ColourId[] = ['white', 'yellow', 'orange', 'green', 'purple', 'black'];

export type GoalId = 'rescueAll' | 'fullLoads' | 'score' | 'rescueRun' | 'cleanRun' | 'lastSecond' | 'tricksAll';

/** Every price and reward. Tune the numbers here. */
export const PROGRESS = {
  prices: { light: 0, heavy: 1000, fast: 3500, stunt: 2000 } as Record<HelicopterId, number>,
  /** Opens the final mission. For sale once all four helicopters are owned. */
  beaconPrice: 5000,
  colourPrice: 150,
  pointsPerCoin: 10,
  /** For each trick flown to its end, and how many of them a run pays for. */
  trickCoins: 5,
  paidTricks: RESCUE.paidTricks,
  /** For meeting the last step of a goal again, once every step of every goal is done. */
  repeatPays: 100,
};

export interface Progress {
  coins: number;
  owned: AircraftId[];
  /** Has the beacon that opens the final mission. Owning the UFO means that mission is won. */
  beacon: boolean;
  /** The one chosen for Play. */
  aircraft: AircraftId;
  /** Colours bought. */
  colours: ColourId[];
  /** Absent: the helicopter's own colours. */
  paint: Partial<Record<AircraftId, ColourId>>;
  /** Always three, `rescueAll` first. A finished one stays, ticked, until the next run. */
  active: { id: GoalId; done: boolean }[];
  /** Steps finished so far. */
  steps: Partial<Record<GoalId, number>>;
  totals: { rescued: number; tricks: number };
}

export interface GoalView {
  id: GoalId;
  text: string;
  have: number;
  need: number;
  pays: number;
  done: boolean;
}

/** What one run has been paid so far, so that saving it again pays only what is new. */
export interface Ledger {
  /** Everything earned, goals included. */
  coins: number;
  rescued: number;
  tricks: number;
  finished: GoalView[];
}

interface GoalDef {
  /** What each step asks for, and pays. */
  steps: [need: number, pays: number][];
  text(need: number): string;
  have(r: RunReport, totals: Progress['totals']): number;
  /** Counts over all runs: each step passed is paid at once and the next begins. */
  total?: true;
  /** Something more than the number must be true. */
  also?(r: RunReport): boolean;
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const GOALS: Record<GoalId, GoalDef> = {
  rescueAll: { steps: [[10, 50], [25, 100], [50, 200], [100, 200]], text: (n) => `Rescue ${people(n)} in all`, have: (_, t) => t.rescued, total: true },
  fullLoads: { steps: [[1, 50], [2, 100], [4, 200]], text: (n) => (n === 1 ? 'Deliver 1 full load' : `Deliver ${n} full loads in one run`), have: (r) => r.fullLoads },
  score: { steps: [[500, 50], [1500, 100], [3000, 200]], text: (n) => `Score ${n.toLocaleString('en-US')} in one run`, have: (r) => r.score },
  rescueRun: { steps: [[4, 50], [8, 100], [12, 200]], text: (n) => `Rescue ${people(n)} in one run`, have: (r) => r.rescued },
  cleanRun: {
    steps: [[3, 50], [6, 100], [9, 200]],
    text: (n) => `Rescue ${people(n)} and finish without a bump`,
    have: (r) => (r.bumps ? 0 : r.rescued),
    also: (r) => r.ended === 'time',
  },
  lastSecond: {
    steps: [[1, 100], [2, 200]],
    text: (n) => `Deliver with ${RESCUE.lastSeconds} seconds or less left${n === 1 ? '' : `, ${n} times in one run`}`,
    have: (r) => r.lastSecond,
  },
  tricksAll: { steps: [[10, 50], [50, 100], [150, 200]], text: (n) => `Do ${n} tricks in all`, have: (_, t) => t.tricks, total: true },
};
/** The order in which goals take turns, after `rescueAll`, which is always there. */
const TURNS: GoalId[] = ['fullLoads', 'score', 'rescueRun', 'cleanRun', 'lastSecond', 'tricksAll'];
const NO_RUN: RunReport = { score: 0, rescued: 0, fullLoads: 0, bumps: 0, tricks: 0, lastSecond: 0, ended: null };

export const newProgress = (): Progress => ({
  coins: 0,
  owned: ['light'],
  beacon: false,
  aircraft: 'light',
  colours: [],
  paint: {},
  active: (['rescueAll', 'fullLoads', 'score'] as const).map((id) => ({ id, done: false })),
  steps: {},
  totals: { rescued: 0, tricks: 0 },
});

export const newLedger = (): Ledger => ({ coins: 0, rescued: 0, tricks: 0, finished: [] });

const stepsLeft = (p: Progress, id: GoalId) => id === 'rescueAll' || (p.steps[id] ?? 0) < GOALS[id].steps.length;

/** The step a goal is on: past its last one, `rescueAll` goes on by the hundred and others repeat it. */
function currentStep(p: Progress, id: GoalId): { need: number; pays: number } {
  const { steps } = GOALS[id], n = p.steps[id] ?? 0;
  const [need, pays] = steps[Math.min(n, steps.length - 1)];
  if (n < steps.length) return { need, pays };
  return id === 'rescueAll' ? { need: need + 100 * (n - steps.length + 1), pays } : { need, pays: PROGRESS.repeatPays };
}

function view(p: Progress, id: GoalId, r: RunReport, done: boolean): GoalView {
  const { need, pays } = currentStep(p, id);
  return { id, text: GOALS[id].text(need), have: done ? need : Math.min(need, GOALS[id].have(r, p.totals)), need, pays, done };
}

/** The three goals, with how far `r`, the run under way or just flown, has got. */
export const goalViews = (p: Progress, r: RunReport | null): GoalView[] => p.active.map((g) => view(p, g.id, r ?? NO_RUN, g.done));

const runCoins = (r: RunReport) => Math.floor(r.score / PROGRESS.pointsPerCoin) + (r.rescued > 0 ? PROGRESS.trickCoins * Math.min(PROGRESS.paidTricks, r.tricks) : 0);

/** Pays what the run has earned since it was last paid; returns the goals that met. Safe to call at any moment. */
export function payRun(p: Progress, l: Ledger, r: RunReport): GoalView[] {
  const earned = runCoins(r) - (l.coins - l.finished.reduce((t, g) => t + g.pays, 0));
  p.totals.rescued += r.rescued - l.rescued;
  p.totals.tricks += r.tricks - l.tricks;
  l.rescued = r.rescued;
  l.tricks = r.tricks;

  const met: GoalView[] = [];
  for (const g of p.active) {
    const def = GOALS[g.id];
    const reached = () => !g.done && def.have(r, p.totals) >= currentStep(p, g.id).need && (def.also?.(r) ?? true);
    while (reached()) {
      met.push(view(p, g.id, r, true));
      if (!def.total) g.done = true;
      else {
        p.steps[g.id] = (p.steps[g.id] ?? 0) + 1;
        g.done = !stepsLeft(p, g.id);
      }
    }
  }
  const coins = earned + met.reduce((t, g) => t + g.pays, 0);
  p.coins += coins;
  l.coins += coins;
  l.finished.push(...met);
  return met;
}

/** Puts the next goal in line where one was finished. For between runs. */
export function settleGoals(p: Progress): void {
  for (const g of p.active) {
    if (!g.done) continue;
    if (!GOALS[g.id].total) p.steps[g.id] = (p.steps[g.id] ?? 0) + 1;
    const at = TURNS.indexOf(g.id) + 1;
    const free = [...TURNS.slice(at), ...TURNS.slice(0, at)].filter((id) => !p.active.some((a) => a.id === id) && (id !== 'tricksAll' || p.owned.includes('stunt')));
    // Running totals stay met for good, so they never come round again.
    g.id = free.find((id) => stepsLeft(p, id)) ?? free.find((id) => !GOALS[id].total)!;
    g.done = false;
  }
}

function spend(p: Progress, price: number): boolean {
  if (p.coins < price) return false;
  p.coins -= price;
  return true;
}

/** Buys a helicopter and chooses it for Play; returns whether that worked. The UFO is not for sale. */
export function buyAircraft(p: Progress, id: AircraftId): boolean {
  if (id === 'ufo' || p.owned.includes(id) || !spend(p, PROGRESS.prices[id])) return false;
  p.owned.push(id);
  p.aircraft = id;
  return true;
}

/** How far the player is with the secret fifth place of the hangar. */
export type VisitorState = 'hidden' | 'forSale' | 'ready' | 'won';

export const visitorState = (p: Progress): VisitorState =>
  p.owned.includes('ufo') ? 'won' : p.beacon ? 'ready' : nextAircraft(p) ? 'hidden' : 'forSale';

export function buyBeacon(p: Progress): boolean {
  if (visitorState(p) !== 'forSale' || !spend(p, PROGRESS.beaconPrice)) return false;
  p.beacon = true;
  return true;
}

/** The final mission is won: the UFO is the player's, and chosen for Play. Safe to call again. */
export function winUfo(p: Progress): void {
  if (visitorState(p) !== 'ready') return;
  p.owned.push('ufo');
  p.aircraft = 'ufo';
}

export function buyColour(p: Progress, id: ColourId): boolean {
  if (p.colours.includes(id) || !spend(p, PROGRESS.colourPrice)) return false;
  p.colours.push(id);
  return true;
}

export function selectAircraft(p: Progress, id: AircraftId): boolean {
  if (!p.owned.includes(id)) return false;
  p.aircraft = id;
  return true;
}

/** Paints a helicopter the player owns in a colour they have bought; null gives back its own colours. */
export function setPaint(p: Progress, id: AircraftId, c: ColourId | null): boolean {
  if (!p.owned.includes(id)) return false;
  if (c === null) delete p.paint[id];
  else if (p.colours.includes(c)) p.paint[id] = c;
  else return false;
  return true;
}

/** The cheapest helicopter still to buy. */
export const nextAircraft = (p: Progress): HelicopterId | null =>
  HELICOPTER_IDS.filter((id) => !p.owned.includes(id)).sort((a, b) => PROGRESS.prices[a] - PROGRESS.prices[b])[0] ?? null;

/** What to save for next: the cheapest helicopter, then the beacon, which keeps its name to itself. */
export function nextToBuy(p: Progress): { name: string; price: number } | null {
  const next = nextAircraft(p);
  if (next) return { name: AIRCRAFT_TYPES[next].name, price: PROGRESS.prices[next] };
  return visitorState(p) === 'forSale' ? { name: '???', price: PROGRESS.beaconPrice } : null;
}

/** There is a helicopter, a beacon or a colour the player could buy right now. */
export function canAffordNew(p: Progress): boolean {
  const next = nextToBuy(p);
  return (next !== null && p.coins >= next.price) || (p.colours.length < COLOUR_IDS.length && p.coins >= PROGRESS.colourPrice);
}

/** No count in a save goes past this. */
const MOST = 1e9;

/** Anything from storage in, valid progress out. Never throws. */
export function normalizeProgress(raw: unknown): Progress {
  const rec = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MOST, Math.floor(v)) : 0);
  const p = newProgress();
  const r = rec(raw), paint = rec(r.paint), steps = rec(r.steps), totals = rec(r.totals);

  p.coins = count(r.coins);
  p.beacon = r.beacon === true;
  for (const id of new Set(list(r.owned))) if (id !== 'light' && AIRCRAFT_IDS.includes(id as AircraftId) && (id !== 'ufo' || p.beacon)) p.owned.push(id as AircraftId);
  for (const id of new Set(list(r.colours))) if (COLOUR_IDS.includes(id as ColourId)) p.colours.push(id as ColourId);
  selectAircraft(p, r.aircraft as AircraftId);
  for (const id of AIRCRAFT_IDS) if (paint[id]) setPaint(p, id, paint[id] as ColourId);
  for (const id of Object.keys(GOALS) as GoalId[]) if (count(steps[id])) p.steps[id] = count(steps[id]);
  p.totals = { rescued: count(totals.rescued), tricks: count(totals.tricks) };
  // This goal is always open, so its steps never lag behind the total unless the save is damaged. Paying them all
  // off at once could freeze the game.
  const { steps: all } = GOALS.rescueAll, last = all[all.length - 1][0], done = p.totals.rescued;
  const passed = done < last ? all.filter(([need]) => done >= need).length : all.length + Math.floor((done - last) / 100);
  if (passed > (p.steps.rescueAll ?? 0)) p.steps.rescueAll = passed;

  // Keep the saved goals that make sense, in their places, and fill the rest from the front of the line.
  const saved = list(r.active).map(rec).filter((g, i, all) => TURNS.includes(g.id as GoalId) && all.findIndex((o) => o.id === g.id) === i && (g.id !== 'tricksAll' || p.owned.includes('stunt')));
  const open = saved.slice(0, 2).map((g) => ({ id: g.id as GoalId, done: g.done === true }));
  for (const id of TURNS) if (open.length < 2 && !open.some((g) => g.id === id)) open.push({ id, done: false });
  p.active = [{ id: 'rescueAll', done: false }, ...open];
  return p;
}
