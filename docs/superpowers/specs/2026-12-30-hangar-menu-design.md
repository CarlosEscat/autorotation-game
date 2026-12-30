# Hangar menu: short design

**Status:** approved 2026-12-30.
**Why:** choosing a helicopter should be easy to understand. Today it is two text labels among four to six groups of settings, and you never see what you are picking.

## Approaches
- **Hangar (chosen).** One large 3D helicopter at a time, with arrows. The most exciting, with room for more helicopters. Costs side-by-side comparison and is the most work.
- Picture cards: both helicopters side by side. Easier to compare and less work, but less dramatic.
- Picker on the main menu: always visible, but makes that menu busier, and Training sets its own helicopter.

## What the player sees
Free flight opens straight into the hangar view. The main menu keeps its layout.

```
[<] FREE FLIGHT                            1 of 2

 [ < ]        (3D helicopter, parked)       [ > ]

+-----------------------------------------------+
| HEAVY                                         |
| Fast, powerful firefighter                    |
| Speed: high   Agility: low   Water: yes       |
|                                               |
| 700 ft · Arcade · Day [Change] [START FLIGHT] |
+-----------------------------------------------+
```

- **Scene:** the helicopter is parked on the concrete apron outside the airport hangar, rotor still, with the camera circling slowly. It is the real game model and is not darkened by the menu.
- **Switching:** arrow buttons, left and right arrow keys, or a swipe. It wraps round. The model changes at once, with the name, facts and "1 of 2".
- **Facts:** speed, agility and water, in words, so nobody has to interpret numbers. Trainer: medium, high, no. Heavy: high, low, yes.
- **Change:** opens the existing altitude, difficulty, time of day, airspeed and wind keys in a panel over the scene. Done or Escape closes it. Airspeed and wind still appear only for Realistic.
- **Start flight:** works as now. One press from here is enough; the last helicopter and settings are remembered as they are today.

## Behaviour to get right
- Both helicopters fill a similar share of the screen, but the Heavy still looks bigger.
- The helicopter stays clear of the bottom panel on desktop, phone portrait and phone landscape. On short landscape screens the panel moves to the side.
- With reduced motion on, the camera stays still.
- The view is always in daylight, even if Night is chosen, so the helicopter is easy to see.
- Leaving with Back restores the usual menu scenery. Start flight begins exactly as it does now.
- The arrows have spoken labels, and a change of helicopter is announced to screen readers.

## Not included
New helicopters, unlocking, paint colours, engine sound in the menu, or a helicopter choice for Play or Training.

## Where it changes
- `src/ui/screens.ts`, `src/style.css`: the new Free flight layout, the arrows and the settings panel.
- `src/sim/aircraft.ts`: the three facts, beside each name and blurb.
- `src/render/renderer.ts`: a showroom camera beside the chase and cockpit ones.
- `src/game/game.ts`: parks the chosen helicopter on the apron, and restores the menu scene on leaving.
- `MENU_SPEC.md`: section 4.3 and the Free flight description on the main menu.

## Checks
- Tests: switching wraps both ways, settings survive a switch, and starting uses the helicopter on screen.
- In the browser: both helicopters on desktop, phone portrait and phone landscape; keyboard only; reduced motion; Back, then Play and Training, to confirm their scenes are unaffected.
