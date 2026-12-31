# Rescue Run Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crashes that end a Rescue run, and coins, goals, helicopters and paint that carry over between runs.

**Architecture:** The arcade model's on/off guard becomes three modes, and Play uses the new middle one. `RescueRun` counts what happened in a run; a new browser-free module, `src/game/progress.ts`, turns those counts into coins and goals and owns all buying. `game.ts` connects them; the Play hangar is its own UI file.

**Tech Stack:** TypeScript, three.js, Vite, Vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-31-rescue-rewards-design.md`

## Global Constraints

- Free flight and Training fly exactly as before, with all four helicopters free.
- Prices: Heavy 1,000; BO 105 2,000; Arrow 3,500; each colour 150. Seats: 3, 5, 3, 3 for light, heavy, stunt, fast.
- Points for a load of 0 to 5: 0, 100, 250, 450, 700, 1000.
- 1 coin per 10 points; 5 per completed trick, first 10 in a run, only if someone was delivered.
- One press from the menu to playing; Play again is the main results button and keeps Enter.
- Every number a designer might tune sits in `RESCUE` or `PROGRESS`, nowhere else.
- Any save, old, empty or damaged, loads without throwing.
- Work on a branch, `rescue-rewards`. Every task ends with `npm test` and `npm run typecheck` passing, then a commit.

## Measured before planning

- With ground-only help, 100 low flat-out flights each: Trainer and Heavy never touched the ground at speed. **The Arrow did in 39 and the BO 105 in 6.** Task 1 fixes this.
- All 22 pickup spots and the helipad are clear of obstacles for 24 m, enough for the Heavy at the edge of the ring (14 + 8.2 m). No spot needs moving; Task 3 pins it.
- `redHeavy`, `blue` and `navy` are each used by one helicopter only. Only the Trainer's `red` is shared (with the BO 105's stripes).

## Review Focus

1. Pressing Buy twice quickly: one purchase, one charge (Task 4).
2. The clock reaching zero in the same step as a crash: one ending, one results screen (Task 2).
3. Holding or mashing Enter during the explosion: shows the results, never starts another run by itself (Task 2).
4. A save whose chosen helicopter is not owned, or that lost the Trainer: falls back to an owned Trainer (Task 4).
5. Leaving the hangar while trying on a colour that was not bought: the old colour returns (Task 7).

## File Structure

| File | Responsibility |
| --- | --- |
| `src/sim/arcadeModel.ts`, `src/game/session.ts` | Guard modes; what counts as a crash |
| `src/game/rescue.ts` | One run: seats, scoring, counts, how it ended |
| `src/game/progress.ts` (new) | Coins, goals, ownership, paint choices, their numbers and their save data |
| `src/ui/hangar.ts` (new) | The Play hangar screen |
| `src/ui/screens.ts`, `src/hud/rescueHud.ts`, `src/style.css` | Results, pause, menu key, seats, goal note |
| `src/render/bodyPaint.ts` (new) | Which material is each helicopter's body, and recolouring it |
| `src/game/game.ts` | Wiring only |

---

### Task 1: Ground-only guard

**Files:** Modify `src/sim/arcadeModel.ts`, `src/game/session.ts`, `src/ui/screens.ts:79`. Test: `tests/arcadeSafety.test.ts`, `tests/arcadeSession.test.ts`, `tests/fast.test.ts:42`.

**Interfaces — Produces:**
- `export type ArcadeGuard = 'full' | 'ground' | 'none'` in `arcadeModel.ts`; the last parameter of `stepArcade` becomes `guard: ArcadeGuard = 'full'`.
- `FlightConfig.guard?: ArcadeGuard` replaces `crashable`. Default `'full'`. Free flight on Arcade passes `'none'`.

- [ ] **Step 1: Failing tests.** Replace `crashable: true` with `guard: 'none'` and the `false` in `fast.test.ts` with `'none'`; assertions there stay as they are. Add:
  - `arcadeSafety`: `'ground guard: never touches the ground at speed'`, for all of `AIRCRAFT_IDS`. Call `stepArcade` directly with surroundings whose `topNear` returns `-Infinity`; 100 flights with the starts and weaving of the existing test, 10 m up, 20 s, with `climb` 0 and again with -1. Assert it is never down on dry land with `Math.abs(m.speed) > 12`.
  - `arcadeSession`, `describe('ground-guarded flights')`, reusing `forest` and `MEADOW`:
    - flown fast into the tree at crown height: events contain `'crash'`, reason matches `/tree/`
    - the existing slow-touch setup (`forest.z - 6.8`, 6 ft, climb 1): contains `'bump'`, not crashed
    - stick forward and down over the meadow for 8 s, and over the lake: not crashed
    - `aircraft: 'stunt'`, 15 ft over the meadow, `startTrick('loop')`, 6 s: crashed, reason `'Too low for a loop'`
- [ ] **Step 2:** `npx vitest run tests/arcadeSafety.test.ts tests/arcadeSession.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - `'ground'` behaves as guarded everywhere, but `clearHeight` ignores `topNear`.
  - In `'ground'` only, the climb limit becomes `Math.max(AVOID_CLIMB, 0.4 * speed)` and the climb rate may change at 60 m/s² instead of 25 while it is climbing over something. Those two numbers are starting values: raise them until the safety test passes for all four. `'full'` must not change.
  - Session: a strike above `SAFE_BUMP` crashes unless the guard is `'full'`. Flying into the ground or water at speed crashes only with `'none'`. The trick rules stay as they are.
