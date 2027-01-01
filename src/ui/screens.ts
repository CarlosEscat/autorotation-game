import { ARCADE_KEYS, KEY_BINDINGS } from '../input/keyboard';
import { BOARD_SIZE, InitialsEntry, ScoreEntry } from '../game/highScores';
import { Difficulty, FlightConfig, AIRPORT_START } from '../game/session';
import { AIRCRAFT_IDS, AIRCRAFT_TYPES, AircraftId, hangarIds, stepAircraft } from '../sim/aircraft';
import { ALL_LEVELS, HEAVY_LEVELS, HEAVY_TIER, LEVELS, LessonState, LevelDef, ObjectiveStatus, TIERS, TierDef, heavyStates, lessonStates, tierOf } from '../game/levels';
import { KEY_WORDS, Mode } from '../game/hints';
import { MAX_STARS, RANK_TITLES, RATINGS, Requirement, Stars, formatFlightTime, nextRank, ratingsHeld, requirementsFor, totalStars } from '../game/licence';
import { totalSeconds } from '../game/logbook';
import { CALLSIGN_MAX, DEFAULT_NAME, NAME_MAX, Pilot, Promotion, cleanName } from '../game/pilot';
import { GoalView, Progress, canAffordNew } from '../game/progress';
import { BRIEFINGS } from './briefings';
import { HangarHandlers, PlayHangar } from './hangar';
import { ICON, SCREWS, attachSwipe, backKey, coin, esc, num, screen } from './parts';

export interface Settings {
  aircraft: AircraftId;
  difficulty: Difficulty;
  /** Height the flight starts at; 0 means parked at the airport. */
  altitudeFt: number;
  airspeedKt: number;
  wind: 'calm' | 'light' | 'strong';
  hints: boolean;
  time: 'day' | 'night';
}

export const ALTITUDES = [
  { ft: 700, caption: 'Low and close to the ground' },
  { ft: 1000, caption: 'Balanced' },
  { ft: 1500, caption: 'Room to explore' },
];
export const AIRSPEEDS = [60, 75, 90];
/** The faster helicopters start faster: the same three keys, with these speeds. */
const START_AIRSPEEDS: Record<AircraftId, number[]> = { light: AIRSPEEDS, heavy: [90, 120, 150], fast: [120, 160, 200], stunt: [80, 100, 120], ufo: AIRSPEEDS };
/** Start airspeed for the chosen helicopter. */
export const startAirspeed = (s: Settings) => START_AIRSPEEDS[s.aircraft][Math.max(0, AIRSPEEDS.indexOf(s.airspeedKt))];
export const WIND_PRESETS: Record<Settings['wind'], { kt: number; from: number; label: string }> = {
  calm: { kt: 0, from: 330, label: 'Calm' },
  light: { kt: 10, from: 330, label: '10 kt' },
  strong: { kt: 15, from: 330, label: '15 kt' },
};
const DIFFICULTIES: Record<Difficulty, string> = { easy: 'Arcade', normal: 'Realistic' };
/** The realistic model needs a rotor, so the UFO flies on Arcade whatever the setting says. */
export const isArcade = (s: Settings) => s.difficulty === 'easy' || s.aircraft === 'ufo';
export const TIMES: Record<Settings['time'], string> = { day: 'Day', night: 'Night' };

export const DEFAULT_SETTINGS: Settings = { aircraft: 'light', difficulty: 'easy', altitudeFt: 700, airspeedKt: 90, wind: 'strong', hints: true, time: 'day' };

/** Free flight from the airport. */
export const fromAirport = (s: Settings) => s.altitudeFt === 0;

const nearest = (opts: number[], v: number) => opts.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

/** Settings from a save, snapped onto the choices the Free flight screen offers. */
export function normalizeSettings(s: Partial<Settings> = {}): Settings {
  const d = DEFAULT_SETTINGS;
  return {
    aircraft: AIRCRAFT_IDS.find((id) => id === s.aircraft) ?? d.aircraft,
    difficulty: s.difficulty === 'normal' ? 'normal' : 'easy',
    altitudeFt: s.altitudeFt === 0 ? 0 : nearest(ALTITUDES.map((a) => a.ft), Number(s.altitudeFt) || d.altitudeFt),
    airspeedKt: nearest(AIRSPEEDS, Number(s.airspeedKt) || d.airspeedKt),
    wind: s.wind && s.wind in WIND_PRESETS ? s.wind : d.wind,
    hints: s.hints ?? d.hints,
    time: s.time === 'night' ? 'night' : 'day',
  };
}

