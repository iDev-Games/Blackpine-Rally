import { Geometry, Mesh, Object3D, Skeleton, SoftBody, type Group } from 'idev-engine';
import { CELLS as C, clamp, smoothstep, type V3 } from '../core/math';
import { HX, HZ, type Crush } from '../sim/damage';

/** A place that was hit: which side of the outline (0 nose, 1 tail, 2 left, 3 right, 4 anywhere), where, how deep. Metres, car's frame. */
interface Dent { face: number; at: V3; n: V3; depth: number; r: number; wide: number; reach: number; seed: number }
interface Skin { mesh: Mesh; g: Geometry; home: Float32Array; homeN: Float32Array; homeC: Uint8Array | null; paint: boolean; /** Out of date: the area that changed since it was last shaped (metres). */ lo: V3; hi: V3; dirty: boolean; bent?: boolean; /** Inside the car: shaped once the crash is over, one mesh a frame. */ late: boolean; /** False for carbon: it bends or breaks, it does not fold. */ folds: boolean; /** The paint this layer of mud lies on: it copies its shape. */ under: Skin | null; /** Its ends, tail and nose (metres). */ far: [number, number] }

const ends = (P: Float32Array): [number, number] => { let a = 1e9, b = -1e9; for (let i = 2; i < P.length; i += 3) { a = Math.min(a, P[i]); b = Math.max(b, P[i]); } return [a / C, b / C]; };
const rank = (s: Skin) => (s.paint ? 0 : s.under ? 1 : 2);
const fold = (x: number) => { const f = x - Math.floor(x); return 1 - 4 * Math.abs(f - 0.5); };              // a zigzag, -1..1: sheet metal folds, it does not ripple
/** Split every long edge near the ends and flanks of the car, so that a big flat part has enough corners to bend. Neighbouring triangles split alike, so no cracks open. */
function finer(o: Geometry, max = 0.17 * C): Geometry {
  let I = Array.from(o.indices); const P = Array.from(o.positions), N = Array.from(o.normals), U = Array.from(o.uvs), K = o.colors ? Array.from(o.colors) : null;
  for (let pass = 0; pass < 5; pass++) {
    const mid = new Map<number, number>(), n0 = P.length / 3, long = (a: number, b: number) => { const zone = Math.max(Math.abs(P[a * 3 + 2]), Math.abs(P[b * 3 + 2])) > 0.8 * C || Math.max(Math.abs(P[a * 3]), Math.abs(P[b * 3])) > 0.6 * C; return zone && Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]) > max; };
    const half = (a: number, b: number) => { const k = Math.min(a, b) * n0 + Math.max(a, b); let m = mid.get(k); if (m !== undefined) return m; m = P.length / 3; mid.set(k, m); for (let c = 0; c < 3; c++) { P.push((P[a * 3 + c] + P[b * 3 + c]) / 2); N.push((N[a * 3 + c] + N[b * 3 + c]) / 2); } for (let c = 0; c < 2; c++) U.push((U[a * 2 + c] + U[b * 2 + c]) / 2); if (K) for (let c = 0; c < 4; c++) K.push((K[a * 4 + c] + K[b * 4 + c]) / 2); return m; };
    const J: number[] = []; let any = false;
    for (let t = 0; t < I.length; t += 3) {
      let a = I[t], b = I[t + 1], c = I[t + 2]; let x = long(a, b), y = long(b, c), z = long(c, a); const k = +x + +y + +z; if (!k) { J.push(a, b, c); continue; } any = true;
      if (k === 3) { const p = half(a, b), q = half(b, c), r = half(c, a); J.push(a, p, r, p, b, q, r, q, c, p, q, r); continue; }
      while (k === 1 ? !x : z) { [a, b, c] = [b, c, a]; [x, y, z] = [y, z, x]; }                              // turn it round: one split edge is a-b, two are a-b and b-c
      const p = half(a, b); if (k === 1) J.push(a, p, c, p, b, c); else { const q = half(b, c); J.push(a, p, c, p, q, c, p, b, q); }
    }
    I = J; if (!any) break;
  }
  return P.length === o.positions.length ? o : new Geometry({ positions: P, normals: N, uvs: U, colors: K ?? undefined, indices: I });
}

