import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { emptyLogbook } from '../src/game/logbook';
import { newPilot, normalizePilot } from '../src/game/pilot';
import { buyAircraft, newProgress, nextAircraft, normalizeProgress, selectAircraft, setPaint } from '../src/game/progress';
import { normalizeScores } from '../src/game/highScores';
import { RESCUE, RescueRun, bankRescue, rescueConfig } from '../src/game/rescue';
import { FlightSession } from '../src/game/session';
import { CrashFx } from '../src/render/crashFx';
import { EXTERIORS, buildRotor } from '../src/render/helicopterModel';
import { ARCADE_TUNING, newArcadeMotion, stepArcade } from '../src/sim/arcadeModel';
import { AIRCRAFT_IDS, AircraftId, HELICOPTER_IDS, UFO, hangarIds, stepAircraft } from '../src/sim/aircraft';
import { SIM_DT, trimmedState } from '../src/sim/flightModel';
import { v3 } from '../src/sim/vec';
import { DEFAULT_SETTINGS, configFromSettings, flightSummary } from '../src/ui/screens';
import { createWorld } from '../src/world/world';

const world = createWorld();

describe('the UFO is a prize, not a purchase', () => {
  it('comes last in the hangar, and only once it is owned', () => {
    expect(hangarIds(['light'])).toEqual(HELICOPTER_IDS);
    expect(HELICOPTER_IDS).toHaveLength(4);
    const all = hangarIds(['light', 'ufo']);
    expect(all).toEqual([...HELICOPTER_IDS, 'ufo']);
    expect(stepAircraft('light', -1)).toBe('stunt');
    expect(stepAircraft('light', -1, all)).toBe('ufo');
    expect(stepAircraft('ufo', 1, all)).toBe('light');
  });

  it('is never for sale, and never the next one to save for', () => {
    const p = newProgress();
    p.coins = 1e6;
    expect([buyAircraft(p, 'ufo'), selectAircraft(p, 'ufo'), setPaint(p, 'ufo', null)]).toEqual([false, false, false]);
    expect([p.coins, p.owned]).toEqual([1e6, ['light']]);
    for (const id of HELICOPTER_IDS) buyAircraft(p, id);
    expect(p.owned).toHaveLength(4);
    expect(nextAircraft(p)).toBeNull();
  });

  it('is kept from a save only with the beacon that leads to it', () => {
    const raw = { owned: ['ufo'], aircraft: 'ufo', colours: ['green'], paint: { ufo: 'green' } };
    expect(normalizeProgress(raw)).toMatchObject({ owned: ['light'], aircraft: 'light', beacon: false, paint: {} });
    expect(normalizeProgress({ ...raw, beacon: 'yes' }).owned).toEqual(['light']);
    expect(normalizeProgress({ ...raw, beacon: true })).toMatchObject({ owned: ['light', 'ufo'], aircraft: 'ufo', beacon: true, paint: { ufo: 'green' } });
  });

  it('has a place in an older logbook', () => {
    const old = normalizePilot({ ...newPilot(), logbook: { ...emptyLogbook(), airSeconds: { light: 60 } } });
    expect(old.logbook.airSeconds.ufo).toBe(0);
  });
});

