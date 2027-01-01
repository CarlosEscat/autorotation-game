import { GoalView } from '../game/progress';
import { GuidePoint, RescueEvent, RescueRun } from '../game/rescue';
import { HelicopterState } from '../sim/state';

const GUIDE_LABEL: Record<GuidePoint['kind'], string> = { person: 'RESCUE', pad: 'HELIPAD' };
const BLOCKED = { high: 'Go lower', fast: 'Slow down' };
const POP_SECONDS = 1.6;
const GOAL_SECONDS = 2.5;

/** Clock, score, seats and arrows of a Rescue run. Purely presentational. */
export class RescueHud {
  readonly root: HTMLElement;
  private els: Record<string, HTMLElement> = {};
  private shown = new Map<string, string>();

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'rescue-hud';
    const guide = (k: string) => `<div class="rh-guide" data-k="${k}"><span class="rh-arrow" data-k="${k}-arrow">▲</span><span data-k="${k}-label"></span><span class="rh-dist" data-k="${k}-dist"></span></div>`;
    this.root.innerHTML = `
      <div class="rh-top">
        <div class="rh-box"><div class="g-label">SCORE</div><div class="rh-value" data-k="score">0</div></div>
        <div class="rh-clock" data-k="clock">1:30</div>
        <div class="rh-box"><div class="g-label">ABOARD</div><div class="rh-seats" data-k="seats"></div></div>
      </div>
      <div class="rh-guides">${guide('g0')}${guide('g1')}</div>
      <div class="rh-note" data-k="note"></div>
      <div class="rh-hold" data-k="hold"><div data-k="hold-text"></div><div class="lesson-bar"><div data-k="hold-bar"></div></div></div>
      <div class="rh-goals" data-k="goals" aria-live="polite"></div>
      <div class="rh-pops" data-k="pops" aria-live="polite"></div>`;
    parent.appendChild(this.root);
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-k]')) this.els[e.dataset.k!] = e;
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('visible', v);
    if (!v) {
      this.els.pops.replaceChildren();
      this.els.goals.replaceChildren();
    }
  }

  /** Touches the page only where something changed. */
  private set(key: string, value: string, write: (e: HTMLElement, v: string) => void) {
    const id = `${key}:${write.name}`;
    if (this.shown.get(id) === value) return;
    this.shown.set(id, value);
    write(this.els[key], value);
  }

  update(run: RescueRun, s: HelicopterState, prompt: string | null) {
    const left = Math.ceil(run.timeLeft);
    this.set('clock', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, text);
    this.set('clock', run.timeLeft <= 10 ? 'low' : '', state);
    this.set('score', String(run.score), text);
    this.set('seats', `${run.aboard}/${run.seats}`, seats);
    const guides = run.guide(s);
    for (let i = 0; i < 2; i++) {
      const g = guides[i];
      this.set(`g${i}`, g ? g.kind : 'none', state);
      if (!g) continue;
      this.set(`g${i}-label`, GUIDE_LABEL[g.kind], text);
      this.set(`g${i}-dist`, `${Math.round(g.distance / 10) * 10} m`, text);
      this.set(`g${i}-arrow`, `rotate(${((g.bearing * 180) / Math.PI).toFixed(0)}deg)`, turn);
    }
    const full = run.aboard === run.seats && !run.hold;
    this.set('note', run.blocked ? BLOCKED[run.blocked] : prompt ?? (full ? 'FULL: go to the helipad' : ''), text);
    this.set('hold', run.hold ? 'on' : '', state);
    if (run.hold) {
      this.set('hold-text', run.hold.kind === 'pad' ? 'Dropping off' : 'Climbing aboard', text);
      this.set('hold-bar', `${(run.hold.progress * 100).toFixed(0)}%`, width);
    }
  }

  /** A goal has just been met. */
  goal(g: GoalView) {
    const el = document.createElement('div');
    el.className = 'rh-goal';
    el.textContent = `✔ ${g.text}  +${g.pays}`;
    this.els.goals.appendChild(el);
    setTimeout(() => el.remove(), GOAL_SECONDS * 1000);
  }

  /** A short floating note for what just happened. */
  pop(e: RescueEvent) {
    const [label, kind] =
      e.type === 'pickup' ? [`+${e.seconds} s`, 'good']
      : e.type === 'dropoff' ? [`+${e.points}  ·  +${e.seconds} s`, 'great']
      : e.type === 'trick' ? [`+${e.points}`, 'great']
      : e.type === 'bump' ? [`−${e.seconds} s`, 'bad']
      : ['', ''];
    if (!label) return;
    const el = document.createElement('div');
    el.className = `rh-pop ${kind}`;
    el.textContent = label;
    this.els.pops.appendChild(el);
    setTimeout(() => el.remove(), POP_SECONDS * 1000);
  }
}

function text(e: HTMLElement, v: string) {
  e.textContent = v;
}
function state(e: HTMLElement, v: string) {
  e.dataset.s = v;
}
function turn(e: HTMLElement, v: string) {
  e.style.transform = v;
}
function width(e: HTMLElement, v: string) {
  e.style.width = v;
}
function seats(e: HTMLElement, v: string) {
  const [aboard, all] = v.split('/').map(Number);
  e.replaceChildren(...Array.from({ length: all }, () => document.createElement('i')));
  [...e.children].forEach((c, i) => c.classList.toggle('on', i < aboard));
  e.setAttribute('aria-label', `${aboard} of ${all}`);
}
