import { Geometry, Material, Mesh, Texture, type Engine } from 'idev-engine';
import { CELLS as C, clamp, qConj, qRot, smoothstep, type V3 } from '../core/math';
import type { Car } from '../sim/car';
import type { Stage } from '../stage/stage';

/** The box of falling drops that travels with the camera (m), how fast they fall, and how long the eye holds on to one (s). */
const WIDE = 24, HIGH = 13, FALL = 8.6, HOLD = 1 / 42, LONGEST = 0.6;
/** The cabin in the car's frame: middle and half size, metres. It is dry in there. */
const ROOM = { c: [0, 0.42, -0.10] as V3, h: [0.88, 0.62, 1.16] as V3 };
const SPLASHES = 150;

function soft(d: GPUDevice, w: number, h: number, f: (u: number, v: number) => number): Texture {
  const o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y * w + x) * 4; o[q] = o[q + 1] = o[q + 2] = 255; o[q + 3] = clamp(f((x + 0.5) / w, (y + 0.5) / h), 0, 1) * 255; } return Texture.fromPixels(d, w, h, o);
}
/** `n` loose quads whose corners are set every frame. */
function sheet(n: number, mat: Material): Mesh {
  const P = new Float32Array(n * 12), N = new Float32Array(n * 12), U = new Float32Array(n * 8), I: number[] = []; for (let i = 0; i < n * 4; i++) { P[i * 3 + 1] = -900; N[i * 3 + 1] = 1; } for (let i = 0; i < n; i++) { U.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); const b = i * 4; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  const m = new Mesh(new Geometry({ positions: P, normals: N, uvs: U, indices: I }), mat); m.castShadow = false; m.frustumCulled = false; m.renderOrder = 6; return m;
}

/**
 * Real drops in the world, not a pattern laid over the picture: each is drawn as the streak it leaves on the eye, so they fall straight down at rest and come at you when the car moves; none fall inside the
 * cabin, and trees, car and people stand in front of them and behind. Small splashes where they land.
 */
export class Rain {
  private n: number; private seed: Float32Array; private streaks: Mesh; private crowns: Mesh; private t = 0; private last: V3 | null = null; private v: V3 = [0, 0, 0];
  private hits = Array.from({ length: SPLASHES }, () => ({ p: [0, -900, 0] as V3, age: 9, life: 0.1, size: 1 }));

  constructor(readonly engine: Engine, readonly stage: Stage, readonly level: number, quality: number) {
    const d = engine.device; this.n = Math.round(2600 * level * (0.5 + 0.5 * quality)); this.seed = new Float32Array(this.n * 3).map(() => Math.random());
    const drop = new Material({ color: 0xc9d2d6, emissive: 0xb9c4c8, emissiveIntensity: 0.22, roughness: 1, transparent: true, opacity: 0.34, side: 'double', map: soft(d, 8, 32, (u, v) => (1 - Math.abs(u * 2 - 1)) * 1.6 * smoothstep(0, 0.3, v) * smoothstep(1, 0.6, v)) } as never);
    // a crown: a few beads thrown up from a flat ring
    const crown = new Material({ color: 0xd4dcdf, emissive: 0xb9c4c8, emissiveIntensity: 0.2, roughness: 1, transparent: true, opacity: 0.5, side: 'double', map: soft(d, 32, 32, (u, v) => { const x = u * 2 - 1, y = 1 - v; let a = Math.max(0, 1 - ((x / 0.8) ** 2 + ((y - 0.10) / 0.10) ** 2)); for (const [bx, by, r] of [[-0.62, 0.42, 0.11], [-0.25, 0.70, 0.12], [0.16, 0.82, 0.10], [0.58, 0.50, 0.12]]) a = Math.max(a, 1.3 - Math.hypot(x - bx, (y - by) * 1.2) / r, 0.5 - Math.abs(x - bx * (0.55 + 0.45 * (y / by))) * 9 - (y > by ? 9 : 0)); return a; }) } as never);
    this.streaks = sheet(this.n, drop); this.crowns = sheet(SPLASHES, crown); engine.scene.add(this.streaks); engine.scene.add(this.crowns);
  }

