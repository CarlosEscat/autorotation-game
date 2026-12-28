# Arcade Controls and Rescue Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Arcade flight that hovers when you let go, and a one-tap, 90-second Rescue run built on it.

**Architecture:** A small kinematic flight model (`arcadeModel.ts`) writes the same `HelicopterState` as today's physics, chosen per flight by `FlightConfig.controls`. Rescue rules live in a pure class (`RescueRun`) that watches the state; `game.ts` wires it to a rescue HUD, people and smoke, sounds and the menu.

**Tech Stack:** TypeScript 7, three.js 0.186, Vite 8, Vitest 5. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-28-arcade-rescue-design.md`

## Global Constraints

- Realistic and every Training lesson fly exactly as today. `FlightConfig.controls` defaults to `'direct'`; never key arcade behaviour off `difficulty`, because Training uses `'easy'`.
- `src/sim/`, `src/world/` and the rule modules in `src/game/` import nothing from three.js or the DOM.
- No randomness in rules: `RescueRun` takes a seed (use `mulberry32` from `src/world/rng.ts`). Only `game.ts` may pick the seed from the clock.
- Saves under `autorotation.v1` keep loading; new fields have fallbacks.
- Menus follow `MENU_SPEC.md` and use existing CSS tokens.
- Work on a new branch `arcade-rescue`; its first commit adds the spec and this plan. Do not push.
- Flight simulations in tests go in their own test file, so Vitest runs them in parallel with the rest.
- After each task: `npm test` and `npm run typecheck` both pass.

## Review Focus

1. **Trapped against an obstacle** (tail swung into a tree, or lowered onto a treetop): pushed clear within 1 s, with one bump per second at most. (Task 2)
2. **Flying off the map or climbing forever:** stops at a 1,400 m radius and an 800 m ceiling, still controllable. (Task 1)
3. **Pausing or hiding the tab mid-run:** the clock stops; Restart from pause starts a fresh 90-second run. (Task 6, browser check)
4. **Training after an arcade flight:** the lever, pedals and full instruments are back, and the lesson flies on today's model. (Tasks 3 and 6)
5. **Damaged or older save** (`rescueBest` missing, negative or text): loads as 0 and keeps stars and logbook. (Task 6)

---

### Task 1: Arcade flight model

**Files:**
- Create: `src/sim/arcadeModel.ts`
- Test: `tests/arcadeModel.test.ts`

**Interfaces:**
- Produces:

```ts
export interface ArcadeInput { forward: number; turn: number; climb: number }   // each -1..1; turn +1 = right
export interface ArcadeMotion { speed: number; climbRate: number; turnRate: number; pushX: number; pushZ: number }
export interface ArcadeSurroundings {
  surface(x: number, z: number): number;                       // ground, or the lake surface
  isWater(x: number, z: number): boolean;
  topNear(x: number, z: number, radius: number): number;       // highest obstacle top, -Infinity if none
}
export interface ArcadeTuning { top: number; back: number; accel: number; brake: number; climb: number; descend: number; turnHover: number; turnFast: number }
export const ARCADE_TUNING: Record<AircraftId, ArcadeTuning>;
export const newArcadeMotion: () => ArcadeMotion;
export function stepArcade(s: HelicopterState, m: ArcadeMotion, i: ArcadeInput, t: ArcadeTuning, w: ArcadeSurroundings, dt: number): void;
```

- [ ] **Step 1: Write failing tests** against a flat fake `ArcadeSurroundings` (surface 0, no obstacles), stepping at `SIM_DT`

| Test | Assertion |
| --- | --- |
| `letting go stops and holds height` | for each of 8 mixed inputs held 2 s, then neutral 4 s: `groundSpeed < 0.3`; height changes `< 0.2` m over the next 5 s |
| `forward follows the nose` | yaw 0, forward 1 s: `vel.z < 0` and `abs(vel.x) < 0.01` |
| `turn +1 turns right, also in a hover` | `heading` goes from 0 to 60–90 after 1 s and position is unchanged |
| `holding down lands softly from any height` | from 5, 60 and 450 m: reaches `agl` 0 with final descent `< 1.2` m/s |
| `down near the ground limits forward speed` | forward + down from 10 m at top speed: `groundSpeed < 3` at touchdown |
| `climbs over what is ahead` | 40 m tall wall of `topNear` 200 m ahead, start at 10 m, full forward **and** down: height above 40 m when crossing it |
| `stays above water` | water everywhere, hold down 30 s: `agl` settles at 1 m (±0.1) |
| `stops at the map edge and ceiling` | 120 s forward: radius `<= 1400`; 120 s up: `pos.y <= 800`; then backing off works |
| `banks into a turn` | forward + right for 1 s gives `roll > 0.2`; `rpmPct` is 100 throughout |

- [ ] **Step 2:** Run `npx vitest run tests/arcadeModel.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Values (m, s, degrees):

