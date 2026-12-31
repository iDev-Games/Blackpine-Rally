import { smoothstep, type V3 } from '../core/math';
import type { Extras } from './design';

/** What differs between the modern hatches that share this kit. */
export interface Kit { /** The roof scoop, the small wings on the bumper corners, the sills. */ scoop: number; plane: number; sill: number; wing: number; /** Height of the roof at the scoop. */ roof: number; /** Half width of the grille at its top, middle and bottom, and its heights. */ grille: { h: [number, number, number]; w: [number, number, number] }; badge: number }

const BLK = 0x131518, CARB = 0x1b1e22, DEEP = 0x060708;
/** Mesh over an opening and the frame round it: half widths and heights in `g`, `bars` across, at depth `z`. */
export function mouth({ trim, Y }: Extras, g: Kit['grille'], z: number, bars: number) {
  const [t, m, b] = g.h, [wt, wm, wb] = g.w, half = (h: number) => (h > m ? wm + ((wt - wm) * (h - m)) / (t - m) : wb + ((wm - wb) * (h - b)) / (m - b));
  for (let i = 0; i < bars; i++) { const h = b + 0.01 + ((t - b - 0.02) * i) / (bars - 1); trim.box([0, Y(h), z], [half(h) * 2, 0.004, 0.010], { color: 0x23262a }); } for (let i = -17; i <= 17; i++) { const x = i * 0.034, a = Math.abs(x), h1 = a < wt ? t : t - ((a - wt) / Math.max(0.001, wm - wt)) * (t - m), h0 = a < wb ? b : b + ((a - wb) / Math.max(0.001, wm - wb)) * (m - b); if (h1 - h0 > 0.02) trim.box([x, Y((h0 + h1) / 2), z - 0.003], [0.003, h1 - h0, 0.008], { color: 0x23262a }); }
  const ring: V3[] = [[wt, t], [wm, m], [wb, b], [-wb, b], [-wm, m], [-wt, t], [wt, t]].map(([x, h]) => [x, Y(h), z + 0.067 - 0.10 * smoothstep(0.30, 0.64, Math.abs(x))] as V3); for (let i = 0; i < 6; i++) trim.tube([ring[i], ring[i + 1]], 0.012, { color: BLK }, 8);
}
/** The blade under the nose with its rivets. `dz` moves it for a shorter car. */
export function splitter({ lip, metal, Y }: Extras, dz = 0) {
  // ---- splitter with its rivets, stays, dive planes in two steps
  const edge: [number, number][] = [[-0.90, 1.55], [-0.90, 1.84], [-0.80, 1.99], [-0.56, 2.085], [-0.2, 2.12], [0.2, 2.12], [0.56, 2.085], [0.80, 1.99], [0.90, 1.84], [0.90, 1.55]]; lip.plate(edge, 0, 0.020, (p) => [p[0], Y(0.205 + p[2]), p[1] + dz], { color: CARB, mirror: true });
  lip.plate([[-0.86, 1.80], [-0.76, 1.95], [-0.54, 2.045], [-0.2, 2.08], [0.2, 2.08], [0.54, 2.045], [0.76, 1.95], [0.86, 1.80], [0.80, 1.74], [-0.80, 1.74]], 0, 0.075, (p) => [p[0], Y(0.225 + p[2]), p[1] - p[2] * 0.35 + dz], { color: 0x15171a, mirror: true });
  for (let i = -13; i <= 13; i++) { const x = i * 0.058, z = 2.105 - 0.03 * smoothstep(0.2, 0.56, Math.abs(x)) - 0.11 * smoothstep(0.52, 0.82, Math.abs(x)); metal.box([x, Y(0.227), z - 0.012 + dz], [0.008, 0.005, 0.008], { color: 0x9a9da1 }); }
}
/** The scoop on the roof, `roof` = the height it stands on, and the aerial. */
export function scoop({ trim, paint, Y }: Extras, roof: number, color: number) {
  // ---- roof scoop: a flat wedge with a wide mouth, aerial
  const A = 14, B = 12, vs: V3[] = [], fs: number[][] = []; for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { const u = (i / A) * 2 - 1, q = j / B, z = 0.10 - 0.56 * q; vs.push([u * 0.255 * (1 - 0.25 * q * q), Y(roof - 0.030 * smoothstep(-0.10, 0.12, z)) - 0.012 + 0.078 * (1 - 0.9 * smoothstep(0.25, 1, q)) * (1 - Math.pow(Math.abs(u), 7)), z - 0.03 * Math.abs(u) ** 3 * (1 - q)]); }
  for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i; fs.push([a, a + A + 1, a + A + 2, a + 1]); } paint.add({ verts: vs, faces: fs.map((f) => [...f].reverse()) }, { color: color, angle: 60, mirror: true }); trim.box([0, Y(roof - 0.004), 0.066], [0.45, 0.046, 0.02], { color: 0x020203 }); trim.box([0, Y(roof - 0.004), 0.082], [0.006, 0.048, 0.02], { color: BLK });
  trim.tube([[0.16, Y(roof), -0.72], [0.16, Y(roof + 0.33), -0.84]], 0.0035, { color: BLK }, 5);
}
export function diffuser({ trim, Y }: Extras, dz = 0) {
  // ---- diffuser
  trim.box([0, Y(0.35), -1.93 + dz], [1.40, 0.02, 0.32], { color: BLK }); for (let i = -4; i <= 4; i++) trim.box([i * 0.155, Y(0.285), -1.96 + dz], [0.012, 0.15, 0.36], { color: CARB }); trim.box([0, Y(0.45), -2.075 + dz], [1.06, 0.10, 0.02], { color: 0x0c0d0f }); for (let i = 0; i < 5; i++) trim.box([0, Y(0.415 + i * 0.018), -2.087 + dz], [1.0, 0.004, 0.008], { color: 0x2a2d31 });
}
/** One plane of a wing: leading edge at height `h` and depth `z`, from `x0` to `x1`. */
export const foil = ({ wing, Y }: Extras, color: number, h: number, z: number, chord: number, tilt: number, x0: number, x1: number) => { const o: [number, number][] = [[0, 0], [0.05, 0.035], [0.18, 0.066], [0.42, 0.080], [0.75, 0.052], [1, 0.012], [1, 0], [0.7, 0.008], [0.35, -0.006], [0.1, -0.022]].map(([p, q]) => { const u = -p * chord, v = q * chord * 1.2; return [u * Math.cos(tilt) + v * Math.sin(tilt), -u * Math.sin(tilt) + v * Math.cos(tilt)] as [number, number]; }); wing.plate(o, x0, x1 - x0, (p) => [p[2], Y(h) + p[1], z + p[0]], { color, mirror: true, angle: 45 }); };

