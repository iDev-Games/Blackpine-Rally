import { add, clamp, cross, dot, lerp, mul, norm, qConj, qNorm, qRot, smoothstep, sub, type Q4, type V3 } from '../core/math';
import { Damage, HX, HZ, type Crush } from './damage';
import { SPEC } from './specs';
import type { Projection, Stage, SurfaceKind } from '../stage/stage';

/**
 * The car: a six-degree-of-freedom sprung body on four independently moving wheels, stepped at 1 kHz.
 *  - every wheel is its own vertical mass on a tyre spring, held by a spring, a digressive damper, an anti-roll bar and bump stops;
 *  - tyres build force through relaxation lengths and a combined-slip curve shaped for gravel (a late, soft peak and very little drop-off: a rally car slides because sliding costs little);
 *  - turbo engine with lag and anti-lag, a slipping clutch, a five speed sequential box and three limited-slip differentials (the centre one opens with the handbrake).
 * Body axes: +X left, +Y up, +Z forward. Wheels: 0 front left, 1 front right, 2 rear left, 3 rear right. SI units. Runs in Node.
 */
export { SPEC };

export interface Controls { throttle: number; brake: number; handbrake: number; /** -1 full right .. +1 full left */ steer: number; shift: number }
export interface Aids { /** The box changes gear by itself. */ auto: boolean; abs: boolean; traction: boolean; /** Crashes change how the car drives (default true). */ damage?: boolean }

export interface Wheel {
  /** Hub mount in body space (at zero travel). */ mount: V3; front: boolean;
  /** Travel from full-weight design position: + is compressed. */ q: number; qv: number;
  spin: number; /** Rolling angle for drawing. */ angle: number;
  kappa: number; alpha: number; /** Normal load (N). */ load: number; fx: number; fy: number;
  contact: V3; normal: V3; onGround: boolean;
  /** Speed of the contact patch over the ground (m/s) and its direction in the world. */ slip: number; slipDir: V3;
  surface: SurfaceKind; loose: number; wet: number; mu: number; s: number; d: number;
}

export interface Hit { speed: number; point: V3; normal: V3; kind: 'tree' | 'ground' | 'post' }
/** A solid upright cylinder (a trunk, a post). */
export interface Post { x: number; z: number; r: number; /** Breaks when hit instead of stopping the car. */ soft?: boolean; id?: string }

/** Something the hull is pressed against: position, the way it pushes (car's frame), how deep it has gone. */
interface Contact { x: number; z: number; r: number; nx: number; nz: number; face: number; at: V3; deep: number; told: number; set: boolean; seen: boolean; fresh: boolean }

const G = 9.81;
export const DT = 1 / 1000;
/** Points of the hull that can touch the ground: [x, y, z] from the centre of mass. */
const HULL: V3[] = [
  [0.8, -0.2, 1.85], [-0.8, -0.2, 1.85], [0.8, -0.18, -1.95], [-0.8, -0.18, -1.95], [0, -0.24, 1.0], [0, -0.24, -0.6], [0.88, -0.2, 0], [-0.88, -0.2, 0],
  [0.9, 0.25, 1.7], [-0.9, 0.25, 1.7], [0.9, 0.35, -1.8], [-0.9, 0.35, -1.8], [0.62, 0.9, 0.2], [-0.62, 0.9, 0.2], [0.62, 0.92, -1.1], [-0.62, 0.92, -1.1], [0.9, 0.4, 0], [-0.9, 0.4, 0],
];

