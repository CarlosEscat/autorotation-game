/** Pieces of markup and behaviour that several screens share. */

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const num = (n: number) => n.toLocaleString('en-US');

/** A number of coins, with the coin beside it. */
export const coin = (n: number) => `<span class="coins"><span class="coin" aria-hidden="true"></span>${num(n)}<span class="sr-only"> coins</span></span>`;

const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
export const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  next: svg('<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  sound: svg(
    '<path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/>' +
      '<path class="i-on" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
      '<path class="i-off" d="M15.5 9l6 6M21.5 9l-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  ),
  gear: svg(
    [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<rect x="10.4" y="1.6" width="3.2" height="5" rx="1" fill="currentColor" transform="rotate(${a} 12 12)"/>`).join('') +
      '<circle cx="12" cy="12" r="5.6" fill="none" stroke="currentColor" stroke-width="3.4"/>',
  ),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/>'),
  play: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
};

/** Four decorative screws, one per panel corner. */
export const SCREWS = ['tl', 'tr', 'bl', 'br'].map((c) => `<span class="screw ${c}" aria-hidden="true"></span>`).join('');

export const backKey = (a = 'back', label = 'Back to main menu') => `<button class="key util back" data-a="${a}" aria-label="${label}">${ICON.back}</button>`;

export function screen(parent: HTMLElement, cls: string): HTMLElement {
  const el = document.createElement('div');
  el.className = `screen ${cls}`;
  parent.appendChild(el);
  return el;
}

/** An arrow of the Play hangar. */
export const hangarArrow = (by: 1 | -1) =>
  `<button class="key util hg-arrow" data-h="arrow" data-by="${by}" aria-label="${by === 1 ? 'Next' : 'Previous'} helicopter">${by === 1 ? ICON.next : ICON.back}</button>`;

/** How far a finger must travel across the hangar to bring in the next helicopter, px. */
const SWIPE = 45;

/** Calls `step` when a finger is drawn across `el` while `active`: left brings in the next one. */
export function attachSwipe(el: HTMLElement, step: (by: 1 | -1) => void, active: () => boolean) {
  let from: number | null = null;
  el.addEventListener('pointerdown', (e) => (from = (e.target as HTMLElement).closest('button') ? null : e.clientX));
  window.addEventListener('pointercancel', () => (from = null));
  window.addEventListener('pointerup', (e) => {
    const moved = from === null ? 0 : e.clientX - from;
    from = null;
    if (Math.abs(moved) > SWIPE && active()) step(moved < 0 ? 1 : -1);
  });
}
