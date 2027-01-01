import { describe, expect, it } from 'vitest';
import {
  GoalId, PROGRESS, Progress, buyAircraft, buyBeacon, buyColour, canAffordNew, goalViews, newLedger, newProgress, nextAircraft, nextToBuy, normalizeProgress, payRun, selectAircraft, setPaint, settleGoals, visitorState, winUfo,
} from '../src/game/progress';
import { RunReport } from '../src/game/rescue';

const report = (o: Partial<RunReport> = {}): RunReport => ({ score: 0, rescued: 0, fullLoads: 0, bumps: 0, tricks: 0, lastSecond: 0, ended: null, ...o });
const ids = (p: Progress) => p.active.map((g) => g.id);
const withGoals = (...goals: GoalId[]): Progress => ({ ...newProgress(), active: goals.map((id) => ({ id, done: false })) });
const pay = (p: Progress, r: Partial<RunReport>) => payRun(p, newLedger(), report(r));

describe('a new player', () => {
  it('has the trainer, no coins and three goals', () => {
    const p = newProgress();
    expect([p.coins, p.owned, p.aircraft, p.colours, p.paint]).toEqual([0, ['light'], 'light', [], {}]);
    expect(goalViews(p, null)).toEqual([
      { id: 'rescueAll', text: 'Rescue 10 people in all', have: 0, need: 10, pays: 50, done: false },
      { id: 'fullLoads', text: 'Deliver 1 full load', have: 0, need: 1, pays: 50, done: false },
      { id: 'score', text: 'Score 500 in one run', have: 0, need: 500, pays: 50, done: false },
    ]);
  });
});

describe('paying for a run', () => {
  it('pays a coin for ten points, plus goals, and only once however often it is saved', () => {
    const p = newProgress(), l = newLedger();
    expect(payRun(p, l, report({ score: 1259, rescued: 5, fullLoads: 1 })).map((g) => g.id)).toEqual(['fullLoads', 'score']);
    expect([p.coins, l.coins, p.totals.rescued]).toEqual([225, 225, 5]);
    expect(payRun(p, l, report({ score: 1259, rescued: 5, fullLoads: 1 }))).toEqual([]);
    expect(p.coins).toBe(225);
    payRun(p, l, report({ score: 1350, rescued: 6, fullLoads: 1 }));
    expect([p.coins, p.totals.rescued, l.finished.length]).toEqual([235, 6, 2]);
  });
  it('pays for the first ten tricks, once somebody is delivered', () => {
    const p = newProgress(), l = newLedger();
    payRun(p, l, report({ tricks: 12 }));
    expect(p.coins).toBe(0);
    payRun(p, l, report({ tricks: 12, rescued: 1 }));
    expect([p.coins, p.totals.tricks]).toEqual([50, 12]);
  });
  it('pays every step of a running total that a run passes', () => {
    const p = newProgress();
    p.totals.rescued = 8;
    expect(pay(p, { rescued: 20 }).map((g) => g.pays)).toEqual([50, 100]);
    expect(p.coins).toBe(150);
    expect(goalViews(p, null)[0]).toMatchObject({ have: 28, need: 50, pays: 200, done: false });
    pay(p, { rescued: 75 });
    expect(goalViews(p, null)[0]).toMatchObject({ have: 103, need: 200, pays: 200 });
    pay(p, { rescued: 100 });
    expect(goalViews(p, null)[0]).toMatchObject({ need: 300 });
  });
});

