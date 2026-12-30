import { AircraftSpec, HEAVY } from '../sim/aircraft';
import { World } from '../world/world';

/** How far the camera looks down on the parked helicopter, rad. */
export const SHOWROOM_TILT = 0.2;

/** Where the helicopter of the hangar menu is parked: on the apron, in front of the hangar doors. */
export function showroomSpot(world: World): { x: number; z: number } {
  const rwy = world.areas.find((a) => a.id === 'runway')!;
  const hangar = world.obstacles.find((o) => o.style === 'hangar')!;
  return { x: rwy.cx - rwy.halfWidth - 30, z: hangar.z };
}

/** Height and attitude that rest the landing gear on the ground at `p`, which slopes a little. */
export function parkedPose(world: World, p: { x: number; z: number }, yaw: number, a: AircraftSpec) {
  const at = (right: number, ahead: number) => world.heightAt(p.x + right * Math.cos(yaw) - ahead * Math.sin(yaw), p.z - right * Math.sin(yaw) - ahead * Math.cos(yaw));
  const front = at(0, a.gearFront), rear = at(0, -a.gearRear), t = a.gearHalfTrack;
  const rise = (front - rear) / (a.gearFront + a.gearRear);
  return {
    y: rear + rise * a.gearRear + a.skidHeight,
    pitch: Math.atan(rise), // nose up is positive
    roll: Math.atan((at(-t, 0) - at(t, 0)) / (2 * t)), // right side down is positive
  };
}

/** How far the camera can stand from the parking spot, in any direction, without entering a building or a tree. */
export function showroomRoom(world: World): number {
  const p = showroomSpot(world);
  return Math.min(...world.obstacles.map((o) => Math.hypot(o.x - p.x, o.z - p.z) - o.radius)) - 1;
}

/** Furthest any part gets from the centre as the camera goes round: a blade tip or the tail rotor. */
export const showroomReach = (a: AircraftSpec) => Math.max(a.rotorRadius, a.tailBoomLength + 0.8);

/** Vertical field of view, degrees. Tall windows need a wide one, or the camera would have to back into the hangar. */
export const showroomFov = (w: number, h: number) => (h > w * 1.15 ? 64 : 42);

/**
 * Camera distance at which the helicopter fits a free area of `w` × `h` pixels from every side.
 * `focal` is the focal length in pixels. Smaller types are framed a little looser, so the big one looks big.
 */
export function showroomDistance(a: AircraftSpec, focal: number, w: number, h: number): number {
  const reach = showroomReach(a);
  const wide = reach * Math.hypot(1, focal / (w / 2));
  const halfHeight = ((a.hubHeight + a.skidHeight) / 2 + 0.3) * Math.cos(SHOWROOM_TILT) + reach * Math.sin(SHOWROOM_TILT);
  const tall = reach * 0.5 + (halfHeight * focal) / (h / 2);
  return Math.max(wide, tall) * 1.06 * Math.pow(showroomReach(HEAVY) / reach, 0.4);
}
