import { lerp, smoothstep, type V3 } from '../core/math';
import type { Design, Extras, Outline, P3 } from './design';
import { Sheet } from './livery';

/**
 * The Merlin R4: a rounded four-door saloon from the nineties with a scoop in the bonnet, another on the roof and a tall blade on the boot. Blue with a lime flash, gold wheels.
 * Heights above the ground, metres.
 */
const S = (z: number, sill: number[], low: number[], mid: number[], belt: P3, edge: P3, inner: P3, top: P3): P3[] => [[0, sill[1], z], [sill[0], sill[1], sill[2] ?? z], [low[0], low[1], low[2] ?? z], [mid[0], mid[1], mid[2] ?? z], belt, edge, inner, top];
const CAGE: P3[][] = [
  S(1.97, [0.70, 0.24, 1.93], [0.77, 0.36, 1.975], [0.765, 0.54, 1.96], [0.72, 0.685, 1.905], [0.60, 0.745, 1.915], [0.30, 0.768, 1.955], [0, 0.774, 1.965]),
  S(1.86, [0.80, 0.23, 1.82], [0.85, 0.37, 1.80], [0.845, 0.56, 1.79], [0.795, 0.722, 1.77], [0.655, 0.778, 1.80], [0.33, 0.802, 1.85], [0, 0.810, 1.86]),
  S(1.57, [0.82, 0.23], [0.858, 0.40], [0.858, 0.62], [0.812, 0.800, 1.55], [0.685, 0.848, 1.57], [0.35, 0.872, 1.58], [0, 0.879, 1.585]),
  S(1.16, [0.82, 0.23], [0.856, 0.42], [0.858, 0.66], [0.812, 0.872, 1.16], [0.69, 0.920, 1.16], [0.35, 0.946, 1.17], [0, 0.953, 1.18]),
  S(0.86, [0.82, 0.23], [0.850, 0.42], [0.855, 0.68], [0.810, 0.905, 0.85], [0.70, 0.957, 0.88], [0.36, 0.986, 0.935], [0, 0.993, 0.95]),
  S(0.65, [0.82, 0.23], [0.850, 0.42], [0.855, 0.68], [0.808, 0.922, 0.69], [0.70, 0.982, 0.78], [0.37, 1.012, 0.865], [0, 1.020, 0.885]),
  S(0.17, [0.82, 0.23], [0.850, 0.42], [0.855, 0.68], [0.808, 0.938, 0.15], [0.585, 1.318, 0.08], [0.31, 1.358, 0.165], [0, 1.368, 0.19]),
  S(-0.42, [0.82, 0.23], [0.850, 0.42], [0.855, 0.68], [0.808, 0.952, -0.42], [0.590, 1.345, -0.42], [0.31, 1.390, -0.42], [0, 1.398, -0.42]),
  S(-0.94, [0.82, 0.23], [0.858, 0.42], [0.860, 0.68], [0.810, 0.966, -0.98], [0.572, 1.316, -0.92], [0.30, 1.364, -0.93], [0, 1.372, -0.93]),
  S(-1.22, [0.82, 0.24], [0.862, 0.42], [0.862, 0.70], [0.812, 0.975, -1.34], [0.545, 1.246, -1.17], [0.29, 1.292, -1.21], [0, 1.300, -1.22]),
  S(-1.64, [0.81, 0.27], [0.855, 0.44], [0.852, 0.70], [0.790, 0.968, -1.64], [0.645, 1.002, -1.60], [0.33, 1.018, -1.645], [0, 1.022, -1.66]),
  S(-1.92, [0.76, 0.32, -1.89], [0.825, 0.44, -1.93], [0.82, 0.64, -1.92], [0.765, 0.915, -1.88], [0.64, 0.980, -1.895], [0.32, 0.998, -1.915], [0, 1.001, -1.92]),
  S(-2.03, [0.69, 0.35, -1.98], [0.765, 0.44, -2.03], [0.76, 0.62, -2.02], [0.71, 0.82, -1.975], [0.60, 0.900, -1.955], [0.30, 0.918, -1.965], [0, 0.921, -1.97]),
];

