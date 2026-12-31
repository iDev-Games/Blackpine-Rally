import { generateRock, Geometry, InstancedMesh, Material, Mesh, type Engine } from 'idev-engine';
import { add, CELLS as C, clamp, lerp, mul, qAxis, qConj, qRot, smoothstep, type V3 } from '../core/math';
import type { Car } from '../sim/car';
import { DESIGN } from '../render/design';
import { PLACE } from '../stage/places';
import type { Stage } from '../stage/stage';

/** The cabin in the car's frame, metres: middle and half size. Nothing thrown up by the wheels is drawn in here. */
const ROOM = { c: [0, 0.42, -0.10] as V3, h: [0.84, 0.58, 1.12] as V3 };
/** A dry place smokes far more than a damp one, and the dust hangs for longer. */
const PLUME = PLACE.dustiness === 1, DRY = PLUME ? 3.2 : PLACE.dustiness > 0.6 ? 2 : 1, HANG = PLUME ? 2.1 : PLACE.dustiness > 0.6 ? 1.6 : 1;
/** Powder snow: every wheel pulls a cloud behind it, scrubbing or not. */
const POWDER = PLACE.snow ? 1 : 0;
const STONES = 320, SEG = 220, STEP = 0.16;
const cells = (p: V3): V3 => [p[0] * C, p[1] * C, p[2] * C];

/** What the wheels throw up and leave behind: dust, clods and stones with real trajectories, water, tracks pressed into the road, flames from the exhaust. */
export class Fx {
  private stones: InstancedMesh; private sp: { p: V3; v: V3; life: number; size: number; spin: number; ax: V3 }[] = []; private head = 0;
  private owed = [0, 0, 0, 0]; private wetOwed = [0, 0, 0, 0]; private stoneOwed = [0, 0, 0, 0];
  private tracks: { mesh: Mesh; n: number; last: V3 | null }[] = [];