/** Cut a geometry across the car into nose, middle and tail, so that a hit only has to redo the part it touched. */
export function sections(o: Geometry, at = [0.62, -0.78]): Geometry[] {
  const lists: number[][] = at.map(() => [] as number[]).concat([[]]); for (let t = 0; t < o.indices.length; t += 3) { const z = (o.positions[o.indices[t] * 3 + 2] + o.positions[o.indices[t + 1] * 3 + 2] + o.positions[o.indices[t + 2] * 3 + 2]) / 3 / C; let k = 0; while (k < at.length && z < at[k]) k++; lists[k].push(o.indices[t], o.indices[t + 1], o.indices[t + 2]); }
  return lists.map((I) => {
    const id = new Map<number, number>(), from: number[] = [], J = I.map((v) => { let q = id.get(v); if (q === undefined) { id.set(v, (q = from.length)); from.push(v); } return q; }), take = (A: ArrayLike<number>, n: number) => from.flatMap((v) => Array.from({ length: n }, (_, c) => A[v * n + c]));
    return new Geometry({ positions: take(o.positions, 3), normals: take(o.normals, 3), uvs: take(o.uvs, 2), colors: o.colors ? take(o.colors, 4) : undefined, indices: J });
  });
}

const F = new Float32Array(4), OUT = new Float32Array(4), Q0 = new Float32Array(4), Q1 = new Float32Array(4), Q2 = new Float32Array(4);

/**
 * The bodywork as a soft body. A lattice of nodes and beams fills the car and every fixed mesh hangs from it (skinned on the GPU), so a crash shakes through the whole shell. How deep the metal went
 * comes from the simulation; the hollow has the shape of what made it, with the panels round it buckling up and out and folding. The lattice is too coarse to show folds, so each vertex near a hit
 * also gets its own correction, worked out once per hit. A car that was never hit draws as plain meshes and costs nothing.
 */
export class Crumple {
  readonly body: SoftBody; private nodes: Object3D[] = []; private skeleton: Skeleton; private skins: Skin[] = []; private dents: Dent[] = []; private moved: Float32Array; private live = false;

