import { clamp, lerp, smoothstep } from '../sim/vec';

type At = { x: number; y: number; z: number };

/** The end of the final mission: the mended UFO rises, goes once round the helicopter and shoots up into the sky. */
export const FAREWELL = {
  seconds: 10,
  /** When it lifts off, and when it leaves, s. */
  liftAt: 1.5,
  leaveAt: 8,
  /** How wide it goes round, and how far above the helicopter, m. */
  radius: 16,
  above: 6,
  /** How far up it is at the end, m. */
  climb: 420,
  /** A press this soon was still meant for the flight, s. */
  noSkip: 1,
} as const;

export interface FarewellPose extends At {
  /** 0 as it crashed, 1 upright. */
  level: number;
  /** How far round the helicopter it has gone, rad. */
  turned: number;
  /** How much it leans into the turn, 0 to 1. */
  lean: number;
}

/** Where the UFO is `t` seconds into its farewell, from where it lay and round the hovering helicopter. */
export function farewellPose(t: number, wreck: At, heli: At): FarewellPose {
  const { liftAt, leaveAt, seconds, radius, above, climb } = FAREWELL;
  const up = smoothstep(liftAt, liftAt + 2.5, t), round = smoothstep(liftAt + 2, leaveAt - 0.5, t), leave = clamp((t - leaveAt) / (seconds - leaveAt), 0, 1);
  const dx = wreck.x - heli.x, dz = wreck.z - heli.z, turned = round * Math.PI * 2;
  const bearing = Math.atan2(dx, dz) + turned, out = lerp(Math.hypot(dx, dz), radius, up);
  const top = Math.max(wreck.y + 4, heli.y + above);
  return {
    x: heli.x + Math.sin(bearing) * out,
    y: lerp(wreck.y, top, up) + climb * leave ** 3,
    z: heli.z + Math.cos(bearing) * out,
    level: smoothstep(liftAt - 0.5, liftAt + 1, t),
    turned,
    lean: Math.sin(round * Math.PI),
  };
}
