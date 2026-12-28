# High score board: design and build plan

**Why:** people replay a 90-second game to beat a name on a list. The board adds that without slowing down the next run.
**Approved in conversation:** this device now, ready to go online later.

## Approaches
- **Remembered initials (chosen).** Asked for once, then every score saves itself. A second player on the same device presses Change initials.
- Ask after every good run: better for passing a phone round, but it puts a form between every run.
- Licence callsign: nothing to type, but most new players have none and everyone on the device would share it.

## Behaviour
- Top 10 of Play runs. A score of 0 never enters. On a tie the earlier run stays ahead.
- First run that makes the board asks for three letters: typed, or changed with up and down arrows. Later runs save under the last initials used.
- The board shows after every run, with this run's row marked, and from **High scores** on the menu. A run that misses says how many points it was short.
- Enter plays again from the board. While initials are being typed, no letter reaches the game's shortcuts.
- A run left early counts, once. Pausing saves it; finishing updates the same row.
- An existing best score becomes the first row. Empty rows stay empty. A damaged save loses only its damaged rows.
- On short landscape screens the score and keys sit beside the board, so Play again stays in view.

## Ready for online
Every row is `{ id, initials, score, rescued, bestLoad, at }`. All reads and writes go through `recordScore`, `renameScore` and `normalizeScores` in `src/game/highScores.ts`. Not included now: a server, cheat checks, a name filter.

## Plan
1. `src/game/highScores.ts` with `tests/highScores.test.ts` first: ordering, ties, limit, one row per run, damaged saves, the old best score, and `InitialsEntry` (typing, arrows, held keys, save, cancel).
2. `Screens`: board table, results, initials entry, menu key and screen. `game.ts`: save on pause, leave and finish.
3. Browser check: first entry, replay, change initials, leaving early, a full board, phone portrait and landscape.
