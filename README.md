# Autorotation

A browser-based, low-poly 3D helicopter arcade game in the style of N64-era graphics. Press **Play** and rescue as many people as you can with controls anyone can pick up, or learn to fly a real helicopter in **Training**, up to landing one after the engine quits.

> **Disclaimer:** this is an educational arcade prototype. It is **not** a flight-training device. It does not teach operationally validated emergency procedures and is not based on data for any real helicopter type.

## Quick start

Requires Node 20+ (developed on Node 24).

```bash
npm install
npm run dev        # http://localhost:5173 (also exposed on your LAN for phone testing)
```

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-check, then build the production bundle into `dist/` |
| `npm run preview` | Serve `dist/` locally (the service worker only registers in production builds) |
| `npm test` | Run the flight-model and full-attempt tests (Vitest, headless) |
| `npm run typecheck` | TypeScript only |
| `npm run icons` | Regenerate the PWA icons (`scripts/gen-icons.mjs`, no dependencies) |

### Installing as a PWA

Build and serve the app over HTTPS (or `localhost`). Supported browsers then offer "Install". The service worker precaches the app shell and bundles, so the game works offline after the first visit. Static hosting works anywhere because asset paths are relative (`base: './'`).

## Play: the Rescue run

One press on **Play** starts a run: 90 seconds on the clock, which begins at your first input. People wave from orange smoke; hover low inside the ring for a moment to pick one up (+12 s), then drop them at the Lake Helipad. A full load is worth far more than single trips, and every person delivered adds time. Time won never takes the clock past 90 seconds.

**Crashing ends the run.** The helicopter climbs over hills by itself, but trees, buildings and masts are yours to avoid: brushing one costs a few seconds, hitting one at speed is a crash. What you have delivered still counts. Until you have rescued your first person the game steers clear of everything for you; the first run after that warns you that crashes count.

**Fires.** In the Heavy a fire of six sections also burns somewhere on the map. Fly low over it and hold **Space** (or **H₂O**) to drop water: each section put out gives 10 points and 3 seconds, and the whole fire 100 points more. A section that is only cooled flares up again. Hover low over the lake to refill the tank. Once a fire is out, the next one starts elsewhere.

**Coins and goals.** Every ten points earn a coin, and three goals at a time ("Deliver 1 full load", "Score 1,500 in one run") pay 50 to 200 coins each. A finished goal gives way to the next, harder one before the following run.

**The hangar** (from the menu or the results) is where coins are spent. Helicopters you have not bought are shown in grey and cannot be painted until you buy them. The Trainer is free; the others differ in what they are good at:

| Helicopter | Coins | Seats | For |
| --- | --- | --- | --- |
| Trainer | free | 3 | A bit of everything |
| Heavy | 1,000 | 5 | Big loads, and fires to put out; slow to turn and stop |
| BO 105 | 2,000 | 3 | Nimble; a barrel roll scores 25 points and a loop 50, plus 5 coins each, for the first ten in a run. In Play a loop needs about 65 ft of height, and is refused below that |
| Arrow | 3,500 | 4 | Speed |

Six colours cost 150 coins each, bought once for every helicopter. Paint shows in Play and Free flight; lessons keep the original colours. Free flight keeps all four helicopters open to everyone, for nothing.

**The final mission.** The last place in the hangar shows only a sealed crate marked "???". Once every helicopter is yours it sells a beacon for 5,000 coins, which opens a night rescue with three minutes on the clock. You take off from the airport in low cloud and mist, with the crash site at least 700 m away and about 300 m of sight. Follow a signal that gets stronger as you come closer and point at it, pick up a stranded visitor, collect three power cells and bring them back to the wreck. Any helicopter will do, and trying again is free. The mission wins you the **UFO**: it turns as well as the BO 105 and flies faster (185 kt), and it has four seats and a beam that picks people up from 80 ft. Its runs have a high score board of their own, so the helicopters' records stand. Its runs are always flown at night, and it flies on Arcade only.

