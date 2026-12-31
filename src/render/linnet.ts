import { smoothstep, type V3 } from '../core/math';
import type { Design, Extras, Outline, P3 } from './design';
import { Sheet } from './livery';

/**
 * The Linnet TC: a small two-door saloon from when rally cars were what you drove to work. Upright nose with a dog-bone grille round two lamps, chrome quarter bumpers, four chrome driving lamps, fat bolted-on arches,
 * a lip on the boot. Dark green with a white band. Heights above the ground, metres.
 */
const S = (z: number, sill: number[], low: number[], mid: number[], belt: P3, edge: P3, inner: P3, top: P3): P3[] => [[0, sill[1], z], [sill[0], sill[1], sill[2] ?? z], [low[0], low[1], low[2] ?? z], [mid[0], mid[1], mid[2] ?? z], belt, edge, inner, top];
const CAGE: P3[][] = [
  S(1.95, [0.68, 0.31, 1.92], [0.755, 0.42, 1.94], [0.755, 0.59, 1.955], [0.745, 0.755, 1.96], [0.66, 0.812, 1.95], [0.33, 0.822, 1.955], [0, 0.825, 1.96]),
  S(1.88, [0.75, 0.27], [0.79, 0.41], [0.79, 0.60], [0.775, 0.805, 1.88], [0.68, 0.852, 1.88], [0.34, 0.868, 1.88], [0, 0.873, 1.88]),
  S(1.55, [0.78, 0.25], [0.805, 0.42], [0.805, 0.64], [0.785, 0.852, 1.55], [0.69, 0.892, 1.55], [0.345, 0.912, 1.55], [0, 0.918, 1.55]),
  S(1.08, [0.79, 0.25], [0.810, 0.42], [0.810, 0.67], [0.790, 0.890, 1.08], [0.70, 0.930, 1.08], [0.35, 0.950, 1.08], [0, 0.956, 1.08]),
  S(0.80, [0.79, 0.25], [0.810, 0.42], [0.812, 0.68], [0.792, 0.906, 0.79], [0.70, 0.952, 0.81], [0.355, 0.976, 0.85], [0, 0.982, 0.862]),
  S(0.58, [0.79, 0.25], [0.810, 0.42], [0.812, 0.68], [0.795, 0.916, 0.61], [0.70, 0.972, 0.675], [0.365, 0.998, 0.755], [0, 1.006, 0.775]),
  S(0.17, [0.79, 0.25], [0.810, 0.42], [0.812, 0.68], [0.795, 0.926, 0.14], [0.585, 1.305, 0.205], [0.305, 1.342, 0.275], [0, 1.352, 0.295]),
  S(-0.42, [0.79, 0.25], [0.810, 0.42], [0.812, 0.68], [0.795, 0.936, -0.42], [0.60, 1.340, -0.42], [0.31, 1.380, -0.42], [0, 1.389, -0.42]),
  S(-0.90, [0.79, 0.25], [0.810, 0.42], [0.814, 0.68], [0.797, 0.946, -0.92], [0.592, 1.325, -0.88], [0.31, 1.367, -0.88], [0, 1.376, -0.88]),
  S(-1.20, [0.79, 0.26], [0.812, 0.43], [0.815, 0.70], [0.797, 0.956, -1.26], [0.57, 1.262, -1.12], [0.30, 1.306, -1.14], [0, 1.315, -1.15]),
  S(-1.62, [0.78, 0.29], [0.808, 0.45], [0.812, 0.70], [0.790, 0.950, -1.60], [0.675, 0.978, -1.60], [0.335, 0.994, -1.63], [0, 0.999, -1.645]),
  S(-1.95, [0.74, 0.34, -1.93], [0.785, 0.46, -1.96], [0.785, 0.65, -1.96], [0.765, 0.895, -1.95], [0.67, 0.938, -1.95], [0.335, 0.950, -1.96], [0, 0.953, -1.965]),
  S(-2.02, [0.70, 0.37, -1.99], [0.755, 0.47, -2.02], [0.755, 0.65, -2.025], [0.735, 0.845, -2.02], [0.65, 0.890, -2.01], [0.325, 0.900, -2.015], [0, 0.903, -2.02]),
];

