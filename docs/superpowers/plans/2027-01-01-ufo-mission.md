# The Visitor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A beacon bought with coins opens a one-off night mission, and winning it gives the player a UFO.

**Architecture:** The UFO is a fifth `AircraftId`, flown only on the arcade model and never for sale. The mission is a browser-free class beside `RescueRun`, sharing its hover-in-a-ring rule. `game.ts` connects them; the hangar shows the fifth place.

**Tech Stack:** TypeScript, three.js, Vite, Vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2027-01-01-ufo-mission-design.md`

## Global Constraints

- Beacon: 5,000 coins, only once all four helicopters are owned, two presses. Failed tries are free.
- UFO: 4 seats, 95 m/s, turns like the BO 105, beam to 25 m (helicopters stay at 9 m), no tricks, no water, Arcade only, chase view only.
- Mission: one clock of 3:00, no time gained, a bump costs 3 s, night, no wind, guard `'ground'`. It pays no coins, score, goals or flight time.
- UFO runs have a board of their own and never change the best score for helicopters.
- Free flight and Training are unchanged for anyone who has not won.
- Numbers to tune sit in `RESCUE`, `PROGRESS`, `ARCADE_TUNING` or the new `VISITOR`, nowhere else.
- Any save, old, empty or damaged, loads without throwing.
- Reduced motion: no camera move and no flashing. Sound off: nothing is lost.
- Every task ends with `npm test` and `npm run typecheck` passing.

## Review Focus

1. A save with the UFO but no beacon, or Free flight set to a UFO not won: falls back to the Trainer (Task 1, Task 3).
2. Closing or reloading during the ending: the UFO is already owned (Task 7).
3. Crash or time running out in the same step as the last cell is delivered: one ending, and a delivery wins (Task 4).
4. Pausing, restarting or leaving mid-mission: no coins paid, no score row, day and paint restored (Task 5).
5. Pressing the beacon key twice quickly: one purchase, one charge (Task 6).

## File Structure

| File | Responsibility |
| --- | --- |
| `src/sim/aircraft.ts`, `src/sim/arcadeModel.ts` | The UFO as a type; which types are helicopters |
| `src/game/hover.ts` (new) | Hovering inside a ring: progress, and why it does not count |
| `src/game/visitor.ts` (new) | The mission: steps, signal, clock, places, and its numbers |
| `src/game/progress.ts` | The beacon and who may own the UFO |
| `src/render/ufoModel.ts` (new) | Saucer, rim lights, beam |
| `src/render/visitorFx.ts` (new) | Wreck, pilot, cells, and the ending's flight path |
| `src/hud/visitorHud.ts` (new) | Clock, signal bars, arrows, notes |
| `src/ui/hangar.ts`, `src/ui/screens.ts`, `src/style.css` | Fifth place, tabs, mission result, final card |
| `src/game/game.ts` | Wiring only |

---

### Task 1: The UFO as a type

**Files:** Modify `src/sim/aircraft.ts`, `src/sim/arcadeModel.ts`, `src/game/{rescue,progress,logbook,pilot}.ts`. Test: `tests/ufo.test.ts` (new), `tests/progress.test.ts:155`.

**Interfaces — Produces:**
- `AircraftId` gains `'ufo'`; `UFO: AircraftSpec` with `bladeCount: 0`, `rotorRadius: 4.5`.
- `type HelicopterId = Exclude<AircraftId, 'ufo'>`; `HELICOPTER_IDS: HelicopterId[]`; `hangarIds(owned: readonly AircraftId[]): AircraftId[]`, the helicopters and then the UFO if owned.
- `stepAircraft(id, by, ids: readonly AircraftId[] = HELICOPTER_IDS)`.
- `RescueRun.maxHeight: number`; `RESCUE.beamHeight = 25`; `RESCUE.seats.ufo = 4`.
- `Progress.beacon: boolean`; `PROGRESS.prices: Record<HelicopterId, number>`.

- [x] **Step 1: Failing tests.** `hangarIds(['light'])` has four ids, with `'ufo'` owned it has five, UFO last. `buyAircraft(p, 'ufo')` is false with 1e6 coins. `nextAircraft` is null with four owned. `normalizeProgress({ owned: ['ufo'], aircraft: 'ufo' })` owns only `light` and flies it; with `beacon: true` it keeps the UFO. A run in the UFO picks up at 24 m and is blocked `'high'` at 26 m; one in the Trainer is blocked at 10 m. Top speed on the arcade model settles at 95 m/s. An old logbook loads with `airSeconds.ufo === 0`.
- [x] **Step 2:** Run `npx vitest run tests/ufo.test.ts`; expect failures on missing names.
- [x] **Step 3:** Implement. In `progress.test.ts` the unknown name `'ufo'` becomes `'blimp'`.
- [x] **Step 4:** All tests pass, including the two in `arcadeSafety.test.ts` that fly every type.

### Task 2: How it looks and sounds

**Files:** Create `src/render/ufoModel.ts`. Modify `helicopterModel.ts`, `materials.ts`, `bodyPaint.ts`, `heliLights.ts`, `crashFx.ts`, `renderer.ts` (all in `src/render`), `src/audio/audio.ts`, `src/game/game.ts`. Test: `tests/bodyPaint.test.ts:16`, `tests/ufo.test.ts`.

**Interfaces — Produces:**
- `buildUfoExterior(A): Airframe`, where `Airframe` and `HelicopterModel` gain optional `spinner?: THREE.Object3D` (rim lights, turned about Y) and `beam?: THREE.Mesh` (unit-high cone hanging from its origin).
- `HELI.hull`, the UFO's body material; `BODY_COLOURS.ufo`.
- `AudioEngine.update(rpmPct, lowRpmWarning, time, pitch = 1, hum: number | null = null)`; `hum` is speed as 0..1 and replaces the rotor.

- [x] **Step 1: Failing tests.** The set in `bodyPaint.test.ts` has one body per type plus the shared red. The built UFO has no geometry in its rotor, has a spinner and a beam, and is 9 m across to within 0.3 m. Its wreck has no blades.
- [x] **Step 2:** Implement. The beam shows while `hold` is set, reaches the ground, and hides once wrecked. The camera key does nothing in the UFO.
- [x] **Step 3:** Tests pass.

### Task 3: Its own board, and Free flight

**Files:** Modify `src/game/highScores.ts`, `src/game/rescue.ts`, `src/game/game.ts`, `src/ui/screens.ts`, `src/ui/hangar.ts`, `src/style.css`. Test: `tests/ufo.test.ts`, `tests/highScores.test.ts`.

**Interfaces — Produces:**
- `normalizeScores` also returns `ufoScores: ScoreEntry[]`.
- `bankRescue` leaves `rescueBest` alone for a run whose `aircraft` is `'ufo'`.
- `isArcade(s: Settings): boolean`, true for the UFO whatever the difficulty.
- `Screens.showScores(boards: { scores: ScoreEntry[]; ufo: ScoreEntry[] | null }, run?: string, tab?: 'helicopters' | 'ufo')`.

- [x] **Step 1: Failing tests.** `bankRescue` with a UFO run of 5,000 keeps `rescueBest` at 100. `configFromSettings({ ..., aircraft: 'ufo', difficulty: 'normal' }).controls` is `'arcade'`. A save without `ufoScores` gives `[]`; a damaged one drops bad rows.
- [x] **Step 2:** Implement. Both hangars walk `hangarIds(owned)`. In Free flight the Realistic key is disabled for the UFO. On loading, Free flight set to a UFO not owned becomes the Trainer.
- [x] **Step 3:** In the browser, with a save that owns the UFO: fly it in Play and Free flight, see the beam, the results and both tabs, crash it once; then load a save without it and see nothing new. At 1280×800 and 390×844.

### Task 4: The mission's rules

**Files:** Create `src/game/hover.ts`, `src/game/visitor.ts`. Modify `src/game/rescue.ts`. Test: `tests/visitor.test.ts` (new).

**Interfaces — Produces:**
- `class HoverHold { progress: number | null; blocked: 'high' | 'fast' | null; step(s: HelicopterState, ring: { id: number } | null, maxHeight: number, dt: number): boolean }`, true when the hold completes. `RescueRun` uses it with no change in behaviour.
- `VISITOR = { seconds: 180, bumpSeconds: 3, wreckFrom: 350, cells: 3, cellFrom: 150, cellTo: 400, arrowWithin: 120, arrowAfter: 60 }`.
- `signal(s: { pos; yaw }, at: { x; z }): number`, 0..1.
- `class VisitorMission { constructor(seed: number, aircraft: AircraftId); start; phase: 'search' | 'pilot' | 'cells' | 'return' | 'won' | 'lost'; timeLeft; wreck; cells; aboard; hold; blocked; events; crashReason; step(s, anyInput, dt); bump(); crash(reason); guide(s): GuidePoint[] }`.

- [x] **Step 1: Failing tests.** For seeds 0 to 199: the wreck is at least 350 m from the start, and there are three different cells 150 to 400 m from it. The signal rises as distance falls and as the nose turns toward the wreck. `guide` is empty while searching, until within 120 m or after 60 s. Cells can be taken in any order. Running out of time and crashing both lose, once. A last delivery in the same step as zero on the clock wins. A bump takes 3 s. A test pilot wins in all four helicopters for 20 seeds.
- [x] **Step 2:** Implement. Signal: `clamp(1 - distance / 1200, 0.15, 1) * (0.3 + 0.7 * ((1 + cos(bearing)) / 2)²)`.
- [x] **Step 3:** All tests pass, `tests/rescue*.test.ts` unchanged. Record the Trainer's median time left; set `seconds` so it is about a quarter.

### Task 5: The mission in the game

**Files:** Create `src/render/visitorFx.ts`, `src/hud/visitorHud.ts`. Modify `src/game/game.ts`, `src/render/renderer.ts`, `src/audio/audio.ts`, `src/ui/screens.ts`, `src/style.css`.

**Interfaces — Produces:** `Game.startVisitor()`; `renderer.setVisitor(m: VisitorMission | null)`; `audio.beep(strength: number)`; `Screens.showVisitorLost(reason: string)`.

- [x] **Step 1:** Wire start, pause, restart, crash and leaving, with `recorder` null. Lost shows "The signal is fading" or the crash, with **Try again** (Enter) and **Hangar**.
- [x] **Step 2:** Draw the wreck (the UFO model, tilted, its lights flickering, 20 m from the ring's centre and not an obstacle), the small green pilot, and glowing cells with columns and rings. With reduced motion, lights do not flicker.
- [x] **Step 3:** Signal bars with the word SIGNAL, and a beep every 1.2 s at 0 bars down to 0.2 s at 5.
- [x] **Step 4:** In the browser by `window.__game.startVisitor()`: win, lose by time and by crash, pause, restart, leave. Coins, scores and goals are unchanged; the next run is by day.

### Task 6: The beacon and the fifth place

**Files:** Modify `src/game/progress.ts`, `src/ui/hangar.ts`, `src/ui/screens.ts`, `src/render/bodyPaint.ts`, `src/game/game.ts`. Test: `tests/progress.test.ts`.

**Interfaces — Produces:** `PROGRESS.beaconPrice = 5000`; `buyBeacon(p): boolean`; `winUfo(p): void`; `visitorState(p): 'hidden' | 'forSale' | 'ready' | 'won'`; `nextToBuy(p): { name: string; price: number } | null` replacing `nextAircraft` on the results screen; `blackOut()` beside `greyOut`.

- [x] **Step 1: Failing tests.** `buyBeacon` fails with three helicopters, or 4,999 coins; takes 5,000 once. `visitorState` gives all four values. `winUfo` owns, selects, and is safe to call twice. `nextToBuy` gives `{ name: '???', price: 5000 }` once four are owned and null once the beacon is. `canAffordNew` counts the beacon.
- [x] **Step 2:** The hangar always has five places; text and keys as in the table of the spec. Free flight still shows the UFO only once won.
- [x] **Step 3:** In the browser at 1280×800 and 390×844, by mouse and by keyboard alone: all four states.

### Task 7: The ending

**Files:** Modify `src/render/visitorFx.ts`, `src/game/game.ts`, `src/ui/screens.ts`, `src/audio/audio.ts`, `README.md`, `MENU_SPEC.md`.

**Interfaces — Produces:** `farewellPose(t, wreck, heli): { x; y; z; level; turned; lean }` in `src/game/farewell.ts` (new), for t from 0 to 10 s; `Screens.showFinal(rescued: number, best: number)`.

- [x] **Step 1: Failing test.** `farewellPose(0)` is on the ground, height never falls, and by 10 s it is over 300 m up.
- [x] **Step 2:** On winning, call `winUfo` and save, then play the ending. Enter or a tap skips it. The card's text is in the spec; **Fly the UFO** starts a run and keeps Enter.
- [x] **Step 3:** In the browser: reload during the ending and find the UFO owned; repeat with reduced motion, and at phone size.
- [x] **Step 4:** README and MENU_SPEC describe the beacon, the mission, the UFO and the second board.