- [ ] **Step 4:** `npm test`. Expected: all pass, including the untouched light and heavy safety tests.
- [ ] **Step 5:** Commit `feat: arcade guard that clears hills but not trees`.

### Task 2: A crash ends the run

**Files:** Modify `src/game/rescue.ts`, `src/game/game.ts`, `src/ui/screens.ts`. Test: `tests/rescue.test.ts`.

**Interfaces — Produces:**
- `RescueRun.ended: 'time' | 'crash' | null`, `RescueRun.crashReason: string | null`, `RescueRun.crash(reason: string): void`
- `rescueConfig(run: RescueRun, protectedRun: boolean): FlightConfig`, with guard `'full'` when protected, else `'ground'`
- `RESCUE.crashSeconds = 2`; `RescueResult` gains `crashReason: string | null`

- [ ] **Step 1: Failing tests** in `rescue.test.ts`:
  - after delivering 2 and collecting 1, `crash('Main rotor struck a tree')` gives `score` 250, `rescued` 2, `aboard` 0, `over` true, `ended` `'crash'`, and exactly one `over` event
  - `crash` after the clock ran out changes nothing (`ended` stays `'time'`, no second event); stepping after a crash changes nothing
  - `rescueConfig(run, true).guard` is `'full'`; with `false`, `'ground'`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement the rules**, then wire `game.ts`:
  - `startRescue` passes `!this.saved.rescuePromptsSeen`, read once at the start, so the rules never change during a run.
  - `stepRescue`: if `session.crashed`, call `run.crash(session.crashReason ?? 'Crashed')` before `run.step`.
  - On a crash, hide the rescue display and touch controls, save at once, and show the results after `crashSeconds`. Enter or a pointer press ends the wait early. Ignore repeated keydowns (`e.repeat`) here, and ignore confirm for the first 0.6 s of the results screen (the existing `ENTRY_GRACE` idea). Pause does nothing during the wait.
  - A run that ends by the clock behaves as today.
  - `resultHead` says "Crashed" and the reason instead of "Time's up".
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5: In the browser.** With a cleared save, fly at trees: only bumps. Rescue one person, start a new run, hit a tree fast: explosion, then results with the delivered score. Hold Enter through the explosion: the results stay.
- [ ] **Step 6:** Commit `feat: a crash ends the Rescue run`.

### Task 3: Seats and run counts

**Files:** Modify `src/game/rescue.ts`, `src/hud/rescueHud.ts`, `src/game/highScores.ts`, `src/game/game.ts`, `src/ui/screens.ts`. Test: `tests/rescue.test.ts`, `tests/highScores.test.ts`.

**Interfaces — Produces:**
- `new RescueRun(seed: number, aircraft: AircraftId = 'light')`, with readonly `aircraft` and `seats`; `rescueConfig` uses that aircraft
- `RESCUE.seats: Record<AircraftId, number>` replaces `RESCUE.capacity`; `RESCUE.lastSeconds = 5`
- `RescueRun.trickDone(): void`
- `RescueRun.report(): RunReport`, where `RunReport = { score: number; rescued: number; fullLoads: number; bumps: number; tricks: number; lastSecond: number; ended: 'time' | 'crash' | null }`
- `ScoreEntry.aircraft: AircraftId | null` (null for older rows)

