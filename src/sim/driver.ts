import { PLACE } from '../stage/places';
import { clamp, ease, lerp, qConj, qRot, smoothstep, wrapPi } from '../core/math';
import type { Stage } from '../stage/stage';
import { SPEC, type Car } from './car';

/** How fast a good but careful driver takes every metre of the stage: corner grip, braking distances and jumps. */
export function speedProfile(stage: Stage, mu = 0.66, brake = 5.6, top = 47): Float32Array {
  const n = stage.n, v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let k = 0; for (let j = -3; j <= 3; j++) k += Math.abs(stage.curv[clamp(i + j, 0, n - 1)]) / 7;
    // at tarmac speeds the car goes light over a crest, and a light car cannot turn
    const m = mu * PLACE.grip * (1 - 0.12 * stage.wet[i]) * (PLACE.tar ? 1 - 0.28 * smoothstep(0.03, 0.065, k) : 1), crest = PLACE.tar ? Math.max(0, 2 * stage.elevAt(i) - stage.elevAt(Math.max(0, i - 12)) - stage.elevAt(Math.min(n - 1, i + 12))) / 144 : 0;
    v[i] = Math.min(top, Math.sqrt(m * 9.81 / Math.max(k + m * crest * (k > 0.004 ? 1.6 : 0.6), 1e-4)));
  }
  for (const j of stage.jumps) for (let k = -30; k <= 6; k++) v[Math.round(j) + k] = Math.min(v[Math.round(j) + k], 27);
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * brake * PLACE.grip));
  return v;
}

/** The autopilot: used by the headless tests, the menu's background drive and as the marshal who parks the car after the finish. */
export class AutoDriver {
  private i = 0;
  readonly profile: Float32Array;
  constructor(readonly car: Car, readonly stage: Stage, readonly pace = SPEC.margin) { this.profile = speedProfile(stage, 0.66 * pace * pace); }
  update(dt: number, stopAt = Infinity) {
    const { car, stage } = this, v = Math.hypot(car.vel[0], car.vel[2]), p = stage.project(car.pos[0], car.pos[2]);
    if (!p) { car.controls.throttle = 0; car.controls.brake = 1; return; }
    const s = p.s, d = p.d, yaw = car.yaw, travel = v > 3 ? Math.atan2(car.vel[0], car.vel[2]) : yaw;
    const look = 5 + v * 0.62, kA = stage.curvAt(s + look), w = stage.halfAt(s + look);
    // aim a little to the inside of the bend, wide before it
    const kFar = stage.curvAt(s + look + v * 1.3), aim = clamp(clamp(kA * 40, -1, 1) - 0.6 * clamp(kFar * 40, -1, 1) * (1 - clamp(Math.abs(kA) * 40, 0, 1)), -1, 1) * (w - 1.55), t = stage.pose(Math.min(stage.length - 1, s + look), aim).pos;
    const want = Math.atan2(t[0] - car.pos[0], t[2] - car.pos[2]), err = wrapPi(want - travel);
    const beta = wrapPi(travel - yaw), k = 2 * Math.sin(err) / look, r = car.omega[1];
    // point the front wheels along the path, add what the bend needs, damp the yaw
    const delta = beta * smoothstep(3, 9, v) + Math.atan(k * (SPEC.axleF + SPEC.axleR)) + 1.15 * Math.sin(err) + (SPEC.split === 0 ? 0.25 : 0.13) * (k * v - r);
    car.controls.steer += (clamp(delta / SPEC.maxSteer, -1, 1) - car.controls.steer) * ease(16, dt);
    this.i = clamp(Math.round(s + 2 + v * 0.12), 0, stage.n - 1);
    let goal = this.profile[this.i]; if (s > stopAt) goal = 0; if (Math.abs(d) > stage.halfAt(s) + 0.5) goal = Math.min(goal, 12);
    const e = goal - v, slide = smoothstep(0.16, 0.6, Math.abs(beta));
    car.controls.throttle = clamp(e * 0.45 + 0.25, 0, 1) * (1 - 0.75 * slide) * (PLACE.tar ? 1 - 0.55 * smoothstep(0.25, 0.75, Math.abs(car.controls.steer)) * smoothstep(5, 9, v) : 1); car.controls.brake = e < -0.8 ? clamp(-e * 0.17, 0, 0.75) : 0; car.controls.handbrake = 0;
    // two driven wheels: off the power as they spin up or the tail comes round
    if (SPEC.split === 0) { let spin = 0; for (const x of car.wheels) if (x.onGround) spin = Math.max(spin, x.kappa); const busy = smoothstep(0.15, 0.6, Math.abs(car.controls.steer)); car.controls.throttle *= (1 - 0.85 * smoothstep(lerp(0.3, 0.1, busy), lerp(0.6, 0.35, busy), spin)) * (1 - 0.75 * smoothstep(0.08, 0.35, Math.abs(beta))); }
    if (goal === 0) { car.controls.throttle = 0; car.controls.brake = v < 1 ? 0.4 : 0.5; }
  }
}

