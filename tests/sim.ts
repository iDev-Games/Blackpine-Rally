/**
 * Headless checks of the vehicle simulation: npx tsx tests/sim.ts [stage]
 * Compares the car with what a 1.6 turbo rally car does on gravel, then lets the autopilot drive the whole stage.
 */
import { COURSE } from './pick';
import { PLACE } from '../src/stage/places';
import { Car, SPEC } from '../src/sim/car';
import { AutoDriver, Hands } from '../src/sim/driver';
import { Stick } from '../src/game/stick';
import { Stage, type Projection } from '../src/stage/stage';
import type { V3 } from '../src/core/math';

let failed = 0;
const check = (name: string, value: number, lo: number, hi: number, unit = '') => { const ok = value >= lo && value <= hi; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value.toFixed(2)}${unit} (expected ${lo} to ${hi})`); };

/** An endless flat gravel pad with the same interface as a stage. */
function pad(): Stage {
  const pr: Projection = { i: 0, t: 0, s: 0, d: 0, dist: 0 };
  return { height: () => 0, normal: (): V3 => [0, 1, 0], project: () => pr, surface: () => ({ kind: 'gravel', mu: 0.9, drag: 0.018, loose: 0.5, wet: 0, peak: 1 }) } as unknown as Stage;
}
/** Two driven wheels take a lighter foot. */ const FOOT = SPEC.split ? 1 : 0.55, SLIDE = SPEC.split ? 1 : 0.8, DAMP = 1;
const run = (car: Car, t: number, f?: (t: number) => void) => { for (let k = 0; k < t * 60; k++) { f?.(k / 60); car.update(1 / 60); } };

if (process.argv[2] !== 'stage') {
  { const car = new Car(pad()); car.place(0, 0, 0); run(car, 3);
    const sum = car.wheels.reduce((a, w) => a + w.load, 0); check('rests: wheel loads carry the car', sum / (SPEC.mass * 9.81), 0.98, 1.02); check('rests: ride height', car.pos[1], 0.42, 0.45, ' m'); check('rests: does not creep', Math.hypot(...car.vel), 0, 0.02, ' m/s');
    check('front weight share', (car.wheels[0].load + car.wheels[1].load) / sum, 0.5, 0.56); }
  { const car = new Car(pad()); car.place(0, 0, 0); car.held = true; car.controls.throttle = 1; run(car, 1.5); car.held = false; let t100 = 0, top = 0;
    run(car, 40, (t) => { if (!t100 && car.kmh >= 100) t100 = t; top = car.kmh; }); check('0-100 km/h on gravel', t100, SPEC.split ? 3.0 : 4.8, SPEC.split ? 4.8 : 7.5, ' s'); check('top speed', top, 165, 205, ' km/h'); check('runs straight', Math.abs(car.pos[0]), 0, 1.5, ' m'); }
  { const car = new Car(pad()); car.place(0, 0, 0); car.vel = [0, 0, 27.8]; for (const w of car.wheels) w.spin = 27.8 / SPEC.radius; car.gear = 4; car.engine = 27.8 / SPEC.radius * SPEC.gears[3]; const z = car.pos[2]; car.controls.brake = 0.62;
    run(car, 8); check('100-0 km/h on gravel', car.pos[2] - z, 42, 66, ' m'); check('stops straight', Math.abs(car.yaw), 0, 0.12, ' rad'); }
  { const car = new Car(pad()); car.place(0, 0, 0); let ay = 0, n = 0;                                    // steady 60 km/h corner
    run(car, 14, (t) => { const v = car.speed; car.controls.throttle = v < 16.7 ? 0.7 * FOOT : 0.15; car.controls.steer = t > 5 ? 0.42 : 0; if (t > 9) { ay += Math.abs(car.gforce[0]); n++; } }); check('cornering grip', ay / n, 0.55, 0.95, ' g'); check('stays upright', car.up[1], 0.95, 1); }
  { const car = new Car(pad()); car.place(0, 0, 0); let max = 0;                                         // handbrake turn
    run(car, 7.5, (t) => { car.controls.throttle = t < 3.6 ? 0.8 : 0; car.controls.steer = t > 3.7 ? 0.8 : 0; car.controls.handbrake = t > 3.9 && t < 4.9 ? 1 : 0; max = Math.max(max, Math.abs(car.slipAngle)); }); check('handbrake rotates the car', max * 57.3, 35, 180, ' deg'); check('handbrake: stays upright', car.up[1], 0.95, 1); }
  { const car = new Car(pad()); car.place(0, 0, 0); let ok = 0, n = 0;                                   // power slide held with opposite lock by a simple driver
    run(car, 12, (t) => { car.controls.throttle = (t < 4 ? 0.55 : 0.8) * SLIDE; if (t < 4) car.controls.steer = 0; else if (t < 4.6) car.controls.steer = 0.75; else { const b = car.slipAngle; const swing = SPEC.split ? 0 : car.omega[1] - car.gforce[0] * 9.81 / Math.max(5, car.speed); car.controls.steer = Math.max(-1, Math.min(1, 0.35 - b * 1.25 - swing * DAMP)); if (t > 6.5) { n++; if (b > 0.06 && b < 1.0) ok++; } } }); check('a power slide can be held', ok / n, 0.7, 1); }
  { const car = new Car(pad()); car.place(0, 0, 0); car.pos[1] += 0.7; let min = 9; run(car, 2.5, () => { min = Math.min(min, car.pos[1]); }); check('drop of 0.7 m: the sump guard barely touches', min, 0.23, 0.42, ' m'); check('and settles', Math.abs(car.vel[1]), 0, 0.03, ' m/s'); }
  { const car = new Car(pad()); car.place(0, 0, 0); car.posts = () => [{ x: 0.3, z: 30, r: 0.25 }]; let hit = 0; car.onHit = (h) => { hit = Math.max(hit, h.speed); }; run(car, 6, () => { car.controls.throttle = hit ? 0 : 0.8; }); check('a tree stops the car', hit, 8, 30, ' m/s'); check('and it does not pass through', car.pos[2], 20, 29, ' m'); }
  // ---- the hands on the wheel: keys, 72 km/h
  { const go = (keys: (t: number) => number, bend = 0, T = 3) => { const car = new Car(pad()), hands = new Hands(); car.place(0, 0, 0); car.vel = [0, 0, 20]; for (const w of car.wheels) w.spin = 20 / SPEC.radius; car.gear = 2; car.damage.toe[1] = bend; let g = 0; run(car, T, (t) => { hands.update(1 / 60, car, keys(t), car.speed < 20 ? 0.6 : 0.15, 0, 0, true); car.update(0); if (t > 1.5) g = Math.max(g, Math.abs(car.gforce[0])); }); return { yaw: car.yaw * 57.3, g }; };
    check('hands off: straight on', Math.abs(go(() => 0).yaw), 0, 0.1, ' deg'); check('hands off with a bent wheel: still on line', Math.abs(go(() => 0, -0.06).yaw), 0, 1.5, ' deg'); check('a tap is a small correction', go((t) => (t < 0.2 ? 1 : 0)).yaw, 2, 8, ' deg'); check('the same to the right', go((t) => (t < 0.2 ? -1 : 0)).yaw, -8, -2, ' deg'); check('a held key still corners hard', go(() => 1).g, 0.6, 1.1, ' g');
    const hurt = new Car(pad()); hurt.damage.toe[1] = -0.05; check('back on the road: the bent wheel is changed', hurt.damage.mend() - hurt.damage.bent, 1, 1); }
  // ---- a player's bend: full stick on a pad with a pedal flat down
  { const go = (kmh: number, th: number, br: number, hb = 0, stick = (_: number) => 1, T = 2, keys = false) => { const v = kmh / 3.6, car = new Car(pad()), hands = new Hands(); car.place(0, 0, 0); car.vel = [0, 0, v]; for (const w of car.wheels) w.spin = v / SPEC.radius; let g = 0; while (g < 4 && v / SPEC.radius * SPEC.gears[g] * 9.55 > 6000) g++; car.gear = g + 1; car.engine = v / SPEC.radius * SPEC.gears[g]; let side = 0, late = 0; run(car, T, (t) => { hands.update(1 / 60, car, stick(t), th, br, t < 0.7 ? hb : 0, keys); side = Math.max(side, Math.abs(car.slipAngle) * 57.3); if (t > T - 0.5) late = Math.max(late, Math.abs(car.slipAngle) * 57.3); }); return { turned: Math.atan2(car.vel[0], car.vel[2]) * 57.3, side, late }; };
    for (const keys of [false, true]) for (const v of [50, 80, 110]) { const who = (keys ? 'keys ' : 'pad ') + v + ' km/h', free = go(v, 0, 0, 0, undefined, 2, keys), b = go(v, 0, 1, 0, undefined, 2, keys), p = go(v, 1, 0, 0, undefined, 2, keys); check(who + ': hard braking still turns, share of coasting', b.turned / free.turned, 0.7, 1.3); check(who + ': and the tail stays behind', b.side, 0, 28, ' deg'); check(who + ': flat out still turns', p.turned / free.turned, 0.65, 1.2); check(who + ': and does not spin', p.side, 0, 32, ' deg'); }
    check('handbrake still swings it round', go(55, 0, 0, 1).side, 35, 180, ' deg'); check('left, right, left at 90: the swing dies out', go(90, 0.5, 0, 0, (t) => (t < 3 ? (Math.floor(t / 0.75) % 2 ? -1 : 1) : 0), 5).late, 0, 6, ' deg'); }
  // ---- a worn stick that rests 12 % to the right
  { const s = new Stick(), wait = (v: number, idle: boolean, T = 1) => { let o = 0; for (let k = 0; k < T * 60; k++) o = s.read(v + 0.004 * Math.sin(k), 1 / 60, 0.1, idle); return o; };
    check('stick at rest before it is known', wait(0.12, false), 0, 0.03); check('stick at rest on the start line', wait(0.12, true), 0, 0); check('full right', s.read(0.99, 1 / 60, 0.1, false), 1, 1); check('full left', s.read(-0.98, 1 / 60, 0.1, false), -1, -1); check('half left', s.read(-0.5, 1 / 60, 0.1, false), -0.65, -0.45); check('a long gentle bend is not taken for rest', wait(0.3, false, 5), 0.08, 0.2); check('and it still rests at nothing', wait(0.12, false), 0, 0); }
  // ---- crashes: into a trunk of 0.24 m radius
  const crash = (v: number, x = 0, before?: (c: Car) => void) => { const car = new Car(pad()); car.place(0, 0, 0); before?.(car); car.vel = [0, 0, v]; for (const w of car.wheels) w.spin = v / SPEC.radius; car.posts = () => [{ x, z: 6, r: 0.24 }]; let hits = 0, deep = 0; car.onHit = () => hits++; car.onCrush = (c) => { deep = Math.max(deep, c.to); }; run(car, 2.5); return { car, hits, deep }; };
  { const a = crash(5), b = crash(10), c = crash(15), d = crash(30); check('crush at 5 m/s', a.deep, 0.06, 0.2, ' m'); check('crush at 10 m/s', b.deep, 0.2, 0.33, ' m'); check('crush at 15 m/s', c.deep, 0.33, 0.5, ' m'); check('the cage holds at 30 m/s', d.deep, 0.7, 1.0, ' m'); check('one blow, one bang', c.hits, 1, 1); check('and little of it springs back', Math.hypot(...c.car.vel), 0, 3, ' m/s');
    check('10 m/s holes the radiator', b.car.damage.radiator, 0.3, 0.8); check('but spares the engine', b.car.damage.engine, 0, 0); check('30 m/s does not', d.car.damage.engine, 0.4, 0.85);
    const again = crash(10, 0, (car) => { car.damage = c.car.damage; }); check('a second hit meets folded metal: it gives less', again.deep - c.deep, 0.02, 0.12, ' m'); }
  { const go = (f: (c: Car) => void, t = 25, foot = FOOT) => { const car = new Car(pad()); car.place(0, 0, 0); f(car); let top = 0; run(car, t, () => { car.controls.throttle = foot; top = Math.max(top, car.kmh); }); return { car, top }; };
    const whole = go(() => {}), bent = go((c) => { c.damage.toe[0] = 0.08; }, 8), cooked = go((c) => { c.damage.radiator = 1; }, 60, 1), flat = go((c) => { c.damage.punctured[1] = true; });
    check('a wheel bent to the left pulls left', bent.car.yaw, 0.05, 3.2, ' rad'); check('a holed radiator overheats', cooked.car.damage.water, 112, 200, ' C'); check('which costs power', cooked.car.damage.power, 0.3, 0.9); check('a flat tyre goes down', flat.car.damage.flat[1], 1, 1); check('and slows the car', whole.top - flat.top, 4, 90, ' km/h');
    const looks = new Car(pad()); looks.aids.damage = false; looks.place(0, 0, 0); looks.vel = [0, 0, 20]; looks.posts = () => [{ x: 0.6, z: 6, r: 0.24 }]; run(looks, 2); const d = looks.damage; check('"looks only": it dents', d.body, 0.1, 1); check('"looks only": it still drives as new', d.engine + d.radiator + d.bent + d.brakes, 0, 0); }
}
if (process.argv[2] !== 'pad') {
  const stage = new Stage(COURSE);
  { // the height function is continuous: no steps a wheel would hit like a kerb
    let worst = 0; for (let s = 20; s < stage.length - 20; s += 0.7) for (const d of PLACE.sea === null && !PLACE.snow && !PLACE.tar ? [-9, -6, -4, -2, 0, 2, 4, 6, 9] : [-4, -2, 0, 2, 4]) { /* on the coast what lies beside the road is a cliff */ const p = stage.pose(s, d).pos, h = stage.headAt(s), a = stage.height(p[0], p[2]), b = stage.height(p[0] + Math.sin(h) * 0.1, p[2] + Math.cos(h) * 0.1); worst = Math.max(worst, Math.abs(b - a) / 0.1); }
    check('steepest step along the road', worst, 0, 0.8); }
  const car = new Car(stage), ai = new AutoDriver(car, stage), p = stage.pose(stage.startS); car.place(p.pos[0], p.pos[2], p.heading); car.aids.abs = true;
  let t = 0, off = 0, air = 0, maxAir = 0, top = 0, stuck = 0, tilt = 1, where = 0, clock = performance.now(); const splits: number[] = [];
  while (t < 420) {
    ai.update(1 / 60); car.update(1 / 60); t += 1 / 60; const q = stage.project(car.pos[0], car.pos[2]); if (!q) break; where = q.s;
    if (Math.abs(q.d) > stage.halfAt(q.s) + 1.2) off += 1 / 60; if (car.air > 0) { air += 1 / 60; maxAir = Math.max(maxAir, car.air); } top = Math.max(top, car.kmh); stuck = car.kmh < 4 && t > 5 ? stuck + 1 / 60 : 0; tilt = Math.min(tilt, car.up[1]);
    if (process.argv[3] && Math.floor(t) !== Math.floor(t - 1 / 60)) console.log(t.toFixed(0), 's', q.s.toFixed(0), 'd', q.d.toFixed(1), 'w', stage.halfAt(q.s).toFixed(1), car.kmh.toFixed(0), 'km/h goal', (ai.profile[q.i] * 3.6).toFixed(0), 'beta', (car.slipAngle * 57.3).toFixed(0), 'gear', car.gear, car.rpm.toFixed(0));
    if (q.s > (splits.length + 1) * stage.finishS / 4) splits.push(t); if (q.s >= stage.finishS || stuck > 6) break;
  }
  clock = performance.now() - clock;
  check('autopilot reaches the finish', where, stage.finishS - 1, stage.length, ' m'); check('stage time', t, stage.finishS / 28, stage.finishS / 16, ' s'); check('average speed', where / t * 3.6, 60, 115, ' km/h'); check('off the road', off, 0, 14, ' s'); check('longest flight', maxAir, PLACE.tar ? 0 : SPEC.split ? 0.05 : 0.03, 1.6, ' s'); check('upright all the way', tilt, 0.7, 1); check('top speed on stage', top, 110, 190, ' km/h');
  check('CPU cost per simulated second', clock / t, 0, 120, ' ms'); console.log('splits', splits.map((x) => x.toFixed(1)).join(' '), 'air total', air.toFixed(1));
}
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
