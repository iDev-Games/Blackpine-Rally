import type { V3 } from '../core/math';

/** The numbers of a car. Everything that drives, draws or sounds like a particular car reads them from here. SI units. */
export interface CarSpec {
  id: string; name: string; mass: number; unsprung: number; inertia: V3; cgHeight: number; axleF: number; axleR: number; track: number; radius: number; wheelInertia: number; maxSteer: number; rackSpeed: number;
  spring: number[]; bump: number[]; rebound: number[]; arb: number[]; droop: number; travelUp: number; stop: number; tyreK: number; tyreC: number;
  idle: number; redline: number; engineInertia: number; /** Full-boost torque curve, [rpm, Nm]. */ torque: [number, number][]; /** Overall ratios (gear x final drive). */ gears: number[]; reverse: number;
  brakeF: number; brakeR: number; handbrake: number; dragArea: number; downF: number; downR: number;
  /** Turbo: seconds to build and to lose boost, the revs between which it wakes up, share of the torque that is there without it. */ lag: [number, number]; spool: [number, number]; offBoost: number;
  /** Share of the drive that goes to the front. */ split: number; /** Seconds without drive in a change up and down. */ change: [number, number];
  /** Sound. */ cylinders: number; /** How close to the limit the autopilot goes with it. */ margin: number;
  /** For the menu. */ blurb: string; engineText: string; driveText: string; boxText: string; sprint: string; top: string;
}

export const KESTREL: CarSpec = {
  id: 'kestrel', name: 'Kestrel RS-R', mass: 1385, unsprung: 32, inertia: [1980, 2120, 560],
  cgHeight: 0.44, axleF: 1.2, axleR: 1.33, track: 1.61, radius: 0.325, wheelInertia: 1.15,
  maxSteer: 0.62, rackSpeed: 5.2,
  spring: [33000, 31000], bump: [3300, 3100], rebound: [4600, 4300], arb: [9000, 15000], droop: 0.125, travelUp: 0.17, stop: 260000,
  tyreK: 215000, tyreC: 1100,
  idle: 1500, redline: 7600, engineInertia: 0.13,
  torque: [[800, 90], [1500, 150], [2500, 300], [3300, 415], [4500, 438], [5500, 430], [6500, 398], [7400, 345], [8200, 250]],
  gears: [15.0, 10.7, 8.1, 6.3, 5.05], reverse: -14,
  brakeF: 2300, brakeR: 1050, handbrake: 2600,
  dragArea: 0.92, downF: 0.6, downR: 0.8,
  lag: [0.32, 0.9], spool: [1700, 3400], offBoost: 0.4, split: 0.43, change: [0.075, 0.11], cylinders: 4, margin: 1,
  blurb: 'Four-wheel-drive turbo hatchback built for loose surfaces.', engineText: '1.6 turbo, anti-lag', driveText: '43 : 57, three limited-slip diffs', boxText: '5-speed sequential', sprint: '4.1 s', top: '180 km/h',
};

/** The wild years: far more engine than chassis. Nothing happens, then everything does. Short, nose-heavy, five cylinders. */
export const GOSHAWK: CarSpec = {
  ...KESTREL, id: 'goshawk', name: 'Goshawk T5', mass: 1265, unsprung: 36, inertia: [1800, 2020, 500],
  axleF: 1.08, axleR: 1.2, track: 1.56, maxSteer: 0.64, rackSpeed: 5,
  spring: [32000, 25000], bump: [3000, 2700], rebound: [4300, 3900], arb: [11000, 7000],
  idle: 1300, redline: 7900, engineInertia: 0.17,
  torque: [[800, 80], [1500, 130], [2500, 210], [3300, 330], [4000, 440], [5000, 478], [5800, 470], [6800, 425], [7700, 360], [8500, 250]],
  gears: [14.4, 10.2, 7.7, 5.9, 4.75], reverse: -13.5, brakeF: 2150, brakeR: 740, handbrake: 2300,
  dragArea: 1.02, downF: 0.55, downR: 1.15,
  lag: [0.52, 0.75], spool: [2300, 4200], offBoost: 0.4, split: 0.56, change: [0.16, 0.19], cylinders: 5, margin: 0.96,
  blurb: 'Short, nose-heavy, from the wildest years of the sport. Keep the revs up or the turbo goes to sleep.', engineText: '2.1 five-cylinder turbo', driveText: '56 : 44, three limited-slip diffs', boxText: '5-speed, H pattern', sprint: '3.9 s', top: '199 km/h',
};

/** The nineties: a road car's shell, a flat four, and a chassis that forgives. Long travel, plenty of torque in the middle. */
export const MERLIN: CarSpec = {
  ...KESTREL, id: 'merlin', name: 'Merlin R4', mass: 1330, unsprung: 34, inertia: [1960, 2110, 520],
  axleF: 1.22, axleR: 1.26, track: 1.52, maxSteer: 0.62, rackSpeed: 5,
  spring: [31000, 27500], bump: [3100, 2850], rebound: [4400, 4050], arb: [12500, 9000], droop: 0.135,
  idle: 1200, redline: 7200, engineInertia: 0.15,
  torque: [[800, 100], [1500, 165], [2500, 320], [3300, 425], [4000, 455], [5000, 430], [6000, 372], [7000, 305], [7800, 200]],
  gears: [14.2, 10.1, 7.6, 5.95, 4.8], reverse: -13.5, brakeF: 2200, brakeR: 950, handbrake: 2500,
  dragArea: 0.94, downF: 0.5, downR: 0.75,
  lag: [0.42, 0.85], spool: [2000, 3600], offBoost: 0.42, split: 0.45, change: [0.13, 0.16], cylinders: 4, margin: 1,
  blurb: 'A family saloon that grew up in the forest. Balanced, honest, happiest a little sideways.', engineText: '2.0 flat-four turbo', driveText: '45 : 55, three limited-slip diffs', boxText: '5-speed, H pattern', sprint: '4.3 s', top: '180 km/h',
};

