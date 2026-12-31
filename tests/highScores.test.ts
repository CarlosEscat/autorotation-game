import { describe, expect, it } from 'vitest';
import { BOARD_SIZE, InitialsEntry, ScoreEntry, normalizeScores, pointsShort, recordScore, renameScore, suggestInitials } from '../src/game/highScores';

const entry = (id: string, score: number, at = 0): ScoreEntry => ({ id, initials: 'CAR', score, rescued: 1, bestLoad: 1, at, aircraft: 'light' });
const full = Array.from({ length: BOARD_SIZE }, (_, i) => entry(`r${i}`, 1000 - i * 100, i));

describe('the board', () => {
  it('lists the best first, and the earlier run first on a tie', () => {
    const list = [entry('late', 300, 9), entry('low', 100, 1), entry('early', 300, 2)].reduce(recordScore, [] as ScoreEntry[]);
    expect(list.map((e) => e.id)).toEqual(['early', 'late', 'low']);
  });
  it('keeps ten, dropping the lowest', () => {
    const list = recordScore(full, entry('new', 550, 99));
    expect(list).toHaveLength(BOARD_SIZE);
    expect(list.map((e) => e.id)).not.toContain('r9');
    expect(list[5].id).toBe('new');
  });
  it('leaves out a score of 0, and one that only ties tenth place', () => {
    expect(recordScore([], entry('zero', 0))).toEqual([]);
    expect(recordScore(full, entry('tie', 100, 99))).toEqual(full);
  });
  it('keeps one row per run, updated as the run goes on', () => {
    const list = recordScore(recordScore([], entry('a', 100)), entry('a', 450));
    expect(list.map((e) => e.score)).toEqual([450]);
  });
  it('renames one row only', () => {
    expect(renameScore([entry('a', 2), entry('b', 1)], 'b', 'ANA').map((e) => e.initials)).toEqual(['CAR', 'ANA']);
  });
  it('says how many points were missing for a place', () => {
    expect(pointsShort(full, 40)).toBe(61);
    expect(pointsShort([], 0)).toBe(1);
  });
});

describe('the board in a save', () => {
  it('turns an old best score into the first row, once', () => {
    const { scores, initials } = normalizeScores({}, 450);
    expect(initials).toBe('');
    expect(scores).toMatchObject([{ initials: '', score: 450, rescued: null }]);
    expect(normalizeScores({ scores: [] }, 450).scores).toEqual([]);
    expect(normalizeScores({}, 0).scores).toEqual([]);
  });
  it('drops damaged rows, keeps good ones and puts them in order', () => {
    const raw = [null, 'x', { ...entry('text', 1), score: '900' }, { ...entry('bad', 1), score: NaN }, entry('low', 100), entry('high', 200), entry('high', 200)];
    expect(normalizeScores({ scores: raw }, 0).scores.map((e) => e.id)).toEqual(['high', 'low']);
  });
  it('keeps the helicopter of a run, and does without it for older rows', () => {
    const { aircraft: _, ...old } = entry('old', 1);
    const raw = [{ ...entry('new', 3), aircraft: 'heavy' }, { ...entry('odd', 2), aircraft: 'toString' }, old];
    expect(normalizeScores({ scores: raw }, 0).scores.map((e) => e.aircraft)).toEqual(['heavy', null, null]);
    expect(normalizeScores({}, 450).scores[0].aircraft).toBeNull();
  });
  it('never lets a save put anything but three capitals on screen', () => {
    const raw = [{ ...entry('a', 5), initials: '<b>', rescued: '<i>', bestLoad: {} }];
    expect(normalizeScores({ scores: raw, initials: 'toolong' }, 0)).toMatchObject({ initials: '', scores: [{ initials: '', rescued: null, bestLoad: null }] });
    expect(normalizeScores({ initials: 'ANA' }, 0).initials).toBe('ANA');
  });
});

describe('entering initials', () => {
  const type = (e: InitialsEntry, ...keys: string[]) => keys.map((k) => e.key(k, false));

  it('starts from the callsign or name, else AAA', () => {
    expect(suggestInitials('', 'Víper 7', 'Ana')).toBe('VIP');
    expect(suggestInitials('', '', 'Al')).toBe('ALA');
    expect(suggestInitials('', '', '')).toBe('AAA');
    expect(suggestInitials('ZED', 'Viper', '')).toBe('ZED');
  });
  it('types letters and saves on Enter', () => {
    const e = new InitialsEntry('AAA');
    expect(type(e, 'm', 'R', 'p', 'Enter')).toEqual([null, null, null, 'save']);
    expect(e.value).toBe('MRP');
  });
  it('steps letters round the alphabet and moves between them', () => {
    const e = new InitialsEntry('AAA');
    type(e, 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft');
    expect(e.value).toBe('BZA');
    expect(e.slot).toBe(0);
  });
  it('goes back a letter on Backspace and ignores anything else', () => {
    const e = new InitialsEntry('AAA');
    type(e, 'b', 'c', 'Backspace', '7', 'é', 'Shift', 'd');
    expect(e.value).toBe('BDA');
  });
  it('ignores a key still held from flying, but repeats an arrow pressed here', () => {
    const e = new InitialsEntry('AAA');
    e.key('ArrowUp', true);
    e.key('w', true);
    expect(e.value).toBe('AAA');
    e.key('ArrowUp', false);
    e.key('ArrowUp', true);
    expect(e.value).toBe('CAA');
    expect(e.key('Enter', true)).toBeNull();
  });
  it('cancels on Escape', () => {
    expect(new InitialsEntry('AAA').key('Escape', false)).toBe('cancel');
  });
});
