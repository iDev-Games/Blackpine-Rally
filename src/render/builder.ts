import { Geometry, PolyMesh } from 'idev-engine';
import { CELLS as C, cross, dot, norm, sub, type V3 } from '../core/math';

/**
 * Collects polygons (METRES) into one geometry (cells), with smooth normals up to a crease angle, planar UVs and a colour per part. Winding decides which way a surface faces, so every helper here
 * winds counter-clockwise seen from outside.
 */
export interface Part { angle?: number; color?: number; uv?: (p: V3, n: V3) => [number, number]; at?: (p: V3) => V3; /** `at` mirrors: turn the faces round again. */ mirror?: boolean }

export class Builder {
  private p: number[] = []; private n: number[] = []; private u: number[] = []; private c: number[] = []; private i: number[] = [];

  add(m: { verts: ArrayLike<number>[] | V3[]; faces: number[][] }, o: Part = {}): this {
    const V = (m.verts as V3[]).map((v) => (o.at ? o.at([v[0], v[1], v[2]]) : ([v[0], v[1], v[2]] as V3))), F = o.mirror ? m.faces.map((f) => [...f].reverse()) : m.faces;
    const cos = Math.cos(((o.angle ?? 35) * Math.PI) / 180), key = new Map<string, number>(), id = V.map((v) => { const k = `${Math.round(v[0] * 2e4)},${Math.round(v[1] * 2e4)},${Math.round(v[2] * 2e4)}`; let q = key.get(k); if (q === undefined) key.set(k, (q = key.size)); return q; });
    const area: V3[] = F.map((f) => { let s: V3 = [0, 0, 0]; for (let k = 1; k + 1 < f.length; k++) { const c = cross(sub(V[f[k]], V[f[0]]), sub(V[f[k + 1]], V[f[0]])); s = [s[0] + c[0], s[1] + c[1], s[2] + c[2]]; } return s; }), unit = area.map(norm);
    const at: number[][] = Array.from({ length: key.size }, () => []); F.forEach((f, k) => f.forEach((v) => at[id[v]].push(k)));
    const col = o.color ?? 0xffffff, r = (col >> 16) & 255, g = (col >> 8) & 255, b = col & 255;
    F.forEach((f, k) => {
      const base = this.p.length / 3;
      for (const v of f) {
        let s: V3 = [0, 0, 0]; for (const q of at[id[v]]) if (dot(unit[q], unit[k]) >= cos) s = [s[0] + area[q][0], s[1] + area[q][1], s[2] + area[q][2]];
        const nn = norm(s), q = V[v], t = o.uv ? o.uv(q, unit[k]) : [0, 0]; this.p.push(q[0] * C, q[1] * C, q[2] * C); this.n.push(nn[0], nn[1], nn[2]); this.u.push(t[0], t[1]); this.c.push(r, g, b, 255);
      }
      for (let q = 1; q + 1 < f.length; q++) this.i.push(base, base + q, base + q + 1);
    });
    return this;
  }
  box(c: V3, s: V3, o: Part = {}): this { return this.add(PolyMesh.box(s, c), { angle: 1, ...o }); }
  round(c: V3, s: V3, r: number, o: Part = {}): this { return this.add(PolyMesh.roundedBox(s, c, { radius: r, levels: 2 }), { angle: 60, ...o }); }
  /** A round bar through the points. */
  tube(path: V3[], r: number, o: Part = {}, sides = 10): this { return this.add(PolyMesh.sweep(Array.from({ length: sides }, (_, k) => { const a = (k / sides) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r] as [number, number]; }), path).orient(), { angle: 50, ...o }); }
  /** Revolve [radius, x] round the X axis. */
  turnX(profile: [number, number][], seg: number, o: Part = {}): this { const at = o.at; return this.add(PolyMesh.lathe(profile, { segments: seg, caps: false }), { angle: 32, ...o, at: (p) => { const q: V3 = [p[1], -p[0], p[2]]; return at ? at(q) : q; } }); }
  /** A flat outline ([z, y] or whatever `map` makes of it) with thickness. */
  plate(outline: [number, number][], from: number, depth: number, map: (p: V3) => V3, o: Part = {}): this { return this.add(PolyMesh.prism(outline, from, depth).orient(), { angle: 25, ...o, at: map }); }
  geometry(): Geometry { return new Geometry({ positions: this.p, normals: this.n, uvs: this.u, colors: this.c, indices: this.i }); }
}