/**
 * Turns keys or a stick into what a driver's hands and feet do. The simulation itself is never helped: this only shapes the input.
 *  - `assist` (keyboard and pad): the lock you can reach shrinks with speed towards the angle where the front tyres peak, measured from the direction of TRAVEL, so releasing the stick in a slide
 *    lets the wheels follow the road as a real steering rack's self-aligning torque does;
 *    With the stick released the hands hold the line the car was on, against bumps, camber and a bent wheel, by a few degrees of lock at most;
 *  - `feet`: a trigger gives no feel for the tyres, so the feet do what a driver's do: brake as hard as the tyres take and no harder, less of it while turning, and ease off the throttle when the wheels
 *    spin up in a bend. The handbrake is left alone: that is how you ask for a slide;
 *  - `direct`: the axis is the steering wheel, 1:1 (for wheels).
 */
export class Hands {
  mode: 'assist' | 'direct' = 'assist'; feet = true;
  /** The course being held (radians), null while steering or sliding. */
  private line: number | null = null; private steer = 0; private thr = 0; private brk = 0; private ease = 1; private press = 1;
  reset() { this.line = null; this.steer = this.thr = this.brk = 0; this.ease = this.press = 1; }
  /** `steer` + is LEFT. `digital` = keys: ramps pedals and wheel. */
  update(dt: number, car: Car, steer: number, throttle: number, brake: number, handbrake: number, digital: boolean) {
    const c = car.controls, v = qRot(qConj(car.quat), car.vel), sp = Math.hypot(v[0], v[2]);
    if (this.mode === 'direct') { c.steer = steer; } else {
      const lock = SPEC.maxSteer * (1 - 0.78 * smoothstep(4, 32, sp)) + 0.03;
      const path = v[2] > 3 ? Math.atan2(v[0] + car.omega[1] * SPEC.axleF, v[2]) * smoothstep(3, 10, sp) : 0;          // direction of travel at the front axle, seen from the car (+ = left)
      const shaped = digital ? steer : Math.sign(steer) * Math.pow(Math.abs(steer), 1.35);
      const free = Math.abs(shaped) < 0.02, sliding = smoothstep(0.08, 0.22, Math.abs(path)), course = Math.atan2(car.vel[0], car.vel[2]), rate = car.omega[1], T = car.damage.toe; let hold = 0;
      if (!free || v[2] < 4 || sliding > 0.6) this.line = null; else {
        if (this.line === null && Math.abs(rate) < 0.12) this.line = course;
        const off = this.line === null ? 0 : wrapPi(this.line - course); if (Math.abs(off) > 0.2) this.line = null;                                 // knocked onto another line: that is the driver's to sort out
        hold = clamp(off * 1.6 - rate * 0.14, -0.09, 0.09) * (1 - sliding) * smoothstep(4, 9, sp);
      }
      const trim = 0.8 * ((T[2] + T[3]) - (T[0] + T[1])) / 2 * smoothstep(3, 8, v[2]);                                                          // the wheel held off centre against bent steering
      // the nose already well inside the bend: asking for more adds little lock, and a tail on its way out is met early
      const inside = car.slipAngle * Math.sign(shaped), wound = this.feet && handbrake < 0.3 ? smoothstep(0.25, 0.55, inside) : 0, swing = this.feet && handbrake < 0.3 && sp > 6 ? rate - car.gforce[0] * 9.81 / sp : 0, meet = clamp(-0.3 * swing, -0.35, 0.35) * (free ? smoothstep(0.03, 0.15, Math.abs(car.slipAngle)) : smoothstep(0.08, 0.28, car.slipAngle * Math.sign(swing))) + (SPEC.split === 0 && this.feet && handbrake < 0.3 ? clamp(-0.6 * swing, -0.4, 0.4) * smoothstep(0.06, 0.2, Math.abs(car.slipAngle)) : 0);
      // rear drive swings like a pendulum: its return is damped as well as its way out
      const want = clamp(clamp(path * (this.feet ? 1 : 0.85), -0.55, 0.55) * (free ? sliding : 1) + hold + trim + meet + shaped * lock * (1 - 0.9 * wound), -SPEC.maxSteer, SPEC.maxSteer) / SPEC.maxSteer;
      this.steer += (want - this.steer) * ease(digital ? (steer !== 0 ? 6 : 14) : 22, dt); c.steer = this.steer;
    }
    if (digital) {
      this.thr += clamp(throttle - this.thr, -dt / 0.06, dt / 0.13); this.brk += clamp(brake - this.brk, -dt / 0.05, dt / 0.16); c.throttle = this.thr; c.brake = this.brk;
    } else { c.throttle = this.thr = throttle; c.brake = this.brk = brake; }
    c.handbrake = handbrake;
    if (this.feet && car.gear > 0 && !car.held) this.feel(dt, car, Math.abs(steer), sp, handbrake);
  }