- [ ] **Step 1: Failing tests:**
  - heavy: five fit aboard, a sixth does not; delivering 5 gives 1,000 points, `fullLoads` 1; delivering 4 gives 700, `fullLoads` 0
  - light: delivering 3 gives `fullLoads` 1
  - delivering with 4.9 s left before the bonus gives `lastSecond` 1; with 5.1 s, 0
  - bumps and tricks are counted; neither counts once the run is over
  - every spot and `HELIPAD` has no obstacle within `RESCUE.ringRadius + HEAVY.rotorRadius`
  - `normalizeScores`: a row without `aircraft`, or with an unknown one, loads with `aircraft: null`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** The display draws `run.seats` seats when a run starts. A trick is done when `session.inTrick` goes from true to false without a crash. In a Rescue run, hide the water gauge and water button and ignore the drop control. New high score rows show the helicopter's name.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Commit `feat: seats per helicopter and run counts`.

### Task 4: Coins, goals and ownership

**Files:** Create `src/game/progress.ts`. Test: create `tests/progress.test.ts`.

**Interfaces — Consumes:** `RunReport`, `AircraftId`, `AIRCRAFT_IDS`. **Produces:**

```ts
export type ColourId = 'white' | 'yellow' | 'orange' | 'green' | 'purple' | 'black';
export type GoalId = 'rescueAll' | 'fullLoads' | 'score' | 'rescueRun' | 'cleanRun' | 'lastSecond' | 'tricksAll';
export interface Progress {
  coins: number;
  owned: AircraftId[];
  aircraft: AircraftId;                              // chosen for Play
  colours: ColourId[];                               // bought
  paint: Partial<Record<AircraftId, ColourId>>;      // absent: its own colours
  active: { id: GoalId; done: boolean }[];           // always three, rescueAll first
  steps: Partial<Record<GoalId, number>>;            // steps finished so far
  totals: { rescued: number; tricks: number };
}
export interface GoalView { id: GoalId; text: string; have: number; need: number; pays: number; done: boolean }
/** What one run has been paid so far. */
export interface Ledger { coins: number; rescued: number; tricks: number; finished: GoalView[] }

export const PROGRESS: { prices: Record<AircraftId, number>; colourPrice: number; pointsPerCoin: number; trickCoins: number; paidTricks: number; repeatPays: number };
export const newProgress: () => Progress;
export const newLedger: () => Ledger;
export function payRun(p: Progress, l: Ledger, r: RunReport): GoalView[];    // goals newly met by this call
export function settleGoals(p: Progress): void;                              // replaces finished goals
export function goalViews(p: Progress, r: RunReport | null): GoalView[];
export function buyAircraft(p: Progress, id: AircraftId): boolean;           // also selects it
export function buyColour(p: Progress, id: ColourId): boolean;
export function selectAircraft(p: Progress, id: AircraftId): boolean;        // owned ones only
export function setPaint(p: Progress, id: AircraftId, c: ColourId | null): boolean; // bought ones only
export function nextAircraft(p: Progress): AircraftId | null;                // cheapest not owned
export function canAffordNew(p: Progress): boolean;                          // a helicopter or colour not yet owned
export function normalizeProgress(raw: unknown): Progress;
```

Goal rules, with the steps and pay from the table in section 3 of the spec:

- `rescueAll` and `tricksAll` read `totals`. Each step passed is paid at once and the next begins, so one call can finish several.
- The others read the run's report. `payRun` marks one done and pays once; `settleGoals` then adds to `steps` and puts another goal in its place.
- `cleanRun` needs `ended === 'time'`, `bumps === 0` and enough people rescued.
- Replacement order: fullLoads, score, rescueRun, cleanRun, lastSecond, tricksAll, then round again. Take the first after the replaced one that is not active and still has steps; `tricksAll` only if `stunt` is owned. If none has steps left, take the first not active and repeat its last step for `repeatPays` (100); never repeat `tricksAll`.

