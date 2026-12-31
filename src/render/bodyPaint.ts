import * as THREE from 'three';
import { ColourId } from '../game/progress';
import { AircraftId } from '../sim/aircraft';
import { HELI } from './helicopterModel';
import { BODY_COLOURS, PAINTS } from './materials';

const BODIES: Record<AircraftId, THREE.MeshStandardMaterial> = { light: HELI.redLight, heavy: HELI.redHeavy, fast: HELI.blue, stunt: HELI.navy };

/** The main body colour of a helicopter: worn by that type alone, so it can be repainted. */
export const bodyMaterial = (id: AircraftId): THREE.MeshStandardMaterial => BODIES[id];

/** Repaints a body; null gives back its own colour. Stripes, glass and metal stay. */
export function paintBody(id: AircraftId, c: ColourId | null): void {
  BODIES[id].color.setHex(c ? PAINTS[c] : BODY_COLOURS[id]);
}