  /** What the tyres have to spare, felt through the seat: limits both pedals. */
  private feel(dt: number, car: Car, steer: number, sp: number, handbrake: number) {
    const c = car.controls, w = car.wheels, turn = smoothstep(0.1, 0.8, steer), side = Math.abs(car.slipAngle);
    // brake: each axle can take load x grip, less what the bend is using
    const spare = lerp(0.95, lerp(0.5, 0.36, smoothstep(20, 30, sp)), turn) * (1 - 0.7 * smoothstep(0.1, 0.4, side)), room = (a: number, b: number, torque: number) => (w[a].load * w[a].mu + w[b].load * w[b].mu) * SPEC.radius * spare / (2 * torque);
    let locked = 0; for (const x of w) if (x.onGround) locked = Math.max(locked, -x.kappa);
    const most = sp < 3 ? 1 : clamp(Math.min(room(0, 1, SPEC.brakeF), room(2, 3, SPEC.brakeR) * lerp(1, 0.55, turn)), 0.08, 1) * (1 - 0.7 * smoothstep(0.16, 0.4, locked));
    this.press += (most - this.press) * ease(most < this.press ? 40 : 14, dt); c.brake = Math.min(c.brake, this.press);
    // throttle: some wheelspin is quick on gravel, but not while the front is asked to turn or the tail is coming round
    let spin = 0; for (const x of w) if (x.onGround) spin = Math.max(spin, x.kappa);
    const rwd = SPEC.split === 0, allow = rwd ? lerp(0.3, 0.08, Math.max(turn, smoothstep(0.1, 0.4, side))) : lerp(0.5, 0.13, Math.max(turn, smoothstep(0.2, 0.5, side))), cut = handbrake > 0.3 ? 1 : 1 - 0.85 * smoothstep(allow, allow + (rwd ? 0.25 : 0.3), spin) * (rwd ? 1 - 0.2 * smoothstep(0.14, 0.42, side) : 1);
    this.ease += (cut - this.ease) * ease(cut < this.ease ? 30 : 7, dt); c.throttle *= this.ease;
  }
}