- [ ] **Step 1: Failing tests:**
  - a new player: 0 coins, owns `['light']`, goals rescueAll, fullLoads, score
  - a run of 1,250 points, 5 rescued, 1 full load pays 125 + 50 + 50 = 225; paying the same report again adds 0; a later report of 1,350 adds 10
  - 12 tricks with one person delivered pay 50; with nobody delivered, 0
  - totals going from 8 to 28 rescued pay both steps (50 + 100), and the next target is 50; after 100 the target is 200, paying 200
  - `cleanRun` is met with `ended: 'time'`, and not with `'crash'`, `null` or 1 bump; `fullLoads` is met even when `ended` is `'crash'`
  - `settleGoals` always leaves three different goals with rescueAll first, and never tricksAll without the BO 105; checked over 200 runs that finish everything, which also reach the repeats at 100
  - buying with 1 coin too few returns false and changes nothing; buying twice charges once; coins never go below 0
  - an unowned helicopter cannot be selected, nor an unbought colour applied
  - `normalizeProgress` for `undefined`, `'x'`, `{ coins: NaN }`, `{ coins: -5 }`, `{ owned: [], aircraft: 'fast' }`, unknown ids and duplicate goals returns valid progress that owns and selects `light`; a valid save comes back equal
- [ ] **Step 2:** `npx vitest run tests/progress.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** to the interface above.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat: coins, goals and ownership rules`.

### Task 5: Earning coins and showing goals

**Files:** Modify `src/game/game.ts`, `src/ui/screens.ts`, `src/hud/rescueHud.ts`, `src/style.css`, `MENU_SPEC.md`.

**Interfaces — Consumes:** Task 4. **Produces:** `Saved.play: Progress`; `ActiveRescue.ledger: Ledger`; `RescueResult` gains `coins: number` (earned this run), `total: number`, `goals: GoalView[]`, `next: { name: string; price: number } | null`, `affordable: boolean`; `RescueHud.note(text: string)`.

- [ ] **Step 1: Wire saving.** `load` uses `normalizeProgress(parsed.play)`, then `settleGoals`. `bankRescue` calls `payRun` with the run's ledger, so pausing, leaving and finishing all pay exactly once. Also bank after each drop-off, so a goal's note and coins come at once. `startRescue` calls `settleGoals`, then flies `play.aircraft`.
- [ ] **Step 2: In flight and paused.** A goal that has just been met shows "✔ <text>  +<coins>" for 2.5 s with the pickup sound. The pause menu lists the three goals during a Rescue run only.
- [ ] **Step 3: Results**, as sketched in section 6 of the spec: score, best note, coins earned and total, goals finished in this run followed by those still open, and the bar toward the next helicopter (hidden when all are owned). Play again is the main button. High scores opens the existing board, whose back key returns to these results. Initials are still asked for first, as today.
- [ ] **Step 4:** Add the results layout and pause list to `MENU_SPEC.md`.
- [ ] **Step 5:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 6: In the browser**, at 1280×800, 390×844 and 844×390: nothing is cut off and Play again is visible without scrolling. Pause and resume three times, then leave: the total rises once. Reload: coins and goals are kept.
- [ ] **Step 7:** Commit `feat: earn coins and goals in the Rescue run`.

### Task 6: The Play hangar

**Files:** Create `src/ui/hangar.ts`. Modify `src/ui/screens.ts`, `src/game/game.ts`, `src/style.css`, `MENU_SPEC.md`.

**Interfaces — Produces:**
- `class PlayHangar { constructor(root: HTMLElement, h: HangarHandlers); show(p: Progress): void; stage(): DOMRect; key(e: KeyboardEvent): void }`
- `HangarHandlers = { onLook(id: AircraftId): void; onBuy(id: AircraftId): boolean; onPlay(id: AircraftId): void }`
- `attachSwipe(el: HTMLElement, step: (by: 1 | -1) => void, active: () => boolean): void`, moved out of `screens.ts` and used by both hangars
- `ScreenName` gains `'hangar'`; `Screens.hangarStage()` returns the stage of whichever hangar is open