  /** `eye` in metres. */
  update(dt: number, eye: V3, car: Car) {
    this.t += dt; if (dt > 0) { const l = this.last ?? eye, v = eye.map((e, k) => (e - l[k]) / dt) as V3, cut = Math.hypot(...v) > 90; this.v = cut ? [0, 0, 0] : (this.v.map((o, k) => o + (v[k] - o) * Math.min(1, dt * 12)) as V3); this.last = [...eye]; }
    const back = qConj(car.quat), at = car.drawPos, near = Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]) < 12, dry = (x: number, y: number, z: number) => { if (!near || Math.abs(x - at[0]) > 2 || Math.abs(z - at[2]) > 2 || Math.abs(y - at[1]) > 2) return false; const q = qRot(back, [x - at[0], y - at[1], z - at[2]]); return q.every((c, k) => Math.abs(c - ROOM.c[k]) < ROOM.h[k]); };
    const P = this.streaks.geometry.positions, S = this.seed, gust = 1.1 + 0.8 * Math.sin(this.t * 0.31), wind: V3 = [gust, -FALL, 0.6 * Math.sin(this.t * 0.17)], drift = [this.t * 1.1 - Math.cos(this.t * 0.31) * 0.8 / 0.31, -this.t * FALL, -Math.cos(this.t * 0.17) * 0.6 / 0.17], half = [WIDE / 2, HIGH / 2, WIDE / 2], mid = [eye[0], eye[1] + 1.5, eye[2]];
    let dx = (wind[0] - this.v[0]) * HOLD, dy = (wind[1] - this.v[1]) * HOLD, dz = (wind[2] - this.v[2]) * HOLD; const l = Math.hypot(dx, dy, dz), k = l > LONGEST ? LONGEST / l : 1; dx *= k * 0.5; dy *= k * 0.5; dz *= k * 0.5;
    for (let i = 0; i < this.n; i++) {
      const o = i * 12, w = [0, 0, 0]; for (let a = 0; a < 3; a++) { const size = half[a] * 2; let q = (S[i * 3 + a] * size + drift[a] - mid[a]) % size; if (q < 0) q += size; w[a] = mid[a] + q - half[a]; }
      const ex = eye[0] - w[0], ey = eye[1] - w[1], ez = eye[2] - w[2], far = Math.hypot(ex, ey, ez); if (far < 0.6 || dry(w[0], w[1], w[2])) { for (let q = 1; q < 12; q += 3) P[o + q] = -900; continue; }
      // across the streak and across the line of sight; never thinner than a pixel
      let rx = dy * ez - dz * ey, ry = dz * ex - dx * ez, rz = dx * ey - dy * ex; const r = Math.max(0.0012, far * 0.0006) / (Math.hypot(rx, ry, rz) || 1); rx *= r; ry *= r; rz *= r;
      P[o] = (w[0] - dx - rx) * C; P[o + 1] = (w[1] - dy - ry) * C; P[o + 2] = (w[2] - dz - rz) * C; P[o + 3] = (w[0] - dx + rx) * C; P[o + 4] = (w[1] - dy + ry) * C; P[o + 5] = (w[2] - dz + rz) * C;
      P[o + 6] = (w[0] + dx - rx) * C; P[o + 7] = (w[1] + dy - ry) * C; P[o + 8] = (w[2] + dz - rz) * C; P[o + 9] = (w[0] + dx + rx) * C; P[o + 10] = (w[1] + dy + ry) * C; P[o + 11] = (w[2] + dz + rz) * C;
    }
    /* the engine's smoothing over several frames takes most of a moving streak away; standing still (pause) they would be far too strong */ this.streaks.material.opacity = dt > 0 ? 0.85 : 0.34;
    this.streaks.geometry.touch(); this.land(dt, eye, dry);
  }

  private land(dt: number, eye: V3, dry: (x: number, y: number, z: number) => boolean) {
    const P = this.crowns.geometry.positions, r = Math.random, lead = [this.v[0] * 0.35, this.v[2] * 0.35];
    this.hits.forEach((h, i) => {
      h.age += dt; const o = i * 12;
      if (h.age > h.life) { const a = r() * 6.283, e = 1.2 + 11 * Math.sqrt(r()), x = eye[0] + lead[0] + Math.cos(a) * e, z = eye[2] + lead[1] + Math.sin(a) * e; h.p = [x, this.stage.height(x, z) + 0.012, z]; h.age = -r() * 0.12; h.life = 0.10 + 0.08 * r(); h.size = 0.022 + 0.026 * r(); if (dry(h.p[0], h.p[1] + 0.3, h.p[2])) h.p[1] = -900; }
      if (h.age < 0) { for (let q = 1; q < 12; q += 3) P[o + q] = -900; return; }
      const f = h.age / h.life, w = h.size * (0.5 + 0.8 * f), t = h.size * 1.5 * Math.sin(Math.PI * (0.15 + 0.85 * f)), dx = eye[0] - h.p[0], dz = eye[2] - h.p[2], l = Math.hypot(dx, dz) || 1, rx = (dz / l) * w, rz = (-dx / l) * w, [x, y, z] = h.p;
      P.set([(x - rx) * C, (y + t) * C, (z - rz) * C, (x + rx) * C, (y + t) * C, (z + rz) * C, (x - rx) * C, y * C, (z - rz) * C, (x + rx) * C, y * C, (z + rz) * C], o);
    });
    this.crowns.geometry.touch();
  }
}