describe('flying the UFO', () => {
  it('tops out at 95 m/s', () => {
    const s = trimmedState({ x: 0, y: 100, z: 0, yaw: 0, airspeed: 0, wind: v3(), aircraft: UFO }), m = newArcadeMotion();
    const flat = { surface: () => 0, isWater: () => false, topNear: () => -Infinity };
    for (let t = 0; t < 12; t += SIM_DT) stepArcade(s, m, { forward: 1, turn: 0, climb: 0 }, ARCADE_TUNING.ufo, flat, SIM_DT);
    expect(s.groundSpeed).toBeCloseTo(95, 1);
  });

  /** Hovers over the first person at this height; returns how many climbed aboard and what stood in the way. */
  const hoverAt = (id: AircraftId, agl: number) => {
    const run = new RescueRun(3, id), p = run.waiting[0];
    const s = new FlightSession(world, rescueConfig(run, false)).state;
    s.pos.x = p.x;
    s.pos.z = p.z;
    s.agl = agl;
    s.groundSpeed = 0;
    let blocked: string | null = null;
    for (let t = 0; t < RESCUE.holdSeconds + 0.1; t += SIM_DT) {
      run.step(s, true, SIM_DT);
      blocked ??= run.blocked;
    }
    return [run.aboard, blocked];
  };

  it('beams people up from higher than a helicopter can', () => {
    expect(hoverAt('ufo', 24)).toEqual([1, null]);
    expect(hoverAt('ufo', 26)).toEqual([0, 'high']);
    expect(hoverAt('light', 8)).toEqual([1, null]);
    expect(hoverAt('light', 10)).toEqual([0, 'high']);
  });

  it('has four seats, no tank and no tricks', () => {
    const run = new RescueRun(1, 'ufo'), f = new FlightSession(world, rescueConfig(run, false));
    expect([run.seats, run.fire, f.canTrick]).toEqual([4, null, false]);
  });
});

describe('the UFO model', () => {
  const model = EXTERIORS.ufo(UFO);

  it('is a saucer with lights and a beam, and no rotor', () => {
    const size = new THREE.Box3().setFromObject(model.exterior).getSize(new THREE.Vector3());
    expect(Math.abs(size.x - 9)).toBeLessThan(0.4);
    expect(Math.abs(size.z - 9)).toBeLessThan(0.4);
    expect(buildRotor(UFO).rotor.children).toHaveLength(0);
    expect(model.spinner).toBeDefined();
    expect(model.beam!.visible).toBe(false);
  });

  it('stands with its feet on the ground plane', () => {
    expect(new THREE.Box3().setFromObject(model.exterior).min.y).toBeCloseTo(-UFO.skidHeight, 1);
  });

  it('leaves a wreck without blades', () => {
    const fx = new CrashFx(), before = fx.group.children.length;
    fx.prepare(UFO, model.exterior);
    expect(fx.group.children.length - before).toBe(2); // the two halves
  });
});

describe('around the UFO', () => {
  it('its runs leave the best score for helicopters alone', () => {
    const save = { rescueBest: 100, rescuePromptsSeen: true, fireHintSeen: false }, run = { score: 5000, rescued: 9, sectionsOut: 0 };
    bankRescue(save, { ...run, aircraft: 'ufo' });
    expect(save.rescueBest).toBe(100);
    bankRescue(save, { ...run, aircraft: 'fast' });
    expect(save.rescueBest).toBe(5000);
  });

  it('has a board that older and damaged saves can lack', () => {
    const row = { id: 'a', initials: 'ABC', score: 300, rescued: 2, bestLoad: 2, at: 5, aircraft: 'ufo' };
    expect(normalizeScores({ scores: [] }, 0).ufoScores).toEqual([]);
    expect(normalizeScores({ scores: [], ufoScores: 'x' }, 0).ufoScores).toEqual([]);
    expect(normalizeScores({ ufoScores: [null, { id: 3 }, row] }, 70)).toMatchObject({ scores: [{ score: 70 }], ufoScores: [row] });
  });

  it('flies on Arcade whatever the difficulty says', () => {
    const s = { ...DEFAULT_SETTINGS, aircraft: 'ufo' as const, difficulty: 'normal' as const };
    expect(configFromSettings(s)).toMatchObject({ controls: 'arcade', difficulty: 'easy', windKt: 0, airspeedKt: 0 });
    expect(flightSummary(s)).toBe('700 ft · Arcade · Day');
  });
});

describe('the time of day in Play', () => {
  it('is night in the UFO, and day in every helicopter', () => {
    for (const id of AIRCRAFT_IDS) expect(rescueConfig(new RescueRun(1, id), false).night).toBe(id === 'ufo');
  });
});
