import { Texture } from 'idev-engine';
import { clamp, lerp } from '../core/math';

/** A wiper on the screen: where it turns (x across, metres), how long it is, the angles between which it swings. */
export interface Wiper { x: number; r: number; a0: number; a1: number }
const W = 896, H = 480, WIDE = 1.5, FOOT = 0.015;

/** One drop as the driver sees it: a small lens that turns the world upside down, so the sky shines in its lower half and the dark ground hangs in its upper one. */
function bead(): OffscreenCanvas {
  const cv = new OffscreenCanvas(32, 32), c = cv.getContext('2d')!, im = c.createImageData(32, 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const u = (x - 15.5) / 15, v = (y - 15.5) / 15, r = Math.hypot(u, v), k = clamp(0.5 + v * 0.9 - 0.25 * u, 0, 1), rim = r ** 5, q = (y * 32 + x) * 4; if (r > 1) continue; im.data[q] = lerp(26, 214, k * k); im.data[q + 1] = lerp(32, 224, k * k); im.data[q + 2] = lerp(29, 226, k * k); im.data[q + 3] = 255 * clamp((0.30 + 0.45 * Math.abs(k - 0.4) + 0.35 * rim) * (1 - r ** 12), 0, 0.85); }
  c.putImageData(im, 0, 0); return cv;
}

/** Rain on the windscreen: drops land, grow into runs that the wind pushes up the glass, and the wipers sweep them away. Drawn on a picture stretched over the screen. */
export class WetGlass {
  readonly cv = new OffscreenCanvas(W, H); private c = this.cv.getContext('2d')!; readonly tex: Texture; private drop = bead(); private owed = 0; private age = 0; private was: number[]; private runs: { x: number; y: number; r: number; v: number }[] = [];
  constructor(readonly d: GPUDevice, readonly wipers: Wiper[], readonly tall: number, readonly level: number) { this.tex = Texture.fromPixels(d, W, H, new Uint8Array(W * H * 4), { mips: false }); this.was = wipers.map((w) => w.a0); for (let i = 0; i < 900; i++) this.land(); this.send(); }
  private send() { this.d.queue.copyExternalImageToTexture({ source: this.cv }, { texture: this.tex.gpu }, [W, H]); }
  private put(x: number, y: number, r: number, tall = 1) { this.c.drawImage(this.drop, x - r, y - r * tall, r * 2, r * 2 * tall); }
  private land() { const r = 1.3 + 3.4 * Math.random() ** 3; this.put(Math.random() * W, Math.random() * H, r, 0.9 + 0.3 * Math.random()); }

  /** `sweep` = 0..1 where the wipers are, `speed` in m/s. */
  update(dt: number, sweep: number, speed: number) {
    this.age += dt; if (this.age < 1 / 34) return; const c = this.c, step = Math.min(this.age, 0.1), fast = clamp(speed / 30, 0, 1); this.age = 0;
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = `rgba(0,0,0,${0.10 * step * (1 + 3 * fast)})`; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over';      // drops dry and blow away
    this.owed += step * this.level * (640 + 900 * fast); while (this.owed >= 1) { this.owed--; this.land(); }
    if (this.runs.length < 22 && Math.random() < step * 26 * this.level) this.runs.push({ x: Math.random() * W, y: fast > 0.35 ? H * (0.4 + 0.6 * Math.random()) : H * Math.random() * 0.7, r: 2.2 + 2 * Math.random(), v: 0.6 + 0.8 * Math.random() });
    // a run eats what lies in its way and leaves a clean track
    const push = lerp(46, -330, clamp((speed - 5) / 24, 0, 1));
    this.runs = this.runs.filter((q) => { const y = q.y + push * q.v * step, x = q.x + (Math.random() - 0.5) * 3 + (q.x / W - 0.5) * fast * 90 * step; c.globalCompositeOperation = 'destination-out'; c.lineCap = 'round'; c.lineWidth = q.r * 1.7; c.strokeStyle = 'rgba(0,0,0,.9)'; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(x, y); c.stroke(); c.globalCompositeOperation = 'source-over'; this.put(x, y, q.r, 1.5); q.x = x; q.y = y; return y > -8 && y < H + 8; });
    // the blades
    this.wipers.forEach((w, i) => {
      const a = lerp(w.a0, w.a1, sweep), b = this.was[i]; this.was[i] = a; if (Math.abs(a - b) < 1e-4) return; const at = (t: number, r: number): [number, number] => [((w.x + Math.cos(t) * r) / WIDE + 0.5) * W, (1 - (FOOT + Math.sin(t) * r) / this.tall) * H], lo = Math.min(a, b) - 0.02, hi = Math.max(a, b) + 0.02, N = 8;
      c.globalCompositeOperation = 'destination-out'; c.fillStyle = 'rgba(0,0,0,.96)'; c.beginPath(); for (let k = 0; k <= N; k++) { const p = at(lerp(lo, hi, k / N), w.r); if (k) c.lineTo(...p); else c.moveTo(...p); } for (let k = N; k >= 0; k--) c.lineTo(...at(lerp(lo, hi, k / N), w.r * 0.32)); c.fill(); c.globalCompositeOperation = 'source-over';
      // what the rubber leaves: a few fine lines of water
      c.strokeStyle = 'rgba(205,214,216,.10)'; c.lineWidth = 1; for (const k of [0.41, 0.53, 0.60, 0.74, 0.79, 0.93]) { c.beginPath(); for (let q = 0; q <= 4; q++) { const p = at(lerp(a, b, q / 4), w.r * k); if (q) c.lineTo(...p); else c.moveTo(...p); } c.stroke(); }
      this.runs = this.runs.filter((q) => { const x = (q.x / W - 0.5) * WIDE - w.x, u = (1 - q.y / H) * this.tall - FOOT, r = Math.hypot(x, u), t = Math.atan2(u, x); return !(r < w.r && r > w.r * 0.32 && t > lo && t < hi); });
    });
    this.send();
  }
}