- [ ] **Step 1: Build the screen** as sketched in section 6 of the spec, reusing the `hg-*` styles, without the paint row. Facts are Seats, Speed and Agility. It opens on the helicopter chosen for Play.
- [ ] **Step 2: Buying.** Not owned and too few coins: a bar, "<n> to go", and a disabled price key. Enough coins: the price key; one press turns it into "Buy for 1,000?", a second buys. Changing helicopter, or 4 s without a press, turns it back. After buying: fanfare, the new total, and the key becomes **Play**. Announce the change to screen readers.
- [ ] **Step 3: Ways in.** A small **Hangar** key with the coin total on the main menu, beside High scores, and one on the results screen, lit when `affordable`. From the results it goes through `toMenu()` first, so the finished run is closed properly. Free flight's hangar is unchanged.
- [ ] **Step 4:** Update `MENU_SPEC.md`, then `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5: In the browser** at the same three sizes, and by keyboard alone: put 1,000 coins in the save, buy the Heavy, see 0 left, play it with 5 seats. Go back and forth between menu, both hangars and results: the scene behind is right each time. Free flight still offers all four.
- [ ] **Step 6:** Commit `feat: buy and choose helicopters for Play`.

### Task 7: Paint

**Files:** Create `src/render/bodyPaint.ts`. Modify `src/render/helicopterModel.ts`, `src/render/materials.ts`, `src/render/crashFx.ts`, `src/render/renderer.ts`, `src/ui/hangar.ts`, `src/game/game.ts`, `MENU_SPEC.md`. Test: create `tests/bodyPaint.test.ts`.

**Interfaces — Produces:**
- `HELI.redLight = HELI.red.clone()`, used for every `red` part of the Trainer, so its body no longer shares a material with the BO 105's stripes
- `PAINTS: Record<ColourId, number>` in `materials.ts`: white `0xf1ece0`, yellow `0xe8b530`, orange `0xe0702a`, green `0x2f7a4d`, purple `0x6a3f8f`, black `0x1c1e22`
- `bodyMaterial(id: AircraftId): THREE.MeshStandardMaterial` (light `redLight`, heavy `redHeavy`, fast `blue`, stunt `navy`); `paintBody(id: AircraftId, c: ColourId | null): void`, where null restores the original colour
- `Renderer.setPaint(id: AircraftId, c: ColourId | null): void`; `CrashFx.repaint(body: THREE.MeshStandardMaterial): void`, which recolours the charred copy already made from it
- `HangarHandlers` gains `onTryPaint(id: AircraftId, c: ColourId | null): void`, `onBuyPaint(c: ColourId): boolean` and `onUsePaint(id: AircraftId, c: ColourId | null): void`

- [ ] **Step 1: Failing tests:** the four body materials are different objects; painting the Trainer green leaves the other three and `HELI.red` unchanged; painting then `null` gives back the exact original colour.
- [ ] **Step 2:** Run them. Expected: FAIL. **Step 3:** Implement. Expected: PASS.
- [ ] **Step 4: Hangar row.** Seven swatches, the original first, each with a spoken name and whether it is owned, chosen or costs 150. Tapping an owned colour uses it. Tapping one not owned shows it on the model and turns the main key into "Paint: 150", then "Buy for 150?". Changing helicopter, going back or pressing Play restores the saved colour.
- [ ] **Step 5: Where it shows.** Before every flight and whenever a hangar opens, `game.ts` calls `setPaint` for the helicopter on screen: the saved colour in Play and Free flight, `null` in Training.
- [ ] **Step 6:** `npm test && npm run typecheck`, then in the browser: try a colour and leave without buying (old colour back); buy green and use it on two helicopters; crash a green one (the wreck is a scorched green); a lesson shows the original colours.
- [ ] **Step 7:** Commit `feat: paint colours`.

### Task 8: Full check and documents

**Files:** Modify `README.md`; adjust numbers in `RESCUE` and `PROGRESS` if needed.

- [ ] **Step 1:** Rewrite the README's Rescue run section: crashes, the protected first runs, coins, goals, the hangar, and where the numbers live.
- [ ] **Step 2:** `npm test && npm run build`. Expected: pass.
- [ ] **Step 3: Play** at least two full runs in each helicopter by keyboard, and one each at phone size. Note score, coins and how each run ended. Aim for a first colour after 2 to 3 runs and the Heavy after about 8. Report the numbers to the owner even if they miss the target; change prices only with their agreement.
- [ ] **Step 4:** Load a save made before this work: scores, stars, licence and settings are intact, with 0 coins.
- [ ] **Step 5:** Commit `docs: the Rescue run's coins, goals and hangar`.
