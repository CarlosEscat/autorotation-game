import { VISITOR, VisitorMission, VisitorPhase, signal } from '../game/visitor';
import { HelicopterState } from '../sim/state';
import { Mode } from '../game/hints';
import { BLOCKED, GUIDE_LABEL } from './rescueHud';

const BARS = 5;
const POP_SECONDS = 1.6;
const NOTES: Record<VisitorPhase, string> = {
  search: '',
  pilot: 'There it is. Hover low inside the ring.',
  cells: `The ship needs its ${VISITOR.cells} power cells. Pick them up.`,
  return: 'That is all of them. Back to the ship!',
  won: '',
  lost: '',
};
const SEARCH: Record<Mode, string> = {
  keyboard: 'Turn with ← → until the signal is strongest, then fly that way.',
  touch: 'Turn with the right stick until the signal is strongest, then fly that way.',
};
/** While it still stands on the runway. */
const TAKE_OFF: Record<Mode, string> = { keyboard: 'Hold W to take off.', touch: 'Push the left lever up to take off.' };
const HOLDING: Partial<Record<VisitorPhase, string>> = { pilot: 'Climbing aboard', cells: 'Picking up the cell', return: 'Powering the ship' };

/** Clock, signal, cells and arrows of the final mission. Purely presentational; shares the look of the Rescue run. */
export class VisitorHud {
  readonly root: HTMLElement;
  private els: Record<string, HTMLElement> = {};

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'rescue-hud';
    const guide = (i: number) => `<div class="rh-guide" data-k="g${i}"><span class="rh-arrow" data-k="a${i}">▲</span><span data-k="l${i}"></span><span class="rh-dist" data-k="d${i}"></span></div>`;
    this.root.innerHTML = `
      <div class="rh-top">
        <div class="rh-box"><div class="g-label">SIGNAL</div><div class="vh-bars" data-k="signal" role="img">${'<i></i>'.repeat(BARS)}</div></div>
        <div class="rh-clock" data-k="clock"></div>
        <div class="rh-box"><div class="g-label">CELLS</div><div class="rh-seats vh-cells" data-k="cells" role="img">${'<i></i>'.repeat(VISITOR.cells)}</div></div>
      </div>
      <div class="rh-guides">${[0, 1, 2].map(guide).join('')}</div>
      <div class="rh-note" data-k="note" aria-live="polite"></div>
      <div class="rh-hold" data-k="hold"><div data-k="hold-text"></div><div class="lesson-bar"><div data-k="hold-bar"></div></div></div>
      <div class="rh-pops" data-k="pops" aria-live="polite"></div>`;
    parent.appendChild(this.root);
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-k]')) this.els[e.dataset.k!] = e;
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('visible', v);
    if (!v) this.els.pops.replaceChildren();
  }

  private text(k: string, v: string) {
    if (this.els[k].textContent !== v) this.els[k].textContent = v;
  }

  private state(k: string, v: string) {
    if (this.els[k].dataset.s !== v) this.els[k].dataset.s = v;
  }

  update(m: VisitorMission, s: HelicopterState, mode: Mode) {
    const left = Math.ceil(m.timeLeft), guides = m.guide(s);
    this.text('clock', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    this.state('clock', left <= 10 ? 'low' : '');
    // The last bar fills in part, so a small turn shows.
    const bars = signal(s, m.wreck) * BARS;
    [...this.els.signal.children].forEach((b, i) => (b as HTMLElement).style.setProperty('--on', Math.min(1, Math.max(0, bars - i)).toFixed(2)));
    this.els.signal.setAttribute('aria-label', `${Math.round(bars)} of ${BARS}`);
    [...this.els.cells.children].forEach((c, i) => c.classList.toggle('on', i < m.aboard));
    this.els.cells.setAttribute('aria-label', `${m.aboard} of ${VISITOR.cells}`);
    for (let i = 0; i < 3; i++) {
      const g = guides[i];
      this.state(`g${i}`, g ? g.kind : 'none');
      if (!g) continue;
      this.text(`l${i}`, GUIDE_LABEL[g.kind]);
      this.text(`d${i}`, `${Math.round(g.distance / 10) * 10} m`);
      this.els[`a${i}`].style.transform = `rotate(${((g.bearing * 180) / Math.PI).toFixed(0)}deg)`;
    }
    this.text('note', m.blocked ? BLOCKED[m.blocked] : m.hold !== null ? '' : m.phase === 'search' ? (guides.length ? 'The signal is clear now. Follow the arrow.' : s.agl < 2 ? TAKE_OFF[mode] : SEARCH[mode]) : NOTES[m.phase]);
    this.state('hold', m.hold === null ? '' : 'on');
    if (m.hold !== null) {
      this.text('hold-text', HOLDING[m.phase] ?? '');
      this.els['hold-bar'].style.width = `${(m.hold * 100).toFixed(0)}%`;
    }
  }

  pop(label: string, kind: 'good' | 'bad') {
    const el = document.createElement('div');
    el.className = `rh-pop ${kind}`;
    el.textContent = label;
    this.els.pops.appendChild(el);
    setTimeout(() => el.remove(), POP_SECONDS * 1000);
  }
}
