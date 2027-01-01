import { COLOUR_IDS, ColourId, PROGRESS, Progress, VisitorState, nextAircraft, visitorState } from '../game/progress';
import { RESCUE } from '../game/rescue';
import { BODY_COLOURS, PAINTS } from '../render/materials';
import { AIRCRAFT_IDS, AIRCRAFT_TYPES, AircraftId, HELICOPTER_IDS, stepAircraft } from '../sim/aircraft';
import { SCREWS, attachSwipe, backKey, coin, esc, hangarArrow, num, screen } from './parts';

export interface HangarHandlers {
  /** Show this helicopter. */
  onLook(id: AircraftId): void;
  /** Returns whether it was bought. */
  onBuy(id: AircraftId): boolean;
  /** Returns whether it was bought. */
  onBuyBeacon(): boolean;
  onPlay(id: AircraftId): void;
  /** Fly the final mission. */
  onMission(): void;
  /** Show a colour on the model without keeping it; null is the helicopter's own. */
  onTryPaint(id: AircraftId, c: ColourId | null): void;
  /** Returns whether it was bought. */
  onBuyPaint(c: ColourId): boolean;
  /** Paint this helicopter in a colour that is owned; null is its own. */
  onUsePaint(id: AircraftId, c: ColourId | null): void;
}

/** What each helicopter is for in a Rescue run. */
const PURPOSE: Record<AircraftId, string> = {
  light: 'A bit of everything',
  heavy: 'Big loads, and fires to put out. Slow to turn and stop',
  fast: 'The fastest by far, with four seats. Easy to crash',
  stunt: 'Nimble, and scores points for tricks',
  ufo: 'Beams people up from 80 ft. Its scores have a board of their own',
};
/** The last place keeps its secret until the final mission is won: what it says until then. */
const SECRET: Record<Exclude<VisitorState, 'won'>, { name: string; blurb: string }> = {
  hidden: { name: '???', blurb: 'Something is out there. Own all four helicopters to learn more.' },
  forSale: { name: 'Strange beacon', blurb: 'It picks up a signal, but only at night.' },
  ready: { name: 'Unknown signal', blurb: 'Someone out there needs help. Find them tonight.' },
};
/** The swatches, the helicopter's own colour first. */
const SWATCHES: (ColourId | null)[] = [null, ...COLOUR_IDS];
const colourName = (c: ColourId | null) => (c ? c[0].toUpperCase() + c.slice(1) : 'Original colour');

/** Seconds a price stays armed after the first press. */
const CONFIRM_SECONDS = 4;
/** A colour number as CSS writes it. */
const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
/** Two presses closer than this are one nervous press, ms. */
const DOUBLE_PRESS = 350;

