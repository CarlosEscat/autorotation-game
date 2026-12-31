# Rescue run upgrade: danger, coins, goals and unlocks

Status: approved 2026-12-31. Items marked **(call)** are the designer's choice, not something the owner decided.

## Why

The owner is thinking of releasing the game on a gaming platform and wants it to be clear, and something people play over and over. The Rescue run is quick to start and has a good choice at its heart (go back now, or risk one more?), but nothing carries over between runs, a mistake costs only 3 seconds, and Play uses one of the four helicopters.

## Goals

- A real gamble in every run: flying badly can end it.
- Every run with a rescue moves the player toward something they want.
- A new player understands coins without being told: earn them, spend them in the hangar.
- Still one press from the menu to playing, and one press to play again.

## Not in this version

Online leaderboards, daily challenge, accounts, new maps, changing weather or missions within a run, a score multiplier for stunts, gamepad support, and packaging for any platform.

It has failed if a first-time player crashes before their first rescue, if a purchase makes the game feel like work, or if coins are ever sold for real money.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **Coins buy them** (chosen by the owner) | One number to follow, and every run counts. Patient players can repeat easy runs, so goals pay the most. |
| Goals unlock them | Rewards skill directly, but needs levels as well as coins, and a hard goal can leave a player stuck. |
| Upgrade as you go | Most to buy, but the most to balance, and high scores would reflect upgrades more than skill. |

## 1. Danger

- **Ground:** the helicopter still climbs over hills by itself. Landing and touching water stay safe.
- **Trees and buildings:** it no longer climbs over them. A slow touch bumps and costs 3 seconds, as today; a fast hit is a crash, using the same speed limit as Arcade free flight.
- **A crash ends the run.** The explosion plays for about 2 seconds, then the results appear. Enter or a tap skips it.
- **What is kept:** points and coins for everyone delivered. People still aboard earn nothing. The results say "CRASHED" with the cause, instead of "TIME'S UP".
- **Tricks** begun too low, or into something, are also a crash.
- **New players are protected (call):** until they have rescued someone, Play flies exactly as today, with full climbing help and bumps only. The rules never change in the middle of a run: the new ones start with the next run. Existing players who have already rescued someone go straight to the new rules.

## 2. Coins

| Earned by | Coins |
| --- | --- |
| Every 10 points scored | 1 |
| Finishing a goal | 50, 100 or 200 |
| A completed trick (BO 105) | 5 each, for the first 10 in a run |

- Trick coins are paid only if the run delivered at least one person.
- Coins are safe when a run is paused or left early, as the score already is. Saving the same run several times must never pay twice.
- Everyone starts with 0, including existing players **(call)**.

## 3. Goals

Three goals are active at a time. They show on the pause and results screens, and a short note appears in flight when one is met. A finished goal pays at once and is replaced after the run.

| Goal | Steps | Pays |
| --- | --- | --- |
| Rescue people in all | 10, 25, 50, 100, then +100 each time | 50, 100, 200, 200… |
| Rescue people in one run | 4, 8, 12 | 50, 100, 200 |
| Deliver full loads in one run | 1, 2, 4 | 50, 100, 200 |
| Score in one run | 500, 1,500, 3,000 | 50, 100, 200 |
| Rescue at least 3 / 6 / 9 and finish without a bump | 3, 6, 9 | 50, 100, 200 |
| Deliver with 5 seconds or less left | 1, 2 times in one run | 100, 200 |
| Do tricks in all (only once the BO 105 is owned) | 10, 50, 150 | 50, 100, 200 |

- The first three are: rescue 10 in all, deliver 1 full load, score 500 in one run.
- "Rescue people in all" is always one of the three, so something always moves forward **(call)**. The other two are taken in turn from the rest of the table.
- When every other goal is finished, their last steps come round again for 100 coins.
- "Finish" means the clock ran out: a crash or leaving early does not count. Other goals count the moment they are met, even if the run then ends in a crash.

## 4. Helicopters in Play

| Helicopter | Price | Seats | What it is for |
| --- | --- | --- | --- |
| Trainer | Owned | 3 | The all-rounder |
| Heavy | 1,000 | 5 | Big loads, slow to turn and stop |
| BO 105 | 2,000 | 3 | Nimble, and earns coins for tricks |
| Arrow | 3,500 | 3 | Fastest, and the easiest to crash |

- Points for a load of 4 are 700, and for 5 are 1,000. Loads of 1 to 3 stay at 100, 250 and 450. A "full load" means every seat of the helicopter being flown.
- All of them use the existing Arcade handling. The Heavy's water tank is off in Play.
- One high score board for all; each new row also shows the helicopter **(call)**. Existing scores stay.
- **Free flight and Training are unchanged:** all four helicopters stay free there, so anyone can try one before buying it.

