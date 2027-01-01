import * as THREE from 'three';
import { ColourId } from '../game/progress';
import { AircraftId } from '../sim/aircraft';
import { HELI } from './helicopterModel';
import { BODY_COLOURS, PAINTS } from './materials';

const BODIES: Record<AircraftId, THREE.MeshStandardMaterial> = { light: HELI.redLight, heavy: HELI.redHeavy, fast: HELI.blue, stunt: HELI.navy, ufo: HELI.hull };

/** The main body colour of a helicopter: worn by that type alone, so it can be repainted. */
export const bodyMaterial = (id: AircraftId): THREE.MeshStandardMaterial => BODIES[id];

/** Repaints a body; null gives back its own colour. Stripes, glass and metal stay. */
export function paintBody(id: AircraftId, c: ColourId | null): void {
  BODIES[id].color.setHex(c ? PAINTS[c] : BODY_COLOURS[id]);
}

/** The grey a locked helicopter fades towards, and how far its light and dark parts close in on it. */
const LOCKED_GREY = new THREE.Color(0xc2beb6), LOCKED_FADE = 0.7;
/** Everything but the bodies, which `paintBody` colours, with the colour it was made in. */
const TRIM = Object.values(HELI).filter((m) => !Object.values(BODIES).includes(m)).map((m) => ({ m, own: m.color.clone() }));

const grey = (c: THREE.Color) => c.setScalar(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b).lerp(LOCKED_GREY, LOCKED_FADE);

/** Takes the colour out of a whole helicopter that is not bought yet. The types share their trim, so undo it with `clearGrey` before another is shown. */
export function greyOut(id: AircraftId): void {
  clearGrey();
  for (const { m } of TRIM) grey(m.color);
  grey(BODIES[id].color);
}

/** Gives the shared trim its colours back; the bodies get theirs from `paintBody`. */
export function clearGrey(): void {
  for (const { m, own } of TRIM) m.color.copy(own);
}