/** Everything bolted to a modern top-class car: mesh nose, riveted splitter, dive planes, bonnet louvres, roof scoop, side intakes, diffuser and the great double wing. */
export function modernKit(e: Extras, k: Kit) {
  const { trim, wing, paint, metal, Y } = e, [t] = k.grille.h, [wt] = k.grille.w;
  // ---- nose: a dark hole, mesh, a frame, and the bar with the badge
  trim.box([0, Y(0.50), 1.80], [1.30, 0.44, 0.02], { color: DEEP }); mouth(e, k.grille, 1.945, 15);
  trim.round([0, Y(t - 0.035), 1.99], [wt * 1.86, 0.030, 0.030], 0.010, { color: 0x1d2024 });
  metal.turnX(Array.from({ length: 9 }, (_, i) => [Math.sin((i / 16) * Math.PI) * 0.034, Math.cos((i / 16) * Math.PI) * 0.010] as [number, number]).reverse(), 24, { color: k.badge, at: (p) => [p[1] * 1.75, Y(t + 0.048) + p[2] * 0.95, 2.004 + p[0]] });
  splitter(e);
  for (const s of [1, -1]) for (const [h, z, l] of [[0.47, 1.86, 0.30], [0.345, 1.88, 0.26]]) paint.plate([[0, 0], [-l, 0.055], [-l, 0.075], [0, 0.020]], 0, 0.085, (p) => [s * (0.80 + p[2] * (0.55 - p[0] * 1.6)), Y(h + p[1]), z + p[0]], { color: k.plane, mirror: s > 0 });
  // ---- bonnet louvres
  for (const s of [1, -1]) for (let i = 0; i < 6; i++) trim.box([s * 0.40, Y(0.937 + i * 0.006), 1.365 - i * 0.046], [0.27, 0.006, 0.040], { color: 0x101215, at: (p) => [p[0], p[1] + (p[2] - (1.365 - i * 0.046)) * 0.35, p[2]] });
  scoop(e, k.roof, k.scoop);
  for (const s of [1, -1]) {
    // sill blade with an upturned end, intake in front of the rear arch with its vanes, vents behind the front arch
    paint.round([s * 0.900, Y(0.262), -0.05], [0.085, 0.070, 1.62], 0.022, { color: k.sill }); trim.plate([[0.74, 0], [-0.84, 0], [-0.84, 0.016], [0.74, 0.016]], 0, 0.10, (p) => [s * (0.865 + p[2]), Y(0.212 + p[1]), p[0]], { color: CARB, mirror: s > 0 });
    trim.box([s * 0.862, Y(0.665), -0.765], [0.030, 0.30, 0.13], { color: DEEP }); for (let i = 0; i < 3; i++) trim.box([s * 0.888, Y(0.57 + i * 0.095), -0.765], [0.020, 0.010, 0.13], { color: 0x26292e }); paint.plate([[-0.665, 0.49], [-0.690, 0.49], [-0.725, 0.84], [-0.695, 0.84]], 0, 0.045, (p) => [s * (0.862 + p[2]), Y(p[1]), p[0]], { color: k.sill, mirror: s > 0 });
    trim.box([s * 0.62, Y(1.03), 0.555], [0.06, 0.03, 0.06], { color: BLK });
  }
  diffuser(e);
  // ---- the wing: a wide lower plane with a step in the middle, a second above and behind it, deep curved ends, two swan stays
  foil(e, k.wing, 1.375, -1.58, 0.34, 0.10, -0.76, 0.76); foil(e, k.wing, 1.475, -1.80, 0.27, 0.36, -0.76, 0.76); wing.box([0, Y(1.578), -2.052], [1.50, 0.026, 0.008], { color: BLK });
  for (const s of [1, -1]) {
    wing.plate([[-1.54, 1.33], [-1.555, 1.42], [-1.66, 1.525], [-1.84, 1.605], [-2.07, 1.625], [-2.095, 1.58], [-2.085, 1.36], [-2.02, 1.235], [-1.86, 1.225], [-1.68, 1.28]], 0, 0.018, (p) => [s * 0.765 + (s > 0 ? p[2] : -p[2]), Y(p[1]), p[0]], { color: k.wing, mirror: s < 0 }); for (let i = 0; i < 3; i++) wing.box([s * 0.786, Y(1.31 + i * 0.05), -1.95], [0.012, 0.008, 0.20], { color: 0x2a2d32 });
    wing.plate([[-1.40, 1.30], [-1.56, 1.405], [-1.84, 1.425], [-1.80, 1.37], [-1.70, 1.30], [-1.66, 1.16]], 0, 0.016, (p) => [s * 0.30 + p[2], Y(p[1]), p[0]], { color: BLK }); wing.plate([[-1.70, 1.38], [-1.83, 1.49], [-1.98, 1.50], [-1.92, 1.38]], 0, 0.012, (p) => [s * 0.30 + p[2], Y(p[1]), p[0]], { color: BLK });
  }
}