| | top | back | accel | brake | climb | descend | turnHover | turnFast |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| light | 45 | 12 | 14 | 18 | 12 | 10 | 80 | 45 |
| heavy | 60 | 12 | 12 | 16 | 12 | 10 | 60 | 32 |

Rules the tests do not fully fix:
  - `speed` is along the nose and moves toward its target at `accel`, or `brake` when slowing. Turn rate eases in at 6/s and goes linearly from `turnHover` to `turnFast` with speed.
  - Down: descent limited to `0.8 + 0.6·agl`; below 15 m, speed is limited to `2 + agl` (fading to 0 on the ground). Climb rate changes at 25 m/s² at most.
  - Ground avoidance, above 3 m/s: sample 11 points over the next 3 s **along the curved path** the current turn rate gives. Needed skid height is the largest of `surface` (+4 m after the second point) and `topNear(x, z, rotorRadius + 4) + 3`. If lower, climb at least `min(22, 2 × shortfall)`, overriding the player.
  - Pitch and roll are for looks, eased at 5/s: up to 14° for speeding up or braking, 8° nose-down at top speed, 30° of bank.
  - `pushX/pushZ` is a sideways velocity added to movement, fading at 4/s.
  - Set `vel`, `omega = rotorOmega0`, `collective = 0.5`, advance `time`, then call `updateDerived` with zero wind and `groundHeight: w.surface`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat: arcade flight model that hovers when you let go`.

### Task 2: Arcade flights in the session

**Files:**
- Modify: `src/sim/state.ts` (`ControlInputs`), `src/game/session.ts`
- Test: `tests/arcadeSession.test.ts`, `tests/arcadeSafety.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `ControlInputs.climb?: number` (-1..1); `FlightConfig.controls?: 'direct' | 'arcade'`; `FlightSession.arcade: boolean` (getter); `FlightEvent.type` gains `'bump'`.

- [ ] **Step 1: Write failing tests**
  - `arcadeSession`: a config without `controls` steps identically whether or not `climb` is set; forward is `-cyclicPitch` and turn is `cyclicRoll + pedal`, clamped; a gentle landing makes `onSkids` true, emits one `touchdown`, and climbing clears it; over the lake `onSkids` stays false; the heavy hovers low over the lake and `water` refills; a 15 kt wind does not move a hovering helicopter.
  - `arcadeSession`, bumps: start with the tail inside a tree and, separately, just above a treetop holding down. Within 1 s `checkObstacleStrike` is null, `crashed` is false, and bumps are at least 1 s apart.
  - `arcadeSafety`: for each helicopter, 100 seeded low (30 m) full-forward flights of 20 s with weaving turns in the real world, skipping starts already touching something: zero `bump` events, `crashed` always false.
