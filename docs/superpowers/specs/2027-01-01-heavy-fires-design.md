# Fires for the Heavy in Play: design

Status: approved 2027-01-01.

**Why:** the Heavy is a firefighter, but in Play it only carried people. Fires give it a job of its own.

## What it does
- When Play is flown in the **Heavy**, a fire of **6 sections** burns somewhere on the map, away from the people waiting.
- Each section put out is worth **10 points and 3 more seconds**. Putting out the whole fire adds **100 points**.
- When a fire is out, another starts somewhere else a little later. One burns at a time.
- The water tank works as in Training: it starts full, empties in 6 seconds of dropping, and refills in 10 by hovering low over the lake. A section that is only partly cooled flares back up.
- Fire points count toward coins, high scores and score goals, and are kept after a crash.
- On screen: the water gauge, a FIRE arrow beside the rescue ones, and a hint until the first section is out.

## Not included
Fires for the other helicopters, fires in Free flight, goals about fires, damage from flames, changes to Training.

## Approaches
1. **Points and time, plus a bonus for the whole fire (chosen by the user):** fires are worth the detour, and worth finishing.
2. Points only: simplest, but 60 points for a fire against 1,000 for a full load would leave fires ignored.
3. Points and a bonus, no time: the clock still works against fighting fires.

## Builder's calls
- Fires use the same checked list of open spots as the people do, never within 60 m of someone waiting.
- The next fire starts 11 seconds after the last one is out, once its smoke has cleared.
- Dropping water starts the run's clock, like any other input.
