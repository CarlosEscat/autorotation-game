import { AudioEngine } from '../audio/audio';
import { Hud } from '../hud/hud';
import { RescueHud } from '../hud/rescueHud';
import { InputManager } from '../input/input';
import { attachKeyboard } from '../input/keyboard';
import { TouchControls, attachLook } from '../input/touch';
import { CameraMode, GameRenderer } from '../render/renderer';
import { parkedPose, showroomSpot } from '../render/showroom';
import { AIRCRAFT_IDS, AIRCRAFT_TYPES, AircraftId, RPM, UFO, hangarIds } from '../sim/aircraft';
import { ARCADE_TUNING } from '../sim/arcadeModel';
import { TrickKind } from '../sim/tricks';
import { Boards, DEFAULT_SETTINGS, Screens, Settings, configFromSettings, fromAirport, normalizeSettings } from '../ui/screens';
import { World, createWorld } from '../world/world';
import { FixedStepper } from './fixedStep';
import { computeGuidance, nextTargetAhead } from './guidance';
import { ALL_LEVELS, LevelDef, Objective, ObjectiveStatus, TRAINING_LAYOUT, nextLevelIndex, unlocksFromOldLayouts } from './levels';
import { LogRecorder, sampleOf } from './logbook';
import { Pilot, acknowledge, newPilot, normalizePilot, pendingPromotion, updateRank } from './pilot';
import { Mode } from './hints';
import { ScoreEntry, newScoreId, normalizeScores, pointsShort, recordScore, renameScore, suggestInitials } from './highScores';
import { GoalView, Ledger, Progress, buyAircraft, buyBeacon, buyColour, canAffordNew, goalViews, newLedger, newProgress, nextToBuy, normalizeProgress, payRun, selectAircraft, setPaint, settleGoals, visitorState, winUfo } from './progress';
import { RESCUE, RescueRun, bankRescue, normalizeRescue, rescueConfig } from './rescue';
import { neutralControls } from '../sim/state';
import { FAREWELL } from './farewell';
import { VISITOR, VisitorMission, signal, visitorConfig } from './visitor';
import { VisitorHud } from '../hud/visitorHud';
import { DangerWarning, FIRE_HINT, RescuePrompts } from './rescuePrompts';
import { FlightConfig, FlightSession } from './session';

/** Behind the menus and while paused the scene barely moves: draw it at 20 fps to spare the battery. */
const IDLE_FRAME = 1 / 20;
/** How long a crash is watched before the result of a level covers it, s. */
const CRASH_WATCH = 3.4;
/**
 * Flying below about 28 fps for this long drops one step of graphics quality. The line sits under
 * 30 fps on purpose: phones in a power-saving mode cap the frame rate there without struggling.
 */
const SLOW_FRAME = 1 / 28;
const SLOW_SECONDS = 3;
/** Presses this soon after a run's results appear were meant for the flight, ms. */
const RESULTS_GRACE = 600;
/** The hangar menu: how the helicopter is parked, where the camera starts (both rad), and how fast it goes round, rad/s. */
const PARKED_YAW = -2.5, HANGAR_ANGLE = 1.2, HANGAR_TURN = 0.12;

type GameState = 'menu' | 'flying' | 'paused' | 'results';

const STORAGE_KEY = 'autorotation.v1';
interface Saved {
  /** Last Free flight choices, plus the coaching-hints switch. */
  settings: Settings;
  /** Best stars per training level id. */
  training: Record<string, number>;
  /** Training levels kept open from an earlier layout of the training menu. */
  unlocked: string[];
  /** Layout of the training menu this save was last migrated to. */
  trainingLayout?: number;
  muted: boolean;
  /** The player's licence: name, callsign, logbook and rank. */
  pilot: Pilot;
  /** Best Rescue run score, and whether the first-run prompts have done their job. */
  rescueBest: number;
  rescuePromptsSeen: boolean;
  /** The player has been told that crashes count now. */
  rescueDangerSeen: boolean;
  /** The player has put out fire in Play, so needs no hint about it. */
  fireHintSeen: boolean;
  /** The high score board of this device, best first, and the initials last used on it. */
  scores: ScoreEntry[];
  /** Runs flown in the UFO, which would crowd everyone else off the board. */
  ufoScores: ScoreEntry[];
  initials: string;
  /** Coins, goals, helicopters and paint for Play. */
  play: Progress;
}

interface ActiveRescue {
  run: RescueRun;
  prompts: RescuePrompts | null;
  /** The best score when the run began: what it has to beat, even if a pause already saved a better one. */
  bestBefore: number;
  /** Names this run on the high score board, and when it began. */
  id: string;
  at: number;
  /** Seconds the crash that ended it is still watched; null otherwise. */
  crashWait: number | null;
  /** Due once, when crashes begin to count. */
  danger: DangerWarning | null;
  /** What the run has been paid so far. */
  ledger: Ledger;
}

/** A try at the final mission. It pays nothing and is not logged. */
interface ActiveVisitor {
  mission: VisitorMission;
  /** Seconds to the next beep of the signal. */
  beepIn: number;
  /** Seconds its end is still watched; null while it is under way. */
  endIn: number | null;
}

interface ActiveLevel {
  index: number;
  def: LevelDef;
  objective: Objective;
  status: ObjectiveStatus;
  /** Seconds of flying left before the result screen, once the level is decided. */
  endIn: number | null;
}

