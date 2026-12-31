import { Geometry, Material, Mesh, Texture, type Engine, type RenderView } from 'idev-engine';
import { add, CELLS as C, clamp, cross, dot, mul, noise2, norm, smoothstep, sub, type V3 } from '../core/math';
import type { Car } from '../sim/car';
import { PLACE } from '../stage/places';
import type { Stage } from '../stage/stage';
import { puddleMask } from './textures';

/** One stretch of standing water in one rut, metres along the road. */
export interface Run { side: number; a: number; z: number }
interface Pane { k: number; centre: V3; n: V3; r: V3; u: V3; mesh: Mesh; at: Float32Array; px: Int32Array; pp: Float32Array; shore: Float32Array }
interface Slot { view: RenderView; mask: Texture; data: Uint8Array; mat: Material; pane: Pane | null; fade: number; /** Where the camera was when the mask was last painted. */ from: V3 | null }

/** The middle of the water surface at `s` in one rut, and the road's direction there. */
export function waterline(st: Stage, side: number, s: number, row: number) { const c = st.pose(s), k = side > 0 ? 61 : 62, l = st.line(s) + side + (noise2(s / 2.1, k, 5) - 0.5) * (0.2 + 0.25 * PLACE.soak), ch = Math.cos(c.heading), sh = Math.sin(c.heading); let y = 0; for (const j of [-2, -1, 0, 1, 2]) { const o = s + j * row; y += st.pose(o, st.line(o) + side).pos[1] / 5; } return { /** Width: the shore wanders. */ w: PLACE.soak ? 0.30 + 0.75 * noise2(s / 1.7, k, 6) + 0.55 * noise2(s / 0.75, k, 7) : 0.55 + 0.5 * noise2(s / 1.3, k, 6) + 0.12 * noise2(s / 0.5, k, 7), x: c.pos[0] + ch * l, y: y + (PLACE.soak ? 0.012 + 0.050 * noise2(s / 2.3, k, 8) + 0.034 * noise2(s / 0.95, k, 9) : 0.045), z: c.pos[2] - sh * l, ch, sh }; }

const LONG = 16, SIZE = 17.6, N = 256, COLS = 4, STEP = 0.3, EPS = 0.007;

/**
 * What the water shows. The road is divided into panes 16 m long; the three nearest ones ahead that hold water each get a true mirror picture (the scene drawn from below, see `RenderView.reflect`), laid
 * over the puddles with a mask that knows the shoreline and how shallow the view of every spot is: water is dark when you look down into it and a mirror when you look along it.
 */
export class Puddles {
  private slots: Slot[]; private panes = new Set<number>(); private t = 0; private edge = puddleMask(); private at = 0;
  constructor(readonly engine: Engine, readonly stage: Stage, readonly runs: Run[], readonly row: number, res: number, every: number) {
    for (const r of runs) for (let k = Math.floor(r.a / LONG); k <= Math.floor(r.z / LONG); k++) this.panes.add(k);
    this.slots = [0, 1, 2].map((turn) => {
      const view = engine.renderer.addView({ width: res, height: res, every: every * 3 }), data = new Uint8Array(N * N * 4), mask = Texture.fromPixels(engine.device, N, N, data, { mips: false }); view.enabled = false; view.frame = turn * every;                                      // they take turns: one picture every `every` frames
      return { view, mask, data, pane: null, fade: 0, from: null, mat: new Material({ color: 0x000000, emissive: 0xc4bcae, emissiveMap: view.texture, map: mask, transparent: true, roughness: 1 }) };
    });
  }

