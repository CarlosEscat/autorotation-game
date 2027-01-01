import { DEG } from './vec';

/**
 * Parameters of a generic light, two-blade, single-engine helicopter.
 * Values are plausible for a ~1100 kg machine but tuned for arcade play;
 * they are not data for any real type.
 */
export const AIRCRAFT = {
  mass: 1100, // kg
  rotorRadius: 5.0, // m
  rotorOmega0: 40, // rad/s at 100 % NR (tip speed 200 m/s)
  rotorInertia: 650, // kg m^2 – sets how fast NR decays after a failure
  bladeCount: 2,

  // Blade-element thrust: T = kThrust * Ω² * α, where α = θ - inflowGain * λ
  kThrust: 114,
  inflowGain: 1.5,
  pitchMin: 0.5 * DEG, // blade pitch at collective full down
  pitchMax: 14 * DEG, // blade pitch at collective full up
  stallAlpha: 0.2, // rad, effective blade AoA where thrust stops growing

  // Profile power P0 (Ω/Ω0)³ (1 + 4.65 μ²)(1 + kα α²)
  profilePower0: 30_000, // W
  profileAlphaK: 40,

  // Fuselage equivalent flat-plate areas (m²) along body axes
  dragAreaForward: 1.1,
  dragAreaVertical: 4.0,
  dragAreaSide: 3.5,

  engineMaxPower: 190_000, // W
  engineSpoolDown: 0.6, // s for power to decay after failure
  governorGain: 3.0, // 1/s
  // Game simplifications while the engine runs (none apply after a failure):
  powerLimitMargin: 0.97, // collective is held where the rotor needs at most this share of max power
  governorBrakePower: 60_000, // W the governor may take out to keep NR down in a powered descent

  // Attitude response (arcade "attitude command" layer on top of the physics)
  pitchRateMax: 20 * DEG, // rad/s of commanded attitude change at full cyclic
  rollMax: 35 * DEG, // full lateral cyclic bank angle
  rollRateMax: 0, // rad/s: types that can roll and loop turn at this rate, with no limits on attitude; 0 for the others
  pitchLimitUp: 40 * DEG,
  pitchLimitDown: -30 * DEG,
  attitudeLag: 0.28, // s, first-order lag from command to attitude
  yawPedalRate: 45 * DEG, // rad/s at full pedal
  weathervaneGain: 2.2, // 1/s, tail fin aligning nose with relative wind
  failureYawKick: 30 * DEG, // rad/s initial nose-left yaw when torque disappears

  skidHeight: 1.25, // m from reference point down to skid (or wheel) bottom
  hubHeight: 2.2, // m from reference point up to rotor hub
  tailBoomLength: 6.5, // m behind reference point

  // Where the landing gear meets the ground (body frame) and how wide the fuselage is for collisions
  gear: 'skids',
  gearHalfTrack: 1.1, // m either side, front contact points
  gearRearHalfTrack: 1.1, // m either side, rear contact points
  gearFront: 1.5, // m ahead of the reference point
  gearRear: 1.4, // m behind the reference point
  bodyRadius: 1.6, // m

  // Water tank (firefighting types only)
  waterCapacity: 0, // kg
  waterDropRate: 0, // kg/s while the doors are open
  waterFillRate: 0, // kg/s through the snorkel, hovering low over open water

  bladeChord: 0.28, // m, for the model
  coaxialGap: 0, // m between two stacked rotors turning opposite ways; 0 for a single rotor. For the model
  soundPitch: 1, // rotor sound relative to the light helicopter
} as const;

/** Everything the flight model, the game rules and the 3D model need to know about one helicopter type. */
export type AircraftSpec = { readonly [K in Exclude<keyof typeof AIRCRAFT, 'gear'>]: number } & { readonly gear: 'skids' | 'wheels' };

/**
 * A generic heavy, four-blade, twin-engine firefighting helicopter with a belly water tank.
 * About seven times the weight of the light one, with far more power for its weight: it climbs
 * harder and cruises about twice as fast, but answers the controls more slowly and takes longer to stop.
 * Like the light type, the numbers are tuned for play and are not data for any real aircraft.
 */