const BLUE = '#123b88', LIME = '#cfe32e', INK = '#0f1114', PALE = '#eef0ec', GAP = '#050a18', AMBER = '#e0701a';
const FRONT: Outline = [[0.395, 0.735], [0.56, 0.732], [0.715, 0.700], [0.745, 0.655], [0.715, 0.612], [0.56, 0.600], [0.405, 0.605]], REAR: Outline = [[0.44, 0.865], [0.70, 0.845], [0.735, 0.79], [0.735, 0.715], [0.44, 0.705]];
const flip = (p: Outline) => p.map(([a, b]) => [-a, b] as [number, number]);
/** A smooth closed outline through a few points. */
function smooth(p: Outline, n = 10): Outline { const o: Outline = [], K = p.length; for (let i = 0; i < K; i++) { const [a, b, c, d] = [p[(i + K - 1) % K], p[i], p[(i + 1) % K], p[(i + 2) % K]]; for (let j = 0; j < n; j++) { const t = j / n, f = (q: 0 | 1) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t); o.push([f(0), f(1)]); } } return o; }

function paint(d: GPUDevice, k: number, arches: { z: number; h: number; r: number }[]) {
  const s = new Sheet(k), c = s.c; c.fillStyle = BLUE; c.fillRect(0, 0, s.cv.width, s.cv.height);
  for (const v of ['left', 'right'] as const) s.on(v, () => {
    // the flash: a round head low on the front door that sweeps up and back to a point under the rear window
    s.poly(smooth([[0.10, 0.315], [0.44, 0.345], [0.645, 0.46], [0.625, 0.625], [0.40, 0.765], [0.02, 0.855], [-0.50, 0.915], [-1.02, 0.945], [-0.70, 0.865], [-0.36, 0.735], [-0.17, 0.59], [-0.18, 0.45], [-0.34, 0.345]]), LIME);
    s.text('4', 0.20, 0.555, 0.25, BLUE, { font: '900 italic' }); s.text('MERLIN', -0.53, 0.53, 0.082, LIME, { stretch: 0.92 }); s.text('iDEV GAMES', -0.53, 0.42, 0.046, PALE); s.text('NORDLUBE', 1.62, 0.685, 0.04, PALE); s.text('GRIPPA', -1.79, 0.70, 0.045, PALE); s.text('J. MARSH', -0.60, 0.925, 0.028, PALE, { font: '700' });
    // two doors a side
    s.line([[0.655, 0.95], [0.69, 0.60], [0.63, 0.285], [-0.19, 0.285], [-0.21, 0.60], [-0.20, 0.96]], 0.006, GAP); s.line([[-0.21, 0.285], [-0.70, 0.285], [-0.86, 0.46], [-0.98, 0.72], [-1.04, 0.97]], 0.006, GAP);
    for (const z of [-0.06, -0.86]) { s.poly([[z + 0.065, 0.835], [z - 0.065, 0.84], [z - 0.065, 0.875], [z + 0.065, 0.87]], INK); } s.line([[1.77, 0.735], [1.55, 0.812], [0.66, 0.915]], 0.004, GAP); s.line([[-1.62, 0.955], [-1.90, 0.90]], 0.004, GAP);
    s.poly([[0.80, 0.735], [0.72, 0.735], [0.72, 0.765], [0.80, 0.765]], AMBER); s.disc(-1.42, 0.85, 0.052, GAP); s.disc(-1.42, 0.85, 0.046, '#143f90'); s.line([[2.0, 0.555], [1.60, 0.56]], 0.004, GAP);
    s.poly([[1.96, 0.445], [1.76, 0.445], [1.76, 0.505], [1.96, 0.505]], AMBER);
    s.cut(() => { for (const a of arches) s.disc(a.z, a.h, a.r, '#000'); });
  });
  s.on('top', () => {
    s.poly(smooth([[1.98, -0.36], [1.98, 0.36], [1.80, 0.385], [1.48, 0.42], [1.44, 0.30], [1.44, -0.30], [1.48, -0.42], [1.80, -0.385]]), LIME); s.text('MERLIN', 1.64, 0, 0.085, BLUE, { turn: Math.PI / 2 });
    s.line([[1.90, 0], [1.88, 0.40], [1.80, 0.665], [0.94, 0.70], [0.86, 0]], 0.006, GAP); s.line([[1.90, 0], [1.88, -0.40], [1.80, -0.665], [0.94, -0.70], [0.86, 0]], 0.006, GAP); s.line([[-1.68, -0.63], [-1.68, 0.63]], 0.006, GAP); for (const m of [-1, 1]) { s.line([[0.14, m * 0.575], [-1.0, m * 0.56]], 0.005, GAP); s.disc(1.76, m * 0.53, 0.016, '#a8adb2'); }
    s.text('4', -0.62, 0, 0.42, LIME, { font: '900 italic', turn: -Math.PI / 2 }); s.text('iDEV', -1.79, 0, 0.09, PALE, { turn: -Math.PI / 2 });
    s.cut(() => { for (const m of [-1, 1]) for (let i = 0; i < 3; i++) s.poly([[1.25 - i * 0.045, m * 0.36], [1.23 - i * 0.045, m * 0.56], [1.205 - i * 0.045, m * 0.56], [1.225 - i * 0.045, m * 0.36]], '#000'); });
  });
  s.on('front', () => {
    s.poly(smooth([[-0.36, 0.72], [-0.36, 0.86], [0.36, 0.86], [0.36, 0.72]], 1), LIME); s.poly([[-0.34, 0.235], [-0.36, 0.315], [0.36, 0.315], [0.34, 0.235]], LIME);
    s.line([[-0.80, 0.572], [0.80, 0.572]], 0.005, GAP); for (const m of [-1, 1]) { s.poly([[m * 0.735, 0.445], [m * 0.90, 0.445], [m * 0.90, 0.505], [m * 0.735, 0.505]], AMBER); s.poly([[m * 0.735, 0.34], [m * 0.9, 0.34], [m * 0.9, 0.415], [m * 0.735, 0.415]], INK); }
    s.cut(() => { s.poly(smooth([[-0.33, 0.722], [0.33, 0.722], [0.365, 0.665], [0.33, 0.612], [-0.33, 0.612], [-0.365, 0.665]], 6), '#000'); s.poly([[-0.40, 0.515], [0.40, 0.515], [0.44, 0.35], [-0.44, 0.35]], '#000'); for (const m of [-1, 1]) s.disc(m * 0.585, 0.442, 0.102, '#000'); s.poly(FRONT, '#000'); s.poly(flip(FRONT), '#000'); });
  });
  s.on('rear', () => {
    s.poly([[-1, 0.2], [-1, 0.36], [1, 0.36], [1, 0.2]], INK); s.line([[-0.8, 0.60], [0.8, 0.60]], 0.005, GAP); s.poly([[-0.40, 0.655], [-0.40, 0.845], [0.40, 0.845], [0.40, 0.655]], '#0f3376'); s.line([[-0.66, 0.985], [-0.66, 0.665], [0.66, 0.665], [0.66, 0.985]], 0.006, GAP);
    s.poly([[-0.25, 0.69], [-0.25, 0.785], [0.25, 0.785], [0.25, 0.69]], '#f1cf2a'); s.text('MRL 4R', 0, 0.738, 0.075, '#111', { font: '800' }); s.text('MERLIN', -0.40, 0.905, 0.045, PALE); s.text('R4', 0.45, 0.905, 0.055, LIME, { font: '900 italic' }); s.poly([[-0.60, 0.43], [-0.60, 0.53], [0.60, 0.53], [0.60, 0.43]], LIME); s.text('iDEV GAMES', 0, 0.48, 0.07, BLUE); s.disc(-0.69, 0.48, 0.03, '#c3191d');
    s.poly(REAR, '#2a0506'); s.poly(flip(REAR), '#2a0506');
  });
  return s.texture(d);
}

