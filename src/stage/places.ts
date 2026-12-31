import { fbm2, noise2, smoothstep, type V3 } from '../core/math';

/** One run on the map of a place. The seed draws the road; the land belongs to the place. */
export interface Course { name: string; seed: number; length: number; text: string }

/**
 * A corner of the world as pure data and functions (runs in Node): the shape of the land, where a road may go, what it is made of, the light. How it is planted and built is in `render`.
 * Metres, Y up. All places are invented.
 */
export interface Place {
  id: string; name: string; text: string; size: number; courses: Course[];
  /** Height of the land without the road. */ hill: (x: number, z: number, seed: number) => number;
  /** Seed of the land, or null to take the course's (then every course has its own country). */ land: number | null;
  /** May the road run here? */ allow: ((x: number, z: number, seed: number) => boolean) | null;
  /** Where the road starts and which way it sets off. */ start: ((seed: number, course: number) => { x: number; z: number; h: number }) | null;
  /** Heading the road would like to have here, `f` = 0..1 of its length; null = it wanders. */ guide: ((x: number, z: number, f: number, length: number) => number) | null;
  /** Width over which the road's cutting runs out into the land, from the height difference (m): small = cliffs. */ bank: (delta: number) => number;
  /** 0..1 how much standing water and mud there is; how much loose stone lies on the road. */ wet: number; loose: number;
  /** Height of the sea, or null. */ sea: number | null;
  /** An asphalt road with painted edges instead of a loose one. */ tar: boolean;
  /** Height of the snow the plough left beside the road (m), 0 = no winter. Then `wet` is how much bare ice there is. */ snow: number; /** Grip against gravel, for the autopilot's idea of speed. */ grip: number;
  /** 0..1 how far the whole road has turned to deep mud with water in the ruts; how hard it rains. */ soak: number; rain: number;
  /** The menu's picture: metres along the stage where the car stands. */ hero: number;
  /** The car's lights are on; how strong they look here (snow throws them back). */ night: boolean; lamps: number;
  light: { dir: V3; sun: number; env: number; exposure: number; atmosphere: Record<string, unknown>; fog: { density: number; falloff: number; shafts: number; range: number }; saturation: number; temperature: number };
  /** Colours of what flies. */ dust: number; damp: number; clod: number; dustiness: number;
  ambience: { hour: number; weather: number; woods: number };
}

const forest: Place = {
  id: 'blackpine', name: 'Blackpine', size: 2000, land: null, allow: null, start: null, guide: null, wet: 1, loose: 1, sea: null, tar: false, snow: 0, soak: 0, rain: 0, grip: 1, hero: 176, night: false, lamps: 1,
  text: "Narrow forest gravel, damp from the morning's rain. Fast through the pines, then down to the hairpins.",
  courses: [
    { name: 'Blackpine', seed: 7, length: 5200, text: 'Fast through the pines, then down to the hairpins.' },
    { name: 'Cold Creek', seed: 13, length: 3800, text: 'Short and steep: over a hundred metres of height, and no room to be wrong.' },
    { name: 'Sawmill Ridge', seed: 28, length: 4600, text: 'Along the ridge the timber lorries use. One flowing bend after another.' },
    { name: 'The Long Timber', seed: 41, length: 6000, text: 'Six kilometres without a rest.' },
  ],
  hill: (x, z, s) => { const a = fbm2(x / 620, z / 620, 3, s + 1), b = fbm2(x / 170, z / 170, 3, s + 7); return 20 + Math.pow(a, 1.4) * 150 + (b - 0.5) * 26; },
  bank: (delta) => 5 + Math.min(16, Math.abs(delta) * 1.7),
  light: {
    dir: [0.62, 0.42, 0.5], sun: 2.3, env: 1.5, exposure: 1.06, saturation: 1.04, temperature: 0.08, fog: { density: 0.0016, falloff: 0.016, shafts: 1.5, range: 260 },
    atmosphere: { night: 0, overcast: 0.32, fog: 1.5, rain: 0, skyTop: [0.2, 0.29, 0.42], skyHorizon: [0.6, 0.64, 0.66], sunColor: [3.3, 2.75, 2.05], ambient: [0.95, 1, 1.02], ambientStrength: 0.8, cloudTint: [0.95, 0.95, 0.97], cloudCover: 0.2 },
  },
  dust: 0xa8967a, damp: 0x7d6b55, clod: 0x3a2c1f, dustiness: 0.35, ambience: { hour: 8, weather: 0.08, woods: 1 },
};

