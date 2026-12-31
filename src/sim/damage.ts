import { clamp, smoothstep, type V3 } from '../core/math';
import { SPEC } from './specs';

/** Metal that has just given way: the hull at `point` (car's frame, on the undamaged outline) went from `from` to `to` metres deep along `normal` (pointing into the car). */
export interface Crush { point: V3; normal: V3; from: number; to: number; /** Radius of what it hit. */ radius: number; kind: 'tree' | 'ground' | 'post' }
export type Part = 'wing' | 'splitter' | 'mirrorL' | 'mirrorR';
/** Half width and half length of the hull. */
export const HX = 0.92, HZ = 2.02;
const BINS = 24, AXLE = [SPEC.axleF, -SPEC.axleR];

/**
 * What a crash does to the car. The body is a crumple zone: `crush` remembers how deep every part of the outline has been pushed in (so a second hit in the same place meets metal that is already
 * folded), and each mechanical part fails by where and how deep the metal went. Everything the driver can feel comes from here; the picture follows the same numbers.
 */
export class Damage {
  /** 0..1 each: overall, engine, radiator (loses its water), brakes. */
  body = 0; engine = 0; radiator = 0; brakes = 0;
  /** Water temperature, Celsius. */
  water = 88;
  /** Each wheel's steering out of true (radians, + = points left), and how flat its tyre is (0..1). */
  toe = [0, 0, 0, 0]; flat = [0, 0, 0, 0]; punctured = [false, false, false, false];
  lost = new Set<Part>(); /** 0 whole, 1 cracked, 2 crazed or gone. */ screen = 0; sideL = false; sideR = false; rearGlass = false; lampL = false; lampR = false;
  /** Front, rear, left, right: metres of crush along each side of the outline. */
  private zones = [0, 1, 2, 3].map(() => new Float32Array(BINS));

  private bin(face: number, u: number) { const h = face < 2 ? HX : HZ; return clamp(Math.floor(((u + h) / (2 * h)) * BINS), 0, BINS - 1); }
  crushAt(face: number, u: number) { return this.zones[face][this.bin(face, u)]; }
  /** A round thing of radius `r` has reached `depth` at `u`: the hollow it leaves is its own shape. */
  setCrush(face: number, u: number, depth: number, r: number) {
    const h = face < 2 ? HX : HZ, z = this.zones[face]; for (let b = 0; b < BINS; b++) { const d = ((b + 0.5) / BINS) * 2 * h - h - u; z[b] = Math.max(z[b], depth - (d * d) / (2 * r)); }
    const c = this.bin(face, u); z[c] = Math.max(z[c], depth);
  }

  /** How hot the engine is beyond what it can take, 0..1. */
  get cooking() { return clamp((this.water - 112) / 28, 0, 1); }
  get power() { return (1 - 0.45 * this.engine) * (1 - 0.5 * this.cooking); }
  get aeroF() { return this.lost.has('splitter') ? 0.35 : 1; }
  get aeroR() { return this.lost.has('wing') ? 0.12 : 1; }
  /** The worst bent wheel, radians. */
  get bent() { return Math.max(...this.toe.map(Math.abs)); }

  /** Time passes: water boils away through a holed radiator, punctured tyres go down. `load` = how hard the engine is working, 0..1. */
  step(dt: number, load: number) {
    const to = 88 + this.radiator * (14 + 88 * load); this.water += (to - this.water) * dt / (to > this.water ? 16 : 34); if (this.cooking > 0) this.engine = Math.min(0.85, Math.max(this.engine, this.engine + this.cooking * 0.012 * dt));
    for (let i = 0; i < 4; i++) if (this.punctured[i]) this.flat[i] = Math.min(1, this.flat[i] + dt * 0.4);
  }

  /** The metal moved: work out what broke. `real` = false keeps the car driving as new (only the looks suffer). */
  apply(c: Crush, real: boolean) {
    const [x, y, z] = c.point, n = c.normal, side = x >= 0 ? 1 : -1, grow = (a: number, b: number) => smoothstep(a, b, c.to) - smoothstep(a, b, c.from), past = (d: number) => c.to >= d;
    this.body = clamp(this.body + (c.to - c.from) * 0.9, 0, 1); const L = side > 0;
    if (c.kind === 'ground') {
      if (n[1] < -0.4 && y > 0.7) { if (past(0.03)) this.screen = Math.max(this.screen, past(0.09) ? 2 : 1); if (z < -0.7) this.lost.add('wing'); }                 // on its roof
      if (Math.abs(n[0]) > 0.5 && y > 0.1 && past(0.04)) { this.lost.add(L ? 'mirrorL' : 'mirrorR'); if (L) this.sideL = true; else this.sideR = true; }
      if (y < 0 && z > 1.4 && past(0.03)) { this.lost.add('splitter'); if (real) this.radiator = clamp(this.radiator + grow(0.05, 0.16) * 0.5, 0, 1); }
      return;
    }
    const wheel = (i: number, toe: number, punct: boolean) => { if (!real) return; this.toe[i] = clamp(this.toe[i] + toe * 0.6, -0.06, 0.06); this.brakes = clamp(this.brakes + Math.abs(toe) * 2, 0, 0.8); if (punct) this.punctured[i] = true; };
    if (Math.abs(n[2]) >= Math.abs(n[0]) && n[2] < 0) {                                                     // the nose
      if (past(0.14)) this.lost.add('splitter'); if (past(0.28)) this.screen = Math.max(this.screen, past(0.5) ? 2 : 1);
      if (past(0.12) && Math.abs(x) > 0.3) { if (L) this.lampL = true; else this.lampR = true; }
      if (real && Math.abs(x) < 0.78) { this.radiator = clamp(this.radiator + grow(0.08, 0.4), 0, 1); this.engine = clamp(this.engine + 0.7 * grow(0.32, 0.8), 0, 0.85); }
      if (Math.abs(x) > 0.5) wheel(L ? 0 : 1, side * 0.10 * grow(0.12, 0.55), past(0.5));
    } else if (Math.abs(n[2]) >= Math.abs(n[0])) {                                                          // the tail
      if (past(0.16)) this.lost.add('wing'); if (past(0.36)) this.rearGlass = true; if (Math.abs(x) > 0.5) wheel(L ? 2 : 3, -side * 0.08 * grow(0.15, 0.55), past(0.55));
    } else {                                                                                                  // a flank
      if (z > 0.25 && z < 0.95 && past(0.02)) this.lost.add(L ? 'mirrorL' : 'mirrorR'); if (z > -1.5 && z < 0.85 && past(0.1)) { if (L) this.sideL = true; else this.sideR = true; }
      AXLE.forEach((a, k) => { if (Math.abs(z - a) < 0.45) wheel(k * 2 + (L ? 0 : 1), -side * Math.sign(z - a || 1) * 0.10 * grow(0.02, 0.24), past(0.11)); });
    }
  }
  /** The co-driver changes the wheels that are flat or bent and tops up the water. Returns how many wheels. */
  mend(): number { let k = 0; for (let i = 0; i < 4; i++) { if (this.punctured[i] || Math.abs(this.toe[i]) > 0.012) k++; this.punctured[i] = false; this.toe[i] = 0; this.flat[i] = 0; } this.water = Math.min(this.water, 96); return k; }
}