  private build(k: number, mat: Material): Pane {
    const st = this.stage, s0 = k * LONG, s1 = s0 + LONG, w = (side: number, s: number): V3 => { const q = waterline(st, side, s, this.row); return [q.x, q.y, q.z]; }, a = w(-0.84, s0), b = w(0.84, s0), c = w(-0.84, s1), d = w(0.84, s1);
    const centre = mul(add(add(a, b), add(c, d)), 0.25), along = sub(add(c, d), add(a, b)), over = sub(add(b, d), add(a, c)); let n = norm(cross(along, over)); if (n[1] < 0) n = mul(n, -1);
    const ref: V3 = Math.abs(n[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0], u = norm(sub(ref, mul(n, dot(ref, n)))), r = cross(u, n);                                                       // the same axes the engine gives the glass
    const P: number[] = [], I: number[] = [], px: number[] = [], pp: number[] = [], sh: number[] = [], seen = new Map<number, number>();
    for (const run of this.runs) {
      const lo = Math.max(run.a, s0), hi = Math.min(run.z, s1); if (hi - lo < 0.05) continue; const rows = Math.max(1, Math.ceil((hi - lo) / STEP)), base = P.length / 3;
      for (let i = 0; i <= rows; i++) { const q = waterline(st, run.side, lo + ((hi - lo) * i) / rows, this.row); for (let j = 0; j <= COLS; j++) { const e = (j / COLS - 0.5) * q.w; P.push(q.x + q.ch * e, q.y + EPS, q.z - q.sh * e); } if (i) for (let j = 0; j < COLS; j++) { const o = base + (i - 1) * (COLS + 1) + j; I.push(o, o + COLS + 1, o + 1, o + 1, o + COLS + 1, o + COLS + 2); } }
      const cell = SIZE / N, m = Math.ceil((hi - lo) / (cell * 0.7)), g = Math.ceil(1 / (cell * 0.7)); let q = waterline(st, run.side, lo, this.row), q1 = q, i1 = -1;
      for (let i = 0; i <= m; i++) {
        const f = (i / m) * rows, i0 = Math.min(rows - 1, Math.floor(f)); if (i0 !== i1) { q = waterline(st, run.side, lo + ((hi - lo) * i0) / rows, this.row); q1 = waterline(st, run.side, lo + ((hi - lo) * (i0 + 1)) / rows, this.row); i1 = i0; } const t = f - i0, v = (lo + ((hi - lo) * i) / m - run.a) / (run.z - run.a);
        for (let j = 0; j <= g; j++) { const e = j / g - 0.5, E = e * (q.w + (q1.w - q.w) * t), p: V3 = [q.x + (q1.x - q.x) * t + q.ch * E, q.y + (q1.y - q.y) * t, q.z + (q1.z - q.z) * t - q.sh * E], o = sub(p, centre), X = Math.floor((0.5 + dot(o, r) / SIZE) * N), Y = Math.floor((0.5 - dot(o, u) / SIZE) * N); if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const al = this.edge[(Math.min(255, Math.floor(v * 256)) * 256 + Math.min(255, Math.floor((e + 0.5) * 256))) * 4 + 3] / 255; if (al < 0.02) continue; const id = Y * N + X, had = seen.get(id); if (had !== undefined) { sh[had] = Math.max(sh[had], al); continue; } seen.set(id, px.length); px.push(id); pp.push(...p); sh.push(al); }
      }
    }
    const nn = P.map((_, i) => n[i % 3]), mesh = new Mesh(new Geometry({ positions: P.map((v) => v * C), normals: nn, uvs: new Float32Array((P.length / 3) * 2), indices: I }), mat); mesh.castShadow = false; mesh.renderOrder = 2; this.engine.scene.add(mesh);
    return { k, centre, n, r, u, mesh, at: Float32Array.from(P), px: Int32Array.from(px), pp: Float32Array.from(pp), shore: Float32Array.from(sh) };
  }
  private drop(o: Slot) { if (!o.pane) return; this.engine.scene.remove(o.pane.mesh); o.pane.mesh.geometry.dispose(); for (const i of o.pane.px) o.data[i * 4 + 3] = 0; o.pane = null; o.fade = 0; o.view.enabled = false; }

  /** `eye` in metres, `s` = where the camera is along the road, `ahead` = +1 looking towards the finish, -1 looking back. */
  update(dt: number, eye: V3, s: number, ahead: number, car: Car) {
    this.t += dt; const want: number[] = [], k0 = Math.floor((s + 1.5 * ahead) / LONG); for (let i = 0; i <= 3 && want.length < 3; i++) { const k = k0 + i * ahead; if (this.panes.has(k)) want.push(k); }
    for (const o of this.slots) if (o.pane && !want.includes(o.pane.k)) { o.fade -= dt * 6; if (o.fade <= 0) this.drop(o); }
    for (const k of want) if (!this.slots.some((o) => o.pane?.k === k)) { const o = this.slots.find((q) => !q.pane); if (!o) break; o.pane = this.build(k, o.mat); o.fade = 0; o.from = null; o.mat.opacity = 0; o.view.enabled = true; break; }
    this.at = (this.at + 1) % 6; const others = this.slots.flatMap((o) => (o.pane ? [o.pane.mesh] : []));
    this.slots.forEach((o, i) => {
      const p = o.pane; if (!p) return; if (o.from && want.includes(p.k)) o.fade = Math.min(1, o.fade + dt * 4); o.mat.opacity = o.fade; o.view.hide = others; o.view.reflect(mul(eye, C), mul(add(p.centre, mul(p.n, EPS)), C), p.n, SIZE * C, SIZE * C);
      
      /* One upload a frame at most, to keep frames even: ripples of the nearest water on even frames, on odd ones the panes take turns with the rest. */
      if (this.at % 2 === 0) { if (p.k === want[0]) this.waves(p, car); return; }
      if (this.at !== i * 2 + 1) return; const f = o.from; if (!f || Math.hypot(eye[0] - f[0], eye[1] - f[1], eye[2] - f[2]) > 0.15) { this.paint(o, p, eye); if (!f) this.waves(p, car); o.from = [...eye]; } else if (p.k !== want[0]) this.waves(p, car);
    });
  }
  /** Shoreline times Fresnel. */
  private paint(o: Slot, p: Pane, eye: V3) {
    const h = dot(sub(eye, p.centre), p.n), D = o.data; for (let i = 0; i < p.px.length; i++) { const dx = eye[0] - p.pp[i * 3], dy = eye[1] - p.pp[i * 3 + 1], dz = eye[2] - p.pp[i * 3 + 2], away = Math.sqrt(dx * dx + dy * dy + dz * dz), c = 1 - clamp(h / away, 0, 1), f = 0.1 + 0.9 * c * c * c * c * c; D[p.px[i] * 4 + 3] = 255 * p.shore[i] * Math.min(0.85, f * 1.1) * smoothstep(50, 34, away); }
    this.engine.device.queue.writeTexture({ texture: o.mask.gpu }, D as unknown as GPUAllowSharedBufferSource, { bytesPerRow: N * 4 }, [N, N]);
  }
  /** A breath of wind on the water, and rings round a wheel that has just been through it. */
  private waves(p: Pane, car: Car) {
    const U = p.mesh.geometry.uvs, t = this.t, A = p.at, v = Math.min(1, car.kmh / 40);
    for (let i = 0, j = 0; i < A.length; i += 3, j += 2) {
      const x = A[i], z = A[i + 2]; let a = Math.cos(x * 5.1 + z * 2.3 + t * 2.6) * 0.016 + Math.cos(x * -2.7 + z * 7.9 + t * 3.4) * 0.010, b = Math.cos(z * 4.7 - x * 3.1 + t * 2.9) * 0.016 + Math.cos(z * 8.3 + x * 5.3 + t * 3.9) * 0.010;
      if (PLACE.rain) { a += PLACE.rain * 0.020 * Math.sin(x * 19.7 + t * 23.0) * Math.cos(z * 23.1 - t * 17.0); b += PLACE.rain * 0.020 * Math.cos(x * 21.3 - t * 19.0) * Math.sin(z * 18.7 + t * 25.0); }
      if (v > 0.03) for (const w of car.wheels) { const dx = x - w.contact[0], dz = z - w.contact[2], d2 = dx * dx + dz * dz; if (d2 > 12) continue; const d = Math.sqrt(d2) + 0.05, k = v * 0.16 * smoothstep(3.4, 0.2, d) * Math.sin(d * 9 - t * 17); a += (dx / d) * k; b += (dz / d) * k; }
      const o: V3 = [x - p.centre[0] + a, A[i + 1] - p.centre[1], z - p.centre[2] + b]; U[j] = 0.5 + dot(o, p.r) / SIZE; U[j + 1] = 0.5 - dot(o, p.u) / SIZE;
    }
    p.mesh.geometry.touch();
  }
}
