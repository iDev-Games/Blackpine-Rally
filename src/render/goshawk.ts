import { smoothstep, type V3 } from '../core/math';
import type { Design, Extras, Outline, P3 } from './design';
import { Sheet } from './livery';

/**
 * The Goshawk T5: a short, square coupe with box arches, a deep bib under the nose, six lamps, a high one-piece wing and its radiators in the tail. White and yellow. Heights above the ground, metres.
 */
const S = (z: number, sill: number[], low: number[], mid: number[], belt: P3, edge: P3, inner: P3, top: P3): P3[] => [[0, sill[1], z], [sill[0], sill[1], sill[2] ?? z], [low[0], low[1], low[2] ?? z], [mid[0], mid[1], mid[2] ?? z], belt, edge, inner, top];
const CAGE: P3[][] = [
  S(1.93, [0.74, 0.27, 1.92], [0.79, 0.40, 1.94], [0.79, 0.57, 1.94], [0.77, 0.755, 1.93], [0.68, 0.815, 1.92], [0.34, 0.825, 1.925], [0, 0.83, 1.93]),
  S(1.87, [0.80, 0.24], [0.835, 0.38], [0.835, 0.58], [0.81, 0.80, 1.86], [0.70, 0.85, 1.86], [0.35, 0.862, 1.86], [0, 0.867, 1.86]),
  S(1.55, [0.82, 0.23], [0.845, 0.40], [0.845, 0.62], [0.815, 0.845, 1.55], [0.71, 0.89, 1.55], [0.355, 0.905, 1.55], [0, 0.91, 1.55]),
  S(1.08, [0.82, 0.23], [0.845, 0.42], [0.845, 0.66], [0.815, 0.885, 1.08], [0.71, 0.935, 1.08], [0.355, 0.953, 1.08], [0, 0.958, 1.08]),
  S(0.80, [0.82, 0.23], [0.845, 0.42], [0.845, 0.68], [0.81, 0.912, 0.79], [0.71, 0.965, 0.81], [0.36, 0.988, 0.85], [0, 0.994, 0.865]),
  S(0.58, [0.82, 0.23], [0.845, 0.42], [0.845, 0.68], [0.81, 0.925, 0.62], [0.71, 0.985, 0.70], [0.37, 1.010, 0.775], [0, 1.018, 0.795]),
  S(0.17, [0.82, 0.23], [0.845, 0.42], [0.845, 0.68], [0.81, 0.935, 0.15], [0.60, 1.292, 0.21], [0.31, 1.323, 0.28], [0, 1.332, 0.30]),
  S(-0.42, [0.82, 0.23], [0.845, 0.42], [0.845, 0.68], [0.81, 0.945, -0.42], [0.605, 1.318, -0.42], [0.31, 1.352, -0.42], [0, 1.360, -0.42]),
  S(-0.92, [0.82, 0.23], [0.85, 0.42], [0.855, 0.68], [0.81, 0.955, -0.94], [0.595, 1.300, -0.90], [0.31, 1.336, -0.90], [0, 1.344, -0.90]),
  S(-1.18, [0.82, 0.24], [0.855, 0.42], [0.86, 0.70], [0.81, 0.962, -1.24], [0.575, 1.245, -1.12], [0.30, 1.282, -1.14], [0, 1.290, -1.15]),
  S(-1.66, [0.81, 0.27], [0.85, 0.44], [0.855, 0.70], [0.80, 0.950, -1.66], [0.66, 0.968, -1.67], [0.33, 0.982, -1.70], [0, 0.986, -1.72]),
  S(-1.93, [0.77, 0.32, -1.91], [0.82, 0.44, -1.94], [0.82, 0.62, -1.94], [0.785, 0.88, -1.92], [0.67, 0.922, -1.93], [0.33, 0.932, -1.94], [0, 0.935, -1.945]),
  S(-2.02, [0.72, 0.35, -1.98], [0.78, 0.44, -2.02], [0.78, 0.62, -2.02], [0.75, 0.82, -2.0], [0.65, 0.868, -1.99], [0.32, 0.878, -1.995], [0, 0.88, -2.0]),
];

const WHITE = '#e9e8e3', YEL = '#f0b21c', INK = '#191b1f', RED = '#cf2f27', GREY = '#777b80', GAP = '#08090a', GOLD = '#8d6a14';
const FRONT: Outline = [[0.50, 0.745], [0.735, 0.745], [0.735, 0.625], [0.50, 0.625]], REAR: Outline = [[0.50, 0.785], [0.745, 0.785], [0.745, 0.60], [0.50, 0.60]];
const flip = (p: Outline) => p.map(([a, b]) => [-a, b] as [number, number]);

