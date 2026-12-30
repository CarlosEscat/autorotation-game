# Hangar menu: build plan

**Goal:** Free flight opens on one large, parked 3D helicopter with arrows to switch.
**Architecture:** `Screens` owns the layout and tells `Game` which helicopter to show (`onHangar`). `Game` swaps in a parked session and puts the previous one back on leaving. `GameRenderer` gets a `showroom` camera that fits the helicopter into the free rectangle the layout reports.
**Tech stack:** TypeScript, three.js, Vitest. No new dependencies.
**Spec:** `docs/superpowers/specs/2026-12-30-hangar-menu-design.md`

## Global constraints
- Always daylight; rotor still; no engine sound; camera still when reduced motion is on.
- Facts: Trainer is speed medium, agility high, water no. Heavy is speed high, agility low, water yes.
- Play and Training are untouched. The main menu layout is untouched.

## Review focus
- Leaving with Back after a flight: the menu shows that flight's scene again, not the apron.
- Starting a flight from the hangar: a fresh session, never the parked one.
- Very narrow or short windows: the helicopter still fits and the camera stays out of the hangar building.
- Arrow keys while the settings panel is open: they must not switch the helicopter behind it.
- Cmd or Alt with an arrow (browser back): must not switch the helicopter.

## Task 1: Facts, switching and framing
Files: `src/sim/aircraft.ts`, `src/render/showroom.ts` (new), `src/ui/screens.ts`, `tests/hangar.test.ts` (new), `tests/settings.test.ts`.
- [ ] Tests: `stepAircraft(id, by)` wraps both ways; facts match the constraints; `flightSummary` gives "700 ft · Arcade · Day" without the name; `showroomSpot(world)` is on concrete and clear of obstacles; `showroomDistance(spec, focalPx, w, h)` fits both types in desktop, portrait and landscape rectangles, keeps the Heavy larger on screen, and never reaches the hangar.
- [ ] See them fail, implement, see them pass.

## Task 2: Scene and camera
Files: `src/render/renderer.ts`, `src/game/game.ts`.
- [ ] `CameraMode` gains `'showroom'`; `setShowroomView(rect)` and `showroomAngle` place the camera, using a view offset to centre on the rectangle.
- [ ] `Game.enterHangar(id)` and `leaveHangar()`; `launch` leaves first. The hangar draws at full frame rate, or the idle rate with reduced motion.

## Task 3: Screen
Files: `src/ui/screens.ts`, `src/style.css`, `MENU_SPEC.md`.
- [ ] Header with count, stage with arrows, info panel, settings panel. Arrow keys, swipe, Escape, focus return, `inert` behind the open panel, live announcement.
- [ ] Side-by-side layout on short landscape screens.

## Task 4: Check
- [ ] `npm test`, `npm run build`.
- [ ] Browser: both helicopters on desktop, phone portrait and landscape; keyboard; reduced motion; night chosen; Back, Play and Training afterwards.
