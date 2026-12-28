import { describe, expect, it } from 'vitest';
import { normalizeRescue } from '../src/game/rescue';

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
