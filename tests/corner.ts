/**
 * How the car corners in the hands of a player, not the autopilot: npx tsx tests/corner.ts [pad|stage]
 *  pad:   full stick at several speeds with each pedal: how far the PATH turns in 2 s and how far the car is sideways.
 *  stage: a simulated player with a pad (late reactions, all-or-nothing pedals, drives by eye) on the real stage.
 */
import { COURSE } from './pick';
import { Car, SPEC } from '../src/sim/car';
import { Hands, speedProfile } from '../src/sim/driver';
import { Stage, type Projection } from '../src/stage/stage';
import { clamp, wrapPi, type V3 } from '../src/core/math';

const pr: Projection = { i: 0, t: 0, s: 0, d: 0, dist: 0 };
const flat = { height: () => 0, normal: (): V3 => [0, 1, 0], project: () => pr, surface: () => ({ kind: 'gravel', mu: 0.9, drag: 0.018, loose: 0.5, wet: 0, peak: 1 }) } as unknown as Stage;
const deg = 57.3, what = process.argv[2] ?? '';

if (what !== 'stage') {
  console.log('full left stick for 2 s, then released with the same pedal for 1.5 s');
  for (const kmh of [50, 80, 110]) for (const [name, th, br] of [['coast', 0, 0], ['half throttle', 0.5, 0], ['full throttle', 1, 0], ['half brake', 0, 0.5], ['full brake', 0, 1]] as [string, number, number][]) {
    const car = new Car(flat), hands = new Hands(), v = kmh / 3.6; car.place(0, 0, 0);
    let g = 0; while (g < 4 && v / SPEC.radius * SPEC.gears[g] * 9.55 > 6000) g++;
    car.vel = [0, 0, v]; for (const w of car.wheels) w.spin = v / SPEC.radius; car.gear = g + 1; car.engine = v / SPEC.radius * SPEC.gears[g];
    let ay = 0, side = 0, end = 0, turned = 0, out = 0, kEnd = 0;
    for (let k = 0; k < 210; k++) {
      hands.update(1 / 60, car, k < 120 ? 1 : 0, th, br, 0, false); car.update(1 / 60);
      const b = car.slipAngle * deg; if (k < 120) { side = Math.max(side, Math.abs(b)); ay += Math.abs(car.gforce[0]) / 120; } else out = Math.max(out, Math.abs(b));
      if (k === 119) { turned = Math.atan2(car.vel[0], car.vel[2]) * deg; end = b; kEnd = car.kmh; }
    }
    console.log(`${String(kmh).padStart(4)} km/h ${name.padEnd(14)} path ${turned.toFixed(0).padStart(4)} deg, ${ay.toFixed(2)} g, sideways ${end.toFixed(0).padStart(4)} (most ${side.toFixed(0)}), after release ${out.toFixed(0)}, ${kEnd.toFixed(0)} km/h`);
  }
}

if (what !== 'pad') for (const pace of [0.85, 1, 1.12]) {
  const stage = new Stage(COURSE), prof = speedProfile(stage, 0.66 * pace * pace), car = new Car(stage), hands = new Hands(), p0 = stage.pose(stage.startS);
  car.place(p0.pos[0], p0.pos[2], p0.heading); car.aids.abs = process.argv.includes('abs'); car.aids.traction = process.argv.includes('tc');
  let stick = 0, th = 0, br = 0, t = 0, off = 0, spins = 0, slide = 0, bends = 0, stuck = 0, s = 0, resets = 0, spun = false, wide = false, wides = 0, trail: string[] = [], late: { st: number; th: number; br: number }[] = [];
  while (t < 420) {
    const q = stage.project(car.pos[0], car.pos[2]); if (q) s = q.s; if (s >= stage.finishS) break;
    const v = Math.hypot(car.vel[0], car.vel[2]), beta = Math.abs(car.slipAngle);
    if (!q || stuck > 2 || Math.abs(q.d) > stage.halfAt(s) + 5) { resets++; if (process.argv.includes('log')) console.log(`  put back (${stuck > 2 ? 'stuck' : 'off'}, slope ${((stage.elevAt(s) - stage.elevAt(Math.max(0, s - 40))) / 0.4).toFixed(0)} %)`, trail.slice(-105).filter((_, i) => i % 13 === 0).join(' | ')); stuck = 0; const p = stage.pose(s); car.place(p.pos[0], p.pos[2], p.heading); hands.reset(); late = []; stick = 0; t += 5; continue; }
    // looks down the road from where the car is going, 0.2 s late; pedals are on or off
    const look = 6 + v * 0.75, a = stage.pose(Math.min(stage.length - 1, s + look), 0).pos, travel = v > 3 ? Math.atan2(car.vel[0], car.vel[2]) : car.yaw, err = wrapPi(Math.atan2(a[0] - car.pos[0], a[2] - car.pos[2]) - travel);
    const goal = Math.abs(q.d) > stage.halfAt(s) + 0.5 ? Math.min(12, prof[Math.min(stage.n - 1, Math.round(s + v * 0.35))]) : prof[Math.min(stage.n - 1, Math.round(s + v * 0.35))], e = goal - v;
    late.push({ st: clamp(err * 4.5, -1, 1), th: e > 0.5 ? 1 : e > -1 ? 0.35 : 0, br: e < -2 ? 1 : 0 }); if (late.length > 12) { const l = late.shift()!; stick += clamp(l.st - stick, -7 / 60, 7 / 60); th = l.th; br = l.br; }
    hands.update(1 / 60, car, stick, th, br, 0, false); car.update(1 / 60); t += 1 / 60;
    if (Math.abs(stage.curvAt(s)) > 0.012) { bends += 1 / 60; if (beta > 0.35) slide += 1 / 60; }
    if (beta > 1.2 && v > 4) { if (!spun) { spins++; if (process.argv.includes('log')) console.log('  spin', trail.filter((_, i) => i % 15 === 0).join(' | ')); } spun = true; } else if (beta < 0.4) spun = false;
    trail.push(`${s.toFixed(0)}m d${q.d.toFixed(1)} ${(v * 3.6).toFixed(0)}/${(goal * 3.6).toFixed(0)} b${(car.slipAngle * deg).toFixed(0)} st${stick.toFixed(1)} t${car.controls.throttle.toFixed(1)} b${car.controls.brake.toFixed(1)} R${(1 / (Math.abs(stage.curvAt(s)) + 1e-3)).toFixed(0)}`); if (trail.length > 105) trail.shift();
    const o = Math.abs(q.d) > stage.halfAt(s) + 0.3; if (o) { off += 1 / 60; if (!wide) wides++; wide = true; } else if (Math.abs(q.d) < stage.halfAt(s) - 0.5) wide = false; stuck = v < 1.2 && t > 5 ? stuck + 1 / 60 : 0;
  }
  console.log(`player, pace ${pace}: ${s >= stage.finishS ? 'finished' : 'at ' + s.toFixed(0) + ' m'} in ${t.toFixed(0)} s, ran wide ${wides} times (${off.toFixed(1)} s), spins ${spins}, put back ${resets}, over 20 deg sideways ${(slide / bends * 100).toFixed(0)} % of the time in bends`);
}