- [ ] **Step 2:** Run `npx vitest run tests/arcadeSession.test.ts tests/arcadeSafety.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** a private `stepArcade(c, dt)` in `FlightSession`, called from `step` when `controls === 'arcade'`, before any engine-failure, structural or touchdown code. Build `ArcadeSurroundings` once from `World`. On an obstacle strike: return to the previous position, set `speed` to 0, push 8 m/s away from the obstacle's centre, and emit `bump` if 1 s has passed since the last. If still overlapping, keep moving away. Keep calling `rec.record` and `stepWater`.
- [ ] **Step 4:** Run the same command, then `npm test`. Expected: PASS, with no existing test edited.
- [ ] **Step 5:** Commit `feat: arcade flights bump and land instead of crashing`.

### Task 3: Keyboard and touch input

**Files:**
- Modify: `src/input/input.ts`, `src/input/touch.ts`, `src/style.css`
- Test: `tests/input.test.ts`

**Interfaces:**
- Consumes: `ControlInputs.climb`.
- Produces: `InputManager.touchClimb: number`; `TouchControls.setArcade(on: boolean)`.

- [ ] **Step 1: Write failing tests** for `InputManager`: `keyCollective = 1` ramps `controls.climb` to 1 and release returns it to 0 within 0.15 s; `touchClimb` wins over keys when not 0; `reset()` clears `climb` and `touchClimb`.
- [ ] **Step 2:** Run `npx vitest run tests/input.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `climb` uses the same ramp as the other axes. In arcade mode the lever's middle is 0, its ends are ±1 with the stick's dead zone, it writes `touchClimb` instead of `touchCollective`, and it springs back on release. Labels become `UP / DOWN` and `MOVE`; pedals and TGT are hidden. `sync()` must not move the lever in arcade mode. `setArcade(false)` restores everything.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat: spring-back height lever for arcade flight`.

### Task 4: Rescue rules

**Files:**
- Create: `src/game/rescue.ts`, `tests/rescueBot.ts`
- Test: `tests/rescue.test.ts`, `tests/rescueRuns.test.ts`

**Interfaces:**
- Consumes: `HelicopterState`, `World`, arcade `FlightSession`.
- Produces:

```ts
export const RESCUE = { seconds: 90, capacity: 3, waiting: 3, holdSeconds: 1.5, ringRadius: 14, maxHeight: 9, maxSpeed: 5,
  points: [0, 100, 250, 450], pickupSeconds: 12, dropSeconds: 8, minSeconds: 4, bumpSeconds: 3 } as const;
export const RESCUE_SPOTS: readonly { x: number; z: number }[];
export interface Person { id: number; x: number; z: number }
export type RescueEvent =
  | { type: 'pickup'; seconds: number } | { type: 'dropoff'; people: number; points: number; seconds: number }
  | { type: 'bump'; seconds: number } | { type: 'tick' } | { type: 'over' };
export interface GuidePoint { kind: 'person' | 'pad'; x: number; z: number; distance: number; bearing: number } // rad, + = to the right of the nose
export class RescueRun {
  constructor(seed: number);
  readonly start: StartOverride;              // hovering 30 m from the pad, facing the first person
  timeLeft: number; started: boolean; over: boolean; score: number; rescued: number; bestLoad: number; aboard: number;
  waiting: Person[]; hold: { kind: 'person' | 'pad'; progress: number } | null; events: RescueEvent[];
  step(s: HelicopterState, anyInput: boolean, dt: number): void;
  bump(): void;
  guide(s: HelicopterState): GuidePoint[];    // most important first
}
export const RESCUE_START_AGL = 10;
```

- [ ] **Step 1: Write failing tests** in `rescue.test.ts`
  - Spots: at least 20; every one is 250–620 m from the helipad (60, 260), not `water` or `rough`, slope at most 0.12, and at least 14 m from any obstacle's edge.
  - The clock stays at 90 until the first input, then runs. `tick` fires once per second for the last 10 s. `over` fires once, and nothing changes afterwards.
  - The first person is 250–350 m away for 50 seeds. Three wait at the start and after each pickup, never two at one spot.
  - 1.5 s inside the ring, low and slow, picks up. Leaving the ring, rising above 9 m or exceeding 5 m/s resets `hold`.
  - With three aboard, hovering over a fourth person does nothing.
  - Dropping 1, 2 and 3 scores 100, 250 and 450. With none aboard the pad does nothing.
  - A pickup gives 12 s and a drop-off 8 s a person. After 3 delivered these are 11 and 7; neither falls below 4.
  - `bump()` takes 3 s, never below 0.
  - `guide`: only people when empty, nearest person then pad with 1–2 aboard, only the pad with 3.
  - Same seed and inputs give the same run.
- [ ] **Step 2:** Run `npx vitest run tests/rescue.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Later people are drawn from spots no further than `min(620, 330 + 30 × rescued)` m. Checked spots to use:

