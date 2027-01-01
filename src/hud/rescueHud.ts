import { GoalView } from '../game/progress';
import { GuidePoint, RescueEvent, RescueRun } from '../game/rescue';
import { HelicopterState } from '../sim/state';

export const GUIDE_LABEL: Record<GuidePoint['kind'], string> = { person: 'RESCUE', pad: 'HELIPAD', fire: 'FIRE', ship: 'SHIP', cell: 'CELL' };
export const BLOCKED = { high: 'Go lower', fast: 'Slow down' };
const POP_SECONDS = 1.6;
const GOAL_SECONDS = 2.5;
/** Points show where the player is looking, then fly to the score: the whole trip, and the part of it spent waiting to be read. */
const FLIGHT_SECONDS = 1.15;
const FLIGHT_WAIT = 0.5;

/** Clock, score, seats and arrows of a Rescue run. Purely presentational. */
export class RescueHud {
  readonly root: HTMLElement;
  private els: Record<string, HTMLElement> = {};
  private shown = new Map<string, string>();
  /** Points on their way to the score, which counts them only once they arrive. */
  private flying = new Map<HTMLElement, number>();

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
      <div class="rh-guides">${guide('g0')}${guide('g1')}${guide('g2')}</div>
      <div class="rh-note" data-k="note"></div>
      <div class="rh-hold" data-k="hold"><div data-k="hold-text"></div><div class="lesson-bar"><div data-k="hold-bar"></div></div></div>
      <div class="rh-goals" data-k="goals" aria-live="polite"></div>
      <div class="rh-pops" data-k="pops" aria-live="polite"></div>
      <div class="rh-flights" data-k="flights" aria-live="polite"></div>`;
    parent.appendChild(this.root);
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-k]')) this.els[e.dataset.k!] = e;
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('visible', v);
    if (!v) {
      this.els.pops.replaceChildren();
      this.els.goals.replaceChildren();
      this.els.flights.replaceChildren();
      this.flying.clear();
    }
  }

  /** Touches the page only where something changed. */
  private set(key: string, value: string, write: (e: HTMLElement, v: string) => void) {
    const id = `${key}:${write.name}`;
    if (this.shown.get(id) === value) return;
    this.shown.set(id, value);
    write(this.els[key], value);
  }

  /** `dry`: the helicopter has a water tank and it is empty. */
  update(run: RescueRun, s: HelicopterState, prompt: string | null, dry = false) {
    const left = Math.ceil(run.timeLeft);
    this.set('clock', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, text);
    this.set('clock', run.timeLeft <= 10 ? 'low' : '', state);
    let onTheWay = 0;
    for (const points of this.flying.values()) onTheWay += points;
    this.set('score', String(run.score - onTheWay), text);
    this.set('seats', `${run.aboard}/${run.seats}`, seats);
    const guides = run.guide(s);
    for (let i = 0; i < 3; i++) {
      const g = guides[i];
      this.set(`g${i}`, g ? g.kind : 'none', state);
      if (!g) continue;
      this.set(`g${i}-label`, GUIDE_LABEL[g.kind], text);
      this.set(`g${i}-dist`, `${Math.round(g.distance / 10) * 10} m`, text);
      this.set(`g${i}-arrow`, `rotate(${((g.bearing * 180) / Math.PI).toFixed(0)}deg)`, turn);
    }
    const full = run.aboard === run.seats && !run.hold;
    this.set('note', run.blocked ? BLOCKED[run.blocked] : prompt ?? (full ? 'FULL: go to the helipad' : dry ? 'NO WATER: hover low over the lake' : ''), text);
    this.set('hold', run.hold ? 'on' : '', state);
    if (run.hold) {
      this.set('hold-text', run.aircraft === 'ufo' ? (run.hold.kind === 'pad' ? 'Beaming down' : 'Beaming up') : run.hold.kind === 'pad' ? 'Dropping off' : 'Climbing aboard', text);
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
    if (e.type === 'dropoff' || e.type === 'trick' || e.type === 'fire') this.flyPoints(e.points);
    const [label, kind] =
      e.type === 'pickup' || e.type === 'dropoff' ? [timeWon(e), 'good']
      : e.type === 'fire' ? [`${e.out ? 'FIRE OUT  ' : ''}${timeWon(e)}`, 'good']
      : e.type === 'bump' ? [`−${e.seconds} s`, 'bad']
      : ['', ''];
    if (!label) return;
    const el = document.createElement('div');
    el.className = `rh-pop ${kind}`;
    el.textContent = label;
    this.els.pops.appendChild(el);
    setTimeout(() => el.remove(), POP_SECONDS * 1000);
  }

  /** Points pop up mid-screen and fly into the score. */
  private flyPoints(points: number) {
    const el = document.createElement('div');
    el.className = 'rh-pop rh-flight great';
    el.textContent = `+${points}`;
    this.els.flights.appendChild(el);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTimeout(() => el.remove(), POP_SECONDS * 1000);
      return;
    }
    this.flying.set(el, points);
    const from = this.els.flights.getBoundingClientRect(), to = this.els.score.getBoundingClientRect();
    const x = to.left + to.width / 2 - from.left, y = to.top + to.height / 2 - from.top;
    // Sections of a fire go out close together: each starts above the last, so all can be read.
    const lift = -((this.flying.size - 1) % 4) * el.offsetHeight;
    const at = (dx: number, dy: number, scale: number) => `translate(${dx}px, ${dy}px) translate(-50%, -50%) scale(${scale})`;
    const wait = FLIGHT_WAIT / FLIGHT_SECONDS;
    const flight = el.animate(
      [
        { opacity: 0, transform: at(0, lift, 0.7), offset: 0 },
        { opacity: 1, transform: at(0, lift, 1.15), offset: wait * 0.4 },
        { opacity: 1, transform: at(0, lift, 1), offset: wait, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' },
        { opacity: 1, transform: at(x, y, 0.5), offset: 1 },
      ],
      { duration: FLIGHT_SECONDS * 1000, fill: 'forwards' },
    );
    flight.onfinish = () => {
      el.remove();
      // Nothing to add when the run ended first.
      if (!this.flying.delete(el)) return;
      this.els.score.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)', color: 'var(--green)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 350, easing: 'ease-out' });
    };
  }
}

const timeWon = (e: { seconds: number; full: boolean }) => (e.full ? 'MAX TIME' : `+${e.seconds} s`);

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