/** Where the water meets the land: x of the shore at z. The sea lies towards +x, on the left of a car that drives north (+z). */
export const shore = (z: number, s: number) => 1330 + 330 * (noise2(z / 430, 2.7, s + 3) - 0.5) + 110 * (noise2(z / 150, 6.1, s + 4) - 0.5) + 26 * (noise2(z / 42, 1.9, s + 5) - 0.5);
const VESPER = 21, SEA = 6;
const vesper: Place = {
  id: 'vesper', name: 'Porto Vesper', size: 2000, land: VESPER, wet: 0, loose: 1.15, sea: SEA, tar: false, snow: 0, soak: 0, rain: 0, grip: 1, hero: 150, night: true, lamps: 1,
  text: 'A dry gravel road cut into the cliffs, by moonlight. Stone walls on one side, rock on the other, the sea far below.',
  courses: [
    { name: 'Lighthouse Road', seed: 3, length: 3600, text: 'Along the cliff edge from the harbour to the headland.' },
    { name: 'Capo Nero', seed: 11, length: 4300, text: 'Out along the water and home over the hill.' },
    { name: 'The Terraces', seed: 24, length: 4800, text: 'Hairpin after hairpin through the old terraces.' },
    { name: 'Vesper by Night', seed: 38, length: 5600, text: 'The long one. All of it, in the dark.' },
  ],
  hill: (x, z, s) => {
    const e = shore(z, s) - x, ridge = fbm2(x / 210, z / 210, 4, s + 11), small = fbm2(x / 60, z / 60, 3, s + 12);
    if (e < 0) return SEA - 1.5 - Math.min(26, -e * 0.32);
    // a cliff, a sloping shelf the road can use, then the mountain
    const cliff = smoothstep(0, 34 + 24 * noise2(z / 90, 5.5, s + 13), e) * (13 + 15 * noise2(z / 170, 8.8, s + 14)), shelf = 0.17 * Math.min(e, 130), high = 0.42 * Math.max(0, e - 110) * (0.55 + 0.75 * ridge);
    return SEA - 1.5 + cliff + shelf + Math.min(high, 170 + 60 * ridge) + (small - 0.5) * 13 * smoothstep(20, 90, e);
  },
  allow: (x, z) => { const e = shore(z, VESPER) - x; return e > 38 && e < 470; },
  // out along the water, back higher up, and on the long ones out once more
  guide: (x, z, f, length) => { const lanes = length > 4000 ? 3 : 2, k = Math.min(lanes - 1, Math.floor(f * lanes)), e = shore(z, VESPER) - x, off = Math.max(-1, Math.min(1, ([78, 225, 375][k] - e) / 80)) * 0.95; return k % 2 ? Math.PI + off : -off; },
  start: () => ({ x: shore(170, VESPER) - 74, z: 170, h: 0 }),
  bank: (delta) => (delta > 0 ? 1.4 + Math.min(9, delta * 0.42) : 2.2 + Math.min(12, -delta * 0.8)),
  light: {
    dir: [0.62, 0.36, 0.74], sun: 220, env: 1.4, exposure: 1.32, saturation: 0.94, temperature: -0.03, fog: { density: 0.0011, falloff: 0.02, shafts: 0.5, range: 260 },
    atmosphere: { night: 0, overcast: 0, fog: 0.5, rain: 0, skyTop: [0.004, 0.009, 0.024], skyHorizon: [0.022, 0.037, 0.070], sunColor: [0.0072, 0.0086, 0.0112], ambient: [0.5, 0.66, 1.0], ambientStrength: 0.55, cloudTint: [0.05, 0.07, 0.11], cloudCover: -0.2 },
  },
  dust: 0xb9a688, damp: 0xa3917a, clod: 0x6b5a45, dustiness: 0.8, ambience: { hour: 23, weather: 0.05, woods: 0.25 },
};

