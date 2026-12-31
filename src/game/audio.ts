import { Ambience, type Engine } from 'idev-engine';
import { clamp } from '../core/math';
import { SPEC, type Car } from '../sim/car';
import { PLACE } from '../stage/places';
import type { PaceNote } from '../stage/stage';
import type { Settings } from './settings';

/** Sound: our own synthesiser (dsp.js) for the car, the engine's bird calls and clicks, and the browser's voice as co-driver. */
export class Sound {
  private ctx: AudioContext | null = null; private node: AudioWorkletNode | null = null; private gain: GainNode | null = null; private voice: SpeechSynthesisVoice | null = null; private place: Ambience;
  constructor(readonly engine: Engine, readonly settings: Settings) {
    this.place = new Ambience(engine.audio);
    const wake = () => { void this.start(); }; for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, { once: true });
    if ('speechSynthesis' in window) { const pick = () => { const v = speechSynthesis.getVoices().filter((x) => /^en/i.test(x.lang) && x.localService); this.voice = v.find((x) => /GB/i.test(x.lang)) ?? v[0] ?? null; }; pick(); speechSynthesis.addEventListener('voiceschanged', pick); }
  }
  private async start() {
    if (this.ctx) return; const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    try { await c.audioWorklet.addModule(new URL('./dsp.js', import.meta.url)); this.node = new AudioWorkletNode(c, 'car-voice', { numberOfInputs: 0, outputChannelCount: [2] }); this.gain = c.createGain(); this.gain.gain.value = 0; this.node.connect(this.gain).connect(c.destination); if (c.state === 'suspended') await c.resume(); this.volumes(); } catch (e) { console.warn('Car sound is not available:', e); }
  }
  get running() { return !!this.node && this.ctx?.state === 'running'; }
  volumes() { this.gain?.gain.setTargetAtTime(this.settings.volume * 0.9, this.ctx!.currentTime, 0.03); this.engine.audio.setVolume('master', this.settings.volume); }
  click() { this.engine.audio.click(); }
  event(ev: 'pop' | 'hit' | 'splash', v: number) { this.node?.port.postMessage({ ev, v }); }
  /** `level` 0 = silent (menus). */
  car(car: Car, inside: boolean, on: boolean) {
    if (!this.node) return; let slip = 0, loose = 0, wet = 0, ground = 0; for (const w of car.wheels) { slip += w.slip / 4; loose += w.loose / 4; wet += w.wet / 4; if (w.onGround) ground += 0.25; }
    let treeL = 0, treeR = 0; const f = car.forward; for (const p of car.nearPosts) { const dx = p.x - car.pos[0], dz = p.z - car.pos[2], along = dx * f[0] + dz * f[2], side = dx * f[2] - dz * f[0], k = Math.exp(-((along / 2.2) ** 2)) * clamp(1.25 - Math.abs(side) / 7, 0, 1) * clamp(p.r / 0.25, 0.3, 1); if (side > 0) treeL = Math.max(treeL, k); else treeR = Math.max(treeR, k); }
    const ratio = car.gear > 0 ? SPEC.gears[car.gear - 1] : 14; this.node.port.postMessage({ on: on ? 1 : 0, cyl: SPEC.cylinders, rpm: car.rpm, load: car.limiter > 0 ? 0.35 : clamp(car.held ? car.controls.throttle : car.controls.throttle, 0, 1), boost: car.boost, cut: car.shifting > 0 || car.limiter > 0.012 ? 0.75 : 0, speed: car.speed, slip, loose, wet, ground, tar: PLACE.tar ? 1 : 0, soft: PLACE.snow ? 1 : 0, rain: PLACE.rain, whine: Math.abs(car.speed) / SPEC.radius / 6.283 * ratio * 6.5, inside: inside ? 1 : 0, treeL, treeR, flat: Math.max(...car.wheels.map((w, i) => (w.onGround ? car.damage.flat[i] : 0))), drag: clamp((car.damage.body - 0.3) / 0.4, 0, 1) });
  }
  silence() { this.node?.port.postMessage({ on: 0 }); }
  /** The forest itself, in the menu and on the stage: wind in the crowns and birds all round. */
  forest(dt: number, eye: [number, number, number], inside: boolean) { this.place.volume = 0.9; this.place.update(dt, { ...PLACE.ambience, listener: eye, inside, exposure: 0.22 }); }

  // ---- co-driver
  say(text: string, urgent = false) {
    if (!this.settings.codriver || !('speechSynthesis' in window)) return; if (urgent) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); if (this.voice) u.voice = this.voice; u.lang = 'en-GB'; u.rate = 1.35; u.pitch = 0.95; u.volume = clamp(this.settings.voice, 0, 1); speechSynthesis.speak(u);
  }
  hush() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }
}

/** Decides when each pace note is read: early enough to act on at this speed, linked notes in one breath. */
export class CoDriver {
  private next = 0;
  constructor(readonly notes: PaceNote[], readonly say: (t: string) => void) {}
  reset(s: number) { this.next = this.notes.findIndex((n) => n.end > s + 5); if (this.next < 0) this.next = this.notes.length; }
  update(s: number, speed: number) {
    const n = this.notes[this.next]; if (!n || n.s - s > Math.max(50, speed * 4.6 + 22)) return;
    let t = n.text; this.next++; while (this.next < this.notes.length && this.notes[this.next - 1].gap < 18) { t += ' ' + this.notes[this.next].text; this.next++; }
    this.say(t);
  }
}
