/** Renders the car's synthesiser offline and measures it: npx tsx tests/sound.ts. Checks level, pitch and stability, and writes shots/car.wav to listen to. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { CarVoice, type VoiceParams } from '../src/game/dsp.js';

const SR = 48000; let bad = 0;
const ok = (n: string, c: boolean, v: string) => { console.log((c ? 'ok   ' : 'FAIL ') + n + '  ' + v); if (!c) bad++; };
const run = (p: Partial<VoiceParams>, sec: number, v = new CarVoice(SR)) => { Object.assign(v.p, { on: 1 }, p); const n = Math.round(sec * SR), l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i += 128) v.process(l.subarray(i, i + 128), r.subarray(i, i + 128), Math.min(128, n - i)); return { l, r }; };
const mag = (x: Float32Array, f: number) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length); a += x[i] * w * Math.cos((2 * Math.PI * f * i) / SR); b += x[i] * w * Math.sin((2 * Math.PI * f * i) / SR); } return (Math.hypot(a, b) / x.length) * 4; };
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length), peak = (x: Float32Array) => x.reduce((s, v) => Math.max(s, Math.abs(v)), 0);

for (const rpm of [1500, 4500, 7400]) for (const load of [0, 1]) {
  const { l } = run({ rpm, load, boost: load }, 2), x = l.subarray(SR), f0 = rpm / 30; let best = 0, bf = 0;
  for (let h = 1; h <= 12; h++) { const f = (f0 * h) / 4, m = mag(x, f); if (m > best) { best = m; bf = f; } }
  ok(`engine ${rpm} rpm, load ${load}`, peak(x) < 1 && rms(x) > 0.03 && x.every(Number.isFinite), `rms ${rms(x).toFixed(3)} peak ${peak(x).toFixed(2)}, strongest ${bf.toFixed(0)} Hz (firing ${f0.toFixed(0)}), dc ${(x.reduce((a, b) => a + b, 0) / x.length).toFixed(4)}`);
}
for (const cyl of [3, 5]) for (const rpm of [1500, 7400]) {
  const { l } = run({ rpm, load: 1, boost: 1, cyl }, 2), x = l.subarray(SR), turn = rpm / 120; let best = 0, bf = 0; for (let h = 1; h <= 15; h++) { const m = mag(x, turn * h); if (m > best) { best = m; bf = h; } }
  ok(`${cyl} cylinders ${rpm} rpm`, peak(x) < 1 && rms(x) > 0.03 && x.every(Number.isFinite) && bf % cyl === 0, `rms ${rms(x).toFixed(3)} peak ${peak(x).toFixed(2)}, strongest ${bf} beats in two turns`);
}
{ const still = { rpm: 1500, load: 0, speed: 0, ground: 0, inside: 1 }, a = run(still, 2).l.subarray(SR), b = run({ ...still, rain: 0.8 }, 2).l.subarray(SR), c = run({ ...still, rain: 0.8, rpm: 6000, load: 1, boost: 1 }, 2).l.subarray(SR); ok('rain on the roof is heard, and not over the engine', rms(b) > rms(a) * 1.05 && rms(b) < rms(c) * 0.8 && peak(b) < 1, `${rms(a).toFixed(3)} -> ${rms(b).toFixed(3)}, engine at work ${rms(c).toFixed(3)}`); }
const quiet = run({ rpm: 1500, load: 0, speed: 0, ground: 0 }, 2).l.subarray(SR), slide = run({ rpm: 1500, load: 0, speed: 25, slip: 12, loose: 0.8 }, 2).l.subarray(SR);
ok('a slide is louder than idling', rms(slide) > rms(quiet) * 1.25, `${rms(quiet).toFixed(3)} -> ${rms(slide).toFixed(3)}`);
const band = (x: Float32Array) => { let m = 0; for (let f = 1300; f < 4300; f += 150) m = Math.max(m, mag(x, f)); return m; }, frames = (x: Float32Array) => { const o: number[] = []; for (let i = 0; i + 480 <= x.length; i += 480) o.push(band(x.subarray(i, i + 480))); return o.sort((a, b) => a - b); };
const fr = frames(run({ rpm: 5000, load: 0.6, speed: 32, slip: 2, loose: 0.8 }, 2.5).l.subarray(SR)), mid = fr[fr.length >> 1], top = fr[Math.floor(fr.length * 0.98)]; ok('no ringing taps at speed', top / mid < 3, `loudest 10 ms / typical 10 ms, 1.3 to 4.3 kHz: ${(top / mid).toFixed(1)}`);
const pass = run({ rpm: 1500, load: 0, speed: 35, treeL: 1 }, 2), calm = run({ rpm: 1500, load: 0, speed: 35 }, 2); ok('a tree on the left is heard on the left', rms(pass.l.subarray(SR)) > rms(calm.l.subarray(SR)) * 1.1 && rms(pass.l.subarray(SR)) > rms(pass.r.subarray(SR)) * 1.05, `left ${rms(pass.l.subarray(SR)).toFixed(3)} right ${rms(pass.r.subarray(SR)).toFixed(3)} without ${rms(calm.l.subarray(SR)).toFixed(3)}`);
{ const base = { rpm: 1500, load: 0, speed: 14 }, a = run(base, 2).l.subarray(SR), b = run({ ...base, flat: 1 }, 2).l.subarray(SR), c = run({ ...base, drag: 1 }, 2).l.subarray(SR); ok('a flat tyre is heard', rms(b) > rms(a) * 1.08 && peak(b) < 1, `${rms(a).toFixed(3)} -> ${rms(b).toFixed(3)}`); ok('dragging metal is heard', band(c) > band(a) * 1.5 && peak(c) < 1, `${band(a).toExponential(1)} -> ${band(c).toExponential(1)}`); }
const off = run({ on: 0 }, 0.5).l; ok('switched off is silent', peak(off) < 1e-3, peak(off).toExponential(1));

// up through the gears, a lift, bangs and a hit
const v = new CarVoice(SR), L: Float32Array[] = [], R: Float32Array[] = [], push = (p: Partial<VoiceParams>, s: number) => { const q = run(p, s, v); L.push(q.l); R.push(q.r); };
const t0 = performance.now(); push({ rpm: 1500, load: 0 }, 1); push({ rpm: 4900, load: 1, boost: 0.8 }, 1); let sp = 0;
for (let g = 0; g < 4; g++) { for (let i = 0; i < 24; i++) { sp += 0.36; push({ rpm: 4700 + i * 118, load: 1, boost: 1, cut: 0, speed: sp, slip: Math.max(0, 9 - sp * 0.4), loose: 0.7, ground: 1, whine: sp * 42 }, 0.05); } push({ cut: 1, load: 0.9 }, 0.07); v.event('pop', 0.5); }
push({ load: 0, cut: 0, slip: 10, rpm: 6000 }, 0.3); v.event('pop', 1); push({ rpm: 5000 }, 0.2); v.event('pop', 0.7); push({ rpm: 4200 }, 0.5); v.event('hit', 0.8); push({ rpm: 2000, speed: 6, boost: 0 }, 1);
const ms = performance.now() - t0, cat = (a: Float32Array[]) => { const o = new Float32Array(a.reduce((s, x) => s + x.length, 0)); let k = 0; for (const x of a) { o.set(x, k); k += x.length; } return o; }, l = cat(L), r = cat(R);
ok('whole run stays in range', peak(l) < 1 && l.every(Number.isFinite), `peak ${peak(l).toFixed(2)}, ${(ms / (l.length / SR) / 10).toFixed(1)} % of one core`);
const b = Buffer.alloc(44 + l.length * 4); b.write('RIFF'); b.writeUInt32LE(36 + l.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(l.length * 4, 40);
for (let i = 0; i < l.length; i++) { b.writeInt16LE(Math.round(l[i] * 32000), 44 + i * 4); b.writeInt16LE(Math.round(r[i] * 32000), 46 + i * 4); }
mkdirSync('shots', { recursive: true }); writeFileSync('shots/car.wav', b); process.exit(bad ? 1 : 0);