const snow: Place = {
  id: 'kaldmyr', name: 'Kaldmyr', size: 2000, land: null, allow: null, start: null, guide: null, wet: 1, loose: 1, sea: null, tar: false, snow: 0.72, soak: 0, rain: 0, grip: 0.8, hero: 176, night: true, lamps: 0.2,
  text: 'Packed snow and blue ice between the banks the plough left, in the last light of a winter afternoon. Studded tyres.',
  courses: [
    { name: 'Kaldmyr', seed: 26, length: 4600, text: 'Over the frozen bog and into the trees.' },
    { name: 'Nattbekk', seed: 10, length: 3700, text: 'Short, narrow, and never straight.' },
    { name: 'Wolf Hill', seed: 5, length: 5000, text: 'Up one side of the hill and down the other.' },
    { name: 'The Long Ice', seed: 29, length: 6000, text: 'The fast one. Lean on the banks if you dare.' },
  ],
  hill: (x, z, s) => { const a = fbm2(x / 700, z / 700, 3, s + 1), b = fbm2(x / 200, z / 200, 3, s + 7); return 20 + Math.pow(a, 1.5) * 105 + (b - 0.5) * 22; },
  bank: (delta) => 6 + Math.min(18, Math.abs(delta) * 2),
  light: {
    dir: [0.62, 0.16, 0.74], sun: 9, env: 1.25, exposure: 1.42, saturation: 0.86, temperature: 0.07, fog: { density: 0.0024, falloff: 0.02, shafts: 0.6, range: 260 },
    atmosphere: { night: 0, overcast: 0, fog: 0.9, rain: 0, skyTop: [0.022, 0.058, 0.145], skyHorizon: [0.32, 0.32, 0.385], sunColor: [0.034, 0.022, 0.019], ambient: [0.92, 0.95, 1.0], ambientStrength: 0.55, cloudTint: [0.34, 0.30, 0.38], cloudCover: -0.05 },
  },
  dust: 0xe6eef8, damp: 0xd6e0ee, clod: 0xdfe8f2, dustiness: 0.9, ambience: { hour: 17, weather: 0.05, woods: 0.15 },
};