The ten best runs are kept in the browser, signed with three initials, under **High scores** (`src/game/highScores.ts`). The numbers to tune are in tables: the rules of a run in `src/game/rescue.ts` (`RESCUE`), prices and rewards in `src/game/progress.ts` (`PROGRESS`, with the goals below it), the final mission in `src/game/visitor.ts` (`VISITOR`) and its ending in `src/game/farewell.ts` (`FAREWELL`).

## Controls

### Play and Arcade

Let go of everything and the helicopter stops and hovers.

| Keyboard | Action |
| --- | --- |
| **↑ / ↓** | Fly forward / backward |
| **← / →** | Turn left / right |
| **W / S** | Go up / down |
| **A / D** | Turn on the spot (optional) |
| **Space** | Drop water (Heavy) |
| **Q / E** | Barrel roll left / right (BO 105) |
| **F** | Loop (BO 105) |

**Touch:** the right stick flies and turns, the left lever goes up and down and springs back to the middle.

The model is `src/sim/arcadeModel.ts` and its feel is tuned in `ARCADE_TUNING`.

### Realistic and Training

| Keyboard | Action |
| --- | --- |
| **W / S** | Collective up / down |
| **↑ / ↓** (or I / K) | Cyclic forward (nose down) / aft (nose up) |
| **← / →** (or J / L) | Cyclic left / right (bank) |
| **A / D** | Pedals (optional, the tail fin weathervanes the nose at speed) |
| **T** | Cycle the selected landing area (only fields ahead, within 75° of the nose) |
| **C** | Cockpit / chase camera |
| **Mouse drag** | Look around |
| **P / Esc** | Pause (switching to another window pauses too) |
| **M** | Sound on / off (also a button in the menu, the pause menu and the touch controls; remembered) |
| **Enter / R** | Fly again from the results screen |

**Touch:** the left thumb works the **COLL** lever (absolute position: slide up and down). The right thumb works the **CYCLIC** stick. ◀ ▶ are pedals, and TGT / CAM / II are target, camera and pause. Drag on the view to look around. Each control tracks its own finger, so you can use several at once. Page scrolling and zooming are blocked during play. Landscape is preferred: the game asks for an orientation lock where the browser allows it, and it lays itself out for portrait otherwise.

Cyclic pitch is an *attitude command*: holding a key changes the pitch attitude, and releasing it holds that attitude. Lateral cyclic is a *bank command* that returns to wings-level when released. Both input devices feed the same `ControlInputs` object, which feeds the same simulation.

## How a flight goes

1. Normal cruise at the configured altitude, airspeed and wind (the menu has altitude 700/1000/1500 ft, airspeed 60/70/90 kt, and calm, light or strong wind).
2. After 4 s the engine fails: a warning chime, a banner and **ENGINE OUT**, plus a nose-left yaw kick.
3. Lower the collective at once. Hold about 55–70 kt. Keep NR in the green (90–110 %).
4. Pick a landing area with **T** (only fields you can see ahead can be selected). A yellow beacon marks it. The top bar shows its bearing, its distance, and an advisory **IN REACH / MARGINAL / TOO FAR** for a straight glide at best-glide speed.
5. Flare at about 40–80 ft, level the skids, and raise the collective in the last few feet to cushion.
6. Touchdown is evaluated. The aircraft slides to a stop (or tips over), and the debrief appears.

Coaching hints (on by default, toggle in the menu) suggest the next action in context. They never move the controls.

**Difficulty:** in Free flight, *Arcade* (the default) flies the simple controls above, from a still hover with no wind. A gentle touch only bumps you away, but hitting an obstacle, the ground or the lake at speed is a crash; let go of the stick while descending and it slows down and lands by itself. *Realistic* flies the full model with the chosen speed and wind. Training always uses the full model; all its lessons except the checkride add assists: slower rotor RPM decay, a landing assist below about 65 ft (limits the sink rate, bleeds off ground speed, levels the skids) and touchdown limits 2.5× wider.

