# Arcade controls and Rescue run: design

Status: approved 2026-12-28. Items marked **(call)** are the designer's choice, not something the owner decided.

## Why

Most players find Arcade mode very hard. The owner wants it more arcade-like and better to control: simple and easy for people to try, and something they get hooked on.

Today Arcade barely differs from Realistic. Its help (landing assist, slower rotor decay) only matters after an engine failure, which Free flight never has; the only real difference there is wider touchdown limits. In nine simulated beginner flights the two modes flew identically. A half-second tap forward became a lasting 2,000 ft/min dive, and holding "down" to land ended in a 74 kt crash.

## Goals

- Someone who has never played moves, turns and stops on purpose within 10 seconds, without reading instructions.
- Letting go of everything is always safe: the helicopter stops and hovers.
- One tap from the menu to playing, and one tap to play again.
- A first-time player rescues at least one person in their first run.
- Works equally well on keyboard and touch.

## Not in this version

- Engine failure in Rescue run, leaderboards, new maps, unlocks, gamepad support.
- Changes to Realistic, to Training lessons, or to how either one flies.

It has failed if it flies easily but feels like a menu cursor: the helicopter must still lean, bank and carry some momentum.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **A. Tune today's flight model** (softer inputs, more limits) | Least code, but height and speed stay linked, so the main difficulty remains. |
| **B. An autopilot that works the real controls** | Keeps the physics, but inherits its limits: slow climbs, long stops, and many cases to tune. |
| **C. A separate, simple arcade flight model** (recommended) | Does exactly what the player asks, and Realistic and Training cannot be affected. The cost is a second small model to maintain. |

**C** is the recommendation. The owner chose the scope (controls plus Rescue run) and approved this approach with this document.

## 1. Arcade controls

| | Keyboard | Touch | Let go |
| --- | --- | --- | --- |
| Forward / back | ↑ ↓ | Right stick | Brakes to a hover |
| Turn | ← → (A / D do the same) | Right stick | Stops turning |
| Up / down | W / S | Left lever, springs to the middle | Holds height |

- Left and right turn the nose, like steering a car, and also turn on the spot in a hover. The helicopter banks and tilts to match, but only for looks.
- Wind does not push the helicopter. Rotor speed stays at 100%.
- **Height hold:** height is held above sea level, not above the ground, so flight stays smooth over bumps.
- **Ground avoidance:** while moving, it looks about 3 seconds ahead and climbs over ground, trees and buildings. It overrides "down" at speed.
- **Landing:** holding down slows the descent near the ground and caps forward speed, ending in a soft touchdown. Up lifts off again.
- **Bumps:** touching an obstacle pushes the helicopter back, with a thud and a shake. Nothing in these controls ends a flight. Water acts like ground: it hovers just above.

Starting values for the light helicopter, from a throwaway prototype:

| | Value |
| --- | --- |
| Top speed forward / back | 45 / 12 m/s (87 / 23 kt) |
| Speeding up / braking | 14 / 18 m/s² (stops from 82 kt in 2.3 s) |
| Climb / descent | 12 / 10 m/s |
| Turn rate | 80°/s in a hover, easing to about 45°/s at top speed |

In 200 random low, flat-out runs, the prototype hit something 38 times without ground avoidance and never with it. The heavy helicopter uses the same controls, with a higher top speed and slower turning and braking.

**Where they apply:** Rescue run, and Free flight on Arcade. Training stays on today's controls so its lessons remain true, including the ones using today's easy setting.

**Free flight on Arcade (call):** starts in a hover at the chosen height. Airspeed and Wind are hidden because they no longer do anything. Water dropping and refilling still work. New players default to 700 ft; saved choices are kept.

## 2. Rescue run

```
 RESCUE RUN                 ⏱ 1:12                 SCORE 850
                          ▲ 320 m


                       (waving person,
                        orange smoke)

 ABOARD ● ● ○                                    HEIGHT 45 ft
                                                  SPEED 60 kt
```

1. **Play** starts a hover beside the Lake Helipad, facing the first person. The clock starts on the player's first input.
2. People wait at marked spots with smoke and a light column. Three are out at once, and a new one appears after each pickup.
3. Hover low and slow inside the ring for 1.5 seconds to pick someone up. No landing needed. A ring fills to show progress.
4. Up to three people fit aboard. Bring them to the helipad and hover low to drop them off.
5. The clock starts at 90 seconds, and each pickup and drop-off adds time. When it reaches zero, the run ends.

**Combo:** people delivered together are worth more: 100 for one, 250 for two, 450 for three. The decision each time is whether to go back now or risk one more.

**Time:** +12 s per pickup and +8 s per person delivered. Both shrink by 1 s after every three deliveries, to a minimum of 4 s, so runs get tense and always end. A solo trip to a near spot took the prototype about 28 seconds and returns 20, so solo trips slowly lose time and full loads gain it.

**Difficulty:** the first person is always 250–350 m away. Later spots reach about 600 m. Spots come from a fixed list of open, fairly flat places at least 14 m from any obstacle, picked at random each run.

**Mistakes (call):** a bump costs 3 seconds and never ends the run. The clock is the only way to lose.

**Arrow:** points at the nearest person, or at the helipad when full. With one or two aboard it shows both.

**First run:** three short prompts, each cleared by doing it: move, change height, hover in the ring. They don't come back after a run with a rescue.

**End screen:** score, people rescued, best load, best score, and a large **Play again** (also Enter or R). A new best gets a fanfare. The best score is saved in the browser.

## 3. Menu and screen

- **Play** becomes the large first button: "Rescue as many people as you can." Training, Free flight and the licence stay below it.
- The tagline "Your engine is about to quit" no longer fits the first thing people play. **(call)** Replace it with "Grab the stick. People need you."
- In arcade flight the rotor, collective, horizon, climb-rate and wind displays are hidden, leaving height, speed and the arrow.
- Rescue run does not count toward the pilot licence **(call)**, which stays a measure of real flying. Free flight still counts.
- Pickups, drop-offs, the last 10 seconds and new bests each get a sound, made the same way as today's.

## How it fits the code

- `src/sim/arcadeModel.ts`: the new flight model, with no rendering or browser code. It updates the same `HelicopterState`, so the camera, models, water and sound keep working.
- `FlightConfig` gains a controls setting, defaulting to today's. It is separate from `difficulty`, because Training also uses `easy`.
- `FlightSession.step` uses the arcade model when that setting is on, and handles bumps and landings there.
- `src/game/rescue.ts`: the clock, people, scoring and spots, testable without a browser.
- `ControlInputs` gains a climb value. The touch lever gets a spring-back mode.
- `game.ts`, `hud.ts`, `screens.ts`, `renderer.ts`, `audio.ts`: starting a run, displays, menu, people and smoke, sounds.
- Saves gain a best score and a "prompts seen" flag. Older saves load unchanged.

## How we'll know it works

Automated tests:

- After any two seconds of input, letting go brings a hover within 4 seconds, at a steady height.
- Random low, flat-out runs hit nothing, for both helicopters.
- Holding down from any height over open ground lands softly.
- Every spot is clear, reachable and not on water.
- A slow scripted player completes at least one rescue. A good one lasts longer, but every run ends.
- Existing Realistic and Training tests pass unchanged.

By hand: play full runs with the keyboard and at phone size, then have a few new players try it without help. Speeds, times and points above are starting values to adjust from that.

## Left to the builder

Exact smoothing and lean angles, camera feel, the look of people and smoke, sounds, and the wording of prompts.
