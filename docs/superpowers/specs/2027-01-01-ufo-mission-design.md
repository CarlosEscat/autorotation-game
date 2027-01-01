# The Visitor: a final mission that wins a UFO

Status: approved 2027-01-01. The owner chose a UFO won by a final mission: coins buy a beacon, which opens a night rescue. Items marked **(call)** are the designer's choice, not something the owner decided.

## Why

Players earn coins to buy helicopters and paint, and then there is nothing left to aim for. The game needs one big goal that is visible from the start, and an ending.

## Goals

- From the first visit to the hangar, a player can see there is something mysterious to reach.
- The last step takes flying, not only saving up.
- Winning feels like finishing the game, and the prize is fun to use afterwards.

## Not in this version

More missions, a story between runs, aliens in normal runs, weapons, the UFO in Training, or an online board.

It has failed if the price feels like a wall, if a player gets lost in the dark and gives up, or if a failed try ever costs coins.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **Beacon, then a mission** (chosen by the owner) | A real ending that takes skill. The most work. |
| 10,000 coins buys it | Simple, but a long wait and then only a purchase. |
| Collect five parts | Uses every helicopter, but one hard challenge can leave a player stuck. |

## 1. The fifth place in the hangar

It always comes last, after the four helicopters, and has four states:

| State | Model | Text | Main key |
| --- | --- | --- | --- |
| Not all four helicopters owned | Sealed crate | **???** "Something is out there. Own all four helicopters to learn more." | Disabled |
| All four owned | Sealed crate | **Strange beacon** "It picks up a signal, but only at night." | 5,000 coins, two presses as for a helicopter |
| Beacon bought | The crate, light pulsing between its boards | **Unknown signal** "Someone out there needs help. Find them tonight." | Start mission |
| Mission won | The UFO | **UFO** and its facts | Play |

- Price: 5,000 **(call)**, in the `PROGRESS` table. A first guess, to be tuned from real runs.
- On the results screen, NEXT shows "??? 5,000" once all four helicopters are owned, and the Hangar key lights up when it can be afforded.
- There are no paint swatches until the UFO is won. After that its hull takes the same colours **(call)**.

## 2. The mission

Night with low cloud and mist (about 300 m of sight), no wind, starting parked on the airport runway, Arcade controls, in the helicopter last chosen for Play. Crash rules are those of a normal run: hills are avoided for you, trees and buildings are not. One clock of 3:00 for the whole mission, starting with the first input. It gains no time. A bump costs 3 seconds.

| Step | What the player does | Help on screen |
| --- | --- | --- |
| 1. Find it | Follow a radio signal to the wreck, 700 m or more from the start | Five signal bars and a beep, stronger when closer **and when the nose points at it**. No arrow. |
| 2. The pilot | Hover low in the ring by the wreck; a small green pilot climbs aboard | Ring and "Climbing aboard", as today |
| 3. Power cells | Pick up three glowing cells thrown 150 to 400 m from the wreck, in any order | Arrows and glowing columns |
| 4. Bring them back | Hover in the ring by the wreck | Arrow |

- Turning on the spot shows which way the signal is strongest, so finding it is a skill and not luck.
- Within 60 m of the wreck, or after 100 seconds of searching, an arrow appears. Nobody stays lost.
- The bars carry everything the beep does, so it works with sound off.
- Places come from the 22 tested pickup spots, drawn again for every try. Seats do not matter here: pilot and cells fit in every helicopter.
- The wreck stands just outside the ring and is scenery only, so it cannot be hit **(call)**.
- Running out of time or crashing ends the try: "The signal is fading" or the cause of the crash, with **Try again** and **Hangar**. Trying again is free, for ever.
- No score, coins, goals or flight time **(call)**, so the mission cannot be farmed.
- The clock is right when a careful Trainer pilot finishes with about a quarter of it left. It was planned at 4:00; a scripted Trainer pilot that reads the signal perfectly needs about 1:25, so it is now 3:00. To be tuned from real flights.
- Checked against the map: every possible wreck spot has at least three other spots 150 to 400 m away for the cells.

## 3. The ending