**Night:** Free flight can be flown by day or on a moonlit night (*Time of day*). At night the runway, the Lake Helipad and the houses are lit, every helicopter carries position lights, a flashing beacon and a landing light that lights the ground ahead, and the time counts as night hours in the logbook. Night changes only what you see; lessons are always flown by day.

## Training

**Training** in the menu has 19 short levels in four tiers, each teaching one skill:

- **Beginner** (at the airport, engine running): basic flying (fly through gates), hover (the height holds itself: pedal turns to 270° and back, then ease forward through a ring), running takeoff (slide along the runway, then climb through a ring), running landing (touch down on the runway while still moving forward).
- **Intermediate** (over Big Meadow, engine running): precision flying (seven smaller rings on a circuit, against the clock), landing into the wind (read the windsock, touch down in a circle facing into a 12 kt wind), vertical takeoff (steady hover, then fly away through a ring), vertical landing (straight down into a circle), and a heliport landing onto a small pad.
- **Expert** (engine running): the lake run (a timed valley course of nine rings with tight bends, a low pass over the treetops and the water, finishing on the Lake Helipad; stars for landing in time, for every ring and for a finish within 1:35), a confined-area landing between the tree lines of the farm strip, and the hill climb (take off from the runway, seven rings low over the forest and up the wooded side of Lookout Hill, then land on its summit pad; scored like the lake run, with a 1:25 finish for the third star).
- **Emergency**: the engine failure, glide speed, picking a field, the flare, flare and cushion together, landing into the wind, and a final checkride on Realistic.

Each level shows step-by-step instructions, ends as soon as its goal is met or failed, and awards 1–3 stars. Passing a level unlocks the next, in order across the tiers; stars are saved in the browser. Picking a level first shows a briefing (goal, steps, how to pass, and a diagram); **Start** or Enter begins it.

Levels and tiers are data in `src/game/levels.ts`: `TIERS` lists the menu sections, and each level names its `tier`. A tier's lessons are numbered in list order, so a new lesson is one entry in the list plus a briefing in `src/ui/briefings.ts`. Stars are saved by level id, so moving a level keeps them. When the order changes, bump `TRAINING_LAYOUT` and add the old order to `OLD_LAYOUTS`: on load, every level a save had open under an older order stays open.

## Free flight

**Free flight** in the menu opens a hangar where you pick a helicopter and the flight settings: the engine never fails and there is no score. Land anywhere gently and you rest on the skids; raise the collective to take off again. A crash ends the flight with **Restart** or **Exit to menu**.

The hangar has four helicopters, defined in `src/sim/aircraft.ts`: the light **Trainer**, the **Heavy** firefighter, the **Arrow**, the fastest at about 250 kt, and the **BO 105**, which does tricks. The Arrow has the shape of an experimental high-speed compound helicopter (two stacked rotors turning opposite ways and a pusher propeller), but flies on the same model as the others: its propeller is only for looks, and its speed comes from low drag and high power. It has its own cockpit (`src/render/fastCockpit.ts`), a round tub under a bubble canopy; the others share one.

The **BO 105** can fly upside down. In Arcade one press flies a whole barrel roll or loop (`src/sim/tricks.ts`); a loop comes out about 40 ft lower, so it needs room below. In Realistic its stick sets how fast it turns instead of how far it leans (`stepFreeAttitude` in `src/sim/flightModel.ts`), so you fly the roll or loop yourself: pull the nose up a little before a roll, and start a loop fast and at least 500 ft up. Near level, letting go of the stick levels the bank.

**Crashes** blow the helicopter up: a fireball, the tail boom, blades and shards thrown clear, then a burning wreck with a smoke column. A break-up in the air falls burning and explodes again on the ground; the lake swallows the wreck in a column of spray. With reduced motion set on the device there is no flash, slow motion, camera shake or circling (`src/render/crashFx.ts`).