  constructor(readonly root: Group, paint: Set<Mesh>, outer: Set<Mesh>, stiff: Set<Mesh>, layers: Map<Mesh, Mesh>) {
    const t0 = performance.now();
    const b = this.body = new SoftBody([-1.03 * C, -0.26 * C, -2.16 * C], [1.03 * C, 1.2 * C, 2.14 * C], { spacing: 0.6, damping: 5 }), ibm = new Float32Array(b.n * 16); this.moved = new Float32Array(b.n * 3);
    for (let k = 0; k < b.n; k++) { const o = new Object3D(); o.position = [b.rest[k * 3], b.rest[k * 3 + 1], b.rest[k * 3 + 2]]; this.nodes.push(o); ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.rest[k * 3], -b.rest[k * 3 + 1], -b.rest[k * 3 + 2], 1], k * 16); }
    this.skeleton = new Skeleton(this.nodes, ibm);
    for (const mesh of [...root.children]) {
      if (!(mesh instanceof Mesh) || mesh.position.some((v) => v !== 0)) continue; const o = paint.has(mesh) ? mesh.geometry : finer(mesh.geometry), g = new Geometry({ positions: o.positions, normals: o.normals, uvs: o.uvs, colors: o.colors ?? undefined, indices: o.indices, ...this.bind(o.positions) }); mesh.geometry = g;
      this.skins.push({ mesh, g, home: Float32Array.from(g.positions), homeN: Float32Array.from(g.normals), homeC: g.colors && paint.has(mesh) ? Uint8Array.from(g.colors) : null, paint: paint.has(mesh), lo: [9, 9, 9], hi: [-9, -9, -9], dirty: false, late: !outer.has(mesh), folds: !stiff.has(mesh), under: null, far: ends(g.positions) });
    }
    for (const s of this.skins) s.under = this.skins.find((o) => o.mesh === layers.get(s.mesh)) ?? null;
    this.skins.sort((a, b) => rank(a) - rank(b));
    this.buildMs = performance.now() - t0;
  }
  readonly buildMs: number; /** Longest time one frame spent shaping metal (ms). */ worst = 0; private quiet = 0;
  /** The geometry a mesh had before any damage (for a part that comes off). */
  original(mesh: Mesh): Geometry { const s = this.skins.find((k) => k.mesh === mesh)!; return new Geometry({ positions: Float32Array.from(s.home), normals: Float32Array.from(s.homeN), uvs: s.g.uvs, colors: s.g.colors ?? undefined, indices: s.g.indices }); }

  /** The four heaviest of the eight nodes round each vertex (as `SoftBody.bind`, without its garbage). */
  private bind(P: Float32Array) {
    const b = this.body, [nx, ny, nz] = b.dims, m = P.length / 3, joints = new Uint16Array(m * 4), weights = new Float32Array(m * 4), id = new Int32Array(8), w = new Float32Array(8), hi = [nx - 1, ny - 1, nz - 1], f = [0, 0, 0], g = [0, 0, 0];
    for (let v = 0; v < m; v++) {
      for (let a = 0; a < 3; a++) { const t = clamp((P[v * 3 + a] - b.min[a]) / b.h[a], 0, hi[a] - 1e-4); g[a] = Math.floor(t); f[a] = t - g[a]; }
      for (let c = 0; c < 8; c++) { const x = c & 1, y = (c >> 1) & 1, z = c >> 2; id[c] = b.index(g[0] + x, g[1] + y, g[2] + z); w[c] = (x ? f[0] : 1 - f[0]) * (y ? f[1] : 1 - f[1]) * (z ? f[2] : 1 - f[2]); }
      let sum = 0; for (let k = 0; k < 4; k++) { let q = 0; for (let c = 1; c < 8; c++) if (w[c] > w[q]) q = c; joints[v * 4 + k] = id[q]; weights[v * 4 + k] = w[q]; sum += w[q]; w[q] = -1; } for (let k = 0; k < 4; k++) weights[v * 4 + k] /= sum;
    }
    return { joints, weights };
  }

  /** How far the metal at a point (metres) has moved, and in [3] how badly it was scraped. `fine` adds the folds. */
  private field(x: number, y: number, z: number, out: Float32Array, fine: boolean) {
    F.fill(0); let ox = 0, oy = 0, oz = 0, scrape = 0, rise = 0, wideX = 0, wideZ = 0, fx = 0, fy = 0, sum = 0; const h = y + 0.44;
    for (const d of this.dents) {
      if (d.face === 4) {                                                                                     // rolled on the ground: a broad flat hollow
        const dx = x - d.at[0], dy = y - d.at[1], dz = z - d.at[2], e = (dx * dx + dy * dy + dz * dz) / (d.wide * d.wide); if (e > 5) continue; const w = Math.exp(-e) * d.depth * (fine ? 1 + 0.16 * fold(x * 3.1 + z * 2.3 + 0.3 * Math.sin(z * 9 + x * 4) + d.seed) + 0.12 * fold(x * 2.2 - z * 3.7 + 0.3 * Math.sin(x * 8) + d.seed) : 1); ox += d.n[0] * w; oy += d.n[1] * w; oz += d.n[2] * w; scrape = Math.max(scrape, Math.exp(-e * 2)); continue;
      }
      const end = d.face < 2, a = Math.max(0, d.face === 0 ? HZ - z : d.face === 1 ? HZ + z : d.face === 2 ? HX - x : HX + x), u = end ? x - d.at[0] : z - d.at[2]; if (a > d.reach * 1.25) continue; const e = (u * u) / (d.wide * d.wide); if (e > 5) continue;
      const rim = (1 - e / 5) ** 2, w = Math.exp(-e), back = Math.max(0, 1 - a / d.reach), k = w * back, push = d.depth * k; F[d.face] = Math.max(F[d.face], push);
      // the metal has to go somewhere: up over the hollow, and out to both sides of it
      const c = (a - d.depth * 0.75) / (0.32 * d.reach), hump = Math.exp(-c * c) * Math.exp(-e * 0.4) * rim * d.depth, top = smoothstep(0.55, 0.85, h) * (end ? 1 : 0.5); rise += hump * 0.42 * top;
      const side = clamp(u / 0.35, -1, 1) * Math.exp(-e * 0.25) * rim * back * d.depth * 0.16; if (end) wideX += side; else wideZ += side;
      if (fine) {
        const amp = Math.min(0.032, d.depth * 0.13) * Math.sqrt(k), q = fold(a * 6.3 + 0.35 * Math.sin(u * 11 + d.seed) + 0.2 * Math.sin(y * 13)) * 0.65 + fold((u * 0.8 + a * 0.6 + y * 0.5) * 9.1 + d.seed) * 0.35;
        if (end) { const s = 1 / Math.hypot(x, h - 0.45, 0.2); sum += amp; fx += x * s * amp * q; fy += (h - 0.45) * s * amp * q; } else F[d.face] = Math.max(F[d.face], push + amp * q * 0.8);
        scrape = Math.max(scrape, w * w * smoothstep(d.depth + 0.22, 0.02, a) * smoothstep(0.02, 0.16, d.depth));
      }
    }
    const calm = 0.034 / Math.max(0.034, sum); ox += 0.11 * Math.tanh(wideX / 0.11) + fx * calm; oz += 0.11 * Math.tanh(wideZ / 0.11); oy += 0.2 * Math.tanh(rise / 0.2) + fy * calm;      // hit after hit folds the same metal: it does not pile up without end
    out[0] = ox - F[2] + F[3]; out[1] = oy; out[2] = oz - F[0] + F[1]; out[3] = scrape;
  }
  /** How far something bolted on at `p` has moved. */
  at(p: V3): V3 { if (!this.dents.length) return [0, 0, 0]; this.field(p[0], p[1], p[2], OUT, false); return [OUT[0], OUT[1], OUT[2]]; }

  /** The simulation says the metal gave way. */
  crush(c: Crush) {
    const n = c.normal, face = c.kind === 'ground' ? 4 : Math.abs(n[2]) >= Math.abs(n[0]) ? (n[2] < 0 ? 0 : 1) : n[0] < 0 ? 2 : 3;
    let d = this.dents.find((o) => o.face === face && Math.hypot(o.at[0] - c.point[0], o.at[1] - c.point[1], o.at[2] - c.point[2]) < (face === 4 ? 0.2 : 0.14)); if (!d) { d = { face, at: [...c.point], n: [...n], depth: 0, r: c.radius, wide: 0.2, reach: 0.4, seed: c.point[0] * 7.1 + c.point[2] * 3.7 }; this.dents.push(d); if (this.dents.length > 24) this.dents.splice(this.dents.reduce((m, o, i, A) => (o.depth < A[m].depth && o !== d ? i : m), 0), 1); }
    d.depth = Math.max(d.depth, c.to); d.wide = face === 4 ? 0.28 + d.depth * 1.8 : 0.10 + d.r * 0.6 + d.depth * 0.46; d.reach = (face < 2 ? 0.32 : 0.36) + d.depth * 1.35;
    const L = 2.3 * d.wide, lo: V3 = [-1.2, -0.5, -2.4], hi: V3 = [1.2, 1.5, 2.4], R = d.reach * 1.25; if (face === 4) for (let k = 0; k < 3; k++) { lo[k] = d.at[k] - L; hi[k] = d.at[k] + L; } else { const k = face < 2 ? 0 : 2; lo[k] = d.at[k] - L * 1.5; hi[k] = d.at[k] + L * 1.5; if (face === 0) lo[2] = HZ - R; else if (face === 1) hi[2] = R - HZ; else if (face === 2) lo[0] = HX - R; else hi[0] = R - HX; }
    for (const s of this.skins) { if (lo[2] > s.far[1] || hi[2] < s.far[0]) continue; s.dirty = true; for (let k = 0; k < 3; k++) { s.lo[k] = Math.min(s.lo[k], lo[k]); s.hi[k] = Math.max(s.hi[k], hi[k]); } }
    this.changed = true; this.quiet = 0;
  }
  private changed = false;

  /** Move the nodes to where the metal now is; the beams take their new lengths, and the shock is left to run through the rest. */
  private settle(dt: number) {
    const b = this.body, N = b.n, m = this.moved; for (let i = 0; i < N; i++) { const o = i * 3; this.field(b.rest[o] / C, b.rest[o + 1] / C, b.rest[o + 2] / C, OUT, false); for (let k = 0; k < 3; k++) { const t = OUT[k] * C, e = t - m[o + k]; m[o + k] = t; b.anchor[o + k] = b.rest[o + k] + t; b.pos[o + k] += e; b.vel[o + k] += clamp((e / Math.max(dt, 0.008)) * 0.3, -6, 6); } }
    for (let q = 0; q < b.L0.length; q++) { const i = b.beamA[q] * 3, j = b.beamB[q] * 3; b.L0[q] = Math.hypot(b.anchor[i] - b.anchor[j], b.anchor[i + 1] - b.anchor[j + 1], b.anchor[i + 2] - b.anchor[j + 2]); }
    b.wake(1.2); if (!this.live) { this.live = true; for (const n of this.nodes) this.root.add(n); for (const s of this.skins) { s.mesh.skeleton = this.skeleton; s.mesh.frustumCulled = false; } }
  }
  private copy(s: Skin, u: Skin) { const P = s.g.positions, N = s.g.normals, k = 0.0025 * C; for (let i = 0; i < P.length; i++) { N[i] = u.g.normals[i]; P[i] = u.g.positions[i] + N[i] * k; } s.lo = [9, 9, 9]; s.hi = [-9, -9, -9]; s.bent = true; s.g.touch(); }
  /** Shape one mesh: its vertices go exactly where the field says, whatever the coarse lattice made of it. */
  private shape(s: Skin) {
    s.dirty = false; if (s.under) { this.copy(s, s.under); return; } const { g, home: H, homeN: M, lo, hi } = s, P = g.positions, N = g.normals, J = g.joints!, W = g.weights!, m = this.moved, E = 0.012; let any = false;
    for (let i = 0; i < P.length; i += 3) {
      const x = H[i] / C, y = H[i + 1] / C, z = H[i + 2] / C; if (z < lo[2] || z > hi[2] || x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1]) continue;
      this.field(x, y, z, Q0, s.folds); const w = (i / 3) * 4; let a = 0, b = 0, c = 0; for (let k = 0; k < 4; k++) { const j = J[w + k] * 3, q = W[w + k]; a += m[j] * q; b += m[j + 1] * q; c += m[j + 2] * q; }
      any = true; P[i] = H[i] + Q0[0] * C - a; P[i + 1] = H[i + 1] + Q0[1] * C - b; P[i + 2] = H[i + 2] + Q0[2] * C - c;
      // the normal: carry two little steps along the surface through the same field
      const nx = M[i], ny = M[i + 1], nz = M[i + 2]; let tx: number, ty: number, tz: number; if (Math.abs(ny) < 0.8) { const l = 1 / Math.hypot(nx, nz); tx = nz * l; ty = 0; tz = -nx * l; } else { const l = 1 / Math.hypot(ny, nz); tx = 0; ty = -nz * l; tz = ny * l; }
      const sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx; this.field(x + tx * E, y + ty * E, z + tz * E, Q1, s.folds); this.field(x + sx * E, y + sy * E, z + sz * E, Q2, s.folds);
      const ax = tx + (Q1[0] - Q0[0]) / E, ay = ty + (Q1[1] - Q0[1]) / E, az = tz + (Q1[2] - Q0[2]) / E, bx = sx + (Q2[0] - Q0[0]) / E, by = sy + (Q2[1] - Q0[1]) / E, bz = sz + (Q2[2] - Q0[2]) / E, ux = ay * bz - az * by, uy = az * bx - ax * bz, uz = ax * by - ay * bx, l = Math.hypot(ux, uy, uz); if (l > 1e-6) { N[i] = ux / l; N[i + 1] = uy / l; N[i + 2] = uz / l; }
      if (s.homeC && Q0[3] > 0.03) { const v = clamp(Q0[3] * (0.75 + 0.5 * Math.sin(x * 61 + y * 23) * Math.sin(y * 71 + z * 37)), 0, 0.85), o = w; for (let k = 0; k < 3; k++) g.colors![o + k] = s.homeC[o + k] * (1 - v) + [84, 78, 70][k] * v; }
    }
    s.lo = [9, 9, 9]; s.hi = [-9, -9, -9]; if (any) { g.touch(); s.bent = true; }
  }

  /** Draw a few frames the way a damaged car is drawn, so that the first crash does not wait for the graphics card to get ready. */
  warm() { for (const z of [2.02, 1.9]) { this.crush({ point: [0.2, 0.1, z], normal: [0, 0, -1], from: 0, to: 0.3, radius: 0.24, kind: 'tree' }); this.settle(0.016); for (const s of this.skins) if (s.dirty) this.shape(s); for (let i = 0; i < 6; i++) this.body.step(1 / 60, [0, 0, 1]); } this.reset(); this.settle(0.016); this.warming = 4; }
  private warming = 0;

  /** Once a frame. `g` = what the car feels, in g, in its own axes. */
  update(dt: number, g: V3) {
    if (this.warming && !--this.warming && !this.dents.length) this.reset();
    const moving = this.changed; if (moving) { this.changed = false; this.settle(dt); }
    if (!this.live) return; const t0 = performance.now(); this.quiet += dt;
    for (const s of this.skins) if (s.dirty && s.mesh.visible) { if (s.late) { if (this.quiet < 0.12) continue; this.shape(s); break; } if (s.under?.dirty) this.shape(s.under); this.shape(s); if (performance.now() - t0 > 7) break; }
    this.worst = Math.max(this.worst, performance.now() - t0);
    const b = this.body; if (!b.active || dt <= 0) return; if (!moving) b.step(dt, g.map((v) => clamp(v, -14, 14) * 9.81 * C) as V3); if (!b.active) b.pos.set(b.anchor);
    for (let k = 0; k < b.n; k++) this.nodes[k].position = [b.pos[k * 3], b.pos[k * 3 + 1], b.pos[k * 3 + 2]];
  }
  /** As it left the factory. */
  reset() {
    if (!this.live && !this.dents.length) return; this.live = this.changed = false; this.dents = []; this.moved.fill(0); this.body.repair(); this.body.active = false;
    for (const n of this.nodes) this.root.remove(n); for (const s of this.skins) { s.mesh.skeleton = null; s.dirty = false; s.lo = [9, 9, 9]; s.hi = [-9, -9, -9]; if (!s.bent) continue; s.bent = false; s.g.positions.set(s.home); s.g.normals.set(s.homeN); if (s.homeC) s.g.colors!.set(s.homeC); s.g.touch(); }
  }
}
