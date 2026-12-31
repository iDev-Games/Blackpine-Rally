import { PLACE } from '../stage/places';
import type { Engine } from 'idev-engine';
import { add, CELLS as C, clamp, ease, lerp, mul, norm, noise2, qNlerp, qRot, smoothstep, sub, wrapPi, type Q4, type V3 } from '../core/math';
import type { Car } from '../sim/car';
import type { Stage } from '../stage/stage';
import type { CameraMode } from './settings';

/** Every camera of the game, in metres; `set` hands the result to the engine. */
export class Cameras {
  private yaw = 0; private y = 0; private fov = 1; private q: Q4 = [0, 0, 0, 1]; private t = 0; private fresh = true; private kick = 0;
  constructor(readonly engine: Engine, readonly stage: Stage) {}
  cut() { this.fresh = true; this.free = 0; }
  /** Where the player looks, on top of what the camera does by itself: turn (+ = left), tilt (+ = down from above), distance. */
  private turn = 0; private tilt = 0; private free = 0; zoom = 1;
  /** `sx`, `sy` = right stick; `dx`, `dy` = dragged pixels; `held` = the button is still down. Lets go by itself once the car drives on, stays as long as it stands. */
  look(dt: number, sx: number, sy: number, dx: number, dy: number, held: boolean, moving: boolean) {
    if (Math.hypot(sx, sy) > 0.08) { this.free = 0; const k = ease(9, dt); this.turn += (-sx * Math.PI - this.turn) * k; this.tilt += (sy * 0.7 - this.tilt) * k; return; }
    if (dx || dy || held) { this.free = moving ? 1.2 : 1e9; this.turn = wrapPi(this.turn - dx * 0.0055); this.tilt = clamp(this.tilt + dy * 0.004, -0.28, 1.15); return; }
    if (moving) this.free = Math.min(this.free, 1.2); this.free -= dt; if (this.free <= 0) { const k = ease(6, dt); this.turn -= this.turn * k; this.tilt -= this.tilt * k; }
  }
  bump(v: number) { this.kick = Math.min(1, this.kick + v); }
  set(eye: V3, target: V3, fov: number, o: { up?: V3; near?: number } = {}) { this.engine.camera.override = { eye: mul(eye, C), target: mul(target, C), fov, near: o.near ?? 0.25, ...(o.up ? { up: o.up } : {}) }; }

