import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, configFromSettings, flightSummary, normalizeSettings } from '../src/ui/screens';

describe('time of day setting', () => {
  it('defaults to day and rejects anything else', () => {
    expect(normalizeSettings({}).time).toBe('day');
    expect(normalizeSettings({ time: 'dusk' as never }).time).toBe('day');
    expect(normalizeSettings({ time: 'night' }).time).toBe('night');
  });
  it('passes night into the flight config', () => {
    expect(configFromSettings({ ...DEFAULT_SETTINGS, time: 'night' }).night).toBe(true);
    expect(configFromSettings(DEFAULT_SETTINGS).night).toBe(false);
  });
  it('ends the summary with the time of day', () => {
    expect(flightSummary({ ...DEFAULT_SETTINGS, time: 'night' })).toMatch(/ · Night$/);
    expect(flightSummary(DEFAULT_SETTINGS)).toMatch(/ · Day$/);
  });
});

describe('Arcade and Realistic in Free flight', () => {
  const chosen = { ...DEFAULT_SETTINGS, airspeedKt: 75, wind: 'strong' as const };

  it('Arcade flies the simple controls from a still hover', () => {
    expect(configFromSettings({ ...chosen, difficulty: 'easy' })).toMatchObject({ controls: 'arcade', airspeedKt: 0, windKt: 0 });
    expect(configFromSettings({ ...chosen, difficulty: 'easy', aircraft: 'heavy' })).toMatchObject({ controls: 'arcade', airspeedKt: 0, windKt: 0 });
  });
  it('Realistic keeps the real controls, speed and wind', () => {
    expect(configFromSettings({ ...chosen, difficulty: 'normal' })).toMatchObject({ controls: 'direct', airspeedKt: 75, windKt: 15 });
  });
  it('starts at 700 ft unless another height was saved', () => {
    expect(normalizeSettings({}).altitudeFt).toBe(700);
    expect(normalizeSettings({ altitudeFt: 1500 }).altitudeFt).toBe(1500);
  });
  it('keeps the chosen speed and wind through a switch to Arcade and back', () => {
    const arcade = normalizeSettings({ ...chosen, difficulty: 'easy' });
    expect(configFromSettings(normalizeSettings({ ...arcade, difficulty: 'normal' }))).toMatchObject({ airspeedKt: 75, windKt: 15 });
  });
  it('sums up only what applies', () => {
    expect(flightSummary(DEFAULT_SETTINGS)).toBe('700 ft · Arcade · Day');
    expect(flightSummary({ ...chosen, difficulty: 'normal' })).toBe('700 ft · 75 kt · 15 kt from NNW · Realistic · Day');
  });
});
