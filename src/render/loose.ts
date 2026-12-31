import { Group, Mesh, type Geometry, type Material, type Scene } from 'idev-engine';
import { add, CELLS as C, cross, mul, norm, qConj, qMul, qRot, type Q4, type V3 } from '../core/math';

interface Piece { g: Group; shapes: Geometry[]; half: V3; I: V3; p: V3; q: Q4; v: V3; w: V3; rest: number }
const H = 1 / 240;

/** Parts that came off: each is a box that falls, bounces and slides to rest where it was lost, and stays there until the car is repaired. */
export class Loose {
  private pieces: Piece[] = [];
  constructor(readonly scene: Pick<Scene, 'add' | 'remove'>, readonly height: (x: number, z: number) => number) {}

  /** `parts`: geometries in the car's frame. The piece starts exactly where it was on the car. */
  spawn(parts: { geometry: Geometry; material: Material }[], pos: V3, quat: Q4, vel: V3, spin: V3) {
    const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (const { geometry } of parts) { const b = geometry.bounds(); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.min[k]); hi[k] = Math.max(hi[k], b.max[k]); } }
    const mid = lo.map((v, k) => (v + hi[k]) / 2) as V3, half = lo.map((v, k) => Math.max(0.02, (hi[k] - v) / 2 / C)) as V3, g = new Group();
    for (const { geometry, material } of parts) { const m = new Mesh(geometry, material); m.position = mul(mid, -1); g.add(m); }
    const I = [0, 1, 2].map((k) => (half[(k + 1) % 3] ** 2 + half[(k + 2) % 3] ** 2) / 3 + 0.002) as V3, o: Piece = { g, shapes: parts.map((p) => p.geometry), half, I, p: add(pos, qRot(quat, mul(mid, 1 / C))), q: [...quat], v: [...vel], w: [...spin], rest: 0 }; this.draw(o); this.scene.add(g); this.pieces.push(o);
  }
  clear() { for (const o of this.pieces) { this.scene.remove(o.g); for (const s of o.shapes) s.dispose(); } this.pieces = []; }
  private draw(o: Piece) { o.g.position = mul(o.p, C); o.g.quaternion = [...o.q]; }

  update(dt: number) { for (const o of this.pieces) { if (o.rest > 0.5) continue; for (let n = Math.min(24, Math.round(dt / H)); n > 0; n--) this.step(o); this.draw(o); } }
  private step(o: Piece) {
    o.v[1] -= 9.81 * H; let deep = 0;
    for (let c = 0; c < 8; c++) {
      const r = qRot(o.q, [c & 1 ? o.half[0] : -o.half[0], c & 2 ? o.half[1] : -o.half[1], c & 4 ? o.half[2] : -o.half[2]]), x = o.p[0] + r[0], z = o.p[2] + r[2], h = this.height(x, z), pen = h - o.p[1] - r[1]; if (pen <= 0) continue; deep = Math.max(deep, pen);
      const n = norm([this.height(x - 0.1, z) - this.height(x + 0.1, z), 0.2, this.height(x, z - 0.1) - this.height(x, z + 0.1)]), hit = (d: V3, want: (v: number) => number) => {
        const u = add(o.v, cross(o.w, r)), vn = u[0] * d[0] + u[1] * d[1] + u[2] * d[2], a = qRot(qConj(o.q), cross(r, d)), k = 1 + (a[0] * a[0]) / o.I[0] + (a[1] * a[1]) / o.I[1] + (a[2] * a[2]) / o.I[2], j = want(vn) / k; if (!j) return 0;
        o.v = add(o.v, mul(d, j)); o.w = add(o.w, qRot(o.q, [(a[0] * j) / o.I[0], (a[1] * j) / o.I[1], (a[2] * j) / o.I[2]])); return j;
      };
      const j = hit(n, (v) => Math.max(0, -v * (v < -1 ? 1.25 : 1))), u = add(o.v, cross(o.w, r)), t = add(u, mul(n, -(u[0] * n[0] + u[1] * n[1] + u[2] * n[2]))), l = Math.hypot(...t); if (l > 1e-3) hit(mul(t, 1 / l), (v) => Math.max(-0.6 * j * 2 - 0.02, -v));
    }
    if (deep > 0) { o.p[1] += deep * 0.2; o.w = mul(o.w, 0.99); }
    o.p = add(o.p, mul(o.v, H)); const l = Math.hypot(...o.w); if (l > 30) o.w = mul(o.w, 30 / l); const d = qMul([o.w[0] * H / 2, o.w[1] * H / 2, o.w[2] * H / 2, 1], o.q), e = 1 / Math.hypot(...d); o.q = d.map((v) => v * e) as Q4;
    o.rest = deep > 0 && Math.hypot(...o.v) < 0.12 && l < 0.35 ? o.rest + H : 0;
  }
}