## 5. Paint

- Six colours at 150 coins each: white, yellow, orange, green, purple and black. Each helicopter's own colours are always free.
- Bought once, a colour can be used on every helicopter. It replaces the main body colour; stripes, glass and metal stay.
- It is chosen per helicopter, and shows in Play and Free flight. Training keeps the original colours **(call)**.

## 6. Screens

**Main menu:** Play still starts at once, in the helicopter last chosen for Play. A new **Hangar** key shows the coin total.

**Hangar:** the existing 3D hangar, with prices in place of flight settings.

```
[<] HANGAR                  2 of 4          ● 760

 [ < ]        (3D helicopter, parked)       [ > ]

+-----------------------------------------------+
| HEAVY                       Paint ● ○ ○ ○ ○ ○ |
| Seats: 5   Speed: high   Agility: low         |
|                                               |
| ▓▓▓▓▓▓▓░░░  240 to go           [ 1,000 ]     |
+-----------------------------------------------+
```

- An owned helicopter shows **Play** there; pressing it selects that helicopter and starts a run.
- Buying takes two presses: the price, then **Buy for 1,000?** A bought helicopter is selected at once, with the fanfare.
- Paint shows on the model as soon as it is tapped, even before buying. Leaving without buying puts the old colour back.

**Results:** score and best as today, then coins, goals and the next helicopter. The top 10 moves behind a **High scores** button, so the screen fits a phone.

```
 TIME'S UP                      1,250
 New best · #1 on this device
 COINS +175                     total 760
 ✔ Deliver 1 full load              +50
 ○ Rescue 25 people in all        18/25
 ○ Score 1,500 in one run         1,250
 NEXT: HEAVY  ▓▓▓▓▓▓▓░░░      240 to go
 [ PLAY AGAIN ]    [ HANGAR ]    [ MENU ]
```

- If something new can be afforded, the Hangar key lights up. Play again stays the main button and keeps Enter.
- The "next" helicopter is the cheapest one not owned. With all owned, the line is hidden.
- Initials are still asked for first when a run makes the board for the first time.

## How it fits the code

- `src/sim/arcadeModel.ts`: the on/off guard becomes three settings: full, ground only, none. Ground only ignores obstacle tops when looking ahead and keeps the safe landing.
- `src/game/session.ts`: a matching flight setting. In ground-only flight, only an obstacle strike or a failed trick can crash.
- `src/game/rescue.ts`: seats come from the helicopter; the run ends by clock or crash, and counts full loads, bumps, tricks and last-second deliveries.
- New `src/game/progress.ts`: coins, goals, ownership, paint and prices, with no browser code. All the numbers above live in one table there. It remembers what the current run has already been paid.
- `src/game/game.ts`: starting with the chosen helicopter, the crash ending, paying out, buying.
- `src/ui/screens.ts`, `src/hud/rescueHud.ts`, `src/style.css`, `MENU_SPEC.md`: the screens above, and the right number of seats.
- `src/render/helicopterModel.ts` and the three other model files: body paint is shared between helicopters today, so each needs its own body material before it can be recoloured. The crash wreck is built once per helicopter and kept, so it must take the new colour too.
- Saves gain a `play` part, checked on loading like the others. Older saves load with nothing lost; damaged values fall back to safe ones.

## How we'll know it works

Automated tests:

- Ground-only flight never hits the ground in random low, fast runs, for all four helicopters; flying straight at a tree or building at speed crashes, and slowly only bumps.
- A new player's run cannot crash, and the run after their first rescue can.
- A crash keeps delivered points and coins, and pays nothing for those aboard.
- Saving a run repeatedly pays once. Coins never go below zero, and nothing can be bought without enough.
- Every goal can be met, pays once, and is replaced; tricks never appear without the BO 105.
- Every pickup spot is safe for the Heavy's wider rotor anywhere inside the ring; any that is not gets moved.
- Old, empty and damaged saves load. Free flight and Training tests pass unchanged.

By hand: full runs in all four helicopters, by keyboard and at phone size, then a few new players without help.

Pacing to aim for: a first paint after 2 or 3 runs, the Heavy after about 8, everything after a few hours. **The prices and rewards are first guesses**, to be adjusted from real runs. No helicopter should be the best choice for everything.

## Size and order

A project, built in four steps that each leave the game playable: danger, then coins and goals, then buying helicopters, then paint.

## Left to the builder

Exact paint shades, sounds, animations, the wording of notes, and the layout on small screens.