/** " · ⏱ 1:05" for a timed level, otherwise nothing. */
function countdown(timeLeft: number | undefined): string {
  if (timeLeft === undefined) return '';
  const t = Math.ceil(timeLeft);
  return ` · ⏱ ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

function load(): Saved {
  const fallback: Saved = {
    settings: { ...DEFAULT_SETTINGS },
    training: {},
    unlocked: [],
    trainingLayout: TRAINING_LAYOUT,
    muted: false,
    pilot: newPilot(),
    ...normalizeRescue({}),
    scores: [],
    ufoScores: [],
    initials: '',
    play: newProgress(),
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Saved>;
    // Older saves predate newer settings or offered other choices (70 kt, 8 kt wind): snap them onto today's.
    // The layout comes from the save alone: one without it predates the migration.
    const saved = { ...fallback, ...parsed, settings: normalizeSettings(parsed.settings), trainingLayout: parsed.trainingLayout, pilot: normalizePilot(parsed.pilot), ...normalizeRescue(parsed), ...normalizeScores(parsed, normalizeRescue(parsed).rescueBest), play: normalizeProgress(parsed.play) };
    if (!hangarIds(saved.play.owned).includes(saved.settings.aircraft)) saved.settings.aircraft = 'light';
    settleGoals(saved.play);
    updateRank(saved.pilot, saved.training);
    return migrateTraining(saved);
  } catch {
    return fallback;
  }
}

/** Stars are kept by level id, so they survive any move; levels that were open stay open. */
function migrateTraining(s: Saved): Saved {
  if (s.trainingLayout === TRAINING_LAYOUT) return s;
  const unlocked = [...new Set([...(s.unlocked ?? []), ...unlocksFromOldLayouts(s.training ?? {})])];
  const out = { ...s, unlocked, trainingLayout: TRAINING_LAYOUT };
  save(out);
  return out;
}

function save(s: Saved) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: progress just isn't remembered */
  }
}

/** Top-level glue: state machine, main loop, and wiring between modules. */
/** What a Free flight opens with: how to fly, and what the helicopter can do. */
function flyAroundCue(arcade: boolean, water: boolean, tricks: boolean, parked: boolean, mode: Mode): string {
  const touch = mode === 'touch';
  if (parked) return `${touch ? 'Slide the left lever up' : 'Hold W'} to take off.${arcade ? ` ${touch ? 'The right stick flies' : 'Fly with ↑ ↓ ← →'}; let go to hover.` : ' The engine will not fail.'}`;
  const drop = `Hold ${touch ? 'H₂O' : 'Space'} to drop water; hover low over the lake to refill the tank.`;
  if (tricks && !arcade) return `This one can go upside down. Hold ${touch ? 'the stick' : '← or →'}${touch ? ' to a side' : ''} to roll. To loop, get fast and high, then hold ${touch ? 'the stick back' : '↓'}.`;
  if (!arcade) return water ? `The engines will not fail. ${drop}` : 'The engine will not fail. Explore, land anywhere and take off again.';
  const fly = touch ? 'Right stick flies, left lever goes up and down.' : 'Fly with ↑ ↓ ← →, go up and down with W and S.';
  return `${fly} Let go to hover. ${tricks ? (touch ? 'The LOOP, ⟲ and ⟳ buttons do tricks: loop with room below you.' : 'Q and E barrel roll, F loops: loop with room below you.') : water ? drop : 'Land anywhere, but hit nothing at speed.'}`;
}

export class Game {
  private world: World = createWorld();
  private input = new InputManager();
  private renderer: GameRenderer;
  private hud: Hud;
  private rescueHud: RescueHud;
  private visitorHud: VisitorHud;
  private touch: TouchControls;
  private screens: Screens;
  private audio = new AudioEngine();
  private stepper = new FixedStepper();
  private saved = load();
  private session: FlightSession | null = null;
  private state: GameState = 'menu';
  private targetIndex: number | null = 0;
  private level: ActiveLevel | null = null;
  private rescue: ActiveRescue | null = null;
  private visitor: ActiveVisitor | null = null;
  /** Flying around: no engine failure, no score. */
  private free = false;
  /** Level whose briefing is on screen, so Enter can start it. */
  private briefing: number | null = null;
  /** What the hangar menu replaced, to put back when it closes; null while it is shut. */
  private beforeHangar: { session: FlightSession; mode: CameraMode } | null = null;
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  private lastFrame = 0;
  private lowGTimer = 0;
  /** Seconds since the scene was last drawn; behind a menu it is only redrawn every IDLE_FRAME. */
  private undrawn = 0;
  /** Smoothed frame time while flying, and how long it has been too slow. */
  private frameAvg = 1 / 60;
  private slowFor = 0;
  /** Adds the flight in progress to the logbook; the scene behind the menu has none. */
  private recorder: LogRecorder | null = null;
  /** The promotion panel is up: Enter and R close it instead of acting on the screen beneath. */
  private promotionOpen = false;
  /** Rescue run: the trick under way at the last step. */
  private lastTrick: TrickKind | null = null;
  /** When a run's results appeared, by `performance.now()`. */
  private resultsAt = -Infinity;

  constructor(root: HTMLElement) {
    this.renderer = new GameRenderer(root, this.world);
    attachLook(this.renderer.renderer.domElement, this.input);
    this.renderer.onBlast = (size, water) => this.audio.explosion(size, water);
    this.hud = new Hud(root);
    this.rescueHud = new RescueHud(root);
    this.visitorHud = new VisitorHud(root);
    this.touch = new TouchControls(root, this.input);
    this.screens = new Screens(root, this.saved.settings, {
      onPlay: () => this.startRescue(),
      onFreeFlight: (s) => this.startFreeFlight(s),
      onHangar: (id) => (id ? this.enterHangar(id) : this.leaveHangar()),
      onHints: (on) => {
        this.saved.settings.hints = on;
        save(this.saved);
        this.screens.setHints(on);
      },
      onResume: () => this.resume(),
      onRestart: () => this.tooSoon() || this.restart(),
      onMenu: () => this.tooSoon() || this.toMenu(),
      onBoard: () => this.tooSoon() || this.screens.showBoard(),
      onTraining: () => this.toTraining(),
      onMute: () => this.toggleMute(),
      onBriefing: (i) => this.toBriefing(i),
      onStartLevel: (i) => this.startLevel(i),
      onLicence: () => this.screens.showLicence(this.saved.pilot, this.saved.training),
      onPilotName: (name, callsign) => {
        Object.assign(this.saved.pilot, { name, callsign });
        save(this.saved);
        this.screens.setPilot(this.saved.pilot, this.saved.training);
        this.screens.showLicence(this.saved.pilot, this.saved.training);
      },
      onScores: () => this.screens.showScores(this.boards()),
      onOpenHangar: () => {
        if (this.tooSoon()) return;
        // From the results, the run is closed first.
        const from = this.visitor ? 'ufo' : undefined; // back to the place the mission starts from
        if (this.state !== 'menu') this.toMenu();
        this.screens.showHangar(from);
      },
      hangar: {
        onLook: (id) => {
          this.enterHangar(id);
          if (id !== 'ufo' && !this.saved.play.owned.includes(id)) this.renderer.greyOut(id);
        },
        onBuy: (id) => {
          if (!buyAircraft(this.saved.play, id)) return false;
          save(this.saved);
          this.paintAll(); // no longer grey
          this.undrawn = IDLE_FRAME;
          this.audio.start();
          this.audio.fanfare();
          return true;
        },
        onBuyBeacon: () => {
          if (!buyBeacon(this.saved.play)) return false;
          save(this.saved);
          this.enterHangar('ufo'); // its lamps come on
          this.audio.start();
          this.audio.fanfare();
          return true;
        },
        onMission: () => this.startVisitor(),
        onTryPaint: (id, c) => {
          this.renderer.setPaint(id, c);
          this.undrawn = IDLE_FRAME;
        },
        onBuyPaint: (c) => {
          if (!buyColour(this.saved.play, c)) return false;
          save(this.saved);
          this.audio.start();
          this.audio.fanfare();
          return true;
        },
        onUsePaint: (id, c) => {
          setPaint(this.saved.play, id, c);
          save(this.saved);
          this.paintAll();
          this.undrawn = IDLE_FRAME;
        },
        onPlay: (id) => {
          selectAircraft(this.saved.play, id);
          save(this.saved);
          this.startRescue();
        },
      },
      onInitials: (v) => this.setInitials(v),
      onPromotionSeen: () => this.promotionSeen(),
      onNextLevel: () => this.toBriefing(nextLevelIndex(this.level?.index ?? -1) ?? -1),
    });
    this.screens.setProgress(this.saved.play);
    attachKeyboard(this.input);
    this.bindActions();
    this.applyMuted();

    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.touch.setVisible(false);
    if (coarse) this.input.mode = 'touch';
    window.addEventListener('touchstart', () => (this.input.mode = 'touch'), { passive: true });

    // A press, not a release: letting go of the stick after a crash must not cut the explosion short.
    window.addEventListener('pointerdown', () => this.skipCrash(), true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'flying') this.pause();
    });
    // Another window in front hides nothing, but takes the keyboard: the clock must not run on without the player.
    window.addEventListener('blur', () => {
      if (this.state === 'flying') this.pause();
    });

    // Idle preview behind the menu.
    this.session = new FlightSession(this.world, { ...configFromSettings(this.saved.settings), failureDelay: 1e9 });
    this.renderer.setWind(0, 0);
    this.renderer.setTarget(null);
    this.renderer.setMode('chase');
    this.toMenu();
    requestAnimationFrame((t) => this.frame(t));
  }

  private bindActions() {
    const i = this.input;
    i.on('cycleTarget', () => {
      if (this.state !== 'flying' || this.rescue || this.visitor) return;
      const next = nextTargetAhead(this.session!.state, this.world.areas, this.targetIndex);
      if (next === null) return this.hud.flash('NO OTHER FIELD AHEAD', 'info', 1.2);
      this.targetIndex = next;
      this.renderer.setTarget(this.world.areas[next]);
    });
    i.on('camera', () => {
      // A wreck has no cockpit to look out of.
      if (this.session?.crashed) return;
      // Nor has the UFO one for a human.
      if (this.session?.aircraft === UFO) return;
      if (this.state === 'flying' || this.state === 'results') this.renderer.setMode(this.renderer.mode === 'cockpit' ? 'chase' : 'cockpit');
    });
    i.on('pause', () => (this.state === 'flying' ? this.pause() : this.state === 'paused' ? this.resume() : undefined));
    i.on('restart', () => {
      if (this.promotionOpen) return this.promotionSeen();
      if (this.skipCrash() || this.tooSoon()) return;
      if ((this.state === 'results' && !this.screens.scoresOpen) || this.state === 'paused') this.restart();
    });
    i.on('confirm', () => {
      if (this.promotionOpen) return this.promotionSeen();
      if (this.state === 'menu' && this.briefing !== null) return this.startLevel(this.briefing);
      if (this.skipCrash() || this.tooSoon() || this.state !== 'results' || this.screens.scoresOpen) return;
      const l = this.level;
      const next = l && l.status.state === 'passed' ? nextLevelIndex(l.index) : null;
      if (next !== null) this.toBriefing(next);
      else this.restart();
    });
    i.on('mute', () => this.toggleMute());
    for (const kind of ['rollLeft', 'rollRight', 'loop'] as const) {
      i.on(kind, () => {
        if (this.state !== 'flying' || this.visitor?.mission.over) return;
        const session = this.session!;
        // In Play a loop that is bound to end in the ground is refused; elsewhere that is the player's to find out.
        if ((this.rescue || this.visitor) && kind === 'loop' && session.canTrick && session.state.agl < RESCUE.loopHeight) return this.hud.flash('CLIMB FIRST', 'info', 1.6);
        if (session.startTrick(kind)) this.hud.flash(kind === 'loop' ? 'LOOP' : 'BARREL ROLL', 'info', 1.2);
      });
    }
  }

  private toggleMute() {
    this.saved.muted = !this.saved.muted;
    save(this.saved);
    this.applyMuted();
    if (this.state === 'flying') this.hud.flash(this.saved.muted ? 'SOUND OFF' : 'SOUND ON', 'info', 1);
  }

  private applyMuted() {
    this.audio.setMuted(this.saved.muted);
    this.screens.setMuted(this.saved.muted);
    this.touch.setMuted(this.saved.muted);
  }

  private startRescue() {
    this.level = null;
    this.free = false;
    // The run before this one is closed first: replacing its goals must not come before its last payment.
    this.endRescue();
    settleGoals(this.saved.play);
    const run = new RescueRun(Date.now() >>> 0, this.saved.play.aircraft);
    // Read once: the rules never change in the middle of a run.
    this.launch(rescueConfig(run, !this.saved.rescuePromptsSeen), null);
    // The licence counts real flying only.
    this.recorder = null;
    this.rescue = { run, prompts: this.saved.rescuePromptsSeen ? null : new RescuePrompts(), danger: this.saved.rescuePromptsSeen && !this.saved.rescueDangerSeen ? new DangerWarning() : null, bestBefore: run.aircraft === 'ufo' ? (this.saved.ufoScores[0]?.score ?? 0) : this.saved.rescueBest, id: newScoreId(), at: Date.now(), crashWait: null, ledger: newLedger() };
    this.showFire(run, this.session!);
    this.rescueHud.setVisible(true);
  }

  /** One try at the final mission, in the helicopter chosen for Play. */
  private startVisitor() {
    if (visitorState(this.saved.play) !== 'ready') return;
    this.level = null;
    this.free = false;
    const mission = new VisitorMission(Date.now() >>> 0, this.saved.play.aircraft);
    this.launch(visitorConfig(mission), null);
    this.recorder = null;
    this.visitor = { mission, beepIn: 0, endIn: null };
    this.renderer.setVisitor(mission);
    this.visitorHud.setVisible(true);
  }

  private endVisitor() {
    if (!this.visitor) return;
    this.visitor = null;
    this.audio.visitor = null;
    this.renderer.setVisitor(null);
    this.visitorHud.setVisible(false);
  }

  private stepVisitor({ mission }: ActiveVisitor, session: FlightSession, dt: number) {
    if (session.events.some((e) => e.type === 'bump')) {
      mission.bump();
      this.bumped(session);
    }
    if (session.crashed) mission.crash(session.crashReason ?? 'Crashed');
    mission.step(session.state, this.anyInput(session), dt);
  }

  private updateVisitor(v: ActiveVisitor, session: FlightSession, dt: number) {
    const { mission } = v;
    if (v.endIn !== null) {
      v.endIn -= dt;
      const won = mission.phase === 'won';
      if (won) this.showFarewell(v.endIn);
      if (v.endIn > 0) return;
      this.audio.visitor = null;
      this.state = 'results';
      this.resultsAt = performance.now();
      if (won) this.screens.showFinal(this.saved.play.totals.rescued, this.saved.rescueBest);
      else this.screens.showVisitorResult(mission.crashReason);
      return;
    }
    for (const e of mission.events.splice(0)) {
      if (e.type === 'found') this.audio.pickup();
      else if (e.type === 'pilot') {
        this.visitorHud.pop('PILOT ABOARD', 'good');
        this.audio.dropoff(1);
      } else if (e.type === 'cell') {
        this.visitorHud.pop(`CELL ${mission.aboard} OF ${VISITOR.cells}`, 'good');
        this.audio.dropoff(mission.aboard);
      } else if (e.type === 'bump') this.visitorHud.pop(`−${VISITOR.bumpSeconds} s`, 'bad');
      else if (e.type === 'tick') this.audio.tick();
      else {
        if (e.type === 'won') {
          // Kept at once, so nothing that happens next can lose it.
          winUfo(this.saved.play);
          save(this.saved);
          this.screens.setProgress(this.saved.play);
          this.audio.fanfare();
        } else if (!mission.crashReason) this.audio.timeUp();
        v.endIn = e.type === 'won' ? FAREWELL.seconds : mission.crashReason ? RESCUE.crashSeconds : 0;
        if (e.type === 'won') this.hud.setVisible(false);
        this.touch.setVisible(false);
        this.visitorHud.setVisible(false);
        return;
      }
    }
    // The signal is heard only while it is the thing to follow.
    if (mission.phase === 'search' && (v.beepIn -= dt) <= 0) {
      const strength = signal(session.state, mission.wreck);
      this.audio.beep(strength);
      v.beepIn = 1.2 - strength;
    }
    this.visitorHud.update(mission, session.state, this.input.mode);
  }

  /** The UFO leaves; `left` is how many seconds of its farewell are still to come. */
  private showFarewell(left: number) {
    const t = Math.min(FAREWELL.seconds, FAREWELL.seconds - left), away = Math.max(0, (t - FAREWELL.leaveAt) / (FAREWELL.seconds - FAREWELL.leaveAt));
    this.renderer.farewell = t;
    this.audio.visitor = { pitch: Math.min(0.5, t / 8) + away * 1.5, volume: Math.min(1, t / 2) * (1 - away) };
  }

  /** The player is doing something, which starts the clock. */
  private anyInput(session: FlightSession) {
    const c = this.input.controls;
    return !!(c.cyclicPitch || c.cyclicRoll || c.pedal || c.climb || c.dropWater || session.trick);
  }

  /** The run decides where it burns; the flight drops water on it. */
  private showFire(run: RescueRun, session: FlightSession) {
    if (session.fire === run.fire) return;
    session.fire = run.fire;
    this.renderer.setFire(run.fire);
  }

  /** Keeps what the run has earned, so leaving early or losing the tab costs nothing; returns the goals just met. */
  private bankRescue(): GoalView[] {
    if (!this.rescue) return [];
    const { run, id, at, ledger } = this.rescue;
    const met = payRun(this.saved.play, ledger, run.report());
    bankRescue(this.saved, run);
    const board = this.boardOf(run);
    this.saved[board] = recordScore(this.saved[board], { id, initials: this.saved.initials, score: run.score, rescued: run.rescued, bestLoad: run.bestLoad, at, aircraft: run.aircraft });
    save(this.saved);
    return met;
  }

  /** Signs the run on the results screen, and every later one until they are changed again. */
  private setInitials(initials: string) {
    if (!this.rescue) return;
    this.saved.initials = initials;
    const board = this.boardOf(this.rescue.run);
    this.saved[board] = renameScore(this.saved[board], this.rescue.id, initials);
    save(this.saved);
    this.showRescueResult(this.rescue, false);
  }

  /** The list a run's score goes on. */
  private boardOf(run: RescueRun): 'scores' | 'ufoScores' {
    return run.aircraft === 'ufo' ? 'ufoScores' : 'scores';
  }

  /** Both boards; the UFO's stays a secret until it is won. */
  private boards(): Boards {
    return { scores: this.saved.scores, ufo: this.saved.play.owned.includes('ufo') ? this.saved.ufoScores : null };
  }

  private endRescue() {
    this.bankRescue();
    this.rescue = null;
    this.renderer.setRescue(null, false, null);
    this.rescueHud.setVisible(false);
  }

  /** Every helicopter in the colour the player gave it, or in its own; this also drops a colour that was only tried on. */
  private paintAll(own = false) {
    for (const id of AIRCRAFT_IDS) this.renderer.setPaint(id, own ? null : (this.saved.play.paint[id] ?? null));
  }

  /** A sealed crate stands in for the UFO until it is won, and glows once the mission is open. */
  private hideUfo() {
    const state = visitorState(this.saved.play);
    this.renderer.setSecret(state === 'won' ? null : state === 'ready' ? 'glowing' : 'shut');
  }

  /** Parks a helicopter outside the hangar, in daylight and with its rotor still, for either hangar. */
  private enterHangar(id: AircraftId) {
    this.paintAll();
    this.hideUfo();
    if (!this.beforeHangar) {
      this.beforeHangar = { session: this.session!, mode: this.renderer.mode };
      this.renderer.showroomAngle = HANGAR_ANGLE;
      this.renderer.setMode('showroom');
    }
    const session = new FlightSession(this.world, { ...configFromSettings({ ...this.saved.settings, difficulty: 'easy' }), aircraft: id });
    const s = session.state, spot = showroomSpot(this.world);
    s.pos.x = spot.x;
    s.pos.z = spot.z;
    const pose = parkedPose(this.world, spot, PARKED_YAW, AIRCRAFT_TYPES[id].spec);
    s.pos.y = pose.y;
    s.yaw = PARKED_YAW;
    s.pitch = pose.pitch;
    s.roll = pose.roll;
    s.omega = 0;
    this.session = session;
    this.undrawn = IDLE_FRAME; // show it at once
  }

  private leaveHangar() {
    if (!this.beforeHangar) return;
    this.paintAll();
    this.session = this.beforeHangar.session;
    this.renderer.setMode(this.beforeHangar.mode);
    this.beforeHangar = null;
  }

  private startFreeFlight(settings: Settings) {
    this.saved.settings = settings;
    save(this.saved);
    this.level = null;
    this.free = true;
    this.launch({ ...configFromSettings(settings), freeFlight: true }, null);
  }

  private startLevel(index: number) {
    const def = ALL_LEVELS[index];
    if (!def) return this.toTraining();
    this.briefing = null;
    this.free = false;
    const objective = def.makeObjective(this.world);
    const target = def.target === null ? null : this.world.areas.findIndex((a) => a.id === def.target);
    this.launch(def.config, target);
    this.paintAll(true); // lessons are flown in the original colours
    this.renderer.setPads(def.pads ?? []);
    const status = objective.update(this.levelContext(), 0);
    this.level = { index, def, objective, status, endIn: null };
  }

  private restart() {
    if (this.rescue) this.startRescue();
    else if (this.visitor) this.visitor.mission.phase === 'won' ? this.startRescue() : this.startVisitor();
    else if (this.level) this.startLevel(this.level.index);
    else this.startFreeFlight(this.saved.settings);
  }

  private levelContext() {
    const area = this.targetIndex === null ? null : this.world.areas[this.targetIndex];
    return { session: this.session!, targetId: area?.id ?? null, mode: this.input.mode };
  }

  private launch(cfg: FlightConfig, targetIndex: number | null) {
    this.leaveHangar();
    this.paintAll();
    this.hideUfo();
    this.audio.start();
    this.commitLog();
    this.endRescue();
    this.endVisitor();
    this.session = new FlightSession(this.world, cfg);
    this.recorder = new LogRecorder(this.saved.pilot.logbook);
    this.input.reset(this.session.state.collective);
    this.stepper.reset();
    this.targetIndex = targetIndex;
    this.renderer.setTarget(targetIndex === null ? null : this.world.areas[targetIndex]);
    this.renderer.setGates([], 0);
    this.renderer.setPads([]);
    this.renderer.setFire(this.session.fire);
    this.renderer.setWind(cfg.windFromDeg, cfg.windKt);
    this.lastTrick = null;
    this.renderer.setNight(cfg.night ?? false);
    this.renderer.setMode('chase');
    this.screens.show(null);
    this.hud.setVisible(true);
    const arcade = this.session.arcade;
    this.touch.setArcade(arcade);
    this.hud.setArcade(arcade);
    document.body.classList.toggle('arcade', arcade);
    this.touch.setVisible(this.input.mode === 'touch');
    document.body.classList.toggle('touch', this.input.mode === 'touch');
    document.body.classList.add('flying');
    document.body.classList.remove('crashed');
    document.body.classList.toggle('has-water', this.session.waterLevel !== null);
    document.body.classList.toggle('has-tricks', this.session.aircraft.rollRateMax > 0);
    this.state = 'flying';
    this.lowGTimer = 0;
    this.slowFor = 0;
    this.frameAvg = 1 / 60;
  }

  /** Brings the rank up to date with the logbook and stores both. */
  private commitLog() {
    updateRank(this.saved.pilot, this.saved.training);
    save(this.saved);
  }

  /** Tells the player, once, about a rating or rank earned since they were last told. Never while flying. */
  private announce() {
    const p = pendingPromotion(this.saved.pilot, this.saved.training);
    if (!p || this.promotionOpen) return;
    this.promotionOpen = true;
    this.screens.showPromotion(p);
  }

  private promotionSeen() {
    // Marked as seen in memory first, so it stays seen for this session even if saving fails.
    acknowledge(this.saved.pilot, this.saved.training);
    save(this.saved);
    this.promotionOpen = false;
    this.screens.hidePromotion();
    this.screens.setPilot(this.saved.pilot, this.saved.training);
  }

  private pause() {
    if (this.rescue?.run.over || this.visitor?.mission.over) return;
    this.bankRescue();
    this.commitLog();
    this.state = 'paused';
    this.screens.setPauseGoals(this.rescue && goalViews(this.saved.play, this.rescue.run.report()));
    this.screens.show('pause');
    this.audio.suspend();
  }

  private resume() {
    this.state = 'flying';
    this.screens.show(null);
    this.audio.start();
    this.lastFrame = performance.now();
  }

  private toTraining() {
    this.toMenu();
    this.screens.showTraining(this.saved.training, this.saved.unlocked);
  }

  private toBriefing(index: number) {
    if (!ALL_LEVELS[index]) return this.toTraining();
    this.toMenu();
    this.briefing = index;
    this.screens.showBriefing(index, this.input.mode);
  }

  private toMenu() {
    this.paintAll();
    this.commitLog();
    this.endRescue();
    this.endVisitor();
    this.recorder = null;
    this.state = 'menu';
    this.level = null;
    this.briefing = null;
    this.hud.setVisible(false);
    this.touch.setVisible(false);
    document.body.classList.remove('flying');
    this.screens.setPilot(this.saved.pilot, this.saved.training);
    this.screens.show('menu');
    this.renderer.setNight(false);
    this.audio.suspend();
    this.announce();
  }

  private frame(now: number) {
    // Never negative: resuming sets lastFrame from a clock that can be ahead of the next frame's.
    const dt = Math.min(0.1, Math.max(0, (now - (this.lastFrame || now)) / 1000));
    this.lastFrame = now;
    const session = this.session!;

    if (this.state === 'flying') {
      for (let n = this.stepper.advance(dt); n > 0; n--) {
        this.input.update(this.stepper.dt);
        // Nobody flies during the farewell: the helicopter hovers and watches.
        session.step(this.visitor?.mission.phase === 'won' ? neutralControls() : this.input.controls, this.stepper.dt);
        this.recorder?.step(sampleOf(session), this.stepper.dt);
        // The lever stops where the engine runs out of power, so lowering it answers at once.
        if (session.state.engineRunning && !session.arcade) this.input.controls.collective = Math.min(this.input.controls.collective, session.state.collective);
        if (this.rescue) this.stepRescue(this.rescue.run, session, this.stepper.dt);
        if (this.visitor) this.stepVisitor(this.visitor, session, this.stepper.dt);
        const l = this.level;
        if (l && l.endIn === null) {
          l.status = l.objective.update(this.levelContext(), this.stepper.dt);
          // Keep flying briefly so the player sees the moment, then show the result.
          if (l.status.state !== 'running') l.endIn = l.status.state === 'passed' && !session.result ? 1.2 : session.crashed ? CRASH_WATCH : 1.6;
        }
      }
      this.handleEvents(session);
      if (this.rescue) this.updateRescue(this.rescue, session, dt);
      if (this.visitor) this.updateVisitor(this.visitor, session, dt);
      if (this.level) this.updateLevel(this.level, dt);
      this.touch.sync(this.input.controls.collective);
    } else if (this.beforeHangar) {
      if (!this.calm.matches) this.renderer.showroomAngle += dt * HANGAR_TURN;
      this.renderer.setShowroomStage(this.screens.hangarStage());
    } else if (this.state === 'menu') {
      // Slow orbit of the scenery behind the menu.
      session.state.yaw += dt * 0.05;
    }

    const s = session.state;
    // The hangar camera moves close to its subject, so it needs the full frame rate unless it stands still.
    const idle = this.beforeHangar ? this.calm.matches : this.state === 'menu' || this.state === 'paused';
    this.undrawn += dt;
    if (!idle || this.undrawn >= IDLE_FRAME) {
      this.renderer.setWaterDrop(this.state === 'flying' && session.dropping);
      this.renderer.render(s, this.input.controls, { yaw: this.input.lookYaw, pitch: this.input.lookPitch }, this.state === 'paused' ? 0 : this.undrawn, session.tipOver);
      this.undrawn = 0;
    }
    if (this.state === 'flying') this.watchFrameRate(dt);

    if (this.state === 'flying' || this.state === 'results') {
      const target = this.targetIndex === null ? null : this.world.areas[this.targetIndex];
      const guidance = target && computeGuidance(s, target, session.wind);
      const engineOut = !s.engineRunning;
      this.lowGTimer = Math.max(0, this.lowGTimer - dt);
      const l = this.level;
      // Free flight never loses the engine, so its only coaching is the opening cue.
      const lesson =
        l && this.state === 'flying'
          ? { title: `${l.def.label} · ${l.def.title}${countdown(l.status.timeLeft)}`, text: l.status.text, progress: l.status.progress }
          : this.free && this.saved.settings.hints && this.state === 'flying' && s.time < 8
            ? { title: 'Fly around', text: flyAroundCue(session.arcade, session.waterLevel !== null, session.aircraft.rollRateMax > 0, fromAirport(this.saved.settings), this.input.mode), progress: null }
            : null;
      this.hud.setLesson(lesson);
      this.hud.update(
        { state: s, engineOut, target, guidance, windKt: session.config.windKt, windFromDeg: session.config.windFromDeg, hint: null, lowG: this.lowGTimer > 0, water: this.waterFrame(session) },
        dt,
      );
      // The rotor falls silent with the wreck.
      this.audio.update(session.crashed ? 0 : s.rpmPct, engineOut && s.rpmPct < RPM.lowWarn && session.phase === 'autorotation', now / 1000, s.aircraft.soundPitch, s.aircraft.bladeCount ? null : Math.min(1, s.groundSpeed / ARCADE_TUNING.ufo.top));
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Devices that cannot hold the frame rate give up the shadow map first, then the extra resolution. */
  private watchFrameRate(dt: number) {
    this.frameAvg += (dt - this.frameAvg) * 0.05;
    this.slowFor = this.frameAvg > SLOW_FRAME ? this.slowFor + dt : 0;
    if (this.slowFor < SLOW_SECONDS) return;
    this.slowFor = 0;
    this.frameAvg = 1 / 60;
    this.renderer.lowerQuality();
  }

  private stepRescue(run: RescueRun, session: FlightSession, dt: number) {
    if (session.events.some((e) => e.type === 'bump')) {
      run.bump();
      this.bumped(session);
    }
    if (this.lastTrick && !session.trick && !session.crashed) run.trickDone(this.lastTrick);
    this.lastTrick = session.trick;
    if (session.crashed) run.crash(session.crashReason ?? 'Crashed');
    run.step(session.state, this.anyInput(session), dt);
    this.showFire(run, session);
  }

  /** Takes the bumps out of the event queue, so each is felt and counted once. */
  private bumped(session: FlightSession) {
    session.events = session.events.filter((e) => e.type !== 'bump');
    this.renderer.shake();
    this.audio.impact(0.25);
  }

  /** Ends the wait after a crash; returns whether there was one. */
  private skipCrash(): boolean {
    if (this.state !== 'flying') return false;
    if (this.visitor && this.visitor.endIn !== null) {
      // The last press of the flight must not cut the farewell short.
      if (this.visitor.mission.phase === 'won' && FAREWELL.seconds - this.visitor.endIn < FAREWELL.noSkip) return true;
      this.visitor.endIn = 0;
    }
    else if (this.rescue && this.rescue.crashWait !== null) this.rescue.crashWait = 0;
    else return false;
    return true;
  }

  private tooSoon() {
    return this.state === 'results' && performance.now() - this.resultsAt < RESULTS_GRACE;
  }

  private updateRescue(r: ActiveRescue, session: FlightSession, dt: number) {
    const { run } = r;
    if (r.crashWait !== null) {
      if ((r.crashWait -= dt) <= 0) this.finishRescue(r);
      return;
    }
    let over = false;
    // Coins and goals are paid as they are earned, so the good news comes at once.
    let earned = run.report().tricks > r.ledger.tricks;
    for (const e of run.events.splice(0)) {
      this.rescueHud.pop(e);
      if (e.type === 'pickup') this.audio.pickup();
      else if (e.type === 'dropoff') {
        this.audio.dropoff(e.people);
        earned = true;
      }
      else if (e.type === 'fire') {
        if (e.out) this.audio.dropoff(3);
        else this.audio.pickup();
        earned = true;
      }
      else if (e.type === 'tick') this.audio.tick();
      else if (e.type === 'over') over = true;
    }
    if (earned)
      for (const g of this.bankRescue()) {
        this.rescueHud.goal(g);
        this.audio.pickup();
      }
    const prompt = r.prompts && this.saved.settings.hints ? r.prompts.update(session.state, run, this.input.mode) : null;
    const fireHint = run.fire && !this.saved.fireHintSeen && this.saved.settings.hints ? FIRE_HINT[this.input.mode] : null;
    const danger = r.danger?.update(run.started, dt) ?? null;
    if (r.danger?.done) {
      r.danger = null;
      this.saved.rescueDangerSeen = true;
      save(this.saved);
    }
    this.rescueHud.update(run, session.state, danger ?? prompt ?? fireHint, session.waterLevel === 0);
    this.renderer.setRescue(run.waiting, run.aboard > 0, run.hold);
    if (!over) return;
    if (run.ended !== 'crash') return this.finishRescue(r);
    this.bankRescue();
    r.crashWait = RESCUE.crashSeconds;
    this.rescueHud.setVisible(false);
    this.touch.setVisible(false);
  }

  private finishRescue({ run, bestBefore }: ActiveRescue) {
    const isBest = run.score > bestBefore;
    this.bankRescue();
    this.state = 'results';
    this.resultsAt = performance.now();
    this.touch.setVisible(false);
    this.rescueHud.setVisible(false);
    if (isBest) this.audio.fanfare();
    else if (run.ended === 'time') this.audio.timeUp();
    this.showRescueResult(this.rescue!, !this.saved.initials);
  }

  private showRescueResult({ run, bestBefore, id, ledger }: ActiveRescue, ask: boolean) {
    const isBest = run.score > bestBefore;
    const { initials, pilot, play } = this.saved, scores = this.saved[this.boardOf(run)];
    this.screens.showRescueResult(
      { score: run.score, rescued: run.rescued, bestLoad: run.bestLoad, firesOut: run.fire ? run.firesOut : null, crashReason: run.crashReason, isBest, id, scores, boards: this.boards(), ufo: run.aircraft === 'ufo', short: pointsShort(scores, run.score), initials: suggestInitials(initials, pilot.callsign, pilot.name),
        coins: ledger.coins, total: play.coins, goals: [...ledger.finished, ...goalViews(play, run.report()).filter((g) => !g.done)],
        next: nextToBuy(play), affordable: canAffordNew(play) },
      ask && scores.some((e) => e.id === id),
    );
  }

  private handleEvents(session: FlightSession) {
    for (const ev of session.events.splice(0)) {
      switch (ev.type) {
        case 'failure':
          this.hud.flash('ENGINE FAILURE', 'danger', 2.5);
          this.audio.failureChime();
          break;
        case 'assist':
          this.hud.flash('LANDING ASSIST', 'info', 1.6);
          break;
        case 'lowG':
          this.lowGTimer = 1.5;
          break;
        case 'bump':
          this.bumped(session);
          break;
        case 'touchdown':
          // Setting down is nothing special in a Rescue run.
          if (this.rescue || this.visitor) break;
          this.hud.flash('TOUCHDOWN', 'info', 1.6);
          this.audio.impact(Math.min(1, (session.touchdown?.verticalSpeed ?? 0) / 6));
          break;
        case 'crash':
          this.hud.flash('CRASH', 'danger', 2);
          document.body.classList.add('crashed');
          this.audio.impact(0.6);
          this.renderer.crash(session.state, session.impact!, session.wind);
          break;
        case 'stopped':
          if (this.free) this.finishFreeFlight(session);
          break;
      }
    }
  }

  private updateLevel(l: ActiveLevel, dt: number) {
    this.renderer.setGates(l.def.gates, l.status.nextGate ?? 0);
    if (l.endIn === null) return;
    l.endIn -= dt;
    if (l.endIn > 0) return;
    if (l.status.state === 'passed') {
      this.saved.training[l.def.id] = Math.max(this.saved.training[l.def.id] ?? 0, l.status.stars);
    }
    this.commitLog();
    this.state = 'results';
    this.touch.setVisible(false);
    this.screens.showLevelResult(l.def, l.status, nextLevelIndex(l.index) !== null);
    this.announce();
  }

  private waterFrame(session: FlightSession) {
    const level = session.waterLevel;
    return level === null ? null : { level, state: session.dropping ? ('drop' as const) : session.filling ? ('fill' as const) : ('idle' as const) };
  }

  private finishFreeFlight(session: FlightSession) {
    this.commitLog();
    this.state = 'results';
    this.touch.setVisible(false);
    setTimeout(() => {
      if (this.state === 'results') this.screens.showFreeFlightCrash(session.crashReason);
    }, 700);
  }
}