  drive(mode: CameraMode, car: Car, dt: number, back: boolean, shake: boolean) {
    this.t += dt; this.kick *= Math.exp(-dt * 5); const p = car.drawPos, sp = Math.hypot(car.vel[0], car.vel[2]), j = (k: number, f: number) => (noise2(this.t * f, k, 7) - 0.5) * 2;
    if (mode === 'chase' || mode === 'far') {
      // follows where the car is going, not only where it points, so a slide shows the car side-on
      const travel = sp > 2 ? Math.atan2(car.vel[0], car.vel[2]) : car.yaw, mix = smoothstep(3, 14, sp) * 0.62, want = car.speed < -1 ? car.yaw : car.yaw + wrapPi(travel - car.yaw) * mix;
      if (this.fresh) { this.yaw = want; this.y = p[1]; this.fov = 0.98; } this.yaw += wrapPi(want - this.yaw) * ease(lerp(4, 7.5, smoothstep(0, 25, sp)), dt); this.y += (p[1] - this.y) * ease(11, dt);
      const D = (mode === 'far' ? 7.0 : 5.1) + sp * 0.022 - clamp(car.gforce[2], -1.2, 1.2) * -0.18, H = mode === 'far' ? 2.35 : 1.62, a = this.yaw + (back ? Math.PI : 0) + this.turn, f: V3 = [Math.sin(a), 0, Math.cos(a)];
      const amp = shake ? 0.012 * smoothstep(10, 45, sp) + 0.10 * this.kick : 0; const round = smoothstep(0.05, 0.7, Math.abs(this.turn) + Math.abs(this.tilt)), R = D * this.zoom, flat = R * Math.cos(this.tilt), ahead = 2.6 * (1 - round) * Math.min(1, this.zoom); let eye: V3 = [p[0] - f[0] * flat + j(1, 11) * amp, this.y + H * lerp(1, this.zoom, 0.7) * lerp(1, 0.75, round) + R * Math.sin(this.tilt) + j(2, 13) * amp, p[2] - f[2] * flat + j(3, 12) * amp];
      eye[1] = Math.max(eye[1], this.stage.height(eye[0], eye[2]) + 0.55); this.fov += (lerp(0.92, 1.14, smoothstep(5, 46, sp)) - this.fov) * ease(3, dt); this.set(eye, [p[0] + f[0] * ahead, this.y + lerp(0.62, 0.25, round), p[2] + f[2] * ahead], this.fov);
    } else {
      const E: Record<string, V3> = { cockpit: [0.36, 0.672, -0.38], bonnet: [0, 0.74, 0.30], bumper: [0, 0.17, 2.0] }; if (this.fresh) this.q = [...car.quat]; this.q = qNlerp(this.q, car.quat, ease(mode === 'cockpit' ? 26 : 34, dt));       // the head lags a hair behind the body
      const g = car.gforce, hd: V3 = mode === 'cockpit' && shake ? [clamp(g[0], -1.5, 1.5) * -0.028, clamp(g[1] - 1, -1.5, 1.5) * -0.012 + j(1, 17) * 0.02 * this.kick, clamp(g[2], -1.5, 1.5) * -0.03] : [0, 0, 0], eye = add(p, qRot(car.quat, add(E[mode], hd)));
      const nod = clamp(this.tilt, -0.5, 0.6), turn = mode === 'cockpit' ? clamp(this.turn, -2.1, 2.1) : this.turn, f = qRot(this.q, [Math.sin(turn) * (back ? -1 : 1), (mode === 'cockpit' ? -0.17 : mode === 'bonnet' ? -0.05 : 0.0) - Math.tan(nod), Math.cos(turn) * (back ? -1 : 1)]), up = norm(add(mul(qRot(this.q, [0, 1, 0]), 0.75), [0, 0.25, 0]));
      this.set(eye, add(eye, mul(f, 5)), mode === 'cockpit' ? 1.16 : 1.05, { up, near: mode === 'cockpit' ? 0.3 : 0.1 });
    }
    this.fresh = false;
  }
  /** Slow circle round the car. */
  orbit(at: V3, a: number, dist: number, h: number, look = 0.55, fov = 0.62, side = 0) { const eye: V3 = [at[0] + Math.sin(a) * dist, 0, at[2] + Math.cos(a) * dist]; eye[1] = Math.max(at[1] + h, this.stage.height(eye[0], eye[2]) + 0.35); const f = norm(sub(at, eye)), l: V3 = [f[2] * side, 0, -f[0] * side]; this.set(eye, add([at[0], at[1] + look, at[2]], l), fov); }
  /** Drone along the road. */
  fly(s: number) { const a = this.stage.pose(s), b = this.stage.pose(s + 26), c = this.stage.pose(s + 12); this.set([a.pos[0], (a.pos[1] + c.pos[1]) / 2 + 4.2, a.pos[2]], [b.pos[0], b.pos[1] + 1.8, b.pos[2]], 0.95); }
  /** A spectator beside the road, panning with the car. */
  private spot = -1; trackside(car: Car, s: number) { if (this.spot < 0 || s > this.spot + 26 || s < this.spot - 95) this.spot = s + 62; const side = noise2(this.spot, 2, 5) > 0.5 ? 1 : -1, e = this.stage.pose(this.spot, side * (this.stage.halfAt(this.spot) + (PLACE.tar ? 0.6 : 1.5))).pos, p = car.drawPos, d = Math.hypot(e[0] - p[0], e[2] - p[2]); this.set([e[0], e[1] + 1.35, e[2]], [p[0], p[1] + 0.35, p[2]], clamp(5.2 / Math.max(d, 4), 0.16, 0.95)); }
}
