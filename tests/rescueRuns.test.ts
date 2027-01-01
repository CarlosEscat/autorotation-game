import { describe, expect, it } from 'vitest';
import { RESCUE_START_AGL, RescueRun, rescueConfig } from '../src/game/rescue';
import { FlightSession } from '../src/game/session';
import { SIM_DT } from '../src/sim/flightModel';
import { neutralControls } from '../src/sim/state';
import { createWorld } from '../src/world/world';
import { rescueBot } from './rescueBot';

const world = createWorld();

function play(seed: number, skill: number, load: number) {
  const run = new RescueRun(seed);
  const flight = new FlightSession(world, rescueConfig(run, true));
  const bot = rescueBot(skill, load);
  while (!run.over && flight.state.time < 900) {
    flight.step(bot(flight.state, run, SIM_DT), SIM_DT);
    for (const e of flight.events.splice(0)) if (e.type === 'bump') run.bump();
    run.step(flight.state, true, SIM_DT);
  }
  return { run, seconds: flight.state.time };
}

describe('whole rescue runs', () => {
  it('starts hovering over the lake at the start height', () => {
    const f = new FlightSession(world, rescueConfig(new RescueRun(1), true));
    expect(f.state.agl).toBeCloseTo(RESCUE_START_AGL, 1);
    expect(f.arcade).toBe(true);
  });

  it('the heavy starts with a full tank and can drop it', () => {
    const f = new FlightSession(world, rescueConfig(new RescueRun(1, 'heavy'), true));
    expect(f.waterLevel).toBe(1);
    f.step({ ...neutralControls(), dropWater: true }, SIM_DT);
    expect(f.dropping).toBe(true);
  });

  it('a slow player rescues someone, a good one lasts longer, and every run ends', () => {
    const seeds = [1, 2, 3, 4, 5];
    const slow = seeds.map((s) => play(s, 0, 1)), good = seeds.map((s) => play(s, 1, 3));
    const line = (r: ReturnType<typeof play>) => `${Math.round(r.seconds)}s/${r.run.rescued}/${r.run.score}`;
    console.log('slow', slow.map(line).join(' '), '| good', good.map(line).join(' '));
    slow.forEach((r, i) => {
      expect(r.run.rescued).toBeGreaterThanOrEqual(1);
      expect(good[i].seconds).toBeGreaterThan(r.seconds);
      expect(good[i].run.score).toBeGreaterThan(r.run.score);
    });
    for (const r of [...slow, ...good]) expect(r.run.over).toBe(true);
  }, 30_000);
});