function curve(t: [number, number][], x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x < t[i][0]) return lerp(t[i - 1][1], t[i][1], (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
  return t[t.length - 1][1];
}

/** Friction shape: 1 at rho = 1, about 0.95 far beyond it. */
const TB = Math.tan(Math.PI / 2 / 1.25);
const grip = (rho: number) => Math.sin(1.25 * Math.atan(TB * rho));
const KP = 0.17, AP = 0.23;                       // slip where the tyre peaks, along and across

export class Car {
  pos: V3 = [0, 0, 0]; quat: Q4 = [0, 0, 0, 1]; vel: V3 = [0, 0, 0]; /** Angular velocity in the WORLD frame. */ omega: V3 = [0, 0, 0];
  wheels: Wheel[] = [];
  controls: Controls = { throttle: 0, brake: 0, handbrake: 0, steer: 0, shift: 0 };
  aids: Aids = { auto: true, abs: false, traction: false, damage: true };
  /** Held on the start line: the clutch is open and the engine sits on the launch limiter. */
  held = false;
  steerAngle = 0; gear = 1; /** Seconds left in a gear change. */ shifting = 0; private shiftTo = 1; private shiftHold = 0;
  engine = SPEC.idle * Math.PI / 30; boost = 0; limiter = 0; clutch = 0; private throttleNow = 0; engineTorque = 0;
  damage = new Damage();
  /** Listeners. `onCrush`: metal gave way, at most once a frame for each thing touched. */
  onCrush: ((c: Crush) => void) | null = null;
  onHit: ((h: Hit) => void) | null = null; onShift: ((up: boolean) => void) | null = null; onBackfire: ((strength: number) => void) | null = null;
  /** Solid things near a point. */
  posts: ((x: number, z: number, r: number) => Post[]) | null = null;
  /** Longitudinal, lateral and vertical acceleration in g, smoothed (HUD, camera, driver's head). */
  gforce: V3 = [0, 0, 0];
  time = 0; /** Seconds since any wheel touched the ground. */ air = 0;
  private acc = 0; private postTimer = 0; /** Solid things around the car, refreshed ten times a second. */ nearPosts: Post[] = []; /** Velocity just before the last crash, for whatever flies off. */ before: V3 = [0, 0, 0]; private hitCool = 0; private touching: Contact[] = []; private offThrottle = 0;

  constructor(readonly stage: Stage) {
    for (let i = 0; i < 4; i++) {
      const front = i < 2, side = i % 2 === 0 ? 1 : -1;
      this.wheels.push({ mount: [side * SPEC.track / 2, SPEC.radius - SPEC.cgHeight, front ? SPEC.axleF : -SPEC.axleR], front, q: 0, qv: 0, spin: 0, angle: 0, kappa: 0, alpha: 0, load: 0, fx: 0, fy: 0, contact: [0, 0, 0], normal: [0, 1, 0], onGround: false, slip: 0, slipDir: [0, 0, 1], surface: 'gravel', loose: 0, wet: 0, mu: 0.9, s: 0, d: 0 });
    }
  }

  get rpm() { return this.engine * 30 / Math.PI; }
  get forward(): V3 { return qRot(this.quat, [0, 0, 1]); }
  get up(): V3 { return qRot(this.quat, [0, 1, 0]); }
  /** Forward speed in m/s. */
  get speed() { return dot(this.vel, this.forward); }
  get kmh() { return Math.hypot(this.vel[0], this.vel[1], this.vel[2]) * 3.6; }
  get yaw() { const f = this.forward; return Math.atan2(f[0], f[2]); }
  /** Angle between where the car points and where it goes (radians, + = the nose points left of the path); 0 when slow. */
  get slipAngle() { const v = qRot(qConj(this.quat), this.vel), h = Math.hypot(v[0], v[2]); return h < 2 ? 0 : Math.atan2(-v[0], Math.abs(v[2])); }

  /** Put the car down on the road (or anywhere), at rest on its springs. */
  place(x: number, z: number, heading: number) {
    const n = this.stage.normal(x, z, 1.2), f0: V3 = [Math.sin(heading), 0, Math.cos(heading)];
    const left = norm(cross(n, f0)), f = cross(left, n);
    // rotation matrix columns (left, n, f) to a quaternion
    const m00 = left[0], m10 = left[1], m20 = left[2], m01 = n[0], m11 = n[1], m21 = n[2], m02 = f[0], m12 = f[1], m22 = f[2], tr = m00 + m11 + m22;
    let q: Q4;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
    this.quat = qNorm(q);
    this.pos = add([x, this.stage.height(x, z), z], mul(n, SPEC.cgHeight + 0.01));
    this.vel = [0, 0, 0]; this.omega = [0, 0, 0]; this.gear = 1; this.shifting = 0; this.boost = 0; this.engine = SPEC.idle * Math.PI / 30; this.steerAngle = 0; this.acc = 0; this.air = 0; this.gforce = [0, 0, 0]; this.touching = [];
    for (const w of this.wheels) { w.q = 0; w.qv = 0; w.spin = 0; w.kappa = 0; w.alpha = 0; }
  }

  repair() { this.damage = new Damage(); }

  /** Advance by a frame. The remainder below one tick is kept; `drawPos` extrapolates over it. */
  update(dt: number) {
    this.acc = Math.min(this.acc + dt, 0.12);
    this.postTimer -= dt;
    if (this.posts && this.postTimer <= 0) { this.postTimer = 0.1; this.nearPosts = this.posts(this.pos[0], this.pos[2], 4 + Math.hypot(this.vel[0], this.vel[2]) * 0.16); }
    while (this.acc >= DT) { this.acc -= DT; this.step(); }
    for (const c of this.touching) this.report(c);
  }
  get drawPos(): V3 { return add(this.pos, mul(this.vel, this.acc)); }

  shift(dir: number) {
    if (this.shifting > 0 || this.held) return;
    let to = this.gear + dir; if (to === 0) to = this.gear > 0 ? (this.speed < 3 ? -1 : 1) : 1;
    to = clamp(to, -1, SPEC.gears.length); if (to === this.gear) return;
    if (dir < 0 && to > 0 && Math.abs(this.speed) / SPEC.radius * SPEC.gears[to - 1] * 30 / Math.PI > SPEC.redline * 1.06) return;      // the box refuses a change that would over-rev the engine
    this.shiftTo = to; this.shifting = SPEC.change[dir > 0 ? 0 : 1]; this.onShift?.(dir > 0);
    if (dir > 0 && this.throttleNow > 0.6 && this.rpm > 5200) this.onBackfire?.(0.5);
  }

  private autoBox(thr: number, brk: number) {
    if (!this.aids.auto || this.held || this.shifting > 0) return;
    this.shiftHold -= DT;
    const v = this.speed;
    if (this.gear < 0) { if (thr > 0.1 && v > -1.5) this.shift(1); return; }
    if (v < 0.6 && brk > 0.5 && thr < 0.05 && this.gear === 1) return;
    if (this.shiftHold > 0) return;
    const wheelRpm = Math.abs(v) / SPEC.radius * SPEC.gears[this.gear - 1] * 30 / Math.PI, r = this.rpm;
    const slide = Math.abs(this.slipAngle) > 0.35;
    if (this.gear < SPEC.gears.length && r > SPEC.redline - 700 && wheelRpm > (slide ? 6700 : 5600)) { this.shift(1); this.shiftHold = 0.35; }
    else if (this.gear > 1) {
      const lower = wheelRpm * SPEC.gears[this.gear - 2] / SPEC.gears[this.gear - 1], limit = brk > 0.15 ? 6500 : thr > 0.7 ? 5600 : 4400;
      if (wheelRpm < 4600 && lower < limit) { this.shift(-1); this.shiftHold = 0.22; }
    }
  }

  private step() {
    const c = this.controls, S = SPEC, q = this.quat, up = qRot(q, [0, 1, 0]), fwd = qRot(q, [0, 0, 1]), left = qRot(q, [1, 0, 0]);
    this.time += DT; this.hitCool -= DT; const dmg = this.damage; dmg.step(DT, this.throttleNow * clamp(this.rpm / 6500, 0, 1));
    // --- driver
    let thr = clamp(c.throttle, 0, 1), brk = clamp(c.brake, 0, 1);
    const reversing = this.gear < 0; if (reversing) { const t = thr; thr = brk; brk = t; }                 // in reverse the brake pedal drives and the throttle stops
    const target = clamp(c.steer, -1, 1) * S.maxSteer; this.steerAngle += clamp(target - this.steerAngle, -S.rackSpeed * DT, S.rackSpeed * DT);
    const hb = this.held ? 1 : clamp(c.handbrake, 0, 1);
    this.autoBox(reversing ? brk : thr, reversing ? thr : brk);

    // --- engine
    const rpm = this.rpm;
    if (this.shifting > 0) { this.shifting -= DT; if (this.shifting <= 0) { this.gear = this.shiftTo; this.shifting = 0; } }
    const cut = this.shifting > 0;
    const limit = this.held ? 4900 : S.redline; if (rpm > limit) this.limiter = 0.035; this.limiter = Math.max(0, this.limiter - DT);
    let pedal = cut ? (this.shiftTo < this.gear ? 0.55 : 0) : thr;                                               // a blip on the way down
    if (this.aids.traction && !this.held) { let k = 0; for (const w of this.wheels) k = Math.max(k, w.kappa); pedal *= 1 - 0.8 * smoothstep(0.3, 0.75, k); }
    this.throttleNow += (pedal - this.throttleNow) * (1 - Math.exp(-DT / 0.018));
    const T = this.throttleNow, spool = T * smoothstep(S.spool[0], S.spool[1], rpm);
    this.boost += (spool - this.boost) * DT / (spool > this.boost ? S.lag[0] : S.lag[1]);                                 // anti-lag keeps the turbo turning off the throttle
    this.offThrottle = T < 0.1 ? this.offThrottle + DT : 0;
    if (this.offThrottle > 0.09 && this.offThrottle < 0.7 && rpm > 4300 && Math.random() < DT * 16) this.onBackfire?.(0.4 + 0.6 * Math.random());
    const full = curve(S.torque, rpm) * (S.offBoost + (1 - S.offBoost) * this.boost) * dmg.power;
    let Te = this.limiter > 0 ? 0 : full * T;
    Te -= (16 + rpm * 0.0072) * (1 - T * 0.75);
    if (rpm < S.idle) Te += (S.idle - rpm) * 0.35;
    this.engineTorque = Te;

    // --- clutch and gearbox (implicit friction coupling: it can lock without ringing)
    const w = this.wheels, ratio = this.gear < 0 ? S.reverse : S.gears[this.gear - 1];
    const wf = (w[0].spin + w[1].spin) / 2, wr = (w[2].spin + w[3].spin) / 2, rwd = S.split === 0, wc = rwd ? wr : (wf + wr) / 2;
    const lo = 1700 + 2300 * T, hi = 3300 + 1900 * T;                                                              // pulling away hard means slipping the clutch at higher revs, on boost
    let bite = smoothstep(lo, hi, rpm); bite = Math.max(bite, smoothstep(0.6, 0.85, Math.abs(wc * ratio) * 30 / Math.PI / hi)); if (hb > 0.5 && !this.held) bite *= 0.35;
    if (cut || this.held) bite = 0;
    this.clutch += clamp(bite - this.clutch, -DT / 0.03, DT / 0.12);
    const Iref = (rwd ? 2 : 4) * S.wheelInertia / (ratio * ratio), dW = this.engine - wc * ratio, K = 60;
    const Tc = clamp(K * dW / (1 + K * DT * (1 / S.engineInertia + 1 / Iref)), -720 * this.clutch, 720 * this.clutch);
    this.engine = Math.max(60, this.engine + (Te - Tc) / S.engineInertia * DT);
    const Tin = Tc * ratio * 0.93;

    // --- differentials: a 43:57 centre split, open axles, plus friction locks
    const lock = (dw: number, I: number, cap: number) => clamp(dw * I / (2 * DT) * 0.35, -cap, cap);
    const Lc = rwd ? 0 : lock(wf - wr, 2 * S.wheelInertia, hb > 0.3 ? 0 : 220 + 0.3 * Math.abs(Tin));
    const Tf = Tin * S.split - Lc, Tr = Tin * (1 - S.split) + Lc;
    const Lf = lock(w[0].spin - w[1].spin, S.wheelInertia, 50 + (Tf > 0 ? 0.22 : 0.12) * Math.abs(Tf)), Lr = lock(w[2].spin - w[3].spin, S.wheelInertia, 90 + (Tr > 0 ? 0.4 : 0.3) * Math.abs(Tr));
    const drive = [Tf / 2 - Lf, Tf / 2 + Lf, Tr / 2 - Lr, Tr / 2 + Lr];

    // --- wheels
    let F: V3 = [0, -S.mass * G, 0], M: V3 = [0, 0, 0];
    const rollK = [S.arb[0] * (w[0].q - w[1].q), S.arb[1] * (w[2].q - w[3].q)];
    let grounded = false;
    const sprung = S.mass - 4 * S.unsprung;
    for (let i = 0; i < 4; i++) {
      const a = w[i], ax = a.front ? 0 : 1, side = i % 2 === 0 ? 1 : -1;
      const hubL: V3 = [a.mount[0], a.mount[1] + a.q, a.mount[2]], hubR = qRot(q, hubL), hub = add(this.pos, hubR);
      // ground under the wheel: height and a smooth normal (one projection each, shared with the surface lookup)
      const st = this.stage, h0 = st.height(hub[0], hub[2], true), pr: Projection | null = st.project(hub[0], hub[2]), sf = st.surface(pr);
      a.surface = sf.kind; a.loose = sf.loose; a.wet = sf.wet; a.mu = sf.mu; a.s = pr ? pr.s : -1; a.d = pr ? pr.d : 99; const drag = sf.drag;
      if ((Math.round(this.time * 1000) + i) % 4 === 0) a.normal = st.normal(hub[0], hub[2], 0.18, 'firm');
      const flat = dmg.flat[i], radius = S.radius - 0.055 * flat, n = a.normal, pen = radius - (hub[1] - h0) * n[1];       // a flat tyre runs on its folded walls
      // spring, damper, bar, stops (force on the BODY along its up axis)
      const x = a.q, sag = sprung * G * (a.front ? S.axleR : S.axleF) / (S.axleF + S.axleR) / 2;
      let Fs = sag + S.spring[ax] * x + (side * rollK[ax]);
      const v = a.qv, cd = v > 0 ? S.bump[ax] : S.rebound[ax]; Fs += Math.abs(v) < 0.28 ? cd * v : Math.sign(v) * cd * (0.28 + (Math.abs(v) - 0.28) * (v > 0 ? 1.0 : 0.5));
      if (x > S.travelUp - 0.045) { const e = x - (S.travelUp - 0.045); Fs += S.stop * e * (0.35 + e * 14) + (v > 0 ? 3500 * v : 0); }
      if (x < -S.droop + 0.02) Fs += S.stop * 0.4 * (x + S.droop - 0.02);
      Fs = Math.max(Fs, -6000);
      let Fz = 0, tyre: V3 = [0, 0, 0];
      const hubVel = add(add(this.vel, cross(this.omega, hubR)), mul(up, a.qv));
      if (pen > 0) {
        grounded = true; a.onGround = true;
        Fz = Math.max(0, S.tyreK * (1 - 0.3 * flat) * pen - S.tyreC * dot(hubVel, n)); if (Fz > 42000) Fz = 42000;
        const turn = (a.front ? this.steerAngle : 0) + dmg.toe[i], f0 = turn ? add(mul(fwd, Math.cos(turn)), mul(left, Math.sin(turn))) : fwd, f = norm(sub(f0, mul(n, dot(f0, n)))), l = cross(n, f);
        const r = sub(hubR, mul(n, radius - pen)), vc = add(this.vel, cross(this.omega, r)), vx = dot(vc, f), vy = dot(vc, l);
        const V = Math.max(Math.abs(vx), Math.abs(a.spin) * radius), sx = a.spin * radius - vx;
        // slips relax over a short rolling distance: the tyre carcass and the stones under it
        a.kappa += (sx - V * a.kappa) / 0.22 * DT; a.alpha += (-vy - V * a.alpha) / 0.42 * DT;
        const kp = KP * sf.peak, ap = AP * sf.peak; let rho = Math.hypot(a.kappa / kp, a.alpha / ap); const cap = V < 3 ? 1.6 : 12; if (rho > cap) { a.kappa *= cap / rho; a.alpha *= cap / rho; rho = cap; }
        const mu = sf.mu * (1 - 0.4 * flat) * (1 - 0.055 * (Fz / 3400 - 1)) * (1 + 0.07 * sf.loose * smoothstep(0.35, 1, Math.abs(a.alpha))), k = rho > 1e-6 ? mu * Fz * grip(rho) * (sf.peak < 1 ? 1 - 0.3 * (1 - sf.peak) * smoothstep(1.3, 3.5, rho) : 1) / rho : 0;
        let fx = k * a.kappa / kp, fy = k * a.alpha / ap;
        if (V < 4) { const cl = (1 - V / 4) * 1800; fx += cl * sx * 0.5; fy -= cl * vy; const m = Math.hypot(fx, fy), lim = mu * Fz; if (m > lim) { fx *= lim / m; fy *= lim / m; } }
        a.fx = fx; a.fy = fy;
        const roll = (drag + 0.075 * flat) * Fz * Math.tanh(vx * 1.5) + (sf.kind === 'puddle' ? 0.9 * vx * Math.abs(vx) : 0);
        tyre = add(add(mul(n, Fz), mul(f, fx - roll)), mul(l, fy));
        // the part of the tyre force along the strut loads the spring; the rest goes into the body through the links
        const along = dot(tyre, up), body = sub(tyre, mul(up, along)); F = add(F, body); M = add(M, cross(r, body));
        a.contact = add(this.pos, r); a.slip = Math.hypot(sx, vy); a.slipDir = norm(add(mul(f, -sx), mul(l, vy)));
        a.qv += (along - Fs - S.unsprung * G * up[1]) / S.unsprung * DT;
      } else {
        a.onGround = false; a.fx = a.fy = 0; a.slip = 0; a.kappa *= 0.98; a.alpha *= 0.98;
        a.qv += (-Fs - S.unsprung * G * up[1]) / S.unsprung * DT;
      }
      a.load = Fz;
      F = add(F, add(mul(up, Fs), mul([0, 1, 0], S.unsprung * G * 0))); M = add(M, cross(hubR, mul(up, Fs)));
      a.q += a.qv * DT;
      if (a.q > S.travelUp + 0.03) { a.q = S.travelUp + 0.03; if (a.qv > 0) a.qv = 0; } if (a.q < -S.droop - 0.02) { a.q = -S.droop - 0.02; if (a.qv < 0) a.qv = 0; }
      // spin: drive, tyre reaction, then brakes as a torque that can stop but never reverse the wheel
      a.spin += (drive[i] - a.fx * radius) / S.wheelInertia * DT;
      let Tb = brk * (a.front ? S.brakeF : S.brakeR) * (1 - 0.5 * dmg.brakes); if (this.aids.abs && Math.abs(this.speed) > 4) Tb *= 1 - 0.93 * smoothstep(0.13, 0.3, -a.kappa * Math.sign(this.speed));
      if (!a.front) Tb += hb * S.handbrake;
      if (this.held && a.front) Tb += 3000;
      const stopT = Math.abs(a.spin) * S.wheelInertia / DT; a.spin -= Math.sign(a.spin) * Math.min(Tb + 4, stopT) / S.wheelInertia * DT;
      a.angle = (a.angle + a.spin * DT) % (Math.PI * 2);
    }
    this.air = grounded ? 0 : this.air + DT;
    // the unsprung masses hang on the body for gravity: their weight was included in S.mass, take it back (it is carried by the tyres directly)
    F[1] += 4 * S.unsprung * G;

    // --- air
    const vl = Math.hypot(this.vel[0], this.vel[1], this.vel[2]); F = add(F, mul(this.vel, -0.6 * S.dragArea * (1 + 0.3 * dmg.body) * vl));
    const v2 = Math.max(0, this.speed) ** 2 * 0.6, df = -v2 * S.downF * (this.aids.damage ? dmg.aeroF : 1), dr = -v2 * S.downR * (this.aids.damage ? dmg.aeroR : 1);
    F = add(F, mul(up, df + dr)); M = add(M, add(cross(mul(fwd, S.axleF), mul(up, df)), cross(mul(fwd, -S.axleR - 0.3), mul(up, dr))));

    // --- the hull on the ground
    if (up[1] < 0.93 || this.pos[1] - this.stage.height(this.pos[0], this.pos[2], 'firm') < 0.4 || !grounded) for (const p of HULL) {
      const r = qRot(q, p), P = add(this.pos, r), dep = this.stage.height(P[0], P[2], 'firm') - P[1];
      if (dep <= 0) continue;
      const n = this.stage.normal(P[0], P[2], 0.4, 'firm'), pv = add(this.vel, cross(this.omega, r)), vn = dot(pv, n), N = Math.max(0, 130000 * dep * n[1] - 5200 * vn), vt = sub(pv, mul(n, vn)), s = Math.hypot(vt[0], vt[1], vt[2]);
      const f = add(mul(n, N), mul(vt, -0.55 * N / Math.max(s, 0.4))); F = add(F, f); M = add(M, cross(r, f));
      if (vn < -1.6 && this.hitCool <= 0) { this.hitCool = 0.12; this.hit({ speed: -vn, point: p, normal: n, kind: 'ground' }); const to = clamp((-vn - 2) * 0.02, 0, 0.11); if (to > 0.01 && (p[1] > 0 || vn < -4)) this.crushed({ point: p, normal: qRot(qConj(q), n), from: 0, to, radius: 0.4, kind: 'ground' }); }
    }

    // --- integrate (body-frame inertia with the gyroscopic term)
    const acc = mul(F, 1 / S.mass), qc = qConj(q), Mb = qRot(qc, M), wb = qRot(qc, this.omega), I = S.inertia;
    wb[0] += (Mb[0] - (I[2] - I[1]) * wb[1] * wb[2]) / I[0] * DT; wb[1] += (Mb[1] - (I[0] - I[2]) * wb[2] * wb[0]) / I[1] * DT; wb[2] += (Mb[2] - (I[1] - I[0]) * wb[0] * wb[1]) / I[2] * DT;
    this.vel = add(this.vel, mul(acc, DT)); this.omega = qRot(q, wb);
    this.pos = add(this.pos, mul(this.vel, DT));
    const o = this.omega, h = DT / 2; this.quat = qNorm([q[0] + h * (o[0] * q[3] + o[1] * q[2] - o[2] * q[1]), q[1] + h * (o[1] * q[3] + o[2] * q[0] - o[0] * q[2]), q[2] + h * (o[2] * q[3] + o[0] * q[1] - o[1] * q[0]), q[3] - h * (o[0] * q[0] + o[1] * q[1] + o[2] * q[2])]);
    const e = 1 - Math.exp(-DT / 0.06); this.gforce[0] += (dot(acc, left) / G - this.gforce[0]) * e; this.gforce[1] += (dot(acc, up) / G - this.gforce[1]) * e; this.gforce[2] += (dot(acc, fwd) / G - this.gforce[2]) * e;
    if (this.nearPosts.length) this.hitPosts();
  }

  private hit(h: Hit) { this.before = [...this.vel]; this.onHit?.(h); }
  private crushed(c: Crush) { this.damage.apply(c, this.aids.damage !== false); this.onCrush?.(c); }
  private report(c: Contact) { if (c.deep - c.told < 0.004) return; this.crushed({ point: c.at, normal: [c.nx, 0, c.nz], from: c.told, to: c.deep, radius: c.r, kind: 'tree' }); c.told = c.deep; }

  /**
   * Trunks and posts against the car's outline. The body is a crumple zone: it takes force to fold the metal, the force grows with depth, and only a little of it springs back, so a crash is over in
   * a tenth of a second instead of an instant, and the depth it leaves is the depth you see.
   */
  private hitPosts() {
    const q = this.quat, fwd = qRot(q, [0, 0, 1]), left = qRot(q, [1, 0, 0]), fl = Math.hypot(fwd[0], fwd[2]) || 1, ll = Math.hypot(left[0], left[2]) || 1;
    for (const c of this.touching) c.seen = false;
    for (const t of this.nearPosts) {
      const dx = t.x - this.pos[0], dz = t.z - this.pos[2]; if (dx * dx + dz * dz > 9) continue;
      const lz = (dx * fwd[0] + dz * fwd[2]) / fl, lx = (dx * left[0] + dz * left[2]) / ll, cx = clamp(lx, -HX, HX), cz = clamp(lz, -HZ, HZ); let nx = cx - lx, nz = cz - lz; const gap = Math.hypot(nx, nz); if (gap > t.r) continue;
      let c = this.touching.find((o) => Math.abs(o.x - t.x) + Math.abs(o.z - t.z) < 0.01);
      if (!c || (!c.set && gap > 0.02)) {
        if (gap < 1e-3) { const px = HX - Math.abs(lx), pz = HZ - Math.abs(lz); nx = px < pz ? -Math.sign(lx) : 0; nz = px < pz ? 0 : -Math.sign(lz); } else { nx /= gap; nz /= gap; }
        if (!c) { c = { x: t.x, z: t.z, r: t.r, nx, nz, face: 0, at: [0, 0, 0], deep: 0, told: 0, set: false, seen: true, fresh: true }; this.touching.push(c); }
        c.nx = nx; c.nz = nz; c.face = Math.abs(nz) >= Math.abs(nx) ? (nz < 0 ? 0 : 1) : nx < 0 ? 2 : 3;
      } else c.set = true;                                                                                  // well into the metal: keep pushing the way it came in
      c.seen = true;
      const ex = c.nx < 0 ? HX : c.nx > 0 ? -HX : cx, ez = c.nz < 0 ? HZ : c.nz > 0 ? -HZ : cz, out = -((lx - ex) * c.nx + (lz - ez) * c.nz), pen = t.r - out; if (pen <= 0) continue;
      const n: V3 = norm([left[0] / ll * c.nx + fwd[0] / fl * c.nz, 0, left[2] / ll * c.nx + fwd[2] / fl * c.nz]), pl: V3 = [clamp(lx + c.nx * t.r, -HX, HX), 0.05, clamp(lz + c.nz * t.r, -HZ, HZ)], arm = qRot(q, pl), pv = add(this.vel, cross(this.omega, arm)), vn = dot(pv, n), u = c.face < 2 ? cx : cz;
      const at: V3 = [ex, 0.12, ez];
      if (t.soft) { if (vn < -0.5) { this.vel = mul(this.vel, 0.985); this.hit({ speed: -vn, point: pl, normal: n, kind: 'post' }); this.crushed({ point: at, normal: [c.nx, 0, c.nz], from: 0, to: 0.035, radius: 0.15, kind: 'post' }); this.nearPosts = this.nearPosts.filter((o) => o !== t); return; } continue; }
      if (c.fresh) { c.fresh = false; c.deep = c.told = this.damage.crushAt(c.face, u); if (vn < -0.9) this.hit({ speed: -vn, point: pl, normal: n, kind: 'tree' }); }
      // the force that folds it (engine and cage stop it getting much deeper), and the steep line it springs back along
      const cap = c.face < 2 ? 0.8 : 0.36, fold = (d: number) => 42000 * Math.min(1, d / 0.006) + (c!.face < 2 ? 1.3e6 : 1.6e6) * d + 9e6 * Math.max(0, d - cap); let N: number;
      if (pen >= c.deep) { c.deep = pen; c.at = at; this.damage.setCrush(c.face, u, pen, t.r); N = fold(pen); } else N = Math.max(0, fold(c.deep) - 4e7 * (c.deep - pen) - Math.max(0, vn) * 20000);
      const push = (J: V3) => { this.vel = add(this.vel, mul(J, 1 / SPEC.mass)); const m = qRot(qConj(q), cross(arm, J)); this.omega = add(this.omega, qRot(q, [m[0] / SPEC.inertia[0], m[1] / SPEC.inertia[1], m[2] / SPEC.inertia[2]])); };
      const vt = sub(pv, mul(n, vn)), sp = Math.hypot(vt[0], vt[1], vt[2]); push(add(mul(n, N * DT), mul(vt, (-0.4 * N * DT) / Math.max(sp, 0.5))));
    }
    this.touching = this.touching.filter((c) => { if (!c.seen) this.report(c); return c.seen; });
  }
}