const GREEN = '#0f3f2c', WHITE = '#eceae1', INK = '#15181a', GAP = '#071510', CHROME = 0xf1f4f6;
const circle = (x: number, h: number, r: number, n = 26): Outline => Array.from({ length: n }, (_, i) => { const a = -(i / n) * Math.PI * 2; return [x + Math.cos(a) * r, h + Math.sin(a) * r] as [number, number]; });
const LAMP = 0.585, LH = 0.672, FRONT = circle(LAMP, LH, 0.084), REAR: Outline = [[0.55, 0.795], [0.70, 0.795], [0.715, 0.78], [0.715, 0.60], [0.70, 0.585], [0.55, 0.585]];
const flip = (p: Outline) => p.map(([a, b]) => [-a, b] as [number, number]);
/** The dog bone: round at both ends, waisted between the lamps. `e` grows it. */
const bone = (e: number): Outline => { const out: Outline = [], R = 0.108 + e, w = 0.066 + e, a0 = Math.asin(Math.min(0.99, w / R)); for (const s of [1, -1]) for (let i = 0; i <= 18; i++) { const a = s > 0 ? -(Math.PI - a0) + (2 * (Math.PI - a0) * i) / 18 : a0 + (2 * (Math.PI - a0) * i) / 18; out.push([s * LAMP + Math.cos(a) * R, LH + Math.sin(a) * R]); } return out; };

function paint(d: GPUDevice, k: number, arches: { z: number; h: number; r: number }[]) {
  const s = new Sheet(k), c = s.c; c.fillStyle = GREEN; c.fillRect(0, 0, s.cv.width, s.cv.height);
  for (const v of ['left', 'right'] as const) s.on(v, () => {
    // two white pinstripes from arch to arch, white arches with a green line in them
    for (const h of [0.735, 0.545]) { s.line([[1.6, h], [-1.6, h]], 0.013, WHITE); }
    for (const a of arches) { s.disc(a.z, a.h, 0.60, WHITE); s.disc(a.z, a.h, 0.578, GREEN); s.disc(a.z, a.h, 0.562, WHITE); }
    s.poly([[2.1, 0.80], [2.1, 1.02], [-2.2, 1.02], [-2.2, 0.80]], GREEN); s.poly([[2.1, 0.1], [2.1, 0.425], [1.60, 0.425], [1.60, 0.1]], GREEN); s.poly([[-2.2, 0.1], [-2.2, 0.45], [-1.63, 0.45], [-1.63, 0.1]], GREEN);
    // number panel, crew, badge, a few names
    s.poly([[0.30, 0.375], [0.30, 0.80], [-0.17, 0.80], [-0.17, 0.375]], WHITE); s.text('7', 0.065, 0.60, 0.33, INK, { font: '900' }); s.text('LAKES & MOORS', 0.065, 0.413, 0.036, INK, { font: '700' }); s.text('A. FENN', 0.06, 0.872, 0.034, WHITE, { font: '700' });
    s.poly([[0.70, 0.775], [0.60, 0.775], [0.60, 0.815], [0.70, 0.815]], '#c9ccce'); s.poly([[0.695, 0.780], [0.605, 0.780], [0.605, 0.810], [0.695, 0.810]], INK); s.text('TC', 0.65, 0.795, 0.028, '#e8e6dc', { font: '800' });
    s.text('iDEV GAMES', -0.42, 0.64, 0.052, WHITE, { stretch: 0.9 }); s.text('NORDLUBE', 0.47, 0.64, 0.034, WHITE, { font: '700' });
    // shut lines, handle, filler
    s.line([[0.52, 0.92], [0.54, 0.62], [0.50, 0.30], [-0.44, 0.30], [-0.52, 0.56], [-0.54, 0.95]], 0.007, GAP); s.line([[1.90, 0.79], [0.60, 0.895]], 0.004, GAP); s.disc(-1.52, 0.865, 0.047, '#c9ccce'); s.disc(-1.52, 0.865, 0.036, '#8f9396');
    s.cut(() => { for (const a of arches) s.disc(a.z, a.h, a.r, '#000'); });
  });
  s.on('top', () => {
    // the band over bonnet, roof and boot, with a green line near each edge
    s.poly([[2.2, -0.34], [2.2, 0.34], [-2.2, 0.34], [-2.2, -0.34]], WHITE); for (const m of [1, -1]) s.line([[2.2, m * 0.295], [-2.2, m * 0.295]], 0.016, GREEN);
    s.text('L I N N E T', 1.83, 0, 0.040, '#6e7376', { turn: Math.PI / 2 }); s.text('7', -0.45, 0, 0.40, INK, { font: '900', turn: -Math.PI / 2 }); s.text('iDEV', 0.06, 0, 0.10, INK, { turn: Math.PI / 2 });
    s.line([[1.90, 0], [1.90, 0.66], [0.90, 0.69], [0.86, 0]], 0.007, GAP); s.line([[1.90, 0], [1.90, -0.66], [0.90, -0.69], [0.86, 0]], 0.007, GAP); s.line([[-1.70, -0.64], [-1.68, 0.64]], 0.006, GAP);
    // the grille of slots in front of the windscreen
    for (let i = -9; i <= 9; i++) s.line([[0.835, i * 0.03], [0.795, i * 0.03]], 0.008, GAP);
  });
  s.on('front', () => {
    s.poly([[-0.34, 0.2], [-0.34, 0.86], [0.34, 0.86], [0.34, 0.2]], WHITE); for (const m of [1, -1]) s.line([[m * 0.295, 0.2], [m * 0.295, 0.86]], 0.016, GREEN); s.poly(bone(0.008), '#0b0c0d');
    s.cut(() => { s.poly([[-0.47, LH + 0.052], [0.47, LH + 0.052], [0.47, LH - 0.052], [-0.47, LH - 0.052]], '#000'); s.poly(FRONT, '#000'); s.poly(flip(FRONT), '#000'); });
  });
  s.on('rear', () => {
    s.poly([[-0.34, 0.2], [-0.34, 0.96], [0.34, 0.96], [0.34, 0.2]], WHITE); for (const m of [1, -1]) s.line([[m * 0.295, 0.2], [m * 0.295, 0.96]], 0.016, GREEN);
    s.poly([[-0.25, 0.60], [-0.25, 0.70], [0.25, 0.70], [0.25, 0.60]], '#0c0d0e'); s.text('LNT 70 C', 0, 0.648, 0.078, '#e6e4da', { font: '800' }); s.text('LINNET', -0.46, 0.845, 0.036, '#d9dcde', { font: '700' }); s.text('TC', 0.47, 0.845, 0.040, '#d9dcde', { font: '800' });
    s.poly(REAR, '#3a0708'); s.poly(flip(REAR), '#3a0708');
  });
  return s.texture(d);
}

