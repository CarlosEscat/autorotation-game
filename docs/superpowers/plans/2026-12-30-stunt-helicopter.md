# BO 105 stunt helicopter: build plan

**Goal:** a fourth helicopter that can roll and loop, by hand in Realistic and with one press in Arcade.
**Architecture:** `rollRateMax > 0` on an `AircraftSpec` marks a type with free attitude. The flight model then turns the body axes by rates and reads the angles back, so nothing breaks at the vertical. Arcade tricks are a short path (`src/sim/tricks.ts`) that `stepArcade` follows instead of the controls.
**Tech stack:** TypeScript, three.js, Vitest. No new dependencies.
**Spec:** `docs/superpowers/specs/2026-12-30-stunt-helicopter-design.md`

## Global constraints
- The other three types behave exactly as before. Tricks exist in Free flight only.
- Keys: Q / E roll, F loop. Never with Cmd, Ctrl or Alt held.

## Review focus
- Cmd+F or Cmd+Q in the browser: no trick.
- A trick key while parked, already in a trick, crashed, or in another helicopter: nothing happens.
- A loop begun too low, or into a tree: a crash, never a bounce.
- The nose passing straight up or down: no jump in attitude or camera.
- Ordinary flying in Realistic: tap to bank, let go to level, and land without tipping over.

## Tasks
- [x] 1. Realistic: `STUNT` spec, `eulerOf(axes)` in `vec.ts`, free attitude in `flightModel.ts`, `rotorTouches` in `landing.ts`.
- [x] 2. Arcade: `tricks.ts`, `ArcadeMotion.trick`, `FlightSession.startTrick(kind)`.
- [x] 3. Model: `stuntModel.ts`, colours, lights.
- [x] 4. Keys, touch buttons, opening cue, help, chase camera, horizon.
- [x] 5. `npm test`, `npm run build`, and fly it in the browser.