/** Free flight: the engine never fails. */
export function configFromSettings(s: Settings): FlightConfig {
  const w = WIND_PRESETS[s.wind];
  const arcade = isArcade(s);
  const parked = fromAirport(s);
  return {
    aircraft: s.aircraft,
    altitudeFt: s.altitudeFt,
    // Arcade starts in a still hover: nothing moves until the player does.
    airspeedKt: arcade || parked ? 0 : startAirspeed(s),
    ...(parked ? { start: AIRPORT_START } : {}),
    windKt: arcade ? 0 : w.kt,
    windFromDeg: w.from,
    failureDelay: 1e9,
    difficulty: arcade ? 'easy' : s.difficulty,
    controls: arcade ? 'arcade' : 'direct',
    ...(arcade ? { guard: 'none' as const } : {}),
    night: s.time === 'night',
  };
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const windText = (w: { kt: number; from: number }) => (w.kt === 0 ? 'Calm' : `${w.kt} kt from ${POINTS[Math.round(w.from / 22.5) % 16]}`);

/** "700 ft · Arcade · Day", or "700 ft · 90 kt · 15 kt from NNW · Realistic · Day" */
export const flightSummary = (s: Settings) =>
  [
    fromAirport(s) ? 'Airport' : `${s.altitudeFt} ft`,
    ...(isArcade(s) ? [] : [...(fromAirport(s) ? [] : [`${startAirspeed(s)} kt`]), windText(WIND_PRESETS[s.wind])]),
    DIFFICULTIES[isArcade(s) ? 'easy' : s.difficulty],
    TIMES[s.time],
  ].join(' · ');

const stars = (n: number) =>
  `<span class="stars" role="img" aria-label="${n} star${n === 1 ? '' : 's'}">${'★'.repeat(n)}<span class="off">${'★'.repeat(3 - n)}</span></span>`;

const toggle = (name: string, label: string) =>
  `<button class="switch" role="switch" aria-checked="true" aria-label="${label}" data-a="switch" data-sw="${name}"><span class="sw-legend">ON</span><span class="sw-slot"><span class="sw-lever"></span></span></button>`;

export interface MenuHandlers {
  onPlay(): void;
  onFreeFlight(settings: Settings): void;
  /** The hangar shows this helicopter; null when the hangar closes. */
  onHangar(aircraft: AircraftId | null): void;
  onTraining(): void;
  onMute(): void;
  onHints(on: boolean): void;
  onBriefing(index: number): void;
  onStartLevel(index: number): void;
  onNextLevel(): void;
  onLicence(): void;
  onPilotName(name: string, callsign: string): void;
  onPromotionSeen(): void;
  onScores(): void;
  /** The hangar where helicopters for Play are bought and chosen. */
  onOpenHangar(): void;
  /** The player chose the initials for the run on the results screen. */
  onInitials(initials: string): void;
}

/** The high score boards; `ufo` is null until the UFO is won. */
export interface Boards {
  scores: ScoreEntry[];
  ufo: ScoreEntry[] | null;
}

/** What the results screen of a Rescue run shows. */
export interface RescueResult {
  score: number;
  rescued: number;
  bestLoad: number;
  /** Whole fires put out; null for a helicopter that cannot fight them. */
  firesOut: number | null;
  /** What it hit, when a crash ended the run. */
  crashReason: string | null;
  isBest: boolean;
  /** This run's row on the board; no such row when it did not make it. */
  id: string;
  scores: ScoreEntry[];
  /** Both boards, and whether this run is on the UFO's. */
  boards: Boards;
  ufo: boolean;
  /** Points it was short of the board. */
  short: number;
  /** What the initials entry starts on. */
  initials: string;
  /** Coins earned in this run, and all the player has. */
  coins: number;
  total: number;
  /** The goals this run met, then those still open. */
  goals: GoalView[];
  /** What to save for next; null once there is nothing left. */
  next: { name: string; price: number } | null;
  /** There is something new the player could buy now. */
  affordable: boolean;
}

/** The goals as a list: a finished one shows what it paid, an open one how far along it is. */
const goalList = (goals: GoalView[]) =>
  `<ul class="goals">${goals
    .map((g) => `<li class="${g.done ? 'done' : ''}"><span class="goal-mark" aria-label="${g.done ? 'Done' : 'Open'}">${g.done ? '✔' : '○'}</span><span class="goal-text">${esc(g.text)}</span><span class="goal-n">${g.done ? `+${g.pays}` : `${num(g.have)}/${num(g.need)}`}</span></li>`)
    .join('')}</ul>`;

/** Fingers still busy flying when the clock runs out must not change the initials. */
const ENTRY_GRACE = 600;

const scoreRow = (e: ScoreEntry | undefined, i: number, current: boolean) =>
  `<tr${current ? ' class="mine" aria-current="true"' : ''}><td class="hs-place">${i + 1}</td><td class="hs-who">${e?.initials ? esc(e.initials) : '---'}</td>
    <td class="hs-score">${e ? e.score.toLocaleString('en-US') : ''}</td><td class="hs-saved">${e?.rescued != null ? `${e.rescued} rescued${e.aircraft ? ` · ${esc(AIRCRAFT_TYPES[e.aircraft].name)}` : ''}` : ''}</td></tr>`;

const scoreTable = (scores: ScoreEntry[], currentId = '') =>
  `<table class="hs-table"><caption class="engraved">Top ${BOARD_SIZE} on this device</caption><tbody>${Array.from({ length: BOARD_SIZE }, (_, i) => scoreRow(scores[i], i, !!currentId && scores[i]?.id === currentId)).join('')}</tbody></table>`;

type ScreenName = 'menu' | 'free' | 'tutorial' | 'pause' | 'results' | 'training' | 'briefing' | 'licence' | 'scores' | 'hangar';

export class Screens {
  private menu: HTMLElement;
  private free: HTMLElement;
  private tutorial: HTMLElement;
  private pause: HTMLElement;
  private results: HTMLElement;
  private training: HTMLElement;
  private briefing: HTMLElement;
  private licence: HTMLElement;
  private scores: HTMLElement;
  private playHangar: PlayHangar;
  private hangar: HTMLElement;
  /** Coins and helicopters, kept up to date by the game. */
  private progress: Progress | null = null;
  /** The run on the results screen, and its initials while they are being entered. */
  private result: RescueResult | null = null;
  /** What the high score screen shows, so its tabs can switch. */
  private shownBoards: { boards: Boards; run: string } | null = null;
  private entry: { letters: InitialsEntry; from: number } | null = null;
  /** Sits above every other screen and is not one of `all`, so changing screens never hides it. */
  private promotion: HTMLElement;
  /** What the licence screen is showing, so its Edit and Cancel keys can redraw it. */
  private licenceOf: { pilot: Pilot; stars: Stars } | null = null;
  private all: HTMLElement[];

  constructor(
    parent: HTMLElement,
    private settings: Settings,
    private handlers: MenuHandlers & { onResume(): void; onRestart(): void; onMenu(): void; onBoard(): void; hangar: HangarHandlers },
  ) {
    this.menu = screen(parent, 'menu');
    this.free = screen(parent, 'free');
    this.tutorial = screen(parent, 'tutorial');
    this.pause = screen(parent, 'pause');
    this.results = screen(parent, 'results');
    this.training = screen(parent, 'training');
    this.briefing = screen(parent, 'briefing');
    this.licence = screen(parent, 'licence');
    this.scores = screen(parent, 'scores');
    this.playHangar = new PlayHangar(parent, handlers.hangar);
    this.hangar = this.playHangar.root;
    this.all = [this.menu, this.free, this.tutorial, this.pause, this.results, this.training, this.briefing, this.licence, this.scores, this.hangar];
    // Typing a name must not reach the game's keys (M mutes, P pauses, Enter confirms).
    this.licence.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName !== 'INPUT') return;
      e.stopPropagation();
      if (e.isComposing) return;
      // Saving moves focus to the Edit key: without this the same keypress would press it and reopen the form.
      if (e.key === 'Enter') {
        e.preventDefault();
        this.saveName();
      }
      if (e.key === 'Escape') this.redrawLicence(false);
    });
    this.licence.addEventListener('keyup', (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') e.stopPropagation();
    });
    // While initials are being entered every key belongs to them, wherever the focus is.
    document.addEventListener('keydown', (e) => {
      if (!this.entry || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || e.key === ' ') return;
      e.stopPropagation();
      e.preventDefault();
      if (performance.now() - this.entry.from < ENTRY_GRACE) return;
      const done = this.entry.letters.key(e.key, e.repeat);
      if (done) this.closeEntry(done === 'save');
      else this.syncEntry();
    });
    this.buildMenu();
    this.buildFreeFlight();
    this.buildTutorial();
    this.pause.innerHTML = `<div class="panel small">${SCREWS}<h2>PAUSED</h2>
      <div class="pause-goals"></div>
      <button class="btn primary" data-a="resume">Resume</button>
      <button class="btn" data-a="restart">Restart flight</button>
      <button class="btn" data-a="mute">Sound: on</button>
      <button class="btn" data-a="menu">Main menu</button></div>`;
    this.promotion = screen(parent, 'promotion');
    for (const el of [...this.all, this.promotion]) this.bindButtons(el);
    this.setHints(settings.hints);
    // Escape or a click elsewhere closes the settings popover.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.popoverOpen()) {
        this.setPopover(false);
        this.menu.querySelector<HTMLElement>('[data-a="settings"]')!.focus();
      }
    });
    document.addEventListener('keydown', (e) => {
      this.playHangar.key(e);
      if (!this.free.classList.contains('visible') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && this.sheetOpen()) this.setSheet(false);
      else if (e.key === 'ArrowLeft' && !this.sheetOpen()) this.stepHeli(-1);
      else if (e.key === 'ArrowRight' && !this.sheetOpen()) this.stepHeli(1);
    });
    document.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (this.popoverOpen() && !t.closest('.settings-pop, [data-a="settings"]')) this.setPopover(false);
    });
  }

  private bindButtons(root: HTMLElement) {
    root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
      const a = el?.dataset.a;
      if (!a || (el as HTMLButtonElement).disabled) return;
      if (a === 'play') this.handlers.onPlay();
      else if (a === 'free') this.show('free');
      else if (a === 'go') this.handlers.onFreeFlight({ ...this.settings });
      else if (a === 'heli') this.stepHeli(el!.dataset.by === '1' ? 1 : -1);
      else if (a === 'sheet') this.setSheet(true);
      else if (a === 'sheet-done') this.setSheet(false);
      else if (a === 'pick') this.pick(el!.dataset.f!, el!.dataset.v!);
      else if (a === 'howto') this.show('tutorial');
      else if (a === 'back') this.show('menu');
      else if (a === 'settings') this.setPopover(!this.popoverOpen());
      else if (a === 'switch') {
        if (el!.dataset.sw === 'sound') this.handlers.onMute();
        else this.handlers.onHints(!this.settings.hints);
      } else if (a === 'resume') this.handlers.onResume();
      else if (a === 'restart') this.handlers.onRestart();
      else if (a === 'menu') this.handlers.onMenu();
      else if (a === 'training') this.handlers.onTraining();
      else if (a === 'mute') this.handlers.onMute();
      else if (a === 'brief') this.handlers.onBriefing(Number(el!.dataset.i));
      else if (a === 'level') this.handlers.onStartLevel(Number(el!.dataset.i));
      else if (a === 'next') this.handlers.onNextLevel();
      else if (a === 'licence') this.handlers.onLicence();
      else if (a === 'lic-edit') this.redrawLicence(true);
      else if (a === 'lic-cancel') this.redrawLicence(false);
      else if (a === 'lic-save') this.saveName();
      else if (a === 'scores') this.handlers.onScores();
      else if (a === 'hangar') this.handlers.onOpenHangar();
      else if (a === 'board') this.handlers.onBoard();
      else if (a === 'tab') {
        const ufo = !!el!.dataset.ufo;
        this.showScores(this.shownBoards!.boards, this.shownBoards!.run, ufo);
        this.scores.querySelector<HTMLElement>('[data-a="tab"][aria-pressed="true"]')!.focus();
      } else if (a === 'results') this.show('results');
      else if (a === 'ini-edit') this.openEntry();
      else if (a === 'ini-save') this.closeEntry(true);
      else if (a === 'ini-step') {
        this.entry?.letters.step(Number(el!.dataset.i), Number(el!.dataset.by));
        this.syncEntry();
      } else if (a === 'promo-ok') this.handlers.onPromotionSeen();
    });
  }

  private buildMenu() {
    this.menu.innerHTML = `<div class="corner-keys">
        <button class="key util" data-a="mute" aria-label="Turn sound off"><span class="lamp"></span>${ICON.sound}</button>
        <button class="key util" data-a="settings" aria-label="Settings" aria-expanded="false" aria-controls="settings-pop"><span class="lamp"></span>${ICON.gear}</button>
      </div>
      <div class="panel settings-pop" id="settings-pop" role="dialog" aria-label="Settings" hidden>${SCREWS}
        <div class="engraved">Settings</div>
        <div class="set-row"><div><div class="set-name">Sound</div><div class="set-desc">Engine, rotor and wind</div></div>${toggle('sound', 'Sound')}</div>
        <div class="set-row"><div><div class="set-name">Coaching hints</div><div class="set-desc">On-screen cues while you fly</div></div>${toggle('hints', 'Coaching hints')}</div>
      </div>
      <div class="panel main-panel">${SCREWS}
        <div class="mm-head"><h1 class="title">Auto<br/>rotation</h1>
        <div class="hazard" aria-hidden="true"></div>
        <p class="tagline">Grab the stick. People need you.</p></div>
        <div class="mm-keys"><button class="key main hero" data-a="play"><span class="lamp"></span><span class="legend">Play</span><span class="desc">Rescue as many people as you can.</span></button>
        <button class="key main" data-a="training"><span class="lamp"></span><span class="legend">Training</span><span class="desc">Learn to fly, step by step.</span></button>
        <button class="key main" data-a="free"><span class="lamp"></span><span class="legend">Free flight</span><span class="desc">Pick a helicopter, fly anywhere.</span></button></div>
        <div class="mm-more"><button class="key licence-strip" data-a="licence"></button>
        <div class="small-keys"><button class="key small hangar-key" data-a="hangar"></button><button class="key small" data-a="scores"><span class="legend">High scores</span></button>
          <button class="key small" data-a="howto"><span class="legend">How to fly</span></button></div>
        <p class="disclaimer">An educational arcade prototype. Not a flight-training device, and not a source of approved emergency procedures.</p></div>
      </div>`;
  }

  private buildFreeFlight() {
    const seg = (f: string, v: string | number, body: string, cls = '') =>
      `<button class="key seg-key ${cls}" data-a="pick" data-f="${f}" data-v="${v}" aria-pressed="false"><span class="lamp"></span>${body}</button>`;
    const field = (id: string, label: string, keys: string, extra = '') =>
      `<div class="field field-${id}"><div class="engraved" id="ff-${id}">${label}</div>
        <div class="field-row"><div class="well seg" role="group" aria-labelledby="ff-${id}">${keys}</div>${extra}</div></div>`;
    const compass = `<svg class="compass" viewBox="0 0 56 56" role="img" aria-label="Wind direction">
        <circle cx="28" cy="28" r="25" class="c-ring"/>
        ${[0, 90, 180, 270].map((a) => `<line x1="28" y1="4" x2="28" y2="9" class="c-tick" transform="rotate(${a} 28 28)"/>`).join('')}
        <text x="28" y="18" class="c-n">N</text>
        <g class="c-arrow"><path d="M28 12 L28 42 M22 36 L28 43 L34 36"/></g>
      </svg>`;
    const arrow = (by: 1 | -1, label: string) => `<button class="key util hg-arrow" data-a="heli" data-by="${by}" aria-label="${label}">${by === 1 ? ICON.next : ICON.back}</button>`;
    this.free.innerHTML = `<div class="hg-room">
        <header class="sub-head hg-head">${backKey()}<h2 class="screen-title">Free flight</h2><span class="hg-count"></span></header>
        <div class="hg-stage">${arrow(-1, 'Previous helicopter')}${arrow(1, 'Next helicopter')}</div>
        <div class="panel hg-bar">${SCREWS}
          <div class="hg-info" aria-live="polite" aria-atomic="true"></div>
          <div class="hg-setup"><div class="ff-summary"></div><button class="key small" data-a="sheet" aria-label="Change flight settings"><span class="legend">Change</span></button></div>
          <button class="key go" data-a="go"><span class="lamp"></span>${ICON.play}<span class="legend">Start flight</span></button>
        </div>
      </div>
      <div class="hg-sheet" hidden><div class="panel ff-panel" role="dialog" aria-modal="true" aria-labelledby="ff-title">${SCREWS}
        <h2 class="screen-title ff-title" id="ff-title">Flight settings</h2>
        ${field('alt', 'Start', seg('alt', 0, '<span class="alt-val">Airport</span><span class="desc">Take off from the runway</span>', 'tall') + ALTITUDES.map((a) => seg('alt', a.ft, `<span class="alt-val">${a.ft}<small> ft</small></span><span class="desc">${esc(a.caption)}</span>`, 'tall')).join(''))}
        <div class="ff-grid">
          ${field('diff', 'Difficulty', Object.entries(DIFFICULTIES).map(([k, l]) => seg('diff', k, `<span class="legend">${l}</span>`)).join(''))}
          ${field('time', 'Time of day', Object.entries(TIMES).map(([k, l]) => seg('time', k, `<span class="legend">${l}</span>`)).join(''))}
          ${field('ias', 'Airspeed', AIRSPEEDS.map((v) => seg('ias', v, `<span class="legend ias-label">${v} kt</span>`)).join(''))}
          ${field('wind', 'Wind', Object.entries(WIND_PRESETS).map(([k, w]) => seg('wind', k, `<span class="legend">${w.label}</span>`)).join(''), compass)}
        </div>
        <footer class="ff-foot"><button class="key go" data-a="sheet-done"><span class="lamp"></span><span class="legend">Done</span></button></footer>
      </div></div>`;
    attachSwipe(this.free.querySelector<HTMLElement>('.hg-stage')!, (by) => this.stepHeli(by), () => this.free.classList.contains('visible') && !this.sheetOpen());
    // A press on the dimmed scene closes the settings.
    this.free.querySelector('.hg-sheet')!.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.setSheet(false);
    });
    this.syncHeli();
    this.syncFreeFlight();
  }

  private stepHeli(by: 1 | -1) {
    this.settings.aircraft = stepAircraft(this.settings.aircraft, by, hangarIds(this.progress?.owned ?? []));
    this.syncHeli();
    this.syncFreeFlight();
    this.handlers.onHangar(this.settings.aircraft);
  }

  /** Name, facts and place in the line of the helicopter on show. */
  private syncHeli() {
    const a = AIRCRAFT_TYPES[this.settings.aircraft], ids = hangarIds(this.progress?.owned ?? []);
    const facts = Object.entries(a.facts).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    this.free.querySelector('.hg-info')!.innerHTML = `<h3 class="hg-name">${esc(a.name)}</h3><p class="hg-blurb">${esc(a.blurb)}</p><dl class="hg-facts">${facts}</dl>`;
    this.free.querySelector('.hg-count')!.textContent = `${ids.indexOf(a.id) + 1} of ${ids.length}`;
  }

  /** The part of the window the helicopter may fill, in pixels. */
  hangarStage(): DOMRect {
    return this.hangar.classList.contains('visible') ? this.playHangar.stage() : this.free.querySelector('.hg-stage')!.getBoundingClientRect();
  }

  private sheetOpen() {
    return !this.free.querySelector<HTMLElement>('.hg-sheet')!.hidden;
  }

  private setSheet(open: boolean) {
    this.free.querySelector<HTMLElement>('.hg-sheet')!.hidden = !open;
    this.free.querySelector<HTMLElement>('.hg-room')!.inert = open;
    this.free.querySelector<HTMLElement>(open ? '.hg-sheet [aria-pressed="true"]' : '[data-a="sheet"]')!.focus();
  }

  private pick(f: string, v: string) {
    const s = this.settings;
    if (f === 'alt') s.altitudeFt = Number(v);
    else if (f === 'ias') s.airspeedKt = Number(v);
    else if (f === 'wind') s.wind = v as Settings['wind'];
    else if (f === 'diff') s.difficulty = v as Difficulty;
    else if (f === 'time') s.time = v as Settings['time'];
    this.syncFreeFlight();
  }

  /** Light the keys that match the current settings, and update the summary and compass. */
  private syncFreeFlight() {
    const s = this.settings;
    const cur: Record<string, string> = { alt: String(s.altitudeFt), ias: String(s.airspeedKt), wind: s.wind, diff: isArcade(s) ? 'easy' : s.difficulty, time: s.time };
    for (const k of this.free.querySelectorAll<HTMLElement>('[data-a="pick"]')) k.setAttribute('aria-pressed', String(cur[k.dataset.f!] === k.dataset.v));
    this.free.querySelector<HTMLButtonElement>('[data-f="diff"][data-v="normal"]')!.disabled = s.aircraft === 'ufo';
    // The airspeed keys keep their place but show the speeds of the chosen helicopter.
    this.free.querySelectorAll<HTMLElement>('.ias-label').forEach((el, i) => (el.textContent = `${startAirspeed({ ...s, airspeedKt: AIRSPEEDS[i] })} kt`));
    // Arcade has no wind and starts in a hover; from the airport every flight starts standing still.
    const hide = (f: string, on: boolean) => (this.free.querySelector<HTMLElement>(`.field-${f}`)!.hidden = on);
    hide('wind', isArcade(s));
    hide('ias', isArcade(s) || fromAirport(s));
    const w = WIND_PRESETS[s.wind];
    const compass = this.free.querySelector<SVGElement>('.compass')!;
    compass.classList.toggle('calm', w.kt === 0);
    compass.setAttribute('aria-label', `Wind ${windText(w)}`);
    // The arrow points the way the wind blows, away from where it comes from.
    compass.querySelector('.c-arrow')!.setAttribute('transform', `rotate(${w.from + 180} 28 28)`);
    this.free.querySelector('.ff-summary')!.textContent = flightSummary(s);
  }

  private buildTutorial() {
    const rows = (list: typeof KEY_BINDINGS) => list.map((k) => `<tr><td class="key-name">${esc(k.keys)}</td><td>${esc(k.action)}</td></tr>`).join('');
    this.tutorial.innerHTML = `<div class="panel wide">${SCREWS}
      <header class="sub-head">${backKey()}<h2 class="screen-title">How to fly</h2></header>
      <h3 class="help-title">Play and Arcade</h3>
      <p class="help-lead">Let go of everything and the helicopter stops and hovers. In <b>Play</b>, hover low inside a ring to pick someone up, fill your seats, and drop them at the helipad for points and more time. It climbs over hills by itself, but <b>trees, buildings and masts are yours to avoid</b>: hitting one at speed ends the run. Until your first rescue the game steers clear of them for you. In the <b>BO 105</b>, your first ten tricks score too: 25 points for a barrel roll, 50 for a loop. The <b>Heavy</b> also has fires to put out: each section gives 10 points and 3 seconds, and the whole fire 100 points more. Hover low over the lake to refill its tank. Points and goals earn coins for new helicopters and paint in the <b>Hangar</b>. In <b>Arcade</b> free flight, flying fast into the ground, the lake, a tree or a building is a crash.</p>
      <div class="cols">
        <table class="keys"><caption>Keyboard</caption>${rows(ARCADE_KEYS)}</table>
        <div class="touch-help"><b>Touch</b><p>Right thumb: stick to fly and turn.<br/>Left thumb: lever to go up or down.<br/>H₂O drops water (heavy helicopter).<br/>⟲ ⟳ barrel roll and LOOP (BO 105).</p></div>
      </div>
      <h3 class="help-title">Realistic and Training</h3>
      <ol class="steps">
        <li><b>Engine fails:</b> lower the collective <em>immediately</em>. Rotor RPM (NR) decays within seconds.</li>
        <li><b>Glide:</b> hold about <b>55–70 kt</b> with the cyclic. Keep NR in the <span class="g">green</span>: collective down raises NR, up lowers it.</li>
        <li><b>Choose a field:</b> press T / TGT to cycle areas. The beacon and the arrow show the way; "IN REACH" tells you whether a glide can make it.</li>
        <li><b>Flare</b> at about <b>50 ft</b>: pull the cyclic back to slow down and stop the sink. NR rises.</li>
        <li><b>Level and cushion:</b> level the skids just above the ground, then raise the collective to cushion the touchdown. Land into the wind.</li>
      </ol>
      <p class="help-lead">The <b>BO 105</b> has no limit on how far it leans. For a <b>barrel roll</b>, raise the nose a little, then hold the stick to one side. For a <b>loop</b>, start fast and at least 500 ft up, then hold the stick back until you are level again.</p>
      <div class="cols">
        <table class="keys"><caption>Keyboard</caption>${rows(KEY_BINDINGS)}</table>
        <div class="touch-help"><b>Touch</b><p>Left thumb: COLL lever (slide up/down).<br/>Right thumb: CYCLIC stick.<br/>◀ ▶ pedals, TGT target, CAM camera, II pause.<br/>Drag the view to look around.</p></div>
      </div>
    </div>`;
  }

  private popoverOpen() {
    return !this.menu.querySelector<HTMLElement>('.settings-pop')!.hidden;
  }

  private setPopover(open: boolean) {
    this.menu.querySelector<HTMLElement>('.settings-pop')!.hidden = !open;
    const k = this.menu.querySelector<HTMLElement>('[data-a="settings"]')!;
    k.setAttribute('aria-expanded', String(open));
    k.classList.toggle('lit-cyan', open);
  }

  /** The Sound key, the Sound switch and the pause menu all show the same value. */
  setMuted(m: boolean) {
    const key = this.menu.querySelector<HTMLElement>('.corner-keys [data-a="mute"]')!;
    key.classList.toggle('lit-green', !m);
    key.classList.toggle('muted', m);
    key.setAttribute('aria-label', m ? 'Turn sound on' : 'Turn sound off');
    this.setSwitch('sound', !m);
    for (const b of this.pause.querySelectorAll<HTMLElement>('[data-a="mute"]')) b.textContent = m ? 'Sound: off' : 'Sound: on';
  }

  setHints(on: boolean) {
    this.settings.hints = on;
    this.setSwitch('hints', on);
  }

  private setSwitch(name: string, on: boolean) {
    const sw = this.menu.querySelector<HTMLElement>(`[data-sw="${name}"]`)!;
    sw.setAttribute('aria-checked', String(on));
    sw.querySelector('.sw-legend')!.textContent = on ? 'ON' : 'OFF';
  }

  /** The licence card on the main menu: who you are, your rank, and how far the next one is. */
  setPilot(pilot: Pilot, stars: Stars) {
    const name = pilot.name || DEFAULT_NAME;
    const next = nextRank(pilot.rank);
    const reqs = next ? requirementsFor(next, stars, pilot.logbook) : [];
    const met = reqs.filter((r) => r.met).length;
    const note = next ? `${met} of ${reqs.length} for ${RANK_TITLES[next]}` : 'Top rank held';
    const frac = next ? met / reqs.length : 1;
    const strip = this.menu.querySelector<HTMLElement>('.licence-strip')!;
    strip.setAttribute('aria-label', `Pilot licence: ${name}${pilot.callsign ? `, callsign ${pilot.callsign}` : ''}, ${RANK_TITLES[pilot.rank]}. ${next ? `${met} of ${reqs.length} requirements met for ${RANK_TITLES[next]}` : note}.`);
    strip.innerHTML = `<span class="lic-row"><span class="lic-name">${esc(name)}${pilot.callsign ? ` · “${esc(pilot.callsign)}”` : ''}</span><span class="lic-rank">${RANK_TITLES[pilot.rank]}</span></span>
      <span class="lic-row"><span class="meter" aria-hidden="true"><span style="width:${Math.round(frac * 100)}%"></span></span><span class="lic-note">${note}</span></span>`;
  }

  /** The full licence: rank, ratings, the checklist for the next rank, and the logbook. */
  showLicence(pilot: Pilot, stars: Stars) {
    this.licenceOf = { pilot, stars };
    this.redrawLicence(false);
    this.show('licence');
  }

  private redrawLicence(editing: boolean) {
    if (!this.licenceOf) return;
    const { pilot, stars } = this.licenceOf;
    const held = ratingsHeld(stars);
    const next = nextRank(pilot.rank);
    const b = pilot.logbook;
    const who = editing
      ? `<div class="lic-edit">
          <label>Name<input id="lic-name" type="text" maxlength="${NAME_MAX}" value="${esc(pilot.name)}" autocomplete="off" autocapitalize="words" spellcheck="false"/></label>
          <label>Callsign<input id="lic-call" type="text" maxlength="${CALLSIGN_MAX}" value="${esc(pilot.callsign)}" autocomplete="off" spellcheck="false"/></label>
          <div class="buttons"><button class="btn primary" data-a="lic-save">Save</button><button class="btn" data-a="lic-cancel">Cancel</button></div>
        </div>`
      : `<div class="lic-who"><div><div class="lic-bigname">${esc(pilot.name || DEFAULT_NAME)}</div>
          <div class="lic-call">${pilot.callsign ? `Callsign “${esc(pilot.callsign)}”` : 'No callsign yet'}</div></div>
          <button class="key small" data-a="lic-edit">Edit</button></div>`;
    const stamp = (r: (typeof RATINGS)[number]) => {
      const has = held.includes(r.id);
      return `<li class="stamp${has ? ' held' : ''}"><span class="stamp-name">${has ? '✓ ' : ''}${esc(r.title)}</span><span class="stamp-how">${has ? 'Rating held' : esc(r.earnedBy)}</span></li>`;
    };
    const req = (r: Requirement) => {
      const have = r.kind === 'time' ? formatFlightTime(r.have) : String(r.have);
      const mark = r.kind === 'flag' || r.met
        ? `<span class="req-box" aria-hidden="true">${r.met ? '✓' : ''}</span>`
        : `<span class="meter" aria-hidden="true"><span style="width:${Math.round(Math.min(1, r.have / r.need) * 100)}%"></span></span>`;
      return `<li class="req${r.met ? ' met' : ''}">${mark}<span class="req-label">${esc(r.label)}</span>
        <span class="req-have">${r.kind === 'flag' ? (r.met ? 'Done' : 'Not yet') : `${have} so far`}</span></li>`;
    };
    const nextBlock = next
      ? `<h3>Next rank: ${RANK_TITLES[next]}</h3><ul class="reqs">${requirementsFor(next, stars, b).map(req).join('')}</ul>`
      : `<p class="lic-top">You hold the top rank. The logbook keeps counting.</p>`;
    this.licence.innerHTML = `<div class="panel wide lic-panel">${SCREWS}
      <header class="sub-head">${backKey()}<div><h2 class="screen-title">Pilot licence</h2>
        <p class="subtitle" aria-label="${totalStars(stars)} of ${MAX_STARS} stars">★ ${totalStars(stars)} / ${MAX_STARS}</p></div></header>
      ${who}
      <div class="lic-rankline"><span class="engraved">Rank</span><span class="lic-rank big">${RANK_TITLES[pilot.rank]}</span></div>
      <h3>Ratings</h3><ul class="stamps">${RATINGS.map(stamp).join('')}</ul>
      ${nextBlock}
      <h3>Logbook</h3>
      <dl class="logbook">
        <div><dt>Flight time</dt><dd>${formatFlightTime(totalSeconds(b))}<small> ${hangarIds(b.airSeconds.ufo > 0 ? ['ufo'] : []).map((id) => `${AIRCRAFT_TYPES[id].name} ${formatFlightTime(b.airSeconds[id])}`).join(' · ')}</small></dd></div>
        <div><dt>Night</dt><dd>${formatFlightTime(b.nightSeconds)}</dd></div>
        <div><dt>Flights</dt><dd>${b.flights}</dd></div>
        <div><dt>Landings</dt><dd>${b.landings}</dd></div>
        <div><dt>Crashes</dt><dd>${b.crashes}</dd></div>
        <div><dt>Fires put out</dt><dd>${b.firesOut}</dd></div>
      </dl>
    </div>`;
    this.licence.querySelector<HTMLElement>(editing ? '#lic-name' : '[data-a="lic-edit"]')?.focus();
  }

  /** A new rating or rank, announced once, over whatever screen is showing. */
  showPromotion(p: Promotion) {
    const lines = [
      ...p.ratings.map((id) => `<p class="promo-line"><span class="engraved">Rating earned</span>${esc(RATINGS.find((r) => r.id === id)!.title)}</p>`),
      ...(p.rank ? [`<p class="promo-line"><span class="engraved">Promoted to</span>${RANK_TITLES[p.rank]}</p>`] : []),
    ];
    this.promotion.innerHTML = `<div class="panel small promo-panel" role="alertdialog" aria-label="Licence updated">${SCREWS}
      <h2>Licence updated</h2>${lines.join('')}
      <div class="buttons"><button class="btn primary" data-a="promo-ok">Continue <small>(Enter)</small></button></div></div>`;
    this.promotion.classList.add('visible');
    this.promotion.querySelector<HTMLElement>('[data-a="promo-ok"]')!.focus();
  }

  hidePromotion() {
    this.promotion.classList.remove('visible');
    this.promotion.innerHTML = '';
  }

  private saveName() {
    const v = (id: string) => this.licence.querySelector<HTMLInputElement>(id)?.value ?? '';
    this.handlers.onPilotName(cleanName(v('#lic-name'), NAME_MAX), cleanName(v('#lic-call'), CALLSIGN_MAX));
  }

  /** The training path as four tier columns; see `lessonStates` for passed / next / locked. */
  showTraining(progress: Record<string, number>, granted: readonly string[] = []) {
    const states = lessonStates(progress, granted);
    const heavy = heavyStates(progress);
    const stateOf = (l: LevelDef) => (l.tier === 'heavy' ? heavy[HEAVY_LEVELS.indexOf(l)] : states[LEVELS.indexOf(l)]);
    const lesson = (l: LevelDef) => {
      const i = ALL_LEVELS.indexOf(l);
      const st = stateOf(l);
      const extra: Record<LessonState, string> = {
        passed: stars(progress[l.id] ?? 0),
        next: '<span class="tag">Next up</span>',
        open: '',
        locked: `<span class="ls-lock">Pass ${esc(ALL_LEVELS[i - 1]?.title ?? '')} to unlock</span>`,
      };
      return `<button class="key lesson-key ${st}" data-a="brief" data-i="${i}"${st === 'locked' ? ' disabled' : ''}>
        <span class="led" aria-hidden="true"></span>
        <span class="ls-body"><span class="ls-title">${esc(l.title)}</span>${extra[st]}</span>
        ${st === 'locked' ? `<span class="ls-icon">${ICON.lock}</span>` : ''}</button>`;
    };
    const col = (t: TierDef) => {
      const levels = ALL_LEVELS.filter((l) => l.tier === t.id);
      const passed = levels.filter((l) => stateOf(l) === 'passed').length;
      const segs = levels.map((l) => `<span class="seg-led ${stateOf(l)}"></span>`).join('');
      return `<section class="tier-col tier-${t.id}" aria-labelledby="tier-${t.id}">
        <div class="tier-top"><h3 class="tier-name${t.id === 'emergency' ? ' emergency' : ''}" id="tier-${t.id}">${esc(t.title)}</h3>
          <span class="tier-count" aria-label="${passed} of ${levels.length} passed">${passed} / ${levels.length}</span></div>
        <p class="tier-desc">${esc(t.blurb)}</p>
        <div class="tier-segs" aria-hidden="true">${segs}</div>
        <div class="lessons">${levels.map(lesson).join('')}</div>
      </section>`;
    };
    const cols = TIERS.map(col).join('');
    this.training.innerHTML = `<div class="panel tr-panel">${SCREWS}
      <header class="sub-head">${backKey()}<div><h2 class="screen-title">Training</h2>
        <p class="subtitle">Four tiers, from first hover to checkride. Earn up to three stars per lesson.</p></div></header>
      <div class="tiers">${cols}</div>
      <div class="heavy-row">${col(HEAVY_TIER)}</div>
    </div>`;
    this.show('training');
  }

  /** What the lesson is about, before it starts. */
  showBriefing(index: number, mode: Mode) {
    const def = ALL_LEVELS[index];
    const b = BRIEFINGS[def.id];
    const steps = b.steps(KEY_WORDS[mode]).map((t) => `<li>${t}</li>`).join('');
    this.briefing.innerHTML = `<div class="panel wide brief-panel">${SCREWS}
      <div class="lvl-num">${esc(tierOf(def).title)} · ${def.tier === 'heavy' ? 'Mission' : 'Lesson'} ${def.num} of ${ALL_LEVELS.filter((l) => l.tier === def.tier).length}</div>
      <h2>${esc(def.title)}</h2>
      <p class="brief-goal">${esc(b.goal)}</p>
      <div class="brief-body">
        <div class="brief-diagram">${b.diagram}</div>
        <div><h3>What to do</h3><ol class="steps">${steps}</ol></div>
      </div>
      <p class="brief-pass"><b>To pass:</b> ${esc(b.pass)}</p>
      <div class="buttons"><button class="btn primary" data-a="level" data-i="${index}">Start <small>(Enter)</small></button><button class="btn" data-a="training">Back</button></div>
    </div>`;
    this.show('briefing');
  }

  showLevelResult(def: LevelDef, status: ObjectiveStatus, hasNext: boolean) {
    const passed = status.state === 'passed';
    const heavy = def.tier === 'heavy';
    const title = !passed ? 'TRY AGAIN' : heavy ? 'MISSION PASSED' : hasNext ? 'LEVEL PASSED' : 'TRAINING COMPLETE';
    const first = passed && hasNext
      ? '<button class="btn primary" data-a="next">Next level <small>(Enter)</small></button><button class="btn" data-a="restart">Retry</button>'
      : `<button class="btn primary" data-a="restart">Retry <small>(Enter)</small></button>`;
    this.results.innerHTML = `<div class="panel results-panel">${SCREWS}
      <div class="lvl-num">${esc(def.label)} · ${esc(def.title)}</div>
      <div class="outcome ${passed ? 'excellent' : 'crash'}">${title}</div>
      ${passed ? stars(status.stars) : ''}
      <div class="reason">${esc(passed ? status.text : (status.reason ?? status.text))}</div>
      <p class="lesson-recap">${passed && !hasNext && !heavy ? 'You have flown every lesson. Try a free flight from the menu next.' : `Lesson: ${esc(def.teaches)}`}</p>
      <div class="buttons">${first}<button class="btn" data-a="training">Training</button></div>
    </div>`;
    this.show('results');
  }

  show(which: ScreenName | null) {
    if (which !== 'results') this.entry = null;
    this.setPopover(false);
    for (const el of this.all) el.classList.remove('visible');
    if (which) this[which].classList.add('visible');
    if (this.sheetOpen()) this.setSheet(false);
    if (which === 'menu' && this.progress) {
      const key = this.menu.querySelector<HTMLElement>('.hangar-key')!;
      key.innerHTML = `<span class="legend">Hangar</span>${coin(this.progress.coins)}`;
      key.classList.toggle('lit', canAffordNew(this.progress));
    }
    this.handlers.onHangar(which === 'free' ? this.settings.aircraft : which === 'hangar' ? this.playHangar.aircraft : null);
  }

  /** The top 10 is on screen, perhaps on top of a run's results. */
  get scoresOpen() {
    return this.scores.classList.contains('visible');
  }

  setProgress(p: Progress) {
    this.progress = p;
    this.syncHeli();
  }

  /** Opens on the helicopter chosen for Play, or on another place. */
  showHangar(at?: AircraftId) {
    this.playHangar.show(this.progress!, at);
    this.show('hangar');
  }

  /** The end of a Rescue run: one press away from the next, unless the board needs initials first. */
  showRescueResult(r: RescueResult, askInitials: boolean) {
    this.result = r;
    if (askInitials) return this.openEntry();
    const place = r.scores.findIndex((e) => e.id === r.id) + 1;
    const note = place
      ? `${r.isBest ? 'New best · ' : ''}#${place} on this device`
      : r.score > 0
        ? `${r.short.toLocaleString('en-US')} ${r.short === 1 ? 'point' : 'points'} short of the top ${BOARD_SIZE}`
        : 'Bring someone to the helipad to score';
    this.results.innerHTML = `<div class="panel results-panel rescue-result">${SCREWS}
      ${this.resultHead(`<div class="rr-best${place ? ' new' : ''}">${note}</div>`)}
      <div class="rr-board rr-earned">
        <div class="rr-coins"><span class="coin" aria-hidden="true"></span><b>+${num(r.coins)}</b> coins<span class="rr-total">${num(r.total)} in all</span></div>
        ${goalList(r.goals)}
        ${r.next ? `<div class="rr-next"><span>Next: ${esc(r.next.name)}</span><span>${r.total >= r.next.price ? 'Ready to buy' : `${num(r.next.price - r.total)} to go`}</span><div class="lesson-bar"><div style="width:${Math.min(100, (100 * r.total) / r.next.price)}%"></div></div></div>` : ''}
      </div>
      <div class="rr-keys"><button class="key main hero" data-a="restart"><span class="lamp"></span><span class="legend">Play again</span><span class="desc">Enter</span></button>
        <div class="buttons"><button class="btn${r.affordable ? ' lit' : ''}" data-a="hangar">Hangar</button><button class="btn" data-a="board">High scores</button><button class="btn" data-a="menu">Menu</button></div></div>
    </div>`;
    this.show('results');
  }

  private resultHead(extra: string) {
    const r = this.result!;
    return `<div class="rr-head"><div class="lvl-num${r.crashReason ? ' crashed' : ''}">${r.crashReason ? 'Crashed' : "Time's up"}</div>${r.crashReason ? `<div class="rr-reason">${esc(r.crashReason)}</div>` : ''}<div class="rr-score">${r.score.toLocaleString('en-US')}</div>${extra}
      <div class="rr-facts">Rescued ${r.rescued} · Best load ${r.bestLoad}${r.firesOut === null ? '' : ` · Fires out ${r.firesOut}`}</div></div>`;
  }

  private openEntry() {
    if (!this.result) return;
    const arrow = (i: number, by: number) =>
      `<button class="key ini-step" data-a="ini-step" data-i="${i}" data-by="${by}" aria-label="Letter ${i + 1}, ${by > 0 ? 'next' : 'previous'}">${by > 0 ? '▲' : '▼'}</button>`;
    this.results.innerHTML = `<div class="panel results-panel rescue-result">${SCREWS}
      ${this.resultHead('<div class="rr-best new">You made the top ' + BOARD_SIZE + '</div>')}
      <div class="rr-board ini" role="group" aria-label="Your initials">${[0, 1, 2].map((i) => `<div class="ini-col">${arrow(i, 1)}<div class="ini-letter"></div>${arrow(i, -1)}</div>`).join('')}</div>
      <div class="rr-keys"><button class="key main hero" data-a="ini-save"><span class="lamp"></span><span class="legend">Save initials</span><span class="desc">Type three letters, then Enter</span></button></div>
      <div class="ini-live" role="status"></div>
    </div>`;
    const own = this.result.scores.find((e) => e.id === this.result!.id)?.initials;
    this.entry = { letters: new InitialsEntry(own || this.result.initials), from: performance.now() };
    this.syncEntry();
    this.show('results');
  }

  private syncEntry() {
    if (!this.entry) return;
    const { value, slot } = this.entry.letters;
    this.results.querySelectorAll<HTMLElement>('.ini-letter').forEach((el, i) => {
      el.textContent = value[i];
      el.classList.toggle('on', i === slot);
    });
    this.results.querySelector('.ini-live')!.textContent = `Initials ${[...value].join(' ')}`;
  }

  private closeEntry(keep: boolean) {
    if (!this.entry || !this.result) return;
    const { value } = this.entry.letters;
    this.entry = null;
    if (keep) this.handlers.onInitials(value);
    else this.showRescueResult(this.result, false);
  }

  /** The goals of the run that is paused; null when it is not a Rescue run. */
  setPauseGoals(goals: GoalView[] | null) {
    this.pause.querySelector('.pause-goals')!.innerHTML = goals ? goalList(goals) : '';
  }

  /** The top 10 of the run whose results are up. */
  showBoard() {
    this.showScores(this.result!.boards, this.result!.id, this.result!.ufo);
  }

  /** From the results of a run (`run` is its row) the back key returns there, and its initials can be changed. */
  showScores(boards: Boards, run = '', ufo = false) {
    const scores = (ufo && boards.ufo) || boards.scores;
    this.shownBoards = { boards, run };
    const tab = (on: boolean, label: string) => `<button class="key small" data-a="tab" data-ufo="${on ? 1 : ''}" aria-pressed="${on === ufo}"><span class="legend">${label}</span></button>`;
    this.scores.innerHTML = `<div class="panel small scores-panel">${SCREWS}
      <header class="sub-head">${run ? backKey('results', 'Back to the results') : backKey()}<h2 class="screen-title">High scores</h2></header>
      ${boards.ufo ? `<div class="hs-tabs" role="group" aria-label="Board">${tab(false, 'Helicopters')}${tab(true, 'UFO')}</div>` : ''}
      ${scores.length ? '' : '<p class="hs-empty">No scores yet. Press Play and be the first.</p>'}
      ${scoreTable(scores, run)}
      ${run && scores.some((e) => e.id === run) ? '<div class="buttons"><button class="btn" data-a="ini-edit">Change initials</button></div>' : ''}
    </div>`;
    this.show('scores');
  }

  /** A try at the final mission was lost: `reason` is the crash, or null when time ran out. Trying again is free. */
  showVisitorResult(reason: string | null) {
    this.results.innerHTML = `<div class="panel small results-panel">${SCREWS}
      <div class="outcome crash">${reason ? 'CRASH' : 'SIGNAL LOST'}</div>
      <div class="reason">${esc(reason ?? 'The signal is fading. The visitor is still out there.')}</div>
      <div class="buttons"><button class="btn primary" data-a="restart">Try again <small>(Enter)</small></button><button class="btn" data-a="hangar">Hangar</button></div>
    </div>`;
    this.show('results');
  }

  /** The end of the game: the final mission is won, and the UFO with it. */
  showFinal(rescued: number, best: number) {
    this.results.innerHTML = `<div class="panel results-panel rescue-result final">${SCREWS}
      <div><div class="lvl-num">Mission complete</div>
      <p class="reason">The visitor left you a present.</p>
      <div class="outcome excellent">THE UFO</div>
      <p class="reason">${num(rescued)} ${rescued === 1 ? 'person' : 'people'} rescued · best run ${num(best)}</p>
      <p class="final-thanks">Thank you for playing</p></div>
      <div class="rr-keys"><button class="key main hero" data-a="restart"><span class="lamp"></span><span class="legend">Fly the UFO</span><span class="desc">Enter</span></button>
        <div class="buttons"><button class="btn" data-a="hangar">Hangar</button><button class="btn" data-a="menu">Menu</button></div></div>
    </div>`;
    this.show('results');
  }

  /** Fly around ended in a crash: no score, just try again or leave. */
  showFreeFlightCrash(reason: string | null) {
    this.results.innerHTML = `<div class="panel small results-panel">${SCREWS}
      <div class="outcome crash">CRASH</div>
      ${reason ? `<div class="reason">${esc(reason)}</div>` : ''}
      <div class="buttons"><button class="btn primary" data-a="restart">Restart <small>(Enter)</small></button><button class="btn" data-a="menu">Exit to menu</button></div>
    </div>`;
    this.show('results');
  }
}
