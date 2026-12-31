import { Texture } from 'idev-engine';
import { clamp, fbm2, noise2, smoothstep, type V3 } from '../core/math';
import { PLACE } from '../stage/places';

/**
 * One sheet for the whole shell. The body is projected flat from five sides (left, right, top, front, rear) and painted in metres, so a stripe drawn at "z = 0.4, 0.6 m above the ground" is there on
 * every view. Holes in the sheet (alpha 0) are holes in the bodywork: wheel arches, grille, lamps, vents.
 */
export type View = 'left' | 'right' | 'top' | 'front' | 'rear';
const Z1 = 2.12, Z0 = -2.16, W = 1.0;                                    // extent covered by the side and top views, half width of front / rear / top
const RECT: Record<View, [number, number, number, number]> = { left: [0, 0, 4.28, 1.3], right: [0, 1.32, 4.28, 1.3], top: [0, 2.64, 4.28, 2], front: [0, 4.66, 2, 1.3], rear: [2.04, 4.66, 2, 1.3] };
const SW = 4.28, SH = 5.98;

/** Body point (metres, x left, h above the ground, z forward) to the sheet, in metres on the sheet. */
function place(view: View, x: number, h: number, z: number): [number, number] {
  const r = RECT[view];
  if (view === 'left') return [r[0] + Z1 - z, r[1] + 1.25 - h];
  if (view === 'right') return [r[0] + z - Z0, r[1] + 1.25 - h];
  if (view === 'top') return [r[0] + Z1 - z, r[1] + x + W];
  if (view === 'front') return [r[0] + x + W, r[1] + 1.25 - h];
  return [r[0] + W - x, r[1] + 1.25 - h];
}
export function sheetUV(view: View, x: number, h: number, z: number): [number, number] { const p = place(view, x, h, z); return [p[0] / SW, p[1] / SH]; }

export class Sheet {
  readonly cv: OffscreenCanvas; readonly c: OffscreenCanvasRenderingContext2D; view: View = 'left';
  constructor(readonly k: number) { this.cv = new OffscreenCanvas(Math.round(SW * k), Math.round(SH * k)); this.c = this.cv.getContext('2d', { willReadFrequently: true })!; }
  /** On the sides points are [z, h]; on top [z, x]; on front and rear [x, h]. */
  at(a: number, b: number): [number, number] { const v = this.view, p = v === 'left' || v === 'right' ? place(v, 0, b, a) : v === 'top' ? place(v, b, 0, a) : place(v, a, b, 0); return [p[0] * this.k, p[1] * this.k]; }
  on(view: View, f: () => void) { this.view = view; const r = RECT[view], k = this.k; this.c.save(); this.c.beginPath(); this.c.rect(r[0] * k, r[1] * k, r[2] * k, r[3] * k); this.c.clip(); f(); this.c.restore(); }
  path(pts: [number, number][]) { this.c.beginPath(); pts.forEach((p, i) => { const q = this.at(p[0], p[1]); if (i) this.c.lineTo(q[0], q[1]); else this.c.moveTo(q[0], q[1]); }); }
  poly(pts: [number, number][], fill: string) { this.path(pts); this.c.closePath(); this.c.fillStyle = fill; this.c.fill(); }
  line(pts: [number, number][], w: number, col: string) { this.path(pts); this.c.lineWidth = w * this.k; this.c.strokeStyle = col; this.c.lineJoin = 'round'; this.c.stroke(); }
  disc(a: number, b: number, r: number, col: string) { const q = this.at(a, b); this.c.beginPath(); this.c.arc(q[0], q[1], r * this.k, 0, 7); this.c.fillStyle = col; this.c.fill(); }
  text(s: string, a: number, b: number, size: number, col: string, o: { font?: string; turn?: number; align?: CanvasTextAlign; stretch?: number } = {}) { const q = this.at(a, b), c = this.c; c.save(); c.translate(q[0], q[1]); if (o.turn) c.rotate(o.turn); c.scale(o.stretch ?? 1, 1); c.font = `${o.font ?? '900 italic'} ${size * this.k}px "Arial Black", Arial, sans-serif`; c.textAlign = o.align ?? 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, 0, 0); c.restore(); }
  cut(f: () => void) { this.c.globalCompositeOperation = 'destination-out'; f(); this.c.globalCompositeOperation = 'source-over'; }
  texture(d: GPUDevice) { return Texture.fromPixels(d, this.cv.width, this.cv.height, this.c.getImageData(0, 0, this.cv.width, this.cv.height).data as unknown as Uint8Array); }
}