/** The gorge: x of the river at z. The road climbs along the flank on its -x side; the wall across the water is another mountain. */
export const river = (z: number, s: number) => 1250 + 250 * (noise2(z / 520, 2.7, s + 3) - 0.5) + 95 * (noise2(z / 165, 6.1, s + 4) - 0.5) + 20 * (noise2(z / 45, 1.9, s + 5) - 0.5);
const GRIGIO = 34;
const pass: Place = {
  id: 'grigio', name: 'Passo Grigio', size: 2000, land: GRIGIO, wet: 0.8, loose: 0, sea: null, tar: true, snow: 0, soak: 0, rain: 0, grip: 1.08, hero: 150, night: false, lamps: 1,
  text: 'An old mountain road after rain: black tarmac, white lines, stone walls, and cloud drifting up out of the gorge.',
  courses: [
    { name: 'Passo Grigio', seed: 27, length: 4200, text: 'Along the lip of the gorge and up into the larches.' },
    { name: 'The Old Wall', seed: 16, length: 3600, text: 'Blind bends between the rock and the parapet.' },
    { name: 'Larch Hairpins', seed: 37, length: 4900, text: 'Up, and round, and up again.' },
    { name: 'Over the Top', seed: 25, length: 5700, text: 'Every metre of the pass, both ways round.' },
  ],
  hill: (x, z, s) => {
    const e = river(z, s) - x, ridge = fbm2(x / 230, z / 230, 4, s + 11), small = fbm2(x / 62, z / 62, 3, s + 12), soft = (v: number, m: number) => m * (1 - Math.exp(-v / m));
    if (e < 0) { const f = -e; return 20 + soft(Math.max(0, f - 22) * (0.75 + 1.1 * ridge), 330) + (small - 0.5) * 26 * smoothstep(20, 90, f); }
    const cliff = smoothstep(4, 50 + 30 * noise2(z / 95, 5.5, s + 13), e) * (52 + 34 * noise2(z / 190, 8.8, s + 14)), shelf = 0.2 * Math.min(e, 420), high = soft(Math.max(0, e - 400) * (0.4 + 1.3 * ridge), 260);
    return 20 + cliff + shelf + high + (small - 0.5) * 17 * smoothstep(20, 90, e);
  },
  allow: (x, z) => { const e = river(z, GRIGIO) - x; return e > 58 && e < 500; },
  guide: (x, z, f, length) => { const lanes = length > 4000 ? 3 : 2, k = Math.min(lanes - 1, Math.floor(f * lanes)), e = river(z, GRIGIO) - x, off = Math.max(-1, Math.min(1, ([92, 240, 395][k] - e) / 80)) * 0.95; return k % 2 ? Math.PI + off : -off; },
  start: () => ({ x: river(170, GRIGIO) - 92, z: 170, h: 0 }),
  bank: (delta) => (delta > 0 ? 2.0 + Math.min(8, delta * 0.38) : 2.2 + Math.min(11, -delta * 0.7)),
  light: {
    dir: [0.5, 0.62, 0.45], sun: 0.8, env: 1.6, exposure: 1.1, saturation: 0.93, temperature: -0.02, fog: { density: 0.0020, falloff: 0.012, shafts: 0.25, range: 300 },
    atmosphere: { night: 0, overcast: 0.85, fog: 1.25, rain: 0, skyTop: [0.52, 0.57, 0.63], skyHorizon: [0.80, 0.84, 0.88], sunColor: [1.5, 1.5, 1.5], ambient: [0.96, 1, 1.04], ambientStrength: 0.95, cloudTint: [1.0, 1.02, 1.05], cloudCover: 0.35 },
  },
  dust: 0xb4bcc2, damp: 0xb4bcc2, clod: 0x4a4238, dustiness: 0, ambience: { hour: 10, weather: 0.25, woods: 0.5 },
};

/** Where the table hills stand: above 0.52 their foot begins, at 0.66 is the broken edge. The road keeps to the plain between them. */
const table = (x: number, z: number, s: number) => fbm2(x / 300, z / 300, 3, s + 5) + 0.05 * (fbm2(x / 90, z / 90, 3, s + 2) - 0.5);