function paint(d: GPUDevice, k: number, arches: { z: number; h: number; r: number }[]) {
  const s = new Sheet(k), c = s.c; c.fillStyle = WHITE; c.fillRect(0, 0, s.cv.width, s.cv.height);
  for (const v of ['left', 'right'] as const) s.on(v, () => {
    // two yellow bands with fine gold lines, low and at the shoulder; a slashed flag of ink, grey and red over the back pillar
    s.poly([[2.1, 0.70], [2.1, 0.80], [-2.2, 0.80], [-2.2, 0.70]], YEL); for (const h of [0.685, 0.672]) s.line([[2.1, h], [-2.2, h]], 0.005, GOLD);
    s.poly([[2.1, 0.2], [2.1, 0.385], [-2.2, 0.385], [-2.2, 0.2]], YEL); for (const h of [0.40, 0.413]) s.line([[2.1, h], [-2.2, h]], 0.005, GOLD);
    [[INK, -0.86, 0.30], [GREY, -1.16, 0.12], [RED, -1.28, 0.10], [WHITE, -1.38, 0.05], [INK, -1.43, 0.10]].forEach(([col, z, w]) => { const a = z as number, b = a - (w as number); s.poly([[a, 0.82], [b, 0.82], [b - 0.36, 1.45], [a - 0.36, 1.45]], col as string); });
    s.poly([[1.95, 0.81], [1.95, 0.90], [1.18, 0.95], [1.38, 0.81]], INK); s.poly([[1.36, 0.81], [1.16, 0.95], [1.06, 0.955], [1.26, 0.81]], RED);
    // number panel, names, crew
    s.poly([[0.38, 0.42], [0.38, 0.665], [-0.14, 0.665], [-0.14, 0.42]], '#f7f6f2'); s.poly([[0.38, 0.605], [0.38, 0.665], [-0.14, 0.665], [-0.14, 0.605]], INK); s.text('VESPER', 0.12, 0.636, 0.045, WHITE, { font: '800' }); s.text('12', 0.12, 0.512, 0.175, INK, { font: '900' });
    s.text('iDEV GAMES', -0.10, 0.75, 0.066, INK, { stretch: 0.95 }); s.text('NORDLUBE', 1.62, 0.75, 0.05, INK); s.text('GRIPPA', -1.80, 0.75, 0.055, INK); s.text('T5', 1.63, 0.50, 0.12, INK, { font: '900 italic' }); s.text('A. FENN', 0.12, 0.90, 0.034, INK, { font: '700' });
    // shut lines, handle, filler
    s.line([[0.60, 0.94], [0.62, 0.60], [0.58, 0.28], [-0.46, 0.28], [-0.52, 0.55], [-0.52, 0.96]], 0.007, GAP); s.poly([[-0.33, 0.82], [-0.45, 0.82], [-0.45, 0.85], [-0.33, 0.85]], INK); s.line([[1.86, 0.80], [0.60, 0.905]], 0.004, GAP);
    s.disc(-1.50, 0.865, 0.05, GAP); s.disc(-1.50, 0.865, 0.043, '#c9c8c3');
    s.cut(() => { for (const a of arches) s.disc(a.z, a.h, a.r, '#000'); });
  });
  s.on('top', () => {
    // the same flag across the bonnet, a yellow edge to the roof
    for (const m of [-1, 1]) { s.poly([[2.2, m * 0.20], [2.2, m * 0.52], [1.18, m * 0.82], [0.70, m * 0.82], [0.70, m * 0.70]], INK); s.poly([[2.2, m * 0.52], [2.2, m * 0.62], [1.42, m * 0.85], [1.18, m * 0.85], [1.18, m * 0.82]], RED); s.poly([[2.2, m * 0.14], [2.2, m * 0.20], [0.70, m * 0.70], [0.70, m * 0.62]], GREY); s.poly([[0.32, m * 0.62], [0.32, m * 0.52], [-1.2, m * 0.52], [-1.2, m * 0.62]], YEL); }
    s.text('12', -0.42, 0, 0.42, INK, { font: '900', turn: -Math.PI / 2 }); s.text('iDEV', 0.10, 0, 0.12, INK, { turn: Math.PI / 2 }); s.text('GOSHAWK', 1.72, 0, 0.055, INK, { turn: Math.PI / 2 });
    s.line([[1.88, 0], [1.88, 0.70], [0.86, 0.72], [0.80, 0]], 0.007, GAP); s.line([[1.88, 0], [1.88, -0.70], [0.86, -0.72], [0.80, 0]], 0.007, GAP); s.line([[-1.68, -0.66], [-1.68, 0.66]], 0.006, GAP); for (const m of [-1, 1]) s.disc(1.76, m * 0.50, 0.018, '#8b8f94');
    // vents: three wedges in the middle, a row of slots each side
    s.cut(() => { for (const m of [-1, 0, 1]) s.poly([[1.36, m * 0.19 - 0.075], [1.36, m * 0.19 + 0.075], [1.24, m * 0.19 + (m ? m * 0.03 : 0)]], '#000'); for (const m of [-1, 1]) for (let i = 0; i < 6; i++) s.poly([[1.46 - i * 0.055, m * 0.40], [1.44 - i * 0.055, m * 0.56], [1.422 - i * 0.055, m * 0.56], [1.442 - i * 0.055, m * 0.40]], '#000'); });
  });
  s.on('front', () => {
    s.poly([[-1, 0.545], [-1, 0.585], [1, 0.585], [1, 0.545]], YEL); s.poly([[-1, 0.2], [-1, 0.30], [1, 0.30], [1, 0.2]], YEL); s.poly([[-0.79, 0.595], [-0.79, 0.775], [0.79, 0.775], [0.79, 0.595]], INK);
    for (const m of [-1, 1]) { s.poly([[m * 0.74, 0.60], [m * 0.90, 0.60], [m * 0.90, 0.75], [m * 0.755, 0.75]], '#e07a14'); }
    s.cut(() => { s.poly([[-0.485, 0.755], [0.485, 0.755], [0.485, 0.615], [-0.485, 0.615]], '#000'); s.poly([[-0.62, 0.52], [0.62, 0.52], [0.62, 0.40], [-0.62, 0.40]], '#000'); s.poly(FRONT, '#000'); s.poly(flip(FRONT), '#000'); });
  });
  s.on('rear', () => {
    s.poly([[-1, 0.2], [-1, 0.40], [1, 0.40], [1, 0.2]], YEL); s.poly([[-1, 0.56], [-1, 0.59], [1, 0.59], [1, 0.56]], YEL); s.poly([[-0.77, 0.595], [-0.77, 0.795], [0.77, 0.795], [0.77, 0.595]], INK);
    s.poly([[-0.25, 0.44], [-0.25, 0.535], [0.25, 0.535], [0.25, 0.44]], '#f4f3ee'); s.text('GSH 5T', 0, 0.488, 0.075, '#111', { font: '800' }); s.text('GOSHAWK', -0.42, 0.845, 0.05, INK); s.text('T5', 0.60, 0.845, 0.06, RED, { font: '900 italic' }); s.disc(0.62, 0.48, 0.03, RED);
    s.poly(REAR, '#2a0506'); s.poly(flip(REAR), '#2a0506');
  });
  return s.texture(d);
}

