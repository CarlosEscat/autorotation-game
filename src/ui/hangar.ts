import { PROGRESS, Progress, nextAircraft } from '../game/progress';
import { RESCUE } from '../game/rescue';
import { AIRCRAFT_IDS, AIRCRAFT_TYPES, AircraftId, stepAircraft } from '../sim/aircraft';
import { SCREWS, attachSwipe, backKey, coin, esc, hangarArrow, num, screen } from './parts';

export interface HangarHandlers {
  /** Show this helicopter. */
  onLook(id: AircraftId): void;
  /** Returns whether it was bought. */
  onBuy(id: AircraftId): boolean;
  onPlay(id: AircraftId): void;
}

/** What each helicopter is for in a Rescue run. */
const PURPOSE: Record<AircraftId, string> = {
  light: 'A bit of everything',
  heavy: 'Brings back big loads, slow to turn and stop',
  fast: 'The fastest by far, and the easiest to crash',
  stunt: 'Nimble, and earns coins for tricks',
};
/** Seconds a price stays armed after the first press. */
const CONFIRM_SECONDS = 4;
/** Two presses closer than this are one nervous press, ms. */
const DOUBLE_PRESS = 350;

/** The hangar of the Rescue run: look at, buy and choose the helicopter for Play. */
export class PlayHangar {
  readonly root: HTMLElement;
  private progress: Progress | null = null;
  private id: AircraftId = 'light';
  /** The next press on the main key buys. */
  private armed = false;
  private disarm = 0;
  private pressedAt = -Infinity;

  constructor(
    parent: HTMLElement,
    private handlers: HangarHandlers,
  ) {
    this.root = screen(parent, 'free play-hangar');
    this.root.innerHTML = `<div class="hg-room">
        <header class="sub-head hg-head">${backKey()}<h2 class="screen-title">Hangar</h2><span class="hg-count"></span><span class="hg-coins"></span></header>
        <div class="hg-stage">${hangarArrow(-1)}${hangarArrow(1)}</div>
        <div class="panel hg-bar">${SCREWS}
          <div class="hg-info" aria-live="polite" aria-atomic="true"></div>
          <div class="hg-saving"></div>
          <button class="key go" data-h="main"><span class="lamp"></span><span class="legend"></span></button>
          <div class="sr-only" role="status"></div>
        </div>
      </div>`;
    attachSwipe(this.q('.hg-stage'), (by) => this.step(by), () => this.open);
    this.root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-h]');
      if (!el || el.disabled) return;
      if (el.dataset.h === 'arrow') this.step(el.dataset.by === '1' ? 1 : -1);
      else this.press();
    });
  }

  private q(selector: string) {
    return this.root.querySelector<HTMLElement>(selector)!;
  }

  private get open() {
    return this.root.classList.contains('visible');
  }

  /** The helicopter on show. */
  get aircraft(): AircraftId {
    return this.id;
  }

  /** Gets ready to open, on the helicopter chosen for Play. */
  show(p: Progress) {
    this.progress = p;
    this.id = p.aircraft;
    this.pressedAt = -Infinity;
    this.sync();
  }

  stage(): DOMRect {
    return this.q('.hg-stage').getBoundingClientRect();
  }

  key(e: KeyboardEvent) {
    if (!this.open || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft') this.step(-1);
    else if (e.key === 'ArrowRight') this.step(1);
  }

  private step(by: 1 | -1) {
    this.id = stepAircraft(this.id, by);
    this.sync();
    this.handlers.onLook(this.id);
  }

  private arm(on: boolean) {
    clearTimeout(this.disarm);
    this.armed = on;
    if (on) this.disarm = window.setTimeout(() => this.sync(), CONFIRM_SECONDS * 1000);
  }

  private press() {
    const p = this.progress!;
    const now = performance.now(), hasty = now - this.pressedAt < DOUBLE_PRESS;
    this.pressedAt = now;
    if (hasty) return;
    if (p.owned.includes(this.id)) return this.handlers.onPlay(this.id);
    if (!this.armed) {
      this.arm(true);
      return this.syncKey();
    }
    if (!this.handlers.onBuy(this.id)) return;
    this.sync();
    this.q('[role="status"]').textContent = `${AIRCRAFT_TYPES[this.id].name} bought. ${num(p.coins)} coins left.`;
  }

  private sync() {
    this.arm(false);
    const p = this.progress!, a = AIRCRAFT_TYPES[this.id], price = PROGRESS.prices[this.id];
    const facts = Object.entries({ Seats: RESCUE.seats[this.id], Speed: a.facts.Speed, Agility: a.facts.Agility }).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const info = `<h3 class="hg-name">${esc(a.name)}</h3><p class="hg-blurb">${esc(PURPOSE[this.id])}</p><dl class="hg-facts">${facts}</dl>`;
    // Written only when it changes, or a screen reader would read it all again.
    if (this.q('.hg-info').innerHTML !== info) this.q('.hg-info').innerHTML = info;
    this.q('.hg-count').textContent = `${AIRCRAFT_IDS.indexOf(this.id) + 1} of ${AIRCRAFT_IDS.length}`;
    this.q('.hg-coins').innerHTML = coin(p.coins);
    const short = price - p.coins;
    this.q('.hg-saving').innerHTML = p.owned.includes(this.id)
      ? `<span>${this.id === p.aircraft ? 'Your helicopter for Play' : 'Yours'}</span>`
      : `<span>${short > 0 ? `${num(short)} to go` : this.id === nextAircraft(p) ? 'Ready to buy' : 'You can afford this one'}</span><div class="lesson-bar"><div style="width:${Math.min(100, (100 * p.coins) / price)}%"></div></div>`;
    this.syncKey();
  }

  private syncKey() {
    const p = this.progress!, price = PROGRESS.prices[this.id], owned = p.owned.includes(this.id);
    const el = this.q('[data-h="main"]') as HTMLButtonElement;
    el.disabled = !owned && p.coins < price;
    el.classList.toggle('armed', this.armed);
    el.querySelector('.legend')!.innerHTML = owned ? 'Play' : this.armed ? `Buy for ${num(price)}?` : coin(price);
  }
}