The player's controls stop and the helicopter hovers. The wreck's lights come on, it hums, rises beside the helicopter, circles it once and shoots up into the sky. About 10 seconds; Enter or a tap skips it. With reduced motion, the camera holds still and nothing flashes.

Then a card:

```
            MISSION COMPLETE
      The visitor left you a present.

               THE UFO
   143 people rescued · best run 3,250

         Thank you for playing

     [ FLY THE UFO ]      [ MENU ]
```

- The win is saved before the ending starts, so closing the game cannot lose it.
- The mission is played once; after winning, its place in the hangar holds the UFO.

## 4. Flying the UFO

| | |
| --- | --- |
| Seats | 4 |
| Speed | 95 m/s (185 kt): faster than the BO 105, slower than the Arrow |
| Turning | As sharp as the BO 105 |
| Tractor beam | Picks up and drops off from up to 25 m; helicopters must be below 9 m. A soft light cone shows while it works |
| Tricks, water | None, so the BO 105 and the Heavy keep their own jobs |

- **Look:** a saucer about 9 m across with a glass dome, a ring of lights running round the edge and a glowing underside. No rotor, and no blades blurring above it.
- **Sound:** a hum that rises with speed in place of the rotor.
- It can crash like the others. Coins and goals work as normal.
- **Scores:** UFO runs go on a board of their own, and do not change the best score for helicopters. High scores gets two tabs, Helicopters and UFO; the second appears once it is won.
- **Free flight:** it joins the line once won, and not before, so nothing is given away. Arcade controls only, because the realistic model needs a rotor; picking it turns Arcade on.
- Chase view only: the camera key does nothing **(call)**.

## How it fits the code

- New `src/game/visitor.ts`: the mission's rules, steps, signal strength and random places, with no browser code, and its numbers in one table. The hover-in-a-ring rule now inside `RescueRun` moves to a small shared piece that both use.
- `src/game/progress.ts`: a `beacon` flag and its price. `nextAircraft`, `canAffordNew` and `buyAircraft` must never sell the UFO itself. Owning `ufo` means the mission is won.
- `src/sim/aircraft.ts`, `src/sim/arcadeModel.ts`: a fifth type, `ufo`, with its Arcade tuning. Every list that walks all types needs checking: both hangars, flight times in the pilot file, paint, high scores.
- `src/game/rescue.ts`: seats and pickup height per aircraft.
- `src/game/game.ts`: starting, pausing, restarting and ending the mission.
- New `src/render/ufoModel.ts`: one model for the wreck and the prize. It gives the renderer empty rotor parts.
- `src/render/rescueFx.ts`: draws the pilot, the cells and the wreck's ring. Its four places (three people and the helipad) match three cells and the wreck.
- `src/ui/hangar.ts`, `src/ui/screens.ts`, `src/hud/`, `src/audio/audio.ts`: the states, screens, signal bars and sounds above.
- Saves: `beacon`, and a second score list. Older saves load with nothing lost; a save that has the UFO without the beacon loses the UFO.

## How we'll know it works

Automated tests:

- The beacon cannot be bought without all four helicopters or enough coins, is charged once, and failed tries cost nothing.
- The UFO cannot be bought, chosen or painted before the mission is won, even from a damaged save. Old saves load.
- The signal grows when closer and when facing it; the arrow appears at 60 m and after 100 s.
- For many random drawings, a simple test pilot finishes in all four helicopters within the clock.
- A mission pays no coins, score or goals. A win survives closing the game during the ending.
- UFO runs never reach the helicopters' board or best score. The beam works at 25 m, and helicopters still need 9 m.
- Everything that passes today still passes. One test uses `ufo` as an example of an unknown name and needs another.

By hand: all four hangar states, the whole mission and the ending, on a computer and at phone size, with sound off and with reduced motion. Night brightness is checked on a real phone.

## Size and order

A project, in four steps that each leave the game playable:

1. The UFO itself: model, flight, sound and its own board, reachable only in tests.
2. The mission: signal, pilot, cells, retry.
3. The hangar's fifth place and the beacon. From here on players can reach it.
4. The ending and its card.