## Architecture

```
src/
  sim/            Pure flight model (no Three.js, no DOM)
    aircraft.ts     Aircraft parameters and RPM bands
    state.ts        HelicopterState, ControlInputs, FlightEnvironment
    flightModel.ts  rotorAero(), stepFlight(), trim, engine failure
    vec.ts          Tiny vector/Euler helpers
  world/          Procedural world data (pure)
    world.ts        Heightfield, lake, landing areas, trees/rocks/buildings, queries
    rng.ts          Seeded PRNG and value noise (the world is identical every load)
    nightLights.ts  Where the night lights go: runway, lake helipad, house windows, hill
  game/           Game rules (pure, testable headless)
    session.ts      FlightSession: one attempt, phases, collisions, touchdown, ground slide
    landing.ts      Ground contact, obstacle strikes, touchdown damage evaluation
    scoring.ts      FlightRecorder (metrics per fixed step) and computeScore()
    guidance.ts     Advisory bearing / reach info for the HUD
    hints.ts        Contextual coaching text
    flareModel.ts   Energy-based flare and cushion below ~100 ft AGL
    levels.ts       Training levels: start overrides, objectives (goal, instructions, stars), unlocking
    rescue.ts       RescueRun: the rules of a run, crashes, what it is remembered for
    progress.ts     Coins, goals, helicopters and paint kept between runs
    hover.ts        HoverHold: hovering inside a ring, shared by both kinds of rescue
    visitor.ts      VisitorMission: the final mission, its signal and its clock
    farewell.ts     The UFO's flight path in the ending
    fixedStep.ts    Frame-time → fixed-step accumulator
    game.ts         State machine, main loop, wiring (the only module that touches everything)
  input/          InputManager (single source of ControlInputs), keyboard, touch
  render/         Three.js scene, cockpit and helicopter model, terrain/tree meshes
                  night.ts: moonlit sky and glowing lights; heliLights.ts: position lights, beacon, landing light
                  ufoModel.ts, visitorFx.ts, secretCrate.ts: the UFO, the final mission and the hangar's secret
  hud/            HTML/CSS HUD overlay
  ui/             Menu, hangars, tutorial, pause and results screens
  audio/          Procedural WebAudio (rotor, horns, impacts)
public/           manifest.webmanifest, sw.js, icons
tests/            Vitest: flight-model cause/effect, full scripted attempts, training levels
```

**Timing:** the simulation runs at a fixed **120 Hz** (`SIM_DT`). `FixedStepper` converts each frame's elapsed time into whole steps, capped to avoid a spiral of death. Rendering just draws the latest state. A test checks that 30 fps and 144 fps produce identical results.

**Separation:** `sim/`, `world/` and the rule modules in `game/` import nothing from Three.js or the DOM. The flight model can be improved, swapped or tuned in isolation (see `tests/flightModel.test.ts`), and complete attempts can be simulated headless (`tests/session.test.ts`).

## Simulation model and assumptions

The model is a simplified, physically motivated autorotation model, tuned for arcade play. The aircraft is a generic ~1100 kg, two-blade, 10 m-diameter light helicopter.