describe('goals', () => {
  it('a clean run has to reach the end of the clock without a bump', () => {
    const met = (r: Partial<RunReport>) => pay(withGoals('rescueAll', 'cleanRun', 'score'), { rescued: 3, ...r }).some((g) => g.id === 'cleanRun');
    expect(met({ ended: 'time' })).toBe(true);
    expect(met({ ended: 'crash' })).toBe(false);
    expect(met({ ended: null })).toBe(false);
    expect(met({ ended: 'time', bumps: 1 })).toBe(false);
    expect(met({ ended: 'time', rescued: 2 })).toBe(false);
  });
  it('others count even when the run ends in a crash', () => {
    expect(pay(newProgress(), { fullLoads: 1, ended: 'crash' }).map((g) => g.id)).toEqual(['fullLoads']);
  });
  it('a finished one stays ticked until it is replaced by the next in line', () => {
    const p = newProgress();
    pay(p, { fullLoads: 1 });
    expect(goalViews(p, null)[1]).toMatchObject({ id: 'fullLoads', done: true, need: 1 });
    settleGoals(p);
    expect(ids(p)).toEqual(['rescueAll', 'rescueRun', 'score']);
    expect(p.steps.fullLoads).toBe(1);
    settleGoals(p);
    expect(ids(p)).toEqual(['rescueAll', 'rescueRun', 'score']);
  });
  it('ask for more each time round', () => {
    const p = withGoals('rescueAll', 'lastSecond', 'cleanRun');
    p.steps.fullLoads = 1;
    p.active[1].done = true;
    settleGoals(p); // round again to the first in line
    expect(goalViews(p, null)[1]).toMatchObject({ id: 'fullLoads', text: 'Deliver 2 full loads in one run', need: 2, pays: 100 });
  });
  it('are always three different ones, through 200 perfect runs', () => {
    for (const stunt of [false, true]) {
      const p = newProgress();
      if (stunt) p.owned.push('stunt');
      const seen = new Set<GoalId>();
      let repeats = 0;
      for (let k = 0; k < 200; k++) {
        settleGoals(p);
        expect(ids(p)[0]).toBe('rescueAll');
        expect(new Set(ids(p)).size).toBe(3);
        ids(p).forEach((id) => seen.add(id));
        const views = goalViews(p, null);
        for (const g of pay(p, { score: 9000, rescued: 20, fullLoads: 6, tricks: 5, lastSecond: 3, ended: 'time' })) expect(g.pays).toBeGreaterThan(0);
        if (k > 150) repeats += views.slice(1).filter((g) => g.pays === PROGRESS.repeatPays).length;
        expect(p.active.slice(1).every((g) => g.done || g.id === 'tricksAll')).toBe(true);
      }
      expect(seen.has('tricksAll')).toBe(stunt);
      expect(repeats).toBe(98); // both open goals of the last 49 runs
    }
  });
});

describe('buying', () => {
  it('needs enough coins, charges once and selects the helicopter', () => {
    const p = newProgress();
    p.coins = 999;
    expect(buyAircraft(p, 'heavy')).toBe(false);
    expect([p.coins, p.owned, p.aircraft]).toEqual([999, ['light'], 'light']);
    p.coins = 2500;
    expect(buyAircraft(p, 'heavy')).toBe(true);
    expect(buyAircraft(p, 'heavy')).toBe(false);
    expect([p.coins, p.owned, p.aircraft]).toEqual([1500, ['light', 'heavy'], 'heavy']);
  });
  it('sells a colour once', () => {
    const p = newProgress();
    p.coins = 200;
    expect(buyColour(p, 'green')).toBe(true);
    expect(buyColour(p, 'green')).toBe(false);
    expect(buyColour(p, 'white')).toBe(false);
    expect([p.coins, p.colours]).toEqual([50, ['green']]);
  });
  it('only lets the player use what they own', () => {
    const p = newProgress();
    expect(selectAircraft(p, 'fast')).toBe(false);
    expect(setPaint(p, 'light', 'green')).toBe(false);
    p.colours.push('green');
    expect(setPaint(p, 'light', 'green')).toBe(true);
    expect(setPaint(p, 'heavy', 'green')).toBe(false); // not bought yet
    expect(p.paint).toEqual({ light: 'green' });
    expect(setPaint(p, 'light', null)).toBe(true);
    expect([p.aircraft, p.paint]).toEqual(['light', {}]);
  });
  it('knows what comes next', () => {
    const p = newProgress();
    expect(nextAircraft(p)).toBe('heavy');
    expect(canAffordNew(p)).toBe(false);
    p.coins = 150;
    expect(canAffordNew(p)).toBe(true);
    p.colours.push('white', 'yellow', 'orange', 'green', 'purple', 'black');
    expect(canAffordNew(p)).toBe(false);
    p.owned.push('heavy', 'stunt', 'fast');
    p.coins = 99999;
    expect([nextAircraft(p), canAffordNew(p)]).toEqual([null, true]); // the beacon
  });
});