export const HEAVY: AircraftSpec = {
  mass: 8000,
  rotorRadius: 8.2,
  rotorOmega0: 27, // tip speed 221 m/s
  rotorInertia: 12_000,
  bladeCount: 4,

  kThrust: 1540,
  inflowGain: 1.5,
  pitchMin: 0.5 * DEG,
  pitchMax: 18 * DEG,
  stallAlpha: 0.2,

  profilePower0: 300_000,
  profileAlphaK: 40,

  dragAreaForward: 4.2,
  dragAreaVertical: 12,
  dragAreaSide: 11,

  engineMaxPower: 2_600_000,
  engineSpoolDown: 0.6,
  governorGain: 3.0,
  powerLimitMargin: 0.97,
  governorBrakePower: 600_000,

  pitchRateMax: 14 * DEG,
  rollMax: 40 * DEG,
  rollRateMax: 0,
  pitchLimitUp: 35 * DEG,
  pitchLimitDown: -25 * DEG,
  attitudeLag: 0.5,
  yawPedalRate: 30 * DEG,
  weathervaneGain: 1.8,
  failureYawKick: 20 * DEG,

  skidHeight: 1.8,
  hubHeight: 2.1,
  tailBoomLength: 9.6,

  gear: 'wheels',
  gearHalfTrack: 1.35,
  gearRearHalfTrack: 0.2, // single tail wheel
  gearFront: 1.5,
  gearRear: 5.5,
  bodyRadius: 2.4,

  waterCapacity: 3000,
  waterDropRate: 500, // a full tank in six seconds
  waterFillRate: 300, // ten seconds to fill

  bladeChord: 0.5,
  coaxialGap: 0,
  soundPitch: 0.62,
};

/**
 * A high-speed compound helicopter: two stacked rotors turning opposite ways and a propeller at the tail, in the
 * manner of the experimental machines that reached 250 kt. Only the looks are compound: it flies on the same model
 * as the others, and gets its speed from a slippery body and a lot of power for its weight.
 */
export const FAST: AircraftSpec = {
  mass: 2700,
  rotorRadius: 4.0,
  rotorOmega0: 46.7, // 446 rpm, tip speed 187 m/s
  rotorInertia: 1500,
  bladeCount: 4, // on each rotor

  kThrust: 150,
  inflowGain: 1.5,
  pitchMin: 0.5 * DEG,
  pitchMax: 21 * DEG,
  stallAlpha: 0.2,

  profilePower0: 90_000,
  profileAlphaK: 40,

  dragAreaForward: 0.6,
  dragAreaVertical: 5,
  dragAreaSide: 5,

  engineMaxPower: 1_340_000, // 1800 hp
  engineSpoolDown: 0.6,
  governorGain: 3.0,
  powerLimitMargin: 0.97,
  governorBrakePower: 300_000,

  pitchRateMax: 17 * DEG,
  rollMax: 40 * DEG,
  rollRateMax: 0,
  pitchLimitUp: 35 * DEG,
  pitchLimitDown: -25 * DEG,
  attitudeLag: 0.35,
  yawPedalRate: 38 * DEG,
  weathervaneGain: 2.2,
  failureYawKick: 0, // the two rotors cancel each other's torque

  skidHeight: 1.35,
  hubHeight: 2.15, // the upper rotor
  tailBoomLength: 5.0,

  gear: 'wheels',
  gearHalfTrack: 0.95,
  gearRearHalfTrack: 0.15, // single tail wheel
  gearFront: 0.9,
  gearRear: 3.3,
  bodyRadius: 1.5,

  waterCapacity: 0,
  waterDropRate: 0,
  waterFillRate: 0,

  bladeChord: 0.26,
  coaxialGap: 0.62,
  soundPitch: 1.2,
};

/**
 * A stunt helicopter in the shape of the BO 105, whose rigid rotor lets it roll and loop. The only type with free
 * attitude: its stick sets how fast it turns, not how far it leans, so the pitch and bank limits do not apply.
 * Tuned for play, not data for the real aircraft.
 */
export const STUNT: AircraftSpec = {
  mass: 2000,
  rotorRadius: 4.9,
  rotorOmega0: 44.4, // 424 rpm, tip speed 218 m/s
  rotorInertia: 1300,
  bladeCount: 4,

  kThrust: 200,
  inflowGain: 1.5,
  pitchMin: 0.5 * DEG,
  pitchMax: 16 * DEG,
  stallAlpha: 0.2, // about 4 g

  profilePower0: 80_000,
  profileAlphaK: 40,

  dragAreaForward: 1.65,
  dragAreaVertical: 5,
  dragAreaSide: 4.5,

  engineMaxPower: 620_000,
  engineSpoolDown: 0.6,
  governorGain: 3.0,
  powerLimitMargin: 0.97,
  governorBrakePower: 700_000, // pulling hard, the air drives the rotor

  pitchRateMax: 50 * DEG,
  rollMax: 35 * DEG,
  rollRateMax: 170 * DEG,
  pitchLimitUp: 40 * DEG,
  pitchLimitDown: -30 * DEG,
  attitudeLag: 0.14,
  yawPedalRate: 60 * DEG,
  weathervaneGain: 2.2,
  failureYawKick: 30 * DEG,

  skidHeight: 1.3,
  hubHeight: 1.75,
  tailBoomLength: 5.9,

  gear: 'skids',
  gearHalfTrack: 1.2,
  gearRearHalfTrack: 1.2,
  gearFront: 1.6,
  gearRear: 1.2,
  bodyRadius: 1.6,

  waterCapacity: 0,
  waterDropRate: 0,
  waterFillRate: 0,

  bladeChord: 0.27,
  coaxialGap: 0,
  soundPitch: 1.1,
};