/** Red earth, dry gold grass and flat hills. Wide, fast, rough, and nothing to lean on when it goes wrong but a termite mound. */
const savanna: Place = {
  id: 'marabou', name: 'Marabou Plains', size: 2000, land: null, allow: (x, z, s) => table(x, z, s) < 0.57, start: null, guide: null, wet: 0, loose: 1.3, sea: null, tar: false, snow: 0, soak: 0, rain: 0, grip: 0.98, hero: 150, night: false, lamps: 1,
  text: 'Red earth under a wide sky. Long fast stretches between the acacias, sudden crests, stones the size of a wheel, and your own dust behind you.',
  courses: [
    { name: 'Marabou Plains', seed: 15, length: 4800, text: 'Flat out across the plain and round the first of the table hills.' },
    { name: 'Dry River', seed: 24, length: 3800, text: 'Down into the old river bed and out the other side.' },
    { name: 'Termite Alley', seed: 21, length: 5400, text: 'The mounds are taller than the car, and harder.' },
    { name: 'The Long Dust', seed: 15, length: 6400, text: 'The longest road in the game. Look after the tyres.' },
  ],
  hill: (x, z, s) => {
    const roll = fbm2(x / 420, z / 420, 3, s + 1), small = fbm2(x / 90, z / 90, 3, s + 2), m = table(x, z, s);
    // table hills: a long foot, a steep broken edge, a flat top
    return 26 + (roll - 0.5) * 62 + (small - 0.5) * 9 + 14 * smoothstep(0.52, 0.64, m) + 30 * smoothstep(0.63, 0.68, m);
  },
  bank: (delta) => 12 + Math.min(34, Math.abs(delta) * 4.2),
  light: {
    dir: [0.70, 0.40, -0.42], sun: 3.0, env: 1.25, exposure: 0.98, saturation: 0.96, temperature: 0.05, fog: { density: 0.0011, falloff: 0.014, shafts: 1.0, range: 300 },
    atmosphere: { night: 0, overcast: 0, fog: 0.75, rain: 0, skyTop: [0.08, 0.21, 0.50], skyHorizon: [0.62, 0.66, 0.70], sunColor: [3.3, 2.65, 1.85], ambient: [1.0, 0.98, 0.96], ambientStrength: 0.7, cloudTint: [1.0, 0.97, 0.93], cloudCover: -0.12 },
  },
  dust: 0xc4977a, damp: 0xa8704e, clod: 0x7a3c20, dustiness: 1, ambience: { hour: 16, weather: 0.02, woods: 0.2 },
};

/** Late autumn in a dark wood, and it has rained for a week. Deep ruts full of brown water, mossy banks, ferns, people in waterproofs behind the tape. */
const mire: Place = {
  id: 'dunmire', name: 'Dunmire Forest', size: 2000, land: null, allow: null, start: null, guide: null, wet: 1, loose: 0.8, sea: null, tar: false, snow: 0, soak: 1, rain: 0.8, grip: 0.97, hero: 176, night: false, lamps: 0.05,
  text: 'Dark spruce, moss and bracken, and rain that will not stop. The ruts are deep and full of water: stay in them for grip, or climb out and be brave.',
  courses: [
    { name: 'Dunmire', seed: 13, length: 4600, text: 'In under the old spruces and through the worst of the mud.' },
    { name: 'Wetherfold', seed: 19, length: 3700, text: 'Short, narrow and never dry.' },
    { name: 'Black Sluice', seed: 40, length: 5200, text: 'Down to the drains, where the water stands across the road.' },
    { name: 'The Long Rain', seed: 53, length: 6200, text: 'Six kilometres of it. The wipers stay on.' },
  ],
  hill: (x, z, s) => { const a = fbm2(x / 560, z / 560, 3, s + 1), b = fbm2(x / 150, z / 150, 3, s + 7); return 20 + Math.pow(a, 1.4) * 105 + (b - 0.5) * 24; },
  bank: (delta) => 4 + Math.min(15, Math.abs(delta) * 1.6),
  light: {
    dir: [0.45, 0.78, 0.42], sun: 0.7, env: 1.75, exposure: 1.34, saturation: 1.0, temperature: -0.02, fog: { density: 0.0046, falloff: 0.012, shafts: 0.15, range: 260 },
    atmosphere: { night: 0, overcast: 1, fog: 1.6, rain: 0, skyTop: [0.40, 0.44, 0.48], skyHorizon: [0.56, 0.61, 0.62], sunColor: [1.2, 1.25, 1.25], ambient: [0.94, 1, 1.0], ambientStrength: 0.85, cloudTint: [0.72, 0.75, 0.78], cloudCover: 0.5 },
  },
  dust: 0x8d8778, damp: 0x7a6b58, clod: 0x33261b, dustiness: 0, ambience: { hour: 15, weather: 0.8, woods: 1 },
};

export const PLACES: Record<string, Place> = { blackpine: forest, vesper, kaldmyr: snow, grigio: pass, marabou: savanna, dunmire: mire };
/** The place in play. Chosen once, before anything is built. */
export const PLACE: Place = { ...forest };
export function selectPlace(id: string) { Object.assign(PLACE, PLACES[id] ?? forest); }