describe('progress in a save', () => {
  it('starts afresh from nothing or nonsense', () => {
    for (const raw of [undefined, null, 'x', 7, [], {}, { coins: NaN }, { coins: -5 }, { owned: [], aircraft: 'fast' }, { owned: 'heavy', active: {}, steps: 3, totals: null, paint: [] }]) expect(normalizeProgress(raw)).toEqual(newProgress());
  });
  it('drops what it does not know and puts the goals right', () => {
    const p = normalizeProgress({
      coins: 12.7, owned: ['heavy', 'heavy', 'blimp'], aircraft: 'stunt', colours: ['green', 'pink', 'green'], paint: { heavy: 'green', light: 'white', blimp: 'green' },
      active: [{ id: 'score', done: true }, { id: 'score' }, { id: 'tricksAll' }, null], steps: { score: 2, fullLoads: -1, blimp: 4 }, totals: { rescued: 30, tricks: 'x' },
    });
    expect(p).toMatchObject({ coins: 12, owned: ['light', 'heavy'], aircraft: 'light', colours: ['green'], paint: { heavy: 'green' }, steps: { score: 2 }, totals: { rescued: 30, tricks: 0 } });
    expect(ids(p)[0]).toBe('rescueAll');
    expect(new Set(ids(p)).size).toBe(3);
    expect(ids(p)).not.toContain('tricksAll');
    expect(p.active.find((g) => g.id === 'score')).toEqual({ id: 'score', done: true });
  });
  it('survives absurd totals: nothing old is paid again, and the next goal is within reach', () => {
    for (const rescued of [1e8, 1e300]) {
      const p = normalizeProgress({ totals: { rescued } });
      const [goal] = goalViews(p, null);
      expect(goal.need - p.totals.rescued).toBeGreaterThan(0);
      expect(goal.need - p.totals.rescued).toBeLessThanOrEqual(100);
      expect(pay(p, { rescued: 1 }).length).toBeLessThanOrEqual(1);
    }
    expect(goalViews(normalizeProgress({ totals: { rescued: 28 } }), null)[0]).toMatchObject({ have: 28, need: 50 });
  });
  it('still pays for tricks done before their goal came up', () => {
    expect(normalizeProgress({ totals: { tricks: 60 } }).steps.tricksAll).toBeUndefined();
  });
  it('comes back as it was', () => {
    const p = newProgress();
    p.coins = 3000;
    buyAircraft(p, 'stunt');
    buyColour(p, 'black');
    setPaint(p, 'stunt', 'black');
    pay(p, { score: 800, rescued: 12, fullLoads: 1 });
    expect(normalizeProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe('the beacon and the UFO', () => {
  const saved = (coins: number, ...owned: Progress['owned']): Progress => ({ ...newProgress(), coins, owned: ['light', ...owned] });
  const all = ['heavy', 'fast', 'stunt'] as const;

  it('the beacon needs all four helicopters and its price, and is charged once', () => {
    const three = saved(9000, 'heavy', 'fast'), poor = saved(PROGRESS.beaconPrice - 1, ...all), p = saved(PROGRESS.beaconPrice + 10, ...all);
    expect([buyBeacon(three), three.coins, three.beacon]).toEqual([false, 9000, false]);
    expect([buyBeacon(poor), poor.coins, poor.beacon]).toEqual([false, PROGRESS.beaconPrice - 1, false]);
    expect([buyBeacon(p), p.coins, p.beacon]).toEqual([true, 10, true]);
    p.coins = 9000;
    expect([buyBeacon(p), p.coins]).toEqual([false, 9000]);
  });

  it('the fifth place goes from hidden to for sale, ready and won', () => {
    const p = saved(PROGRESS.beaconPrice, 'heavy', 'fast');
    expect(visitorState(p)).toBe('hidden');
    p.owned.push('stunt');
    expect(visitorState(p)).toBe('forSale');
    buyBeacon(p);
    expect(visitorState(p)).toBe('ready');
    winUfo(p);
    expect(visitorState(p)).toBe('won');
  });

  it('winning gives the UFO and chooses it, once, and lasts in a save', () => {
    const p = saved(PROGRESS.beaconPrice, ...all);
    winUfo(p);
    expect(p.owned).not.toContain('ufo'); // no beacon, no mission to win
    buyBeacon(p);
    winUfo(p);
    winUfo(p);
    expect([p.owned.filter((id) => id === 'ufo').length, p.aircraft]).toEqual([1, 'ufo']);
    expect(normalizeProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('comes next once every helicopter is owned, and lights the Hangar key', () => {
    const p = saved(0, 'heavy', 'stunt');
    p.colours = ['white', 'yellow', 'orange', 'green', 'purple', 'black'];
    expect(nextToBuy(p)).toEqual({ name: 'Arrow', price: PROGRESS.prices.fast });
    p.owned.push('fast');
    expect([nextToBuy(p), canAffordNew(p)]).toEqual([{ name: '???', price: PROGRESS.beaconPrice }, false]);
    p.coins = PROGRESS.beaconPrice;
    expect(canAffordNew(p)).toBe(true);
    buyBeacon(p);
    p.coins = 99999;
    expect([nextToBuy(p), canAffordNew(p)]).toEqual([null, false]);
  });
});
