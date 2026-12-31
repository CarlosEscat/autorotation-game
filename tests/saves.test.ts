import { describe, expect, it } from 'vitest';
import { bankRescue, normalizeRescue } from '../src/game/rescue';
import { DANGER_TEXT, DangerWarning } from '../src/game/rescuePrompts';

describe('rescue part of a save', () => {
  it('loads a missing or damaged best score as 0', () => {
    for (const rescueBest of [undefined, null, -5, NaN, Infinity, '900', {}]) expect(normalizeRescue({ rescueBest }).rescueBest).toBe(0);
    expect(normalizeRescue({ rescueBest: 450.7 }).rescueBest).toBe(450);
  });
  it('counts the prompts as seen only when it says exactly that', () => {
    expect(normalizeRescue({ rescuePromptsSeen: true }).rescuePromptsSeen).toBe(true);
    for (const rescuePromptsSeen of [undefined, 1, 'true', false]) expect(normalizeRescue({ rescuePromptsSeen }).rescuePromptsSeen).toBe(false);
  });
});

describe('the warning that runs are dangerous now', () => {
  it('is due until the save says exactly that it was seen, older saves included', () => {
    expect(normalizeRescue({ rescuePromptsSeen: true }).rescueDangerSeen).toBe(false);
    expect(normalizeRescue({ rescueDangerSeen: true }).rescueDangerSeen).toBe(true);
    expect(normalizeRescue({ rescueDangerSeen: 1 }).rescueDangerSeen).toBe(false);
  });
  it('stays until some seconds after the first input', () => {
    const w = new DangerWarning();
    for (let t = 0; t < 60; t++) expect(w.update(false, 1)).toBe(DANGER_TEXT);
    expect([w.update(true, 1), w.done]).toEqual([DANGER_TEXT, false]);
    expect([w.update(true, 10), w.done]).toEqual([null, true]);
  });
});

describe('banking a run', () => {
  it('keeps a better score and a first rescue, however the run ends', () => {
    const save = { rescueBest: 500, rescuePromptsSeen: false };
    bankRescue(save, { score: 1500, rescued: 8 });
    expect(save).toEqual({ rescueBest: 1500, rescuePromptsSeen: true });
  });
  it('never lowers the best or forgets that the prompts were seen', () => {
    const save = { rescueBest: 500, rescuePromptsSeen: true };
    bankRescue(save, { score: 100, rescued: 0 });
    expect(save).toEqual({ rescueBest: 500, rescuePromptsSeen: true });
  });
  it('leaves the prompts for next time when nobody was rescued', () => {
    const save = { rescueBest: 0, rescuePromptsSeen: false };
    bankRescue(save, { score: 0, rescued: 0 });
    expect(save).toEqual({ rescueBest: 0, rescuePromptsSeen: false });
  });
});
