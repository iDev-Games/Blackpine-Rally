import { clamp, lerp, noise2, rng, smoothstep, wrapPi, type V3 } from '../core/math';
import { PLACE } from './places';

/**
 * A rally stage as pure data and functions (no rendering, runs in Node): a road drawn from pace-note-like corners with clothoid entries and exits, an elevation profile with
 * crests and jumps, and ONE height function that the car's tyres, the road mesh and the terrain mesh all sample. Units: metres, Y up, heading 0 = +Z, lateral `d` positive to the LEFT.
 */
export interface StageOptions { seed: number; name: string; length: number; /** Side of the square world (m). */ size: number }

export type NoteKind = 'corner' | 'crest' | 'jump' | 'finish';
export interface PaceNote { s: number; end: number; kind: NoteKind; /** -1 right, +1 left */ dir: number; /** 0 hairpin, 1 tightest .. 6 flat */ grade: number; long: boolean; caution: boolean; /** Metres until the next note starts. */ gap: number; text: string; short: string }

export type SurfaceKind = 'gravel' | 'mud' | 'puddle' | 'verge' | 'grass' | 'snow' | 'ice' | 'bank' | 'tar';
export interface Surface { kind: SurfaceKind; /** Peak friction. */ mu: number; /** Rolling / ploughing drag coefficient. */ drag: number; /** 0..1 how much loose material a spinning wheel throws. */ loose: number; wet: number; /** Slip at which the tyre peaks, against gravel: asphalt grips at once and lets go sooner. */ peak: number }

export interface Projection { i: number; t: number; s: number; d: number; dist: number }

const DS = 1;                  // centreline sample spacing (m)
const IDX = 4;                 // cell size of the nearest-sample index (m)
const REACH = 72;              // the road shapes the land within this distance (m)
const BASE = 8;                // cell size of the cached hills (m)