export const FRONT_LAMP: [number, number][] = [[0.42, 0.655], [0.745, 0.715], [0.80, 0.665], [0.79, 0.60], [0.62, 0.575], [0.47, 0.60]];
export const REAR_LAMP: [number, number][] = [[0.44, 0.83], [0.80, 0.85], [0.80, 0.69], [0.66, 0.67], [0.60, 0.76], [0.44, 0.77]];
const flip = (p: [number, number][]) => p.map(([a, b]) => [-a, b] as [number, number]);
const DARK = '#14171c', HOT = '#f2521b', PALE = '#eceae4', GAP = '#050607';

/** The paint. */
export function paintSheet(d: GPUDevice, k: number, arches: { z: number; h: number; r: number }[]): Texture {
  const s = new Sheet(k), c = s.c; c.fillStyle = DARK; c.fillRect(0, 0, s.cv.width, s.cv.height);
  for (const v of ['left', 'right'] as const) s.on(v, () => {
    const dirSign = v === 'left' ? 1 : -1;
    // one long blade of colour rising from the front wheel to the tail, a pale edge riding on it
    s.poly([[2.1, 0.2], [2.1, 0.5], [1.2, 0.56], [0.3, 0.56], [-0.75, 0.74], [-1.25, 1.02], [-2.2, 1.3], [-2.2, 0.2]], HOT);
    s.poly([[2.1, 0.5], [2.1, 0.525], [1.2, 0.59], [0.3, 0.592], [-0.76, 0.785], [-1.27, 1.075], [-2.2, 1.36], [-2.2, 1.3], [-1.25, 1.02], [-0.75, 0.74], [0.3, 0.56], [1.2, 0.56]], PALE);
    for (let i = 0; i < 9; i++) { const z = -1.02 - i * 0.11; s.poly([[z, 0.2], [z - 0.045, 0.2], [z - 0.045 - 0.42, 1.0], [z - 0.42, 1.0]], `rgba(20,23,28,${0.09 + i * 0.045})`); }
    s.poly([[2.1, 0.2], [2.1, 0.275], [-2.2, 0.275], [-2.2, 0.2]], '#0b0d10');
    // door number, names
    s.poly([[0.40, 0.44], [0.40, 0.865], [-0.17, 0.865], [-0.17, 0.44]], PALE); s.poly([[0.40, 0.44], [0.40, 0.505], [-0.17, 0.505], [-0.17, 0.44]], '#0d0f12'); s.text('BLACKPINE', 0.115, 0.472, 0.052, PALE, { font: '800' });
    s.text('7', 0.115, 0.685, 0.36, '#0d0f12', { font: '900' });
    s.text('KESTREL', -0.52, 0.60, 0.115, PALE, { stretch: 0.92 }); s.text('NORDLUBE', 1.2, 0.86, 0.05, PALE, { font: '800 italic' }); s.text('iDEV GAMES', 0.13, 0.36, 0.075, DARK);
    s.text('A. FENN', 0.12, 0.905, 0.036, PALE, { font: '700' }); s.text('GRIPPA', 0.72, 0.36, 0.05, DARK, { font: '900 italic' }); s.text('GRIPPA', -0.7, 0.36, 0.05, DARK, { font: '900 italic' });
    // shut lines, handle, filler
    s.line([[0.70, 0.93], [0.735, 0.55], [0.66, 0.29], [-0.36, 0.29], [-0.42, 0.55], [-0.42, 0.95]], 0.006, GAP); s.line([[-0.42, 0.95], [-0.42, 0.55], [-0.5, 0.29], [-0.86, 0.29]], 0.005, GAP); s.line([[-0.98, 0.72], [-1.06, 0.97]], 0.005, GAP);
    s.line([[1.62, 0.93], [1.66, 0.62], [1.62, 0.56]], 0.005, GAP); s.line([[-1.72, 0.62], [-1.98, 0.64]], 0.005, GAP); s.poly([[-0.24, 0.80], [-0.36, 0.805], [-0.36, 0.83], [-0.24, 0.825]], GAP);
    s.disc(-1.45, 0.86, 0.055, GAP); s.disc(-1.45, 0.86, 0.049, DARK);
    s.cut(() => { for (const a of arches) s.disc(a.z, a.h, a.r, '#000'); s.poly([[0.80, 0.66], [0.80, 0.46], [0.755, 0.44], [0.74, 0.68]], '#000'); });
    void dirSign;
  });
  s.on('top', () => {
    s.poly([[2.2, -0.175], [2.2, 0.175], [-2.2, 0.175], [-2.2, -0.175]], PALE); s.poly([[2.2, -0.15], [2.2, 0.15], [-2.2, 0.15], [-2.2, -0.15]], HOT);
    s.text('7', -0.86, 0, 0.36, PALE, { font: '900', turn: -Math.PI / 2 }); s.text('KESTREL', 1.70, 0, 0.058, PALE, { turn: Math.PI / 2, stretch: 0.9 });
    for (const m of [-1, 1]) { s.line([[1.70, m * 0.62], [1.05, m * 0.665], [0.93, m * 0.68], [0.90, 0]], 0.006, GAP); s.text('iDEV', 1.24, m * 0.50, 0.085, PALE, { turn: Math.PI / 2 }); s.disc(1.68, m * 0.44, 0.018, '#8b8f94'); s.line([[0.42, m * 0.585], [-1.5, m * 0.53]], 0.005, GAP); }
    s.cut(() => { for (const m of [-1, 1]) { s.poly([[1.52, m * 0.21], [1.50, m * 0.42], [1.36, m * 0.40], [1.38, m * 0.20]], '#000'); s.poly([[1.10, m * 0.22], [1.08, m * 0.48], [0.98, m * 0.47], [1.00, m * 0.21]], '#000'); } });
  });
  s.on('front', () => {
    s.poly([[-0.175, 0.2], [-0.175, 0.9], [0.175, 0.9], [0.175, 0.2]], PALE); s.poly([[-0.15, 0.2], [-0.15, 0.9], [0.15, 0.9], [0.15, 0.2]], HOT); for (const m of [-1, 1]) s.poly([[m * 1, 0.2], [m * 1, 0.52], [m * 0.70, 0.50], [m * 0.6, 0.2]], HOT);
    s.text('KESTREL', 0, 0.742, 0.046, PALE, { stretch: 1.0 }); s.line([[-0.80, 0.555], [0.80, 0.555]], 0.004, GAP);
    s.cut(() => {
      s.poly([[-0.40, 0.70], [0.40, 0.70], [0.44, 0.64], [0.40, 0.585], [-0.40, 0.585], [-0.44, 0.64]], '#000');
      s.poly([[-0.47, 0.50], [0.47, 0.50], [0.56, 0.31], [-0.56, 0.31]], '#000');
      for (const m of [-1, 1]) { s.poly([[m * 0.56, 0.49], [m * 0.74, 0.505], [m * 0.76, 0.34], [m * 0.64, 0.31]], '#000'); }
      s.poly(FRONT_LAMP, '#000'); s.poly(flip(FRONT_LAMP), '#000');
    });
  });
  s.on('rear', () => {
    s.poly([[-1, 0.2], [-1, 0.62], [1, 0.62], [1, 0.2]], HOT); s.poly([[-1, 0.62], [-1, 0.645], [1, 0.645], [1, 0.62]], PALE); s.poly([[-1, 0.2], [-1, 0.42], [1, 0.42], [1, 0.2]], '#0c0e11');
    s.line([[-0.62, 0.99], [-0.62, 0.66], [0.62, 0.66], [0.62, 0.99]], 0.007, GAP); s.poly([[-0.26, 0.68], [-0.26, 0.79], [0.26, 0.79], [0.26, 0.68]], PALE); s.text('KRS 7R', 0, 0.735, 0.085, '#111', { font: '800' });
    s.text('KESTREL', 0, 0.89, 0.1, PALE); s.text('iDEV GAMES', 0, 0.52, 0.10, DARK); s.disc(0.52, 0.5, 0.035, '#c3191d');
    s.poly(REAR_LAMP, '#2a0506'); s.poly(flip(REAR_LAMP), '#2a0506');
  });
  return s.texture(d);
}