/** Today: the shortest gear change, the most wing, tyres that never leave the road. Fast without fuss, and hard to upset. */
export const OSPREY: CarSpec = {
  ...KESTREL, id: 'osprey', name: 'Osprey RX', mass: 1360, unsprung: 32, inertia: [1900, 2050, 530],
  axleF: 1.24, axleR: 1.29, track: 1.62, maxSteer: 0.62, rackSpeed: 5.4,
  spring: [34000, 31500], bump: [3400, 3150], rebound: [4700, 4350], arb: [11500, 13500], droop: 0.13,
  idle: 1500, redline: 7800, engineInertia: 0.12,
  torque: [[800, 90], [1500, 160], [2500, 325], [3300, 430], [4500, 446], [5500, 436], [6500, 402], [7400, 352], [8300, 250]],
  gears: [15.2, 11.2, 8.6, 6.75, 5.5, 4.7], reverse: -14, brakeF: 2300, brakeR: 1040, handbrake: 2600,
  dragArea: 0.98, downF: 0.74, downR: 1.04,
  lag: [0.26, 0.9], spool: [1600, 3200], offBoost: 0.45, split: 0.5, change: [0.06, 0.09], cylinders: 4, margin: 1,
  blurb: 'The newest of them. More wing, six short gears, and it goes exactly where you look.', engineText: '1.6 turbo, anti-lag', driveText: '50 : 50, active centre', boxText: '6-speed sequential', sprint: '3.9 s', top: '199 km/h',
};

/** Where it began: a small light coupe, two driven wheels at the back, no turbo and no help. The throttle steers it as much as the wheel does. */
export const LINNET: CarSpec = {
  ...KESTREL, id: 'linnet', name: 'Linnet TC', mass: 1080, unsprung: 32, inertia: [1520, 1680, 420],
  axleF: 1.19, axleR: 1.21, track: 1.50, maxSteer: 0.66, rackSpeed: 5,
  spring: [26000, 22000], bump: [2650, 2300], rebound: [3700, 3200], arb: [14000, 1500], droop: 0.135,
  idle: 1100, redline: 8200, engineInertia: 0.10,
  torque: [[800, 80], [1500, 125], [2500, 165], [3500, 192], [4500, 208], [5500, 220], [6500, 222], [7500, 212], [8300, 196], [9000, 140]],
  gears: [14.0, 10.0, 7.5, 5.95, 4.9], reverse: -13.5, brakeF: 1750, brakeR: 640, handbrake: 1900,
  dragArea: 0.80, downF: 0.12, downR: 0.18,
  lag: [0.1, 0.1], spool: [1e6, 2e6], offBoost: 1, split: 0, change: [0.16, 0.19], cylinders: 4, margin: 0.93,
  blurb: 'No turbo, no wings, no front drive. Turn it in early, then steer with your right foot.', engineText: '2.0 twin-cam, two carburettors', driveText: 'rear wheels, limited-slip diff', boxText: '5-speed, H pattern', sprint: '6.6 s', top: '199 km/h',
};

/** The small one: three cylinders, the shortest wheelbase of the new cars, light enough to forgive a late idea. Less power than the others, and it does not miss it in the mud. */
export const SHRIKE: CarSpec = {
  ...KESTREL, id: 'shrike', name: 'Shrike R3', mass: 1240, unsprung: 31, inertia: [1700, 1830, 480],
  axleF: 1.21, axleR: 1.23, track: 1.60, maxSteer: 0.63, rackSpeed: 5.4,
  spring: [30500, 28000], bump: [3050, 2800], rebound: [4250, 3950], arb: [10500, 12500], droop: 0.14,
  idle: 1450, redline: 7600, engineInertia: 0.11,
  torque: [[800, 90], [1500, 170], [2500, 335], [3200, 398], [4500, 404], [5500, 384], [6500, 342], [7400, 288], [8200, 190]],
  gears: [15.4, 11.1, 8.4, 6.6, 5.25], reverse: -14, brakeF: 1940, brakeR: 790, handbrake: 2350,
  dragArea: 0.90, downF: 0.62, downR: 0.84,
  lag: [0.24, 0.8], spool: [1500, 3000], offBoost: 0.46, split: 0.5, change: [0.065, 0.10], cylinders: 3, margin: 1,
  blurb: 'Small, light and quick to turn. Three cylinders, short gears, and more grip than power.', engineText: '1.5 three-cylinder turbo', driveText: '50 : 50, two limited-slip diffs', boxText: '5-speed sequential', sprint: '4.0 s', top: '174 km/h',
};

export const CARS: Record<string, CarSpec> = { kestrel: KESTREL, goshawk: GOSHAWK, merlin: MERLIN, osprey: OSPREY, linnet: LINNET, shrike: SHRIKE };
/** The car in play. Chosen once, before anything is built. */
export const SPEC: CarSpec = { ...KESTREL };
export function selectCar(id: string) { Object.assign(SPEC, CARS[id] ?? KESTREL); }