/** The hangar of the Rescue run: look at, buy and choose the helicopter for Play. */
export class PlayHangar {
  readonly root: HTMLElement;
  private progress: Progress | null = null;
  private id: AircraftId = 'light';
  /** A colour on the model that is not bought yet. */
  private tried: ColourId | null = null;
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
          <div class="hg-paint" role="group" aria-label="Paint"><span class="hg-paint-name" aria-hidden="true">Paint</span>${SWATCHES.map((c, i) => `<button class="swatch" data-h="paint" data-i="${i}" style="--c:${c ? css(PAINTS[c]) : ''}"></button>`).join('')}</div>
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
      else if (el.dataset.h === 'paint') this.pick(SWATCHES[Number(el.dataset.i)]);
      else this.press();
    });
  }

  private q(selector: string) {
    return this.root.querySelector<HTMLElement>(selector)!;
  }

  private get open() {
    return this.root.classList.contains('visible');
  }

  /** The colour the main key sells: one tried on that the player has the coins for. Otherwise the key keeps its usual job. */
  private get offer(): ColourId | null {
    return this.progress!.coins >= PROGRESS.colourPrice ? this.tried : null;
  }

  /** What the last place still hides; null for a helicopter, and for the UFO once it is won. */
  private get secret(): Exclude<VisitorState, 'won'> | null {
    const state = visitorState(this.progress!);
    return this.id === 'ufo' && state !== 'won' ? state : null;
  }

  /** What the thing on show costs: in the last place, the beacon. */
  private get price(): number {
    return this.id === 'ufo' ? PROGRESS.beaconPrice : PROGRESS.prices[this.id];
  }

  /** The helicopter on show. */
  get aircraft(): AircraftId {
    return this.id;
  }

  /** Gets ready to open, on the helicopter chosen for Play unless told otherwise. */
  show(p: Progress, at: AircraftId = p.aircraft) {
    this.progress = p;
    this.id = at;
    this.tried = null;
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
    this.id = stepAircraft(this.id, by, AIRCRAFT_IDS);
    this.tried = null;
    this.sync();
    this.handlers.onLook(this.id);
  }

  /** A swatch was pressed: an owned colour goes on for good, another is only tried on. */
  private pick(c: ColourId | null) {
    const owned = c === null || this.progress!.colours.includes(c);
    this.tried = owned ? null : c;
    this.sync();
    if (owned) this.handlers.onUsePaint(this.id, c);
    else this.handlers.onTryPaint(this.id, c);
    this.syncPaint();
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
    const c = this.offer;
    if (this.secret === 'ready') return this.handlers.onMission();
    if (!c && p.owned.includes(this.id)) return this.handlers.onPlay(this.id);
    if (!this.armed) {
      this.arm(true);
      return this.syncKey();
    }
    if (c) {
      if (!this.handlers.onBuyPaint(c)) return;
      this.handlers.onUsePaint(this.id, c);
      this.tried = null;
    } else if (!(this.secret ? this.handlers.onBuyBeacon() : this.handlers.onBuy(this.id))) return;
    this.sync();
    this.q('[role="status"]').textContent = `${c ? colourName(c) : this.secret ? 'Beacon' : AIRCRAFT_TYPES[this.id].name} bought. ${num(p.coins)} coins left.`;
  }

  private sync() {
    this.arm(false);
    const p = this.progress!, a = AIRCRAFT_TYPES[this.id], price = this.price, secret = this.secret;
    const facts = Object.entries({ Seats: RESCUE.seats[this.id], Speed: a.facts.Speed, Agility: a.facts.Agility }).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const { name, blurb } = secret ? SECRET[secret] : { name: a.name, blurb: PURPOSE[this.id] };
    const info = `<h3 class="hg-name">${esc(name)}</h3><p class="hg-blurb">${esc(blurb)}</p>${secret ? '' : `<dl class="hg-facts">${facts}</dl>`}`;
    // Written only when it changes, or a screen reader would read it all again.
    if (this.q('.hg-info').innerHTML !== info) this.q('.hg-info').innerHTML = info;
    this.q('.hg-count').textContent = `${AIRCRAFT_IDS.indexOf(this.id) + 1} of ${AIRCRAFT_IDS.length}`;
    this.q('.hg-coins').innerHTML = coin(p.coins);
    const short = price - p.coins, shortPaint = PROGRESS.colourPrice - p.coins;
    this.q('.hg-saving').innerHTML = this.tried
      ? `<span>${colourName(this.tried)}${shortPaint > 0 ? ` costs ${PROGRESS.colourPrice}: ${num(shortPaint)} to go` : ', for every helicopter'}</span>`
      : secret === 'hidden'
      ? `<span>${HELICOPTER_IDS.filter((id) => p.owned.includes(id)).length} of ${HELICOPTER_IDS.length} helicopters owned</span>`
      : secret === 'ready'
      ? `<span>You fly the ${esc(AIRCRAFT_TYPES[p.aircraft].name)}</span>`
      : p.owned.includes(this.id)
      ? `<span>${this.id === p.aircraft ? `Your ${this.id === 'ufo' ? 'ride' : 'helicopter'} for Play` : 'Yours'}</span>`
      : `<span>${short > 0 ? `${num(short)} to go` : secret || this.id === nextAircraft(p) ? 'Ready to buy' : 'You can afford this one'}</span><div class="lesson-bar"><div style="width:${Math.min(100, (100 * p.coins) / price)}%"></div></div>`;
    this.syncKey();
    this.syncPaint();
  }

  private syncPaint() {
    // There is nothing to paint on a crate.
    this.q('.hg-paint').hidden = this.secret !== null;
    const p = this.progress!, worn = this.tried ?? p.paint[this.id] ?? null, locked = !p.owned.includes(this.id);
    this.root.querySelectorAll<HTMLButtonElement>('.swatch').forEach((el, i) => {
      const c = SWATCHES[i], owned = !c || p.colours.includes(c);
      if (!c) el.style.setProperty('--c', css(BODY_COLOURS[this.id]));
      el.classList.toggle('unowned', !owned);
      el.disabled = locked; // only a helicopter of your own can be painted
      el.setAttribute('aria-pressed', String(!locked && c === worn));
      el.setAttribute('aria-label', `${colourName(c)}, ${owned ? 'owned' : `${PROGRESS.colourPrice} coins`}`);
    });
  }

  private syncKey() {
    const p = this.progress!, offer = this.offer, price = offer ? PROGRESS.colourPrice : this.price, owned = !offer && p.owned.includes(this.id);
    const el = this.q('[data-h="main"]') as HTMLButtonElement, secret = this.secret;
    el.disabled = secret === 'hidden' || (secret !== 'ready' && !owned && p.coins < price);
    el.classList.toggle('armed', this.armed);
    el.querySelector('.legend')!.innerHTML = secret === 'hidden' ? 'Locked' : secret === 'ready' ? 'Start mission' : owned ? 'Play' : this.armed ? `Buy for ${num(price)}?` : `${offer ? 'Paint: ' : ''}${coin(price)}`;
  }
}