const FOG: [number, number, number, number] = [0.585, 0.442, 1.955, 0.088];

function extras({ trim, lip, wing, paint: body, metal, Y }: Extras) {
  const BLK = 0x131518, BLU = 0x123b88, DEEP = 0x07080a;
  // ---- nose: what is behind the openings, the grille, the fog lamps in their cups, a blue chin
  trim.box([0, Y(0.50), 1.80], [1.44, 0.52, 0.02], { color: DEEP }); for (let i = 0; i < 5; i++) trim.box([0, Y(0.627 + i * 0.021), 1.925 - 0.004 * i], [0.70, 0.005, 0.012], { color: 0x2a2d31 }); for (let i = -10; i <= 10; i++) trim.box([i * 0.034, Y(0.667), 1.918], [0.003, 0.108, 0.010], { color: 0x24272b });
  for (let i = 0; i < 9; i++) trim.box([0, Y(0.36 + i * 0.018), 1.935], [0.87, 0.004, 0.012], { color: 0x202327 }); trim.box([0, Y(0.44), 1.90], [0.84, 0.15, 0.02], { color: 0x101214 });
  metal.turnX(Array.from({ length: 9 }, (_, i) => [Math.sin((i / 16) * Math.PI) * 0.030, Math.cos((i / 16) * Math.PI) * 0.008] as [number, number]).reverse(), 20, { color: 0xb9bec4, at: (p) => [p[1] * 1.7, Y(0.667) + p[2] * 0.95, 1.945 + p[0]] });
  for (const s of [1, -1]) { const [x, h, z, r] = FOG; trim.turnX([[r * 0.3, -0.09], [r * 0.95, -0.05], [r * 1.10, -0.012], [r * 1.14, 0.004], [r * 1.02, 0.006]], 30, { color: BLK, at: (p) => [s * x + p[1], Y(h) + p[2], z + p[0]] }); metal.turnX([[r * 1.0, 0.0], [r * 0.80, -0.018], [r * 0.4, -0.036], [0, -0.042]], 26, { color: 0xe3e7ea, at: (p) => [s * x + p[1], Y(h) + p[2], z + p[0]] }); }
  const N = 26, V: V3[] = [], F: number[][] = [], chin = (x: number, t: number): V3 => { const e = smoothstep(0.35, 0.86, Math.abs(x)); return [x, Y(lerp(0.275, 0.205, t)), 1.965 + 0.045 * t - 0.17 * e * e]; }; for (let j = 0; j <= 3; j++) for (let i = 0; i <= N; i++) V.push(chin(-0.80 + (1.6 * i) / N, j / 3)); for (let j = 0; j < 3; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; F.push([a, a + N + 1, a + N + 2, a + 1]); } body.add({ verts: V, faces: F }, { color: BLU, angle: 45 });
  lip.plate([[-0.82, 1.62], [-0.82, 1.80], [-0.62, 1.945], [-0.3, 2.012], [0.3, 2.012], [0.62, 1.945], [0.82, 1.80], [0.82, 1.62]], 0, 0.018, (p) => [p[0], Y(0.190 + p[2]), p[1]], { color: BLK, mirror: true });
  // ---- scoops: a moulded hump with a dark mouth
  const scoop = (z0: number, z1: number, half: number, base: (z: number) => number, high: number) => {
    const A = 12, B = 14, vs: V3[] = [], fs: number[][] = []; for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { const u = (i / A) * 2 - 1, t = j / B, z = lerp(z0, z1, t), w = half * (1 - 0.22 * t * t), rise = high * (1 - smoothstep(0.15, 1, t) * 0.98) * (1 - 0.10 * (1 - t)), side = 1 - Math.pow(Math.abs(u), 5); vs.push([u * w, Y(base(z)) - 0.006 + rise * side, z - 0.02 * Math.abs(u) ** 3 * (1 - t)]); }
    for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i; fs.push([a, a + 1, a + A + 2, a + A + 1]); } body.add({ verts: vs, faces: fs.map((f) => [...f].reverse()) }, { color: BLU, angle: 60, mirror: true });
    trim.box([0, Y(base(z0)) + high * 0.42, z0 - 0.025], [half * 1.84, high * 0.86, 0.02], { color: 0x030304 }); for (let i = -3; i <= 3; i++) trim.box([i * half * 0.25, Y(base(z0)) + high * 0.42, z0 - 0.010], [0.004, high * 0.8, 0.008], { color: 0x1c1e21 }); body.tube(Array.from({ length: 13 }, (_, i) => { const u = (i / 12) * 2 - 1; return [u * half, Y(base(z0)) - 0.004 + high * 0.90 * (1 - Math.pow(Math.abs(u), 5)), z0 - 0.02 * Math.abs(u) ** 3] as V3; }), 0.007, { color: BLU }, 8);
  };
  scoop(1.20, 0.84, 0.255, (z) => 0.953 + (1.18 - z) * 0.172, 0.058); scoop(0.08, -0.34, 0.185, (z) => 1.386 + 0.012 * smoothstep(0.1, -0.3, z), 0.062);
  for (const s of [1, -1]) {
    // door pillars over the glass, sill, a small lamp by the arch
    const post = (z: number, w: number) => trim.add({ verts: [[0.815, Y(0.952), z + w], [0.815, Y(0.952), z - w], [0.597, Y(1.318), z - w * 0.8 - 0.01], [0.597, Y(1.318), z + w * 0.8 - 0.01]].map(([x, y, q]) => [s * (x - 0.004), y, q] as V3), faces: [s > 0 ? [0, 1, 2, 3] : [3, 2, 1, 0]] }, { color: BLK, angle: 1 }); post(-0.205, 0.036);
    body.round([s * 0.862, Y(0.255), -0.06], [0.085, 0.075, 1.62], 0.025, { color: BLU }); trim.round([s * 0.80, Y(1.012), 0.55], [0.10, 0.075, 0.12], 0.02, { color: BLK });
  }
  // ---- tail
  trim.box([0, Y(0.33), -1.97], [1.30, 0.10, 0.10], { color: BLK }); for (let i = -2; i <= 2; i++) trim.box([i * 0.20, Y(0.29), -1.97], [0.012, 0.10, 0.22], { color: 0x1a1c20 }); trim.tube([[0.25, Y(1.38), -0.90], [0.25, Y(1.78), -1.06]], 0.0035, { color: BLK }, 5);
  // ---- the blade: one plane between two broad uprights that grow out of the boot
  const chord = 0.27, o: [number, number][] = [[0, 0.004], [0.06, 0.022], [0.25, 0.034], [0.6, 0.026], [1, 0.030], [1, 0.020], [0.6, 0.004], [0.2, -0.010], [0.04, -0.010]].map(([a, b]) => [-1.80 - a * chord, 1.245 + b + a * 0.040] as [number, number]); wing.plate(o, -0.70, 1.40, (p) => [p[2], Y(p[1]), p[0]], { color: BLU, mirror: true, angle: 45 });
  for (const s of [1, -1]) { wing.plate([[-1.70, 0.975], [-1.765, 1.10], [-1.785, 1.262], [-1.82, 1.285], [-2.065, 1.325], [-2.08, 1.285], [-2.055, 1.215], [-1.97, 1.15], [-1.91, 0.95]], 0, 0.040, (p) => [s * (0.70 - 0.10 * smoothstep(1.22, 0.98, p[1])) + (s > 0 ? p[2] : -p[2]), Y(p[1]), p[0]], { color: BLU, mirror: s > 0, angle: 40 }); trim.box([s * 0.62, Y(0.985), -1.80], [0.075, 0.012, 0.26], { color: BLK }); }
}

export const MERLIN: Design = {
  cage: CAGE, paint, frontLamp: FRONT, rearLamp: REAR, bulbs: [[0.54, 0.668, 1.85, 0.036], [FOG[0], FOG[1], FOG[2] - 0.012, FOG[3] * 0.72]], lampZ: (x) => 1.835 - 0.10 * smoothstep(0.45, 0.75, x), extras, mirror: 0x14161a, flaps: 0x141518, exhaust: [0.46, 0.315, -2.09],
  wheel: { spokes: 24, width: 0.0115, color: 0xa87f34, pair: 0.36 }, metallic: 0.45, flare: 0.05,
  cabin: { style: 'analog', road: true, screen: { h0: 1.020, z0: 0.885, h1: 1.368, z1: 0.19, dh0: 0.038, dz0: 0.105, dh1: 0.050, dz1: 0.11, w0: 0.70, w1: 0.585 }, roof: 0.96, tube: 0x1a4aa0, lining: 0x153f8e, floor: 0x173f88, seat: 0x17181a, belt: 0x1a1b1e, headband: 0x1a4aa0 },
};