/**
 * The prize of the final mission. Flown on the arcade model only, which needs no rotor: it has no blades, and its
 * "rotor" is the saucer itself, for everything that asks how wide an aircraft is.
 */
export const UFO: AircraftSpec = {
  ...STUNT,
  rotorRadius: 4.5,
  bladeCount: 0,
  rollRateMax: 0,

  skidHeight: 1.5,
  hubHeight: 1.5,
  tailBoomLength: 3.7, // the saucer's edge

  gearHalfTrack: 1.7,
  gearRearHalfTrack: 1.7,
  gearFront: 1.7,
  gearRear: 1.7,
  bodyRadius: 4,

  soundPitch: 1,
};

export type AircraftId = 'light' | 'heavy' | 'fast' | 'stunt' | 'ufo';
/** The ones that are bought; the UFO is won. */
export type HelicopterId = Exclude<AircraftId, 'ufo'>;

export interface AircraftType {
  id: AircraftId;
  name: string;
  /** One line for the menu. */
  blurb: string;
  /** What sets it apart, in words, for the hangar menu. */
  facts: Record<'Speed' | 'Agility' | 'Drops water', string>;
  spec: AircraftSpec;
}

export const AIRCRAFT_TYPES: Record<AircraftId, AircraftType> = {
  light: { id: 'light', name: 'Trainer', blurb: 'Light and nimble two-seater', facts: { Speed: 'Medium', Agility: 'High', 'Drops water': 'No' }, spec: AIRCRAFT },
  heavy: { id: 'heavy', name: 'Heavy', blurb: 'Fast, powerful firefighter', facts: { Speed: 'High', Agility: 'Low', 'Drops water': 'Yes' }, spec: HEAVY },
  fast: { id: 'fast', name: 'Arrow', blurb: 'Twin-rotor speedster, up to 250 kt', facts: { Speed: 'Very high', Agility: 'Medium', 'Drops water': 'No' }, spec: FAST },
  stunt: { id: 'stunt', name: 'BO 105', blurb: 'Stunt machine: barrel rolls and loops', facts: { Speed: 'High', Agility: 'Very high', 'Drops water': 'No' }, spec: STUNT },
  ufo: { id: 'ufo', name: 'UFO', blurb: 'Not from around here', facts: { Speed: 'High', Agility: 'Very high', 'Drops water': 'No' }, spec: UFO },
};

export const AIRCRAFT_IDS = Object.keys(AIRCRAFT_TYPES) as AircraftId[];
export const HELICOPTER_IDS = AIRCRAFT_IDS.filter((id): id is HelicopterId => id !== 'ufo');

/** What stands in the hangar: every helicopter, then the UFO once it is owned. */
export const hangarIds = (owned: readonly AircraftId[]): readonly AircraftId[] => (owned.includes('ufo') ? AIRCRAFT_IDS : HELICOPTER_IDS);

/** The aircraft `by` places further along the hangar, going round at the ends. */
export function stepAircraft(id: AircraftId, by: 1 | -1, ids: readonly AircraftId[] = HELICOPTER_IDS): AircraftId {
  return ids[(ids.indexOf(id) + by + ids.length) % ids.length];
}

export const diskArea = (a: AircraftSpec) => Math.PI * a.rotorRadius ** 2;

export const GRAVITY = 9.81;
export const AIR_DENSITY = 1.225;
export const DISK_AREA = Math.PI * AIRCRAFT.rotorRadius ** 2;

/** Rotor RPM bands, in percent of nominal. */
export const RPM = {
  lowStall: 75, // around this the rotor progressively stalls
  lowWarn: 90,
  highWarn: 110,
  overspeed: 115, // structural damage accumulates above this
} as const;

export const MS_TO_KT = 1.943844;
export const M_TO_FT = 3.28084;
export const MS_TO_FPM = 196.8504;