```ts
[351,366],[129,531],[-239,230],[129,-11],[25,608],[-291,378],[-229,29],[5,-106],[382,187],[311,609],[-180,676],
[-159,-167],[270,-149],[464,407],[171,809],[-433,425],[-360,-111],[-129,-257],[572,59],[534,474],[-271,772],[444,-175]
```

- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5: Add whole-run tests** in `rescueRuns.test.ts`, flying a real arcade `FlightSession` with `rescueBot(skill: number, load: number)`, 5 seeds each. The bot turns to the guide point, flies, brakes, lowers, and waits `2 × (1 − skill)` s after each stop. The slow bot (0, 1) uses 45% stick and rescues at least 1. The good bot (1, 3) uses 95% and lasts longer than the slow one. Every run ends within 900 s.
- [ ] **Step 6:** Run `npx vitest run tests/rescueRuns.test.ts`. Expected: PASS. In prototypes, slow runs lasted about 165 s with 3 rescued, and good runs about 400 s with 20.
- [ ] **Step 7:** Commit `feat: rescue run rules, spots and scoring`.

### Task 5: People, smoke and camera shake

**Files:**
- Create: `src/render/rescueFx.ts`
- Modify: `src/render/renderer.ts`

**Interfaces:**
- Consumes: `Person`, `RESCUE.ringRadius`.
- Produces: `GameRenderer.setRescue(people: Person[] | null, padActive: boolean, hold: RescueRun['hold']): void` (null clears everything); `GameRenderer.shake(): void`.

- [ ] **Step 1: Implement.** Each person has a waving low-poly figure in an orange vest, orange smoke, a light column that fades up close (as `buildTargetBeacon` does) and a ground ring that fills with `hold.progress`. The helipad has a green ring and column when `padActive`. Share geometry and materials, and keep it under 12 extra draw calls. Reuse objects between frames. Shake lasts 0.3 s, chase camera only, and is off under `prefers-reduced-motion`.
- [ ] **Step 2:** Run `npm run typecheck`. Expected: no errors. The look is checked in Task 6, once a run can start.
- [ ] **Step 3:** Commit `feat: people, smoke and pickup rings`.

### Task 6: Playable run: menu, HUD, sounds and saves

**Files:**
- Create: `src/hud/rescueHud.ts`, `src/game/rescuePrompts.ts`
- Modify: `src/game/game.ts`, `src/ui/screens.ts`, `src/audio/audio.ts`, `src/hud/hud.ts`, `src/style.css`
- Test: `tests/rescuePrompts.test.ts`, `tests/saves.test.ts`

**Interfaces:**
- Consumes: Tasks 2–5.
- Produces: `RescueHud.update(run: RescueRun, s: HelicopterState, prompt: string | null)` and `setVisible(v)`; `RescuePrompts.update(s, run, mode: Mode): string | null`; `normalizeRescue(raw: { rescueBest?: unknown; rescuePromptsSeen?: unknown }): { rescueBest: number; rescuePromptsSeen: boolean }` in `rescue.ts`; `Screens.showRescueResult(r: { score: number; rescued: number; bestLoad: number; best: number; isBest: boolean })`; `MenuHandlers.onPlay()`; `AudioEngine.pickup()`, `dropoff(people)`, `tick()`, `fanfare()`.

- [ ] **Step 1: Write failing tests**
  - Prompts appear in order, each until done: move (over 10 m from the start), change height (over 5 m), hover in a ring (first pickup), then null. Keyboard text names `↑ ← →` and `W / S`; touch text names the stick and lever.
  - `normalizeRescue`: missing, negative, `NaN` or text best gives 0; `450.7` gives 450; anything but `true` gives `false`.