/** Only the lamp covers: clear at the front, red at the back. */
export function lampSheet(d: GPUDevice, k: number, which: 'front' | 'rear', outline?: [number, number][]): Texture {
  const s = new Sheet(k), P = outline ?? (which === 'front' ? FRONT_LAMP : REAR_LAMP);
  s.on(which, () => { for (const q of [P, flip(P)]) { s.poly(q, which === 'front' ? 'rgb(225,232,240)' : 'rgb(255,30,20)'); if (which === 'rear') { s.c.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 26; i++) s.line([[-1, P[0][1] - 0.18 + i * 0.008], [1, P[0][1] - 0.18 + i * 0.008]], 0.002, 'rgba(120,0,0,.6)'); s.c.globalCompositeOperation = 'source-over'; } } });
  return s.texture(d);
}

/** What sticks to the car here. */
export const DIRT: V3 = PLACE.snow ? [196, 206, 220] : PLACE.id === 'marabou' ? [164, 92, 58] : [122, 98, 72];
/** Mud, as a second skin: thrown up behind the wheels and along the sills, spattered above. `level` 0..1. */
export function mudSheet(d: GPUDevice, k: number, level: number, wheels: number[]): Texture {
  const w = Math.round(SW * k), h = Math.round(SH * k), px = new Uint8Array(w * h * 4);
  const mud = (x: number, y: number, z: number) => {
    let near = 0; for (const q of wheels) { const back = q - z; near = Math.max(near, Math.exp(-((back - 0.42) ** 2) / 0.16) * smoothstep(1.05, 0.35, y)); }
    const low = smoothstep(0.62, 0.22, y), tail = smoothstep(-1.65, -2.0, z) * smoothstep(1.15, 0.5, y) * 0.75, nose = smoothstep(1.75, 2.0, z) * smoothstep(0.8, 0.3, y) * 0.45;
    return Math.max(low * 0.8, near, tail, nose, 0.06 * smoothstep(1.4, 0.8, y)) + 0.0 * x;
  };
  for (const v of Object.keys(RECT) as View[]) {
    const r = RECT[v];
    for (let j = Math.floor(r[1] * k); j < Math.min(h, (r[1] + r[3]) * k); j++) for (let i = Math.floor(r[0] * k); i < Math.min(w, (r[0] + r[2]) * k); i++) {
      const a = i / k - r[0], b = j / k - r[1]; let x = 0.8, y = 1.25 - b, z = 0;
      if (v === 'left') z = Z1 - a; else if (v === 'right') { z = a + Z0; x = -0.8; } else if (v === 'top') { z = Z1 - a; x = b - W; y = 1.0; } else if (v === 'front') { x = a - W; z = 2; } else { x = W - a; z = -2.05; }
      const sa = v === 'top' || v === 'front' || v === 'rear' ? x : z + (x < 0 ? 40 : 0), sb = v === 'top' ? z + 80 : y, f = mud(x, y, z) * level * 1.5;
      const big = fbm2(sa * 5 + 3, sb * 5, 4, 41), fine = fbm2(sa * 38, sb * 38, 3, 43), streak = noise2(sa * 9 - sb * 7, sb * 34, 45);
      let al = smoothstep(0.62, 1.0, f + (big - 0.5) * 0.7 + (fine - 0.5) * 0.45 + 0.3 * f);
      const film = clamp(f * 0.55, 0, 0.5) * (0.6 + 0.6 * streak);                                       // a thin film between the clods
      // specks: one drop per cell, more of them where it is dirtier
      let drop = 0; for (const [cell, seed] of [[42, 51], [90, 52], [150, 53]]) { const cx = Math.floor(sa * cell), cy = Math.floor(sb * cell), hx = noise2(cx * 1.37, cy * 2.11, seed), on = hx < 0.25 + 0.42 * f + 0.1 * level ? 1 : 0, ox = 0.3 + 0.4 * noise2(cx * 3.1, cy * 1.7, seed + 9), oy = 0.3 + 0.4 * noise2(cx * 2.3, cy * 4.7, seed + 8); drop = Math.max(drop, on * smoothstep(0.3, 0.16, Math.hypot(sa * cell - cx - ox, sb * cell - cy - oy)) * level); }
      al = Math.max(al, film, drop * 0.9);
      const t = 0.75 + 0.5 * (fine - 0.5) + 0.25 * (big - 0.5), o = (j * w + i) * 4; px[o] = clamp(DIRT[0] * t, 0, 255); px[o + 1] = clamp(DIRT[1] * t, 0, 255); px[o + 2] = clamp(DIRT[2] * t, 0, 255); px[o + 3] = clamp(al * 250, 0, 255);
    }
  }
  return Texture.fromPixels(d, w, h, px);
}
export const groundOf = (p: V3): number => p[1] + 0.44;