export const CORNER_NAMES = ['Hairpin', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

interface Corner { s0: number; s1: number; dir: number; r: number; ang: number }

/** The savanna: a wide road, many crests. */ const wild = () => PLACE.id === 'marabou';
export class Stage {
  readonly name: string; readonly size: number; readonly seed: number;
  /** Centreline samples, 1 m apart. `curv` > 0 bends left. */
  n = 0; x!: Float64Array; z!: Float64Array; y!: Float64Array; head!: Float64Array; curv!: Float64Array; half!: Float64Array; bank!: Float64Array; wet!: Float64Array;
  length = 0; startS = 40; finishS = 0;
  notes: PaceNote[] = [];
  jumps: number[] = [];
  private near!: Int32Array; private nearW = 0;
  private base!: Float32Array; private baseW = 0;

  constructor(o: StageOptions) {
    this.name = o.name; this.size = o.size; this.seed = o.seed;
    this.cacheHills();
    const corners = this.layOut(o.length);
    this.profile();
    this.index();
    this.writeNotes(corners);
  }

  // ------------------------------------------------------------------------------------------------ land
  private rawHill(x: number, z: number): number { return PLACE.hill(x, z, PLACE.land ?? this.seed); }
  private cacheHills() {
    const w = (this.baseW = Math.ceil(this.size / BASE) + 2); this.base = new Float32Array(w * w);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) this.base[j * w + i] = this.rawHill(i * BASE, j * BASE);
  }
  /** The hills without the road. */
  hill(x: number, z: number): number {
    const w = this.baseW, gx = clamp(x / BASE, 0, w - 1.001), gz = clamp(z / BASE, 0, w - 1.001), i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, b = this.base, k = j * w + i;
    return (b[k] * (1 - u) + b[k + 1] * u) * (1 - v) + (b[k + w] * (1 - u) + b[k + w + 1] * u) * v;
  }

  // ------------------------------------------------------------------------------------------------ plan view
  /** Grow the road corner by corner, backing up whenever it leaves the map or comes too close to itself. */
  private layOut(target: number): Corner[] {
    interface Piece { pts: [number, number, number, number][]; corner?: { dir: number; r: number; ang: number } }
    const rand = rng(this.seed * 7919 + 13), S = this.size, margin = 150;
    const pieces: Piece[] = [];
    let x = S * 0.5, z = margin + 20, h = 0; const begin = PLACE.start?.(this.seed, 0); if (begin) ({ x, z, h } = begin);
    const clearance = 62, cell = 31;
    const occ = new Map<number, [number, number, number][]>();          // coarse hash of points with their arc length
    const key = (a: number, b: number) => Math.floor(a / cell) * 4096 + Math.floor(b / cell);
    let total = 0;
    const roll = (kappa: (u: number) => number, L: number): Piece['pts'] => {
      const pts: Piece['pts'] = []; let px = x, pz = z, ph = h; const n = Math.max(1, Math.round(L / DS));
      for (let i = 0; i < n; i++) { const k = kappa((i + 0.5) / n); ph += k * DS * 0.5; px += Math.sin(ph) * DS; pz += Math.cos(ph) * DS; ph += k * DS * 0.5; pts.push([px, pz, ph, k]); }
      return pts;
    };
    const ok = (pts: Piece['pts']) => {
      for (let i = 0; i < pts.length; i += 3) {
        const [a, b] = pts[i];
        if (a < margin || b < margin || a > S - margin || b > S - margin || (PLACE.allow && !PLACE.allow(a, b, this.seed))) return false;
        for (let gx = -2; gx <= 2; gx++) for (let gz = -2; gz <= 2; gz++) for (const q of occ.get(key(a + gx * cell, b + gz * cell)) ?? []) if (Math.abs(total + i - q[2]) > 130 && Math.hypot(q[0] - a, q[1] - b) < clearance) return false;
      }
      return true;
    };
    const push = (p: Piece) => {
      p.pts.forEach((q, i) => { if (i % 6 === 0) { const k = key(q[0], q[1]); (occ.get(k) ?? occ.set(k, []).get(k)!).push([q[0], q[1], total + i]); } });
      pieces.push(p); total += p.pts.length; const e = p.pts[p.pts.length - 1]; x = e[0]; z = e[1]; h = e[2];
    };
    const pop = () => {
      const p = pieces.pop(); if (!p) return; total -= p.pts.length;
      for (const list of occ.values()) for (let i = list.length - 1; i >= 0; i--) if (list[i][2] >= total) list.splice(i, 1);
      const q = pieces[pieces.length - 1], e = q.pts[q.pts.length - 1]; x = e[0]; z = e[1]; h = e[2];
    };
    push({ pts: roll(() => 0, 120) });
    let lastDir = 1, guard = 0;
    while (total < target && guard++ < 6000) {
      const f = total / target;
      // the stage has a rhythm: a flowing start, a tight technical middle, a fast finish
      const tight = f < 0.3 ? 0.3 : f < 0.62 ? 0.75 : 0.25;
      let placed = false;
      for (let tries = 0; tries < 14 && !placed; tries++) {
        const isCorner = pieces[pieces.length - 1].corner === undefined || rand() < 0.45;
        if (isCorner) {
          const q = rand(), want = PLACE.guide ? wrapPi(PLACE.guide(x, z, f, target) - h) : 0, dir = PLACE.guide ? (rand() < 0.35 + 0.6 * smoothstep(0.1, 0.9, Math.abs(want)) ? Math.sign(want) : -lastDir) : rand() < 0.72 ? -lastDir : lastDir;
          let r: number, ang: number;
          if (q < 0.26 * tight) { r = 11 + rand() * 4; ang = 2.5 + rand() * 0.55; }                             // hairpin
          else if (rand() < tight) { r = 20 + rand() * 32; ang = 0.7 + rand() * 1.1; }                          // 2 - 3
          else if (rand() < 0.6) { r = 55 + rand() * 60; ang = 0.45 + rand() * 0.85; }                          // 4 - 5
          else { r = 130 + rand() * 130; ang = 0.2 + rand() * 0.4; }                                            // 6
          if (PLACE.guide && dir === Math.sign(want) && Math.abs(want) > 1.7 && r > 32) { r = 12 + rand() * 12; ang = Math.min(Math.abs(want), 2.9); } else if (PLACE.guide && Math.abs(wrapPi(dir * ang - want)) > 1.9 && Math.abs(want) < 1.7) ang *= 0.55;
          const e = clamp(r * 0.42, 7, 34), L = ang * r + e, a = e / L;
          const pts = roll((u) => (dir / r) * Math.min(1, u / a, (1 - u) / a), L);
          if (ok(pts)) { push({ pts, corner: { dir, r, ang } }); lastDir = dir; placed = true; }
        } else {
          const L = 14 + Math.pow(rand(), 2.1) * (f < 0.62 && f > 0.3 ? 70 : 190), wob = (rand() - 0.5) * 0.0022, ph = rand() * 6;
          const pts = roll((u) => wob * Math.sin(u * 6.28 + ph), L);
          if (ok(pts)) { push({ pts }); placed = true; }
        }
      }
      if (!placed) for (let k = 0, m = 4 + Math.floor(rand() * 8); k < m && pieces.length > 1; k++) pop();
    }
    push({ pts: roll(() => 0, 170) });
    const all = pieces.flatMap((p) => p.pts), n = (this.n = all.length);
    this.x = new Float64Array(n); this.z = new Float64Array(n); this.head = new Float64Array(n); this.curv = new Float64Array(n);
    all.forEach((q, i) => { this.x[i] = q[0]; this.z[i] = q[1]; this.head[i] = q[2]; this.curv[i] = q[3]; });
    this.length = (n - 1) * DS; this.finishS = this.length - 150;
    const out: Corner[] = [];
    let s = 0; for (const p of pieces) { if (p.corner) out.push({ s0: s, s1: s + p.pts.length, ...p.corner }); s += p.pts.length; }
    return out;
  }

  // ------------------------------------------------------------------------------------------------ elevation, width, camber, wet patches
  private profile() {
    const n = this.n, smooth = (a: Float64Array, w: number, passes = 2) => {
      for (let p = 0; p < passes; p++) { const c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + a[i]; for (let i = 0; i < n; i++) { const r = Math.min(w, i, n - 1 - i); a[i] = (c[i + r + 1] - c[i - r]) / (2 * r + 1); } }
    };
    const y = (this.y = new Float64Array(n)); for (let i = 0; i < n; i++) y[i] = this.hill(this.x[i], this.z[i]);
    smooth(y, 45, 3);
    const gmax = 0.1; for (let i = 1; i < n; i++) y[i] = clamp(y[i], y[i - 1] - gmax * DS, y[i - 1] + gmax * DS);
    smooth(y, 12, 2);
    // rolling crests and dips; calmer in tight corners
    const calm = new Float64Array(n); for (let i = 0; i < n; i++) calm[i] = 1 - smoothstep(0.012, 0.04, Math.abs(this.curv[i])); smooth(calm, 14);
    for (let i = 0; i < n; i++) { const s = i * DS, e = smoothstep(60, 130, s) * (1 - smoothstep(this.finishS - 60, this.finishS + 10, s)); y[i] += e * calm[i] * ((noise2(s / 46, 3.3, this.seed + 21) - 0.5) * 2.6 + (noise2(s / 21, 9.1, this.seed + 22) - 0.5) * 0.55); }
    smooth(y, 5, 2);
    // a few real jumps on straights: a ramp, a lip and a falling landing
    const rand = rng(this.seed + 99); let last = -300;
    for (let i = 300; i < n - 420 && !PLACE.tar; i++) {
      if (i - last < (wild() ? 420 : 620)) continue;
      let straight = true; for (let k = -45; k <= 75 && straight; k += 5) if (Math.abs(this.curv[i + k]) > 0.0045) straight = false;
      if (!straight || rand() > (wild() ? 0.5 : 0.2)) continue;
      last = i; this.jumps.push(i * DS); const H = 0.9 + rand() * 0.4;
      for (let k = -30; k <= 45; k++) y[i + k] += k <= 0 ? H * Math.pow((k + 30) / 30, 1.6) : H * (1 - k / 45) ** 2;
    }
    smooth(y, 2, 1);
    this.half = new Float64Array(n); this.bank = new Float64Array(n); this.wet = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * DS, c = this.curv[i];
      this.half[i] = (PLACE.tar ? 3.05 : wild() ? 3.25 : 2.75) + (PLACE.tar ? 0.35 : 0.75) * noise2(s / 130, 1.7, this.seed + 31) + 0.5 * smoothstep(0.03, 0.08, Math.abs(c)) + 1.1 * (1 - smoothstep(60, 110, s)) + 0.9 * smoothstep(this.finishS - 30, this.finishS + 20, s);
      // d(height)/d(left): a left-hander (curv > 0) is higher on the right, its outside
      this.bank[i] = -clamp(c * 1.9, -0.075, 0.075) + (noise2(s / 60, 4.4, this.seed + 32) - 0.5) * 0.03;
      this.wet[i] = PLACE.wet * smoothstep(0.6 - 0.36 * PLACE.soak, 0.76 - 0.30 * PLACE.soak, noise2(s / 95, 8.2, this.seed + 33)) * smoothstep(100 - 75 * PLACE.soak, 160 - 100 * PLACE.soak, s);
    }
    smooth(this.half, 9); smooth(this.bank, 9);
  }

  private index() {
    const w = (this.nearW = Math.ceil(this.size / IDX) + 1), best = new Float32Array(w * w).fill(1e9); this.near = new Int32Array(w * w).fill(-1);
    const R = Math.ceil(REACH / IDX) + 1;
    for (let i = 0; i < this.n; i += 2) {
      const cx = Math.round(this.x[i] / IDX), cz = Math.round(this.z[i] / IDX);
      for (let j = Math.max(0, cz - R); j <= Math.min(w - 1, cz + R); j++) for (let k = Math.max(0, cx - R); k <= Math.min(w - 1, cx + R); k++) {
        const q = (k * IDX - this.x[i]) ** 2 + (j * IDX - this.z[i]) ** 2, id = j * w + k; if (q < best[id]) { best[id] = q; this.near[id] = i; }
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ queries
  private pr: Projection = { i: 0, t: 0, s: 0, d: 0, dist: 1e9 };
  /** Nearest point of the road. Returns a SHARED object (copy it to keep it), or null further than ~70 m away. */
  project(x: number, z: number): Projection | null {
    const w = this.nearW, gx = Math.round(x / IDX), gz = Math.round(z / IDX);
    if (gx < 0 || gz < 0 || gx >= w || gz >= w) return null;
    let i = this.near[gz * w + gx]; if (i < 0) return null;
    const X = this.x, Z = this.z;
    let q = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
    for (;;) {                                                                             // walk downhill along the samples
      let best = i;
      for (let k = Math.max(0, i - 2); k <= Math.min(this.n - 1, i + 2); k++) { const e = (X[k] - x) ** 2 + (Z[k] - z) ** 2; if (e < q) { q = e; best = k; } }
      if (best === i) break;
      i = best;
    }
    const h = this.head[i], fx = Math.sin(h), fz = Math.cos(h), rx = x - X[i], rz = z - Z[i], c = this.curv[i];
    const along = rx * fx + rz * fz, d0 = rx * fz - rz * fx;                                // left of heading h is (cos h, -sin h)
    const t = clamp(along / Math.max(0.25, 1 - c * d0), -1, 1), d = d0 - 0.5 * c * t * t;      // second order: follow the arc, not the tangent
    const p = this.pr; p.i = i; p.t = t; p.s = i * DS + t * DS; p.d = d; p.dist = Math.sqrt(q); return p;
  }
  private at(a: Float64Array, s: number): number { const u = clamp(s / DS, 0, this.n - 1.001), i = Math.floor(u); return a[i] + (a[i + 1] - a[i]) * (u - i); }
  halfAt(s: number) { return this.at(this.half, s); }
  curvAt(s: number) { return this.at(this.curv, s); }
  wetAt(s: number) { return this.at(this.wet, s); }
  headAt(s: number) { return this.at(this.head, s); }
  elevAt(s: number) { return this.at(this.y, s); }
  /** Point `d` metres left of the centreline at `s`, on the ground, with the road's heading and slope. */
  pose(s: number, d = 0): { pos: V3; heading: number; pitch: number } {
    const h = this.headAt(s), x = this.at(this.x, s) + Math.cos(h) * d, z = this.at(this.z, s) - Math.sin(h) * d;
    return { pos: [x, this.height(x, z), z], heading: h, pitch: Math.atan((this.elevAt(s + 2) - this.elevAt(s - 2)) / 4) };
  }
  /** Lateral wander of the wheel tracks. */
  line(s: number) { return (noise2(s / 40, 2.2, this.seed + 41) - 0.5) * 0.8; }

  /** Cross-section relative to the centreline height: camber, crown, wheel ruts, a loose berm, a ditch, then the bank. */
  private section(s: number, d: number, w: number, firm: boolean): number {
    const a = Math.abs(d), on = 1 - smoothstep(w - 0.3, w + 0.9, a); if (PLACE.snow) return this.winter(s, d, w, a, on, firm);
    let h = this.at(this.bank, s) * clamp(d, -w - 1, w + 1) - 0.0144 * Math.min(a, w);
    const line = this.line(s), rut = (0.028 + (0.05 + 0.018 * PLACE.soak) * this.at(this.wet, s)) * (PLACE.tar ? 0.42 : 1), r1 = d - line - 0.84, r2 = d - line + 0.84;
    h -= on * rut * (Math.exp(-r1 * r1 * 9) + Math.exp(-r2 * r2 * 9));
    if (PLACE.tar) return h - 0.05 * smoothstep(w, w + 0.25, a) - 0.12 * Math.exp(-((a - w - 0.95) ** 2) * 4.5);
    h += 0.07 * Math.exp(-((a - w - 0.05) ** 2) * 7);
    h -= (0.2 + 0.16 * noise2(s / 35, d > 0 ? 5 : 6, this.seed + 42)) * (1 - 0.3 * PLACE.soak) * Math.exp(-((a - w - 1.05) ** 2) * 4.2);
    return h;
  }
  /** The same road under snow: two shallow polished tracks between the lumpy banks a plough has left. The banks are soft: a tyre (`firm`) sinks more than half way into them. */
  private winter(s: number, d: number, w: number, a: number, on: number, firm: boolean): number {
    const line = this.line(s), r1 = d - line - 0.84, r2 = d - line + 0.84; let h = this.at(this.bank, s) * clamp(d, -w - 1, w + 1) - 0.010 * Math.min(a, w) - on * 0.022 * (Math.exp(-r1 * r1 * 8) + Math.exp(-r2 * r2 * 8));
    if (a < w - 0.7) return h;
    const side = d > 0 ? 5 : 6, H = PLACE.snow * smoothstep(20, 50, s) * (0.62 + 0.75 * noise2(s / 17, side, this.seed + 46)), lump = (noise2(s / 1.3, d * 1.1, this.seed + 47) - 0.5) * 0.26 + (noise2(s / 0.62, d * 1.9, this.seed + 48) - 0.5) * 0.11, e = a - w - 0.22 * (noise2(s / 2.6, side + 2, this.seed + 49) - 0.5);
    h += H * smoothstep(-0.12, 0.85, e) * (1 - 0.45 * smoothstep(1.1, 3.2, e)) * (firm ? 0.38 : 1) + (firm ? 0 : lump * smoothstep(0.0, 0.7, e) * (1 - 0.6 * smoothstep(1.4, 3, e)) * Math.min(1, H / 0.4)); return h;
  }
  /** Flat rock worn level with a savanna road, 0 .. 1. */
  slab(s: number, d: number): number { return smoothstep(0.64, 0.74, noise2(s / 2.1, d / 1.2 + 9, 74)) * smoothstep(0.5, 0.62, noise2(s / 38, 3, this.seed + 49)); }
  /** Fine roughness the meshes do not show but the tyres feel (m): stones, washboard before corners. */
  private roughness(s: number, d: number): number {
    if (PLACE.tar) return (noise2(s * 1.1, d * 1.3, 71) - 0.5) * 0.007 + (noise2(s * 0.32, d * 0.6, 72) - 0.5) * 0.016;
    const c = Math.abs(this.at(this.curv, s + 12)), slab = wild() ? 0.045 * this.slab(s, d) : 0;
    return slab + (noise2(s * 1.6, d * 1.9, 71) - 0.5) * 0.02 + (noise2(s * 0.55, d * 0.8, 72) - 0.5) * 0.034 + Math.sin(s * 8.2) * 0.006 * smoothstep(0.012, 0.035, c);
  }

  /** THE ground height. With `fine` it includes the roughness the tyres feel. */
  height(x: number, z: number, fine: boolean | 'firm' = false): number {
    const p = this.project(x, z), firm = fine !== false;
    if (!p) return this.hill(x, z) + this.bumps(x, z) - (firm && PLACE.snow ? 0.2 : 0);
    const { s, d, dist } = p, w = this.at(this.half, s), a = Math.abs(d), road = this.at(this.y, s);
    let h = road + this.section(s, d, w, firm);
    if (a > w + 0.7) {
      const base = this.hill(x, z) + this.bumps(x, z), delta = base - road;
      // the bank: cut into the hill or built up above it, wider where the land differs more
      const edge = smoothstep(w + 1.0, w + 1 + PLACE.bank(delta), a);
      const lip = (0.5 + 0.6 * PLACE.soak * smoothstep(0.35, 0.7, noise2(s / 60, d > 0 ? 7 : 8, this.seed + 44))) * smoothstep(w + 0.9, w + 2.6 + 1.5 * PLACE.soak, a) * (0.35 + 1.1 * noise2(s / 28, d > 0 ? 1 : 2, this.seed + 43));       // a raised verge along most of the road
      h = lerp(h + lip, base + lip * (1 - edge), edge);
      if (dist > REACH - 14) h = lerp(h, base, smoothstep(REACH - 14, REACH - 2, dist));
    }
    if (firm && PLACE.snow) h -= 0.2 * smoothstep(w + 1.5, w + 4, a);
    if (fine === true) h += PLACE.snow && a < w + 0.5 ? this.roughness(s, d) * 0.6 : a < w + 0.5 ? this.roughness(s, d) : (noise2(x * 1.1, z * 1.1, 73) - 0.5) * 0.06;
    return h;
  }
  private bumps(x: number, z: number) { return (noise2(x / 9, z / 9, 51) - 0.5) * 0.7 + (noise2(x / 3.1, z / 3.1, 52) - 0.5) * 0.18; }
  normal(x: number, z: number, e = 0.22, firm: false | 'firm' = false): V3 {
    const dx = (this.height(x + e, z, firm) - this.height(x - e, z, firm)) / (2 * e), dz = (this.height(x, z + e, firm) - this.height(x, z - e, firm)) / (2 * e), l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  }

  /** Standing water in the ruts of wet stretches: 0..1. */
  puddle(s: number, d: number): number {
    const wet = this.at(this.wet, s); if (wet <= 0.05 || PLACE.snow) return 0;
    const line = this.line(s), r = Math.min(Math.abs(d - line - 0.84), Math.abs(d - line + 0.84));
    return wet * smoothstep(0.62 - 0.25 * PLACE.soak, 0.72 - 0.25 * PLACE.soak, noise2(s / 7, d > line ? 3 : 4, this.seed + 45)) * (1 - smoothstep(0.35, 0.6, r));
  }
  private sf: Surface = { kind: 'gravel', mu: 1, drag: 0, loose: 0, wet: 0, peak: 1 };
  /** What a tyre at a projected point stands on. Returns a SHARED object. */
  surface(p: Projection | null): Surface {
    const f = this.sf; f.peak = 1; if (PLACE.snow) return this.frozen(p, f);
    if (!p) { f.kind = 'grass'; f.mu = 0.62; f.drag = 0.075; f.loose = 0.35; f.wet = 0.3; return f; }
    const { s, d } = p, w = this.at(this.half, s), a = Math.abs(d), wet = this.at(this.wet, s);
    if (a > w + 0.6) { const g = smoothstep(w + 0.6, w + 1.6, a); f.kind = g > 0.5 ? 'grass' : 'verge'; f.mu = lerp(0.74, 0.62, g); f.drag = lerp(0.05, 0.075, g); f.loose = lerp(0.9, 0.35, g); f.wet = 0.3; return f; }
    if (PLACE.tar) { const pud = this.puddle(s, d), rim = smoothstep(w - 0.1, w + 0.45, a); f.kind = pud > 0.3 ? 'puddle' : 'tar'; f.mu = lerp((1.02 - 0.05 * wet) * (1 - 0.16 * pud), 0.78, rim); f.drag = 0.012 + 0.03 * pud + 0.03 * rim; f.loose = 0.6 * rim; f.wet = 0.5; f.peak = lerp(0.68, 1, rim); return f; }
    const line = this.line(s), swept = Math.max(Math.exp(-((d - line - 0.84) ** 2) * 5), Math.exp(-((d - line + 0.84) ** 2) * 5));
    const edge = smoothstep(w - 0.8, w, a), pud = this.puddle(s, d);
    f.kind = pud > 0.3 ? 'puddle' : wet > 0.5 ? 'mud' : 'gravel';
    f.mu = (0.86 + 0.07 * swept - 0.09 * edge) * (1 - (0.13 - 0.10 * PLACE.soak) * wet) * (1 - (0.18 - 0.11 * PLACE.soak) * pud);          // deep mud everywhere, but the tyres cut through to the stones below: even grip, not ice in patches
    f.drag = 0.016 + 0.014 * edge + (0.016 + 0.008 * PLACE.soak) * wet + (0.05 - 0.028 * PLACE.soak) * pud; f.loose = clamp((0.75 - 0.35 * swept + 0.35 * edge) * PLACE.loose, 0, 1); f.wet = Math.max(wet, pud);
    return f;
  }

  /** Studs on packed snow, on ice, and up to the axles in what lies beside the road. */
  private frozen(p: Projection | null, f: Surface): Surface {
    f.wet = 0; if (!p) { f.kind = 'grass'; f.mu = 0.56; f.drag = 0.13; f.loose = 1; return f; }
    const { s, d } = p, w = this.at(this.half, s), a = Math.abs(d), ice = this.at(this.wet, s), line = this.line(s), swept = Math.max(Math.exp(-((d - line - 0.84) ** 2) * 5), Math.exp(-((d - line + 0.84) ** 2) * 5)), out = smoothstep(w - 0.1, w + 0.7, a);
    f.kind = out > 0.5 ? (a > w + 2.5 ? 'grass' : 'bank') : ice > 0.5 && swept > 0.4 ? 'ice' : 'snow';
    f.mu = lerp((0.72 + 0.03 * (1 - swept)) * (1 - 0.13 * ice * (0.5 + 0.5 * swept)), 0.56, out);
    f.drag = lerp(0.018 + 0.012 * (1 - swept), a > w + 2.5 ? 0.13 : 0.2, out); f.loose = lerp(clamp(0.75 - 0.4 * swept - 0.3 * ice, 0.1, 1), 1, out); return f;
  }

  // ------------------------------------------------------------------------------------------------ pace notes
  private writeNotes(corners: Corner[]) {
    const N: PaceNote[] = [], mk = (s: number, end: number, kind: NoteKind, dir = 0, grade = 6, long = false): PaceNote => ({ s, end, kind, dir, grade, long, caution: false, gap: 0, text: '', short: '' });
    for (const c of corners) {
      const grade = c.r < 17 && c.ang > 2.1 ? 0 : c.r < 24 ? 1 : c.r < 35 ? 2 : c.r < 55 ? 3 : c.r < 85 ? 4 : c.r < 130 ? 5 : 6;
      if (grade === 6 && c.ang < 0.24) continue;
      if (c.s0 > this.finishS) continue;
      N.push(mk(c.s0, c.s1, 'corner', c.dir, grade, c.r * c.ang > 75 && grade < 6 && grade > 0));
    }
    for (const j of this.jumps) N.push(mk(j - 8, j + 12, 'jump'));
    // blind crests: a sharp convex bend of the profile on a fast stretch
    for (let i = 160, last = 0; i < this.finishS - 30; i++) {
      const k = (this.y[i - 9] + this.y[i + 9] - 2 * this.y[i]) / 81;
      if (k < -0.0065 && i - last > 110 && Math.abs(this.curv[i]) < 0.012 && !this.jumps.some((j) => Math.abs(j - i) < 70) && !N.some((q) => Math.abs(q.s - i) < 12)) { last = i; N.push(mk(i - 6, i + 6, 'crest')); }
    }
    N.push(mk(this.finishS, this.finishS, 'finish'));
    N.sort((a, b) => a.s - b.s);
    N.forEach((n, i) => {
      const next = N[i + 1]; n.gap = next ? Math.max(0, next.s - n.end) : 0;
      const side = n.dir > 0 ? 'left' : 'right';
      if (n.kind === 'corner') {
        n.caution = n.grade <= 2 && (i === 0 || N[i - 1].gap > 90);
        n.text = (n.caution ? 'Caution, ' : '') + (n.grade === 0 ? 'hairpin ' + side : `${side} ${CORNER_NAMES[n.grade].toLowerCase()}`) + (n.long ? ' long' : '');
        n.short = (n.grade === 0 ? 'HP' : String(n.grade)) + (n.long ? ' LONG' : '');
      } else if (n.kind === 'jump') { n.caution = true; n.text = 'jump'; n.short = 'JUMP'; } else if (n.kind === 'crest') { n.text = 'over crest'; n.short = 'CREST'; } else { n.text = 'over finish'; n.short = 'FINISH'; }
      if (n.kind !== 'finish' && next) { if (n.gap < 18) n.text += ', into'; else if (n.gap >= 45) n.text += ', ' + Math.round(n.gap / 10) * 10; }
    });
    this.notes = N;
  }

  headingError(s: number, yaw: number) { return wrapPi(yaw - this.headAt(s)); }
}