/** The pods on the bar: [x, height, z, radius]. */
const PODS: [number, number, number, number][] = [[0.42, 0.70, 2.03, 0.088], [0.275, 0.50, 2.05, 0.088], [0.485, 0.50, 2.04, 0.088]];

function extras({ trim, lip, wing, paint: body, metal, Y }: Extras) {
  const BLK = 0x141619, WHT = 0xe9e8e3, YLW = 0xf0b21c;
  // ---- nose: grille behind the holes, the bib with its black edge
  trim.box([0, Y(0.60), 1.80], [1.5, 0.42, 0.02], { color: 0x07080a }); for (let i = 0; i < 7; i++) trim.box([0, Y(0.625 + i * 0.02), 1.905], [0.97, 0.006, 0.014], { color: 0x25282c }); for (let i = 0; i < 6; i++) trim.box([0, Y(0.41 + i * 0.02), 1.90], [1.24, 0.005, 0.014], { color: 0x1c1f23 });
  const bib = (x: number, t: number): V3 => { const e = smoothstep(0.62, 0.90, Math.abs(x)); return [x, Y(0.395 - 0.165 * t), 1.925 + 0.175 * Math.pow(t, 0.8) - 0.16 * e * (0.4 + 0.6 * t)]; }, N = 28, M = 6, V: V3[] = [], F: number[][] = [];
  for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) V.push(bib(-0.90 + (1.8 * i) / N, j / M)); for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; F.push([a, a + N + 1, a + N + 2, a + 1]); } body.add({ verts: V, faces: F }, { color: WHT, angle: 40 });
  const edge: [number, number][] = [[-0.90, 1.62], [-0.90, 1.93], [-0.72, 2.07], [-0.4, 2.105], [0.4, 2.105], [0.72, 2.07], [0.90, 1.93], [0.90, 1.62]]; lip.plate(edge, 0, 0.022, (p) => [p[0], Y(0.212 + p[2]), p[1]], { color: BLK, mirror: true });
  for (let i = -14; i <= 14; i++) trim.box([i * 0.06, Y(0.236), 2.10 - 0.11 * smoothstep(0.55, 0.9, Math.abs(i * 0.06))], [0.012, 0.012, 0.012], { color: 0x6d7073 });
  // ---- lamp bar and pods
  trim.tube([[-0.62, Y(0.60), 1.99], [0.62, Y(0.60), 1.99]], 0.011, { color: BLK }, 8);
  for (const s of [1, -1]) for (const [x, h, z, r] of PODS) { trim.turnX([[0, -0.085], [r * 0.55, -0.075], [r * 0.95, -0.03], [r * 1.04, 0], [r * 1.04, 0.012], [r * 0.98, 0.014]], 28, { color: BLK, at: (p) => [s * x + p[1], Y(h) + p[2], z + p[0]] }); metal.turnX([[r * 0.98, 0.010], [r * 0.80, -0.012], [r * 0.4, -0.032], [0, -0.038]], 24, { color: 0xdfe3e6, at: (p) => [s * x + p[1], Y(h) + p[2], z + p[0]] }); trim.tube([[s * x, Y(h), z - 0.05], [s * x, Y(0.60), 1.985]], 0.009, { color: BLK }, 6); }
  for (const s of [1, -1]) {
    // black edge along the arches and the box behind the door that feeds the oil cooler
    trim.box([s * 0.868, Y(0.615), -0.665], [0.05, 0.40, 0.20], { color: 0x101215 }); for (let i = 0; i < 6; i++) trim.box([s * 0.895, Y(0.45 + i * 0.066), -0.665], [0.012, 0.012, 0.19], { color: 0x2a2d31 });
    body.round([s * 0.885, Y(0.262), -0.10], [0.13, 0.085, 1.30], 0.025, { color: YLW });
    metal.tube([[s * 0.35, Y(0.35), -2.0], [s * 0.35, Y(0.35), -1.9]], 0.01, { color: 0x55585c }, 6);
  }
  // ---- tail: two radiators behind black mesh, a sump of trim under them
  for (const s of [1, -1]) { trim.round([s * 0.245, Y(0.695), -2.028], [0.44, 0.165, 0.03], 0.012, { color: 0x0b0c0e }); for (let i = 0; i < 9; i++) trim.box([s * 0.245, Y(0.625 + i * 0.0175), -2.047], [0.41, 0.004, 0.008], { color: 0x2d3034 }); }
  trim.box([0, Y(0.355), -1.97], [1.36, 0.10, 0.10], { color: BLK }); trim.tube([[-0.30, Y(1.33), -0.72], [-0.30, Y(1.74), -0.92]], 0.0035, { color: BLK }, 5);
  // ---- the wing: one deep plane on two raked fins, horns at its ends
  const chord = 0.36, o: [number, number][] = [[0, 0.012], [0.10, 0.048], [0.35, 0.072], [0.7, 0.052], [1, 0.030], [1, 0.012], [0.7, 0.016], [0.3, 0.004], [0.08, -0.010]].map(([a, b]) => [-1.66 - a * chord, 1.255 + b + a * 0.085] as [number, number]); wing.plate(o, -0.74, 1.48, (p) => [p[2], Y(p[1]), p[0]], { color: WHT, mirror: true, angle: 45 });
  for (const s of [1, -1]) { wing.plate([[-1.60, 1.225], [-1.66, 1.30], [-1.80, 1.345], [-2.04, 1.375], [-2.065, 1.36], [-2.03, 1.27], [-1.86, 1.245]], 0, 0.035, (p) => [s * 0.735 + (s > 0 ? p[2] : -p[2]), Y(p[1]), p[0]], { color: BLK, mirror: s < 0 }); wing.plate([[-1.50, 0.955], [-1.72, 1.27], [-1.94, 1.29], [-1.93, 0.92]], 0, 0.028, (p) => [s * 0.56 + p[2], Y(p[1]), p[0]], { color: WHT }); }
  wing.box([0, Y(1.352), -2.022], [1.46, 0.022, 0.012], { color: BLK });
}

export const GOSHAWK: Design = {
  cage: CAGE, paint, frontLamp: FRONT, rearLamp: REAR, bulbs: [[0.62, 0.685, 1.89, 0.045], ...PODS.map(([x, h, z, r]): [number, number, number, number] => [x, h, z - 0.004, r * 0.72])], lampZ: () => 1.86, extras, mirror: 0x17191c, flaps: 0x6e2f1c, exhaust: [0.42, 0.315, -2.08],
  wheel: { spokes: 15, width: 0.019, color: 0xe6e5df },
  cabin: { style: 'analog', screen: { h0: 1.018, z0: 0.795, h1: 1.332, z1: 0.30, dh0: 0.033, dz0: 0.095, dh1: 0.040, dz1: 0.09, w0: 0.71, w1: 0.60 }, roof: 0.875, tube: 0xcfd0cd, lining: 0xd9dad7, floor: 0x9a9c9e, seat: 0x17181a, belt: 0x202226, headband: 0x3a3c40 },
};