- **Rotor thrust (blade element):** `T = k·Ω²·α`, with effective blade angle `α = θ(collective) − 1.5·λ`. The inflow ratio is `λ = (vᵢ + Vₙ)/ΩR`, where `Vₙ` is the air velocity along the rotor shaft. Air coming *up* through the disk (descent, flare) increases α and thrust. Blade stall caps α at about 0.2 rad.
- **Induced velocity (momentum theory):** `vᵢ = v_h²/√(V_inplane² + v_h²)`, lagged about 0.12 s (simple dynamic inflow). Edgewise flow reduces induced power, which gives the airspeed effect.
- **Rotor power balance:** `I·Ω·dΩ/dt = P_engine − [T·(vᵢ + Vₙ) + P_profile]`. In a descent `Vₙ < 0`, so the air does work on the rotor. That term is autorotation. Profile power grows with Ω³, with advance ratio (`1 + 4.65μ²`) and with blade angle of attack. The consequences follow from the equations, not from scripting:
  - Leaving the collective up after the failure decays NR within a couple of seconds, and the rotor eventually stalls.
  - Lowering the collective reduces rotor loading and lets the upflow keep NR up. Full-down overspeeds (~118 %) and small collective changes control NR.
  - The descent rate is U-shaped in airspeed: about 1300–1400 fpm near 50–60 kt, about 2100 fpm at very low speed, and steeper again at high speed.
  - A flare tilts the disk against the airflow, so thrust and NR rise and the sink is arrested. Holding it too long or too high balloons the aircraft, and you run out of energy.
  - Raising the collective near the ground converts rotor kinetic energy into a brief cushion. Do it too early or for too long and NR drains.
- **Low NR:** below about 78 % a progressive "low-RPM stall" factor reduces thrust and increases drag (this stands in for loss of centrifugal stiffening and retreating-blade stall). Below 40 % the flight ends.
- **Engine and governor:** the engine holds 100 % NR up to 190 kW. While it runs, two game simplifications keep powered flight sane: the collective stops where the rotor would need more than 97 % of that power (like flying to the torque limit, so pulling harder never droops the rotor), and the governor may absorb up to 60 kW to hold NR in a powered descent with the collective down. Neither applies after a failure. On failure, power spools down over 0.6 s and a decaying nose-left yaw rate is applied.
- **Fuselage:** body-axis flat-plate drag. Ground effect follows Cheeseman–Bennett (capped).
- **Attitude:** an arcade attitude-command layer with a first-order lag. Control authority scales with NR². Yaw comes from pedals plus tail-fin weathervaning into the relative wind.
- **Structural limits:** overspeed above 115 % and a sustained low-G push-over (mast-bumping risk) accumulate damage. A sustained low-G push of more than ~1.6 s is fatal.
- **Wind:** a steady air mass, so airspeed and ground speed differ and landing into wind matters.

Nothing is random at run time: the world is seeded, and identical inputs produce identical outcomes and scores. A test asserts this.

### Flare and cushion (last 100 ft)

Below about 100 ft AGL an energy-based model (`src/game/flareModel.ts`) takes over the vertical speed and rotor-RPM losses; horizontal motion, attitude and the flare's RPM gain still come from the flight model. It follows the textbook sequence:

- **Sink** settles toward the natural autorotation sink for the current airspeed (about 1300 fpm in a glide, more when slow), less in ground effect.
- **Flare:** decelerating trades forward kinetic energy for lift, so the sink comes down progressively and fades as the speed bleeds off. A firm flare at glide speed lifts the helicopter a few feet; held too firm or too early it balloons and then drops.
- **Cushion:** raising the collective spends rotor RPM to cancel sink, paying for the sink actually cancelled. It slows the descent to a ~100 fpm settle but never holds you up or climbs, and fades between 100 % and 80 % NR. Below 90 % NR a slowing rotor adds sink again, so pulling too early (or holding the collective up) settles you briefly, then drops you. Easy's auto-cushion also fades out as rotor RPM falls.
- Easy and Realistic differ only in the RPM cost of the cushion.

Recommended technique: flare at 50–60 ft (about 10° nose up, easing the nose down if you start to climb), level the skids at about 10 ft, raise the collective at about 5 ft and ease off once the sink stops.

### Touchdown, damage and outcomes

Touchdown is detected at four skid points and the tail stinger. Damage (0–100) is the sum of these causes:

- Vertical impact speed (free below ~200 fpm, airframe destroyed above ~1400 fpm).
- Ground speed above the surface's run-on tolerance: field 15 kt, strip 13 kt, open grass 8 kt, rocky 3 kt.
- Sideways or backwards motion.
- Tail strike (more than ~12° nose up), nose-low toe dig-in, bank, slope, boulders under a skid, and NR below 60 % (blade droop).
- In-flight overstress.

Obstacle contact by the main rotor, the tail rotor or the fuselage (trees, buildings) is a crash, as are dynamic rollover (high speed, bank, side-slip or slope), water, and damage of 60 or more.

Outcomes:

- **Excellent:** under 5 damage, on a landing area, soft and slow.
- **Safe:** under 20 damage.
- **Damaged:** 20–59 damage.
- **Crash.**

### Scoring (100 points)

| Category | Points | Measured from |
| --- | --- | --- |
| Initial reaction | 15 | Time from failure to collective down (full marks ≤ 1 s); −5 for a low-G push-over |
| Rotor RPM management | 20 | Share of the descent with NR in 90–110 %, penalties for time below 80 % and above 115 % |
| Airspeed & descent | 15 | Share of the glide at 50–75 kt and below 2000 fpm |
| Landing-area selection | 15 | Quality of the surface touched down on (meadow 15, strip ~11, rocky clearing 6, open terrain ≤ 4) |
| Approach & flare | 15 | Flare strength and height, level skids at contact, collective cushion, headwind at touchdown |
| Touchdown & damage | 20 | 20 × (1 − damage/60); 0 on a crash |

A crash caps the total at 45 and a damaged landing at 75, so surviving alone is not enough and good decisions still earn credit. The debrief lists what went well and the biggest point losses, with concrete advice.

## The world

The world is about 3 × 3 km of seeded rolling terrain with forest patches, a lake, and five landing options:

- **Big Meadow:** large, flat and mown. The best choice, about 0.8 km off the left side of the nose at the start.
- **Airport Runway:** a 750 m paved runway north of the lake, aligned north–south, with centreline, threshold and edge markings and a control tower on its west side. Long and smooth, but about 1.6 km from the start.
- **Lake Helipad:** a 24 m concrete deck on legs in the middle of the lake, 3 m above the water, with an H and touchdown circle. Small and surrounded by water, so it takes precision.
- **Farm Strip:** a narrow dirt strip lined with tall trees, aligned north–south (into the default north wind). Precision required.
- **Rocky Clearing:** the closest option, but rough and strewn with boulders.

Each area has corner markers and a windsock.

## Known limitations

- The flight model is deliberately simplified. It does not model blade flapping dynamics, vortex ring state, retreating-blade stall as a function of airspeed, translational lift, gusts or turbulence, or engine-out yaw beyond a transient kick. Lateral dynamics are an arcade bank command.
- The ground phase after touchdown is a kinematic slide with friction, not a rigid-body contact simulation. There are no bounces.
- Obstacles use cylinder approximations. Trees are cones for main-rotor checks.
- There is a single fixed scenario layout. Start altitude, airspeed and wind are configurable, but the start position and the failure time (4 s) are fixed.
- Audio is procedural and simple. On iOS it starts only after the first tap on **Start flight**.
- Orientation lock works only where the browser permits it (typically installed PWAs or fullscreen). Otherwise the portrait layout is used.
- The bundle is about 600 kB (157 kB gzipped), mostly Three.js. It is not code-split.
- Tests use a scripted test pilot (`tests/pilotBot.ts`) that exists only in the test suite. Nothing in the game flies the helicopter for you.

## Tuning

Aircraft constants live in `src/sim/aircraft.ts`. Scoring thresholds are in `src/game/scoring.ts`, and damage thresholds are in `src/game/landing.ts`. After changing them, run `npm test`. The flight-model tests assert the key cause-and-effect relationships (collective vs NR, airspeed vs descent rate, flare effect, frame-rate independence). The session tests fly complete scripted attempts and check that good technique beats bad.