- [ ] **Step 2:** Run `npx vitest run tests/rescuePrompts.test.ts tests/saves.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the rules above**, rerun. Expected: PASS.
- [ ] **Step 4: Wire the run in `game.ts`.** `startRescue()` launches `{ controls: 'arcade', freeFlight: true, difficulty: 'easy', failureDelay: 1e9, airspeedKt: 0, windKt: 0, altitudeFt: RESCUE_START_AGL × M_TO_FT, start: run.start }` with no `LogRecorder`. Step the run after the session inside the fixed-step loop; pass session `bump` events to `run.bump()`. `launch()` sets `touch.setArcade` and toggles `body.arcade` for every flight, from `controls`. `restart()` starts a new run. T does nothing in a run. On `over`: save the best score, set `rescuePromptsSeen` if anyone was rescued, show results.
- [ ] **Step 5: Build the screens.**
  - Menu: **Play**, "Rescue as many people as you can.", is first and always the highlighted key; Training and Free flight follow. Remove `setHero`. Tagline: "Grab the stick. People need you."
  - `body.arcade` hides the rotor, collective, horizon, climb-rate, heading and wind displays; the water gauge stays for the heavy.
  - Rescue HUD: clock (red and pulsing for the last 10 s), score, three aboard dots, one or two arrows with distances, hold progress, and `+12 s` / `+450` pop-ups. `FULL: go to the helipad` with three aboard.
  - End screen: score, people rescued, best load, best score, `NEW BEST` when beaten, large **Play again (Enter)**, and Menu.
- [ ] **Step 6: Check in the browser**, keyboard at desktop size and touch at 375×812 and 812×375:
  - One tap on Play starts a hover; the clock waits for input; a full pickup and drop-off works; Play again gives a fresh run.
  - Pause for 5 s and hide the tab: the clock does not move. Restart from pause gives 90 s.
  - Start a Training lesson straight after: full instruments, lever and pedals are back.
  - HUD parts do not overlap at any of the three sizes, and the console has no errors.
- [ ] **Step 7:** Commit `feat: one-tap Rescue run`.

### Task 7: Arcade in Free flight, help and docs

**Files:**
- Modify: `src/ui/screens.ts`, `src/game/game.ts`, `src/input/keyboard.ts` (`KEY_BINDINGS` wording), `README.md`, `MENU_SPEC.md`
- Test: `tests/settings.test.ts`, `tests/heavy.test.ts:84-88`

**Interfaces:**
- Consumes: `FlightConfig.controls`.

- [ ] **Step 1: Write failing tests**
  - In `heavy.test.ts:84-88`, add `difficulty: 'normal'` and `altitudeFt: 1500` to the settings. Those checks are about start airspeed, which now applies to Realistic only; keep their expected values. This is the only existing test that changes.
  - `configFromSettings` with `easy`: `controls` is `'arcade'`, `airspeedKt` and `windKt` are 0. With `normal`: `'direct'`, with the chosen speed and wind.
  - `normalizeSettings({}).altitudeFt` is 700; a saved 1500 stays 1500; saved airspeed and wind survive a switch to Arcade and back.
  - `flightSummary` for Arcade is `Trainer · 700 ft · Arcade`; for Realistic it still lists speed and wind.
- [ ] **Step 2:** Run `npx vitest run tests/settings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Hide the Airspeed and Wind fields while Arcade is chosen. The opening cue names the arcade controls. "How to fly" shows arcade controls first, then the existing content under "Realistic and Training". Update the README's controls, difficulty and game modes, and `MENU_SPEC.md`'s main menu and Free flight sections.
- [ ] **Step 4:** Run `npm test` and `npm run build`. Expected: both pass.
- [ ] **Step 5: Check in the browser:** Arcade Free flight in both helicopters (hover, land, lift off, drop and refill water), Realistic Free flight unchanged, night flight, and an existing save with stars.
- [ ] **Step 6:** Commit `feat: Free flight on Arcade uses the new controls`.

---

After Task 7, play several full runs and adjust only the values in `ARCADE_TUNING` and `RESCUE`. Skilled runs may prove too long at around 6–7 minutes; if so, lower the time bonuses first.