/** Driving lamps: [x, height, z, radius]. */
const PODS: [number, number, number, number][] = [[0.375, 0.690, 2.075, 0.088], [0.400, 0.462, 2.085, 0.080]];

function extras({ trim, lip, wing, paint: body, metal, Y }: Extras) {
  const BLK = 0x131517, WHT = 0xeceae1, GRN = 0x0f3f2c;
  // ---- the face: black bars behind the slot, a chrome line round the bone
  trim.box([0, Y(0.60), 1.84], [1.42, 0.40, 0.02], { color: 0x060708 }); for (let i = 0; i < 6; i++) trim.box([0, Y(LH - 0.042 + i * 0.017), 1.935], [0.94, 0.006, 0.014], { color: 0x2b2e31 });
  const ring = (o: Outline, z: number, r: number) => { const p = o.map(([x, h]) => [x, Y(h), z - 0.03 * smoothstep(0.55, 0.72, Math.abs(x))] as V3); metal.tube([...p, p[0]], r, { color: CHROME }, 8); }; ring(bone(0.010), 1.968, 0.0065);
  for (const s of [1, -1]) metal.turnX([[0.100, -0.012], [0.102, 0.004], [0.094, 0.010], [0.085, 0.004]], 34, { color: CHROME, at: (p) => [s * LAMP + p[1], Y(LH) + p[2], 1.957 + p[0]] });
  // a white plate under the nose, holed for air, bent back at the bottom
  const plate = (x: number, t: number): V3 => [x, Y(0.555 - 0.275 * t), 2.005 + 0.012 * Math.sin(t * 2.2) - 0.075 * smoothstep(0.62, 1, t)], V: V3[] = [], F: number[][] = [], N = 10, M = 10; for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) V.push(plate(-0.285 + (0.57 * i) / N, j / M)); for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; F.push([a, a + N + 1, a + N + 2, a + 1]); } lip.add({ verts: V, faces: F }, { color: WHT, angle: 40 }); lip.add({ verts: V.map((v) => [v[0], v[1], v[2] - 0.006] as V3), faces: F.map((f) => [...f].reverse()) }, { color: 0x3a3c3e, angle: 40 });
  for (const [x, h, r] of [[-0.10, 0.50, 0.034], [0.10, 0.50, 0.034], [0, 0.50, 0.024], [-0.165, 0.43, 0.024], [0.165, 0.43, 0.024], [-0.06, 0.425, 0.030], [0.06, 0.425, 0.030]] as [number, number, number][]) trim.plate(circle(0, 0, r, 22), 0, 0.004, (p) => { const q = plate(x, (0.555 - h) / 0.275); return [x + p[0], Y(h) + p[1], q[2] - 0.0005 + p[2]]; }, { color: 0x050607 });
  // ---- four chrome lamps on a bar behind the plate
  trim.tube([[-0.52, Y(0.575), 1.985], [0.52, Y(0.575), 1.985]], 0.012, { color: BLK }, 8);
  for (const s of [1, -1]) for (const [x, h, z, r] of PODS) {
    metal.turnX([[0, -0.085], [r * 0.55, -0.078], [r * 0.92, -0.040], [r * 1.04, 0], [r * 1.06, 0.012], [r * 0.98, 0.018]], 32, { color: CHROME, at: (p) => [s * x + p[1], Y(h) + p[2], z + p[0]] }); metal.turnX([[r * 0.98, 0.012], [r * 0.80, -0.012], [r * 0.4, -0.032], [0, -0.038]], 26, { color: 0xdfe3e6, at: (p) => [s * x + p[1], Y(h) + p[2], z + p[0]] });
    trim.tube([[s * x, Y(h), z - 0.06], [s * x, Y(0.575), 1.985]], 0.010, { color: BLK }, 6);
  }
  for (const s of [1, -1]) {
    // quarter bumpers front and back, indicators above the front ones
    const blade = (pts: [number, number][], h: number) => { for (const [dy, r] of [[0, 0.030], [0.024, 0.022], [-0.024, 0.022]]) metal.tube(pts.map(([x, z]) => [s * x, Y(h + dy), z - Math.abs(dy) * 0.3] as V3), r, { color: CHROME }, 12); };
    blade([[0.49, 2.035], [0.62, 2.030], [0.74, 2.000], [0.815, 1.935], [0.840, 1.84], [0.842, 1.70]], 0.462); blade([[0.40, -2.085], [0.60, -2.080], [0.735, -2.050], [0.812, -1.98], [0.838, -1.88], [0.840, -1.74]], 0.495);
    trim.box([s * 0.60, Y(0.462), 1.98], [0.05, 0.03, 0.10], { color: BLK }); trim.box([s * 0.60, Y(0.495), -2.04], [0.05, 0.03, 0.10], { color: BLK });
    trim.round([s * 0.635, Y(0.548), 1.966], [0.150, 0.046, 0.030], 0.010, { color: 0xe0740f }); metal.round([s * 0.635, Y(0.548), 1.958], [0.162, 0.058, 0.026], 0.010, { color: CHROME });
    // door handle, the strip along the sill, bonnet hinges and pins, overriders at the back
    metal.round([s * 0.822, Y(0.845), -0.40], [0.020, 0.018, 0.12], 0.007, { color: CHROME }); metal.box([s * 0.803, Y(0.292), -0.02], [0.010, 0.012, 1.42], { color: CHROME });
    body.round([s * 0.60, Y(0.955), 0.93], [0.030, 0.014, 0.075], 0.005, { color: GRN }); trim.turnX([[0, 0.012], [0.020, 0.010], [0.022, 0]], 16, { color: 0x24272a, at: (p) => [s * 0.50 + p[1], Y(0.879) + p[0], 1.77 + p[2]] });
    metal.tube([[s * 0.32, Y(0.33), -2.0], [s * 0.32, Y(0.33), -1.9]], 0.01, { color: 0x55585c }, 6);
  }
  // ---- a flat white scoop over the windscreen, the aerial, a lip along the boot
  body.plate([[0.115, 1.368], [0.145, 1.418], [0.06, 1.432], [-0.16, 1.428], [-0.33, 1.392]], -0.21, 0.42, (p) => [p[2] * (1 - 0.22 * smoothstep(0.1, -0.33, p[0])), Y(p[1]), p[0]], { color: WHT }); trim.box([0, Y(1.395), 0.132], [0.35, 0.026, 0.012], { color: 0x050506 }); trim.tube([[-0.34, Y(1.34), -0.86], [-0.34, Y(1.74), -1.04]], 0.003, { color: BLK }, 5);
  const o: [number, number][] = [[-1.80, 0.955], [-1.93, 0.985], [-2.045, 1.028], [-2.055, 1.020], [-2.03, 0.940], [-1.96, 0.930]]; wing.plate(o, -0.70, 1.40, (p) => { const e = smoothstep(0.52, 0.70, Math.abs(p[2])); return [p[2], Y(p[1] - 0.045 * e), p[0] + 0.03 * e]; }, { color: GRN, mirror: true, angle: 45 });
}

export const LINNET: Design = {
  cage: CAGE, paint, frontLamp: FRONT, rearLamp: REAR, bulbs: [[LAMP, LH, 1.90, 0.048], ...PODS.map(([x, h, z, r]): [number, number, number, number] => [x, h, z - 0.002, r * 0.70])], lampZ: () => 1.885, extras, mirror: 0xd9dde0, flaps: 0x4a3324, exhaust: [0.36, 0.305, -2.07],
  wheel: { spokes: 8, width: 0.034, color: 0xb4b8bc, pair: 0.55 }, flare: 0.045, belly: 3.2,
  cabin: { style: 'analog', screen: { h0: 1.006, z0: 0.775, h1: 1.352, z1: 0.295, dh0: 0.034, dz0: 0.10, dh1: 0.047, dz1: 0.09, w0: 0.70, w1: 0.585 }, roof: 0.92, tube: 0xdedcd2, lining: 0xd6d4ca, floor: 0xc4c2b8, seat: 0x161719, belt: 0x85785c, headband: 0x1c5a40, classic: true },
};