  constructor(readonly engine: Engine, readonly stage: Stage) {
    Object.assign(engine.effects.styles, {
      dust: { color: PLACE.dust, opacity: POWDER ? 0.5 : PLACE.dustiness > 0.6 ? 0.42 : 0.2, ...(PLACE.night ? { emissive: PLACE.dust, emissiveIntensity: POWDER ? 0.22 : 0.16 } : {}), fadeIn: 0.12, fadeOut: 0.75 }, damp: { color: PLACE.damp, opacity: 0.2, fadeIn: 0.08, fadeOut: 0.7 }, clod: { color: PLACE.clod, opacity: 0.95, fadeOut: 0.15 },
      drops: { color: PLACE.tar ? 0xb9c0c5 : PLACE.soak ? 0x7d6b55 : 0x8d8371, opacity: 0.4, fadeOut: 0.4 }, mist: { color: PLACE.tar ? 0xc6ccd1 : PLACE.soak ? 0x958a7a : 0xa39a8a, opacity: PLACE.tar ? 0.30 : PLACE.soak ? 0.2 : 0.12, fadeIn: 0.1, fadeOut: 0.7 }, flame: { color: 0xffa040, emissive: 0xff7a20, emissiveIntensity: 7, opacity: 0.85, fadeOut: 0.6 }, steam: { color: 0xd8dadb, opacity: 0.12, fadeIn: 0.2, fadeOut: 0.7 }, glass: { color: 0xd4e4e6, opacity: 0.85, fadeOut: 0.1 }, shard: { color: 0x1b1d20, opacity: 1, fadeOut: 0.1 }, splinter: { color: 0x7d6a50, opacity: 1, fadeOut: 0.1 },
    });
    const g = generateRock(7, { detail: 0, kind: 'granite' }); this.stones = new InstancedMesh(new Geometry(g), new Material({ color: PLACE.snow ? 0xe9eff7 : PLACE.id === 'marabou' ? 0x9a5e42 : 0x8a7f70, roughness: 0.95 }), STONES); this.stones.castShadow = false; this.stones.frustumCulled = false;
    for (let i = 0; i < STONES; i++) { this.sp.push({ p: [0, -500, 0], v: [0, 0, 0], life: 0, size: 1, spin: 0, ax: [1, 0, 0] }); this.stones.setTRSAt(i, [0, -500, 0], [0, 0, 0, 1], [0.001, 0.001, 0.001]); }
    engine.scene.add(this.stones);
    const mat = new Material(PLACE.snow ? { color: 0xc3ccd9, roughness: 0.5, transparent: true, opacity: 0.45 } : { color: PLACE.clod, roughness: 1, transparent: true, opacity: 0.4 });
    for (let k = 0; k < 4; k++) {
      const P = new Float32Array(SEG * 4 * 3), N = new Float32Array(SEG * 4 * 3), I: number[] = []; for (let i = 0; i < P.length; i += 3) { P[i + 1] = -500; N[i + 1] = 1; } for (let i = 0; i < SEG; i++) { const b = i * 4; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      const m = new Mesh(new Geometry({ positions: P, normals: N, indices: I }), mat); m.castShadow = false; m.frustumCulled = false; engine.scene.add(m); this.tracks.push({ mesh: m, n: 0, last: null });
    }
  }
  /** Draw one of everything out of sight now, so that the first real dust, splash or crash does not stop the game to build it. */
  warm() { for (const style of ['dust', 'damp', 'clod', 'drops', 'mist', 'flame', 'steam', 'glass', 'shard', 'splinter']) this.engine.effects.burst({ position: [0, -900, 0], count: 2, style, speed: [0, 0], life: [0.6, 0.9], size: [0.1, 0.1], gravity: 0 }); }
  clear() { this.engine.effects.clear(); for (const t of this.tracks) { const P = t.mesh.geometry.positions; for (let i = 1; i < P.length; i += 3) P[i] = -500; t.mesh.geometry.touch(); t.last = null; } for (const s of this.sp) { s.life = 0; s.p = [0, -500, 0]; } }

  private stone(p: V3, v: V3, size: number) { const s = this.sp[this.head]; this.head = (this.head + 1) % STONES; s.p = p; s.v = v; s.life = 2.2; s.size = size; s.spin = Math.random() * 6; s.ax = [Math.random() - 0.5, Math.random() - 0.5, Math.random() + 0.1]; const l = Math.hypot(...s.ax); s.ax = mul(s.ax, 1 / l); }

  update(car: Car, dt: number, onSplash: (v: number) => void) {
    const e = this.engine.effects, speed = Math.hypot(car.vel[0], car.vel[2]);
    car.wheels.forEach((w, i) => {
      const at = w.contact, rear = i > 1; if (!w.onGround) { this.tracks[i].last = null; return; }
      const scrub = smoothstep(1.2, 11, w.slip), rolling = smoothstep(PLUME ? 4 : 9 - 3 * POWDER, PLUME ? 22 : 38 - 12 * POWDER, speed) * (0.5 + 0.5 * POWDER), dry = 1 - clamp(w.wet * 1.25, 0, 1), base = mul(car.vel, 0.24);
      // dust hangs, damp gravel only smokes a little
      this.owed[i] += (scrub * 1.0 + rolling) * (PLACE.dustiness + (1 - PLACE.dustiness) * w.loose) * (rear ? 30 : 15) * DRY * dt;
      if (this.owed[i] >= 1) { const n = Math.floor(this.owed[i]); this.owed[i] -= n; const d = add(mul(w.slipDir, 0.6 * scrub), mul(car.vel, 0.02)); e.burst({ position: cells(add(at, [0, 0.12, 0])), count: n, style: dry > 0.4 ? 'dust' : 'damp', direction: [base[0] + d[0] * 2, 0.55 + scrub + 0.7 * POWDER * rolling, base[2] + d[2] * 2], speed: [1, 3 + 5 * scrub], spread: 0.5, life: [0.8 + dry * 0.6, (1.4 + dry * 1.8) * HANG], size: [0.9, lerp(3.2, 7, dry * Math.max(scrub, rolling)) * (PLUME ? 1.7 : HANG > 1 ? 1.25 : 1)], gravity: -0.35, drag: 1.7, radius: 0.35 }); }
      // stones and clods leave along the slip, off the back of the tyre
      this.stoneOwed[i] += scrub * w.loose * (rear ? 62 : 34) * dt * (0.4 + clamp(w.load / 4000, 0, 1.3)) + rolling * 9 * dt * (1 - 0.5 * POWDER) * (PLACE.tar ? w.loose : 1 + 1.6 * PLACE.soak * w.wet);
      while (this.stoneOwed[i] >= 1) {
        this.stoneOwed[i] -= 1; const r = Math.random, k = 0.35 + 0.55 * r(), f = car.forward, thr = 1.0 + scrub * 4.2 * r();
        this.stone([at[0] + (r() - 0.5) * 0.2 - f[0] * 0.18, at[1] + 0.06, at[2] + (r() - 0.5) * 0.2 - f[2] * 0.18], [car.vel[0] * (0.72 - 0.3 * r()) + w.slipDir[0] * w.slip * k * 0.55 + (r() - 0.5) * 1.6, thr * (0.6 + r()), car.vel[2] * (0.72 - 0.3 * r()) + w.slipDir[2] * w.slip * k * 0.55 + (r() - 0.5) * 1.6], 0.010 + 0.024 * r() * r() + (r() > 0.96 ? 0.02 : 0));
        if (w.wet > 0.3 && r() < 0.6) e.burst({ position: cells(add(at, [0, 0.1, 0])), count: 2 + Math.round(4 * PLACE.soak), style: 'clod', direction: [car.vel[0] * 0.35 + w.slipDir[0] * w.slip * 0.4, 3 + 3 * r(), car.vel[2] * 0.35 + w.slipDir[2] * w.slip * 0.4], speed: [3, 9], spread: 0.35, life: [0.4, 0.9], size: [0.10, 0.07], gravity: 19.6, drag: 0.3, radius: 0.15 });
      }
      if (w.surface === 'bank' && speed > 4) {
        // through the snow the plough left: it bursts over the car
        this.wetOwed[i] += dt * clamp(speed / 12, 0.4, 2) * 34; const n = Math.floor(this.wetOwed[i]); this.wetOwed[i] -= n; const l = qRot(car.quat, [i % 2 ? -1 : 1, 0, 0]), k = clamp(speed / 22, 0.3, 1.2);
        if (n) { e.burst({ position: cells(add(at, [0, 0.35, 0])), count: n * 3, style: 'clod', direction: [l[0] * 2 + car.vel[0] * 0.5, 3.4, l[2] * 2 + car.vel[2] * 0.5], speed: [4 * k, 13 * k], spread: 0.45, life: [0.5, 1.2], size: [0.16, 0.10], gravity: 19.6, drag: 0.5, radius: 0.4 }); e.burst({ position: cells(add(at, [0, 0.4, 0])), count: n, style: 'dust', direction: [l[0] * 2 + car.vel[0] * 0.4, 2.6, l[2] * 2 + car.vel[2] * 0.4], speed: [3 * k, 9 * k], spread: 0.45, life: [0.7, 1.8], size: [1.4, 6], gravity: 1.2, drag: 1.6, radius: 0.5 }); }
      }
      if (w.surface === 'tar' && speed > 6) {
        // water off a wet road: a fine white spray behind every wheel, thicker with speed
        this.wetOwed[i] += dt * smoothstep(6, 36, speed) * (rear ? 95 : 50); const n = Math.floor(this.wetOwed[i]); this.wetOwed[i] -= n; const k = clamp(speed / 30, 0.25, 1.2);
        if (n) { e.burst({ position: cells(add(at, [0, 0.10, 0])), count: n, style: 'mist', direction: [car.vel[0] * 0.35, 1.5 + 1.6 * k, car.vel[2] * 0.35], speed: [2 * k, 7 * k], spread: 0.35, life: [0.5, 1.5], size: [0.6, 4.4 * k + 1], gravity: 0.6, drag: 1.7, radius: 0.25 }); e.burst({ position: cells(add(at, [0, 0.06, 0])), count: n, style: 'drops', direction: [car.vel[0] * 0.3, 2.6, car.vel[2] * 0.3], speed: [3 * k, 9 * k], spread: 0.4, life: [0.25, 0.6], size: [0.045, 0.07], gravity: 19.6, drag: 0.8, radius: 0.18 }); }
      }
      if (w.surface === 'puddle' && speed > 3) {
        this.wetOwed[i] += dt * clamp(speed / 10, 0.3, 2.4) * 60; const n = Math.floor(this.wetOwed[i]); this.wetOwed[i] -= n; const l = qRot(car.quat, [i % 2 ? -1 : 1, 0, 0]), k = clamp(speed / 22, 0.2, 1.3);
        if (n) { e.burst({ position: cells(add(at, [0, 0.05, 0])), count: n * 5, style: 'drops', direction: [l[0] * 4 + car.vel[0] * 0.2, 3.2, l[2] * 4 + car.vel[2] * 0.2], speed: [5 * k, 15 * k], spread: 0.3, life: [0.4, 0.95], size: [0.07, 0.16], gravity: 19.6, drag: 0.7, radius: 0.3 }); e.burst({ position: cells(add(at, [0, 0.2, 0])), count: n, style: 'mist', direction: [l[0] * 3 + car.vel[0] * 0.2, 2.2, l[2] * 3 + car.vel[2] * 0.2], speed: [3 * k, 8 * k], spread: 0.35, life: [0.5, 1.2], size: [1, 4.5 * k + 1], gravity: 3, drag: 1.8, radius: 0.3 }); }
        onSplash(k);
      }
      if (w.wet > 0.35) { this.tracks[i].last = null; return; }
      this.track(i, w.contact, w.normal, 0.09 + 0.03 * scrub);
    });
    this.fly(dt);
  }
  /** How far a point is from the cabin's walls (metres, negative inside). */
  private outside(p: V3, car: Car, at: V3, back: [number, number, number, number]): number { const q = qRot(back, [p[0] - at[0], p[1] - at[1], p[2] - at[2]]), d = q.map((v, k) => Math.abs(v - ROOM.c[k]) - ROOM.h[k]); return Math.max(...d) <= 0 ? Math.max(...d) : Math.hypot(...d.map((v) => Math.max(0, v))); }
  /** After the car has moved: keep dust, spray and stones out of the cabin. A cloud is a flat picture turned to the camera, so one that hangs beside a window is also made small enough not to reach through it. */
  clip(car: Car) {
    const pools = (this.engine.effects as unknown as { meshes?: Map<string, { mesh: InstancedMesh; used: number }[]> }).meshes, at = car.drawPos, back = qConj(car.quat); if (!pools) return;
    for (const pool of pools.values()) for (const { mesh, used } of pool) { const M = mesh.matrices; for (let i = 0; i < used; i++) {
      const o = i * 32, p: V3 = [M[o + 12] / C, M[o + 13] / C, M[o + 14] / C]; if (Math.abs(p[0] - at[0]) > 7 || Math.abs(p[2] - at[2]) > 7) continue;
      const free = this.outside(p, car, at, back), size = Math.hypot(M[o], M[o + 1], M[o + 2]) / C, reach = size * 0.71; if (free >= reach) continue; const k = free <= 0.02 ? 0 : free / reach; for (let j = 0; j < 11; j++) M[o + j] *= k; mesh.dirty = true;
    } }
    this.sp.forEach((s, i) => { if (s.life > 0 && this.outside(s.p, car, at, back) < 0.03) { s.life = 0; this.stones.setTRSAt(i, [0, -500, 0], [0, 0, 0, 1], [0.001, 0.001, 0.001]); } });
  }
  private track(i: number, p: V3, n: V3, half: number) {
    const t = this.tracks[i]; if (!t.last) { t.last = p; return; } const dx = p[0] - t.last[0], dz = p[2] - t.last[2], l = Math.hypot(dx, dz); if (l < STEP) return; if (l > 2) { t.last = p; return; }
    const sx = (dz / l) * half, sz = (-dx / l) * half, P = t.mesh.geometry.positions, N = t.mesh.geometry.normals, b = (t.n % SEG) * 12, q = t.last, up = 0.022; t.n++;
    const v: V3[] = [[q[0] + sx, q[1] + up, q[2] + sz], [q[0] - sx, q[1] + up, q[2] - sz], [p[0] + sx, p[1] + up, p[2] + sz], [p[0] - sx, p[1] + up, p[2] - sz]]; if (t.n > 1) { const a = ((t.n - 2) % SEG) * 12; v[0] = [P[a + 6] / C, P[a + 7] / C, P[a + 8] / C]; v[1] = [P[a + 9] / C, P[a + 10] / C, P[a + 11] / C]; if (Math.hypot(v[0][0] - q[0], v[0][2] - q[2]) > 0.5) { v[0] = [q[0] + sx, q[1] + up, q[2] + sz]; v[1] = [q[0] - sx, q[1] + up, q[2] - sz]; } }
    v.forEach((c, k) => { P.set([c[0] * C, c[1] * C, c[2] * C], b + k * 3); N.set(n, b + k * 3); }); t.mesh.geometry.touch(); t.last = p;
  }
  private fly(dt: number) {
    this.sp.forEach((s, i) => {
      if (s.life <= 0) return; s.life -= dt; if (s.life <= 0) { this.stones.setTRSAt(i, [0, -500, 0], [0, 0, 0, 1], [0.001, 0.001, 0.001]); return; }
      s.v[1] -= 9.81 * dt; s.v = mul(s.v, 1 - 0.12 * dt); s.p = add(s.p, mul(s.v, dt)); const h = this.stage.height(s.p[0], s.p[2]) + s.size * 0.6; if (s.p[1] < h) { s.p[1] = h; if (s.v[1] < 0) s.v = [s.v[0] * 0.55, -s.v[1] * 0.3, s.v[2] * 0.55]; }
      s.spin += dt * Math.hypot(s.v[0], s.v[1], s.v[2]) * 3; const z = s.size * C; this.stones.setTRSAt(i, cells(s.p), qAxis(s.ax, s.spin), [z, z, z]);
    });
  }
  flame(car: Car, k: number) { const p = add(car.pos, qRot(car.quat, [DESIGN.exhaust[0], DESIGN.exhaust[1] - 0.44, -2.2])), d = qRot(car.quat, [0, 0.05, -1]); this.engine.effects.burst({ position: cells(p), count: 5 + Math.round(6 * k), style: 'flame', direction: add(mul(car.vel, 0.12), d) as V3, speed: [car.speed * C * 0.9, car.speed * C + 2], spread: 0.08, life: [0.03, 0.075], size: [0.5 * k + 0.2, 0.12], gravity: 0, drag: 0, radius: 0.1 }); }
  crash(at: V3, kind: 'tree' | 'ground' | 'post', k: number) { this.engine.effects.burst({ position: cells(at), count: Math.round(8 + 30 * k), style: kind === 'ground' ? 'clod' : 'splinter', direction: [0, 1, 0], spread: 0.8, speed: [2, 6 + 10 * k], life: [0.5, 1.3], size: [0.14, 0.1], gravity: 19.6, drag: 0.4, radius: 0.6 }); this.engine.effects.burst({ position: cells(at), count: 6, style: 'dust', spread: 0.7, speed: [1, 4], life: [0.8, 2], size: [1.5, 5], drag: 1.6, radius: 0.6 }); }
  /** Something on the car broke. `v` = how the car was moving. */
  shatter(at: V3, what: 'glass' | 'part' | 'lamp', v: V3) { this.engine.effects.burst({ position: cells(at), count: what === 'glass' ? 90 : what === 'lamp' ? 36 : 26, style: what === 'part' ? 'shard' : 'glass', direction: add([0, 1.5, 0], mul(v, 0.9)) as V3, spread: 0.7, speed: [2, 9], life: [0.5, 1.4], size: what === 'part' ? [0.12, 0.09] : [0.05, 0.035], gravity: 19.6, drag: 0.25, radius: what === 'glass' ? 0.9 : 0.35 }); }
  steam(car: Car) { this.engine.effects.burst({ position: cells(add(car.pos, qRot(car.quat, [0, 0.55, 1.3]))), count: 1, style: 'steam', direction: add([0, 2, 0], mul(car.vel, 0.4)) as V3, speed: [1, 3], spread: 0.3, life: [0.8, 1.8], size: [0.8, 3.6], gravity: -1.5, drag: 1, radius: 0.5 }); }
}
