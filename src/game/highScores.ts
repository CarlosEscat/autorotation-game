import { AIRCRAFT_IDS, AircraftId } from '../sim/aircraft';

/** One run on the board. `rescued` and `bestLoad` are null for a best score from before the board existed. */
export interface ScoreEntry {
  id: string;
  /** Three capitals, or '' when the player never gave any. */
  initials: string;
  score: number;
  rescued: number | null;
  bestLoad: number | null;
  /** When the run began, ms since 1970. */
  at: number;
  /** What it was flown in; null for a row from before there was a choice. */
  aircraft: AircraftId | null;
}

export const BOARD_SIZE = 10;
const LETTERS = 3;

const ranked = (list: ScoreEntry[]) => [...list].sort((a, b) => b.score - a.score || a.at - b.at).slice(0, BOARD_SIZE);

/** The board with this run on it, if it earned a place. Recording the same run again updates its row. */
export function recordScore(list: ScoreEntry[], e: ScoreEntry): ScoreEntry[] {
  const others = list.filter((o) => o.id !== e.id);
  return ranked(e.score > 0 ? [...others, e] : others);
}

export const renameScore = (list: ScoreEntry[], id: string, initials: string) => list.map((e) => (e.id === id ? { ...e, initials } : e));

/** Points a run that missed the board needed on top of its own. */
export const pointsShort = (list: ScoreEntry[], score: number) => (list.length < BOARD_SIZE ? 1 : list[BOARD_SIZE - 1].score + 1) - score;

/** Unique without `crypto.randomUUID`, which phones testing over plain http do not have. */
export const newScoreId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;

const cleanInitials = (v: unknown) => (typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : '');
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

/** The board part of a save: anything from storage in, valid rows out. `oldBest` starts a board that never existed. */
export function normalizeScores(raw: { scores?: unknown; ufoScores?: unknown; initials?: unknown }, oldBest: number): { scores: ScoreEntry[]; ufoScores: ScoreEntry[]; initials: string } {
  const initials = cleanInitials(raw.initials);
  const ufoScores = validRows(raw.ufoScores);
  if (!Array.isArray(raw.scores)) {
    return { initials, ufoScores, scores: recordScore([], { id: 'before-the-board', initials: '', score: oldBest, rescued: null, bestLoad: null, at: 0, aircraft: null }) };
  }
  return { initials, ufoScores, scores: validRows(raw.scores) };
}

function validRows(raw: unknown): ScoreEntry[] {
  let scores: ScoreEntry[] = [];
  for (const r of (Array.isArray(raw) ? raw : []) as (Record<string, unknown> | null)[]) {
    const score = count(r?.score);
    if (!r || !score || typeof r.id !== 'string') continue;
    scores = recordScore(scores, { id: r.id, initials: cleanInitials(r.initials), score, rescued: count(r.rescued), bestLoad: count(r.bestLoad), at: count(r.at) ?? 0, aircraft: AIRCRAFT_IDS.find((id) => id === r.aircraft) ?? null });
  }
  return scores;
}

/** What the entry starts on: the last initials used, else the first letters of the callsign or name. */
export function suggestInitials(last: string, callsign: string, name: string): string {
  if (last) return last;
  const letters = (s: string) => s.normalize('NFD').toUpperCase().replace(/[^A-Z]/g, '');
  return (letters(callsign) || letters(name)).slice(0, LETTERS).padEnd(LETTERS, 'A');
}

/** Three letters being chosen, by typing or by stepping through the alphabet. */
export class InitialsEntry {
  slot = 0;
  private letters: string[];
  /** Keys still down from flying repeat; they count only once pressed again here. */
  private pressed = '';

  constructor(start: string) {
    this.letters = [...start];
  }

  get value() {
    return this.letters.join('');
  }

  step(slot: number, by: number) {
    this.slot = slot;
    this.letters[slot] = String.fromCharCode(65 + ((this.letters[slot].charCodeAt(0) - 65 + by + 26) % 26));
  }

  /** `key` is a KeyboardEvent's key. */
  key(key: string, repeat: boolean): 'save' | 'cancel' | null {
    if (repeat && !(key.startsWith('Arrow') && key === this.pressed)) return null;
    this.pressed = key;
    if (key === 'Enter') return 'save';
    if (key === 'Escape') return 'cancel';
    if (key === 'ArrowUp') this.step(this.slot, 1);
    else if (key === 'ArrowDown') this.step(this.slot, -1);
    else if (key === 'ArrowLeft' || key === 'Backspace') this.slot = Math.max(0, this.slot - 1);
    else if (key === 'ArrowRight') this.slot = Math.min(LETTERS - 1, this.slot + 1);
    else if (/^[a-z]$/i.test(key)) {
      this.letters[this.slot] = key.toUpperCase();
      this.slot = Math.min(LETTERS - 1, this.slot + 1);
    }
    return null;
  }
}
