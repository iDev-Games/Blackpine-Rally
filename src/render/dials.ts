import { clamp } from '../core/math';
import { SPEC, type Car } from '../sim/car';
import { DESIGN } from './design';

/** A row of round instruments drawn on one strip: what stands still is painted once, the needles 20 times a second. */
interface Dial { x: number; y: number; r: number; lo: number; hi: number; big?: boolean; step: number; minor: number; label: string; name: string; red?: [number, number]; read: (c: Car) => number; k?: number }
/** No turbo: an ammeter where the boost would be. */ const NA = SPEC.spool[0] > 1e5;
const ROAD = DESIGN.cabin.road === true, W = ROAD ? 1000 : 1280, H = 330, A0 = Math.PI * 0.75, SPAN = Math.PI * 1.5;
const DIALS: Dial[] = ROAD ? [
  { x: 0.152, y: 0.54, r: 0.335, lo: 40, hi: 130, step: 30, minor: 3, label: '', name: 'WATER °C', red: [108, 130], read: (c) => c.damage.water },
  { x: 0.500, y: 0.50, r: 0.470, big: true, lo: 0, hi: 9, step: 1, minor: 4, label: 'x1000 r/min', name: '', red: [SPEC.redline / 1000 - 0.2, 9], read: (c) => c.rpm / 1000 },
  { x: 0.848, y: 0.54, r: 0.335, big: true, lo: 0, hi: 220, step: 40, minor: 4, label: 'km/h', name: '', read: (c) => Math.abs(c.speed) * 3.6 },
] : [
  { x: 0.062, y: 0.27, r: 0.16, lo: 0, hi: 8, step: 4, minor: 4, label: '', name: 'OIL BAR', red: [0, 1.2], read: (c) => clamp(1.2 + c.rpm / 1500, 0, 7) * (1 - 0.8 * c.damage.engine) },
  { x: 0.062, y: 0.75, r: 0.16, lo: 50, hi: 150, step: 50, minor: 4, label: '', name: 'OIL °C', red: [130, 150], read: (c) => 92 + (c.damage.water - 88) * 0.8 },
  { x: 0.232, y: 0.51, r: 0.415, big: true, lo: 0, hi: 9, step: 1, minor: 4, label: '1/min x 1000', name: '', red: [SPEC.redline / 1000 - 0.3, 9], read: (c) => c.rpm / 1000 },
  { x: 0.482, y: 0.51, r: 0.415, big: true, lo: 0, hi: 240, step: 30, minor: 3, label: 'km/h', name: '', read: (c) => Math.abs(c.speed) * 3.6 },
  { x: 0.652, y: 0.27, r: 0.16, lo: 40, hi: 130, step: 45, minor: 3, label: '', name: 'WATER', red: [108, 130], read: (c) => c.damage.water },
  { x: 0.652, y: 0.75, r: 0.16, lo: 0, hi: 60, step: 30, minor: 3, label: '', name: 'FUEL', red: [0, 8], read: () => 34 },
  NA ? { x: 0.772, y: 0.36, r: 0.20, lo: -30, hi: 30, step: 30, minor: 3, label: '', name: 'AMPS', read: (c) => (c.rpm > 1300 ? 9 : -7) } : { x: 0.772, y: 0.36, r: 0.20, lo: 0, hi: 2.4, step: 0.8, minor: 4, label: '', name: 'BOOST', red: [2.1, 2.4], read: (c) => c.boost * 2.0 },
  { x: 0.932, y: 0.36, r: 0.20, lo: 8, hi: 16, step: 4, minor: 4, label: '', name: 'VOLT', read: (c) => (c.rpm > 900 ? 13.8 : 12) },
];
/** Size on the dash (m) and where the bezels go: [x, y as shares of the strip, radius in metres]. */
export const PANEL = { size: [ROAD ? 0.40 : 0.56, (ROAD ? 0.40 : 0.56) * H / W] as [number, number], dials: DIALS.map((d) => [d.x, d.y, d.r * (ROAD ? 0.40 : 0.56) * H / W] as [number, number, number]) };
const angle = (d: Dial, v: number) => A0 + SPAN * clamp((v - d.lo) / (d.hi - d.lo), -0.02, 1.03);

const WHITE = { face: ['#f1efe8', '#d9d6cc'], ink: '#15171a', soft: '#5a5c5e', needle: '#e02a1a', digits: '#b3221a' }, DARK = { face: ['#17191b', '#0b0c0d'], ink: '#efe9d6', soft: '#b9b39f', needle: '#ff5a22', digits: '#efe9d6' };
function faces(c: OffscreenCanvasRenderingContext2D, list: Dial[], W: number, H: number, ink: typeof DARK) {
  for (const d of list) {
    const x = d.x * W, y = d.y * H, r = d.r * H, n = Math.round((d.hi - d.lo) / d.step), at = (a: number, q: number): [number, number] => [x + Math.cos(a) * q, y + Math.sin(a) * q]; c.save();
    const g = c.createRadialGradient(x, y, r * 0.1, x, y, r); g.addColorStop(0, ink.face[0]); g.addColorStop(1, ink.face[1]); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    if (d.red) { c.strokeStyle = '#d8321e'; c.lineWidth = r * 0.075; c.beginPath(); c.arc(x, y, r * 0.90, angle(d, d.red[0]), angle(d, d.red[1])); c.stroke(); }
    for (let i = 0; i <= n * d.minor; i++) { const a = A0 + (SPAN * i) / (n * d.minor), major = i % d.minor === 0; c.strokeStyle = ink.ink; c.lineWidth = major ? Math.max(3, r * 0.03) : Math.max(1.6, r * 0.014); c.beginPath(); c.moveTo(...at(a, r * 0.94)); c.lineTo(...at(a, r * (major ? 0.78 : 0.86))); c.stroke(); }
    c.fillStyle = ink.digits; for (let i = 0; i <= n; i++) { const v = d.lo + i * d.step, p = at(A0 + (SPAN * i) / n, r * 0.60); c.font = `700 ${r * (d.big ? 0.19 : 0.30)}px Bahnschrift, Arial`; c.fillText(d.step < 1 ? v.toFixed(1) : String(v), p[0], p[1]); }
    c.fillStyle = ink.soft; c.font = `600 ${r * (d.big ? 0.10 : 0.22)}px Bahnschrift, Arial`; c.fillText(d.big ? d.label : d.name, x, y + r * (d.big ? 0.36 : 0.74)); c.restore();
  }
}
const blank = (w: number, h: number) => { const cv = new OffscreenCanvas(w, h), c = cv.getContext('2d')!; c.fillStyle = '#060708'; c.fillRect(0, 0, w, h); c.textAlign = 'center'; c.textBaseline = 'middle'; return { cv, c }; };
export function clusterFace(): OffscreenCanvas { const { cv, c } = blank(W, H); faces(c, DIALS, W, H, ROAD ? WHITE : DARK); return cv; }

/** The road car's second row, on top of the dash: boost, oil, and a small block of warning lamps. */
const AW = 640, AH = 200, AUX: Dial[] = [
  { x: 0.155, y: 0.5, r: 0.44, lo: 0, hi: 2.4, step: 0.8, minor: 4, label: '', name: 'BOOST', red: [2.1, 2.4], read: (c) => c.boost * 2.0 },
  { x: 0.470, y: 0.5, r: 0.44, lo: 0, hi: 8, step: 2, minor: 4, label: '', name: 'OIL BAR', red: [0, 1.2], read: (c) => clamp(1.2 + c.rpm / 1500, 0, 7) * (1 - 0.8 * c.damage.engine) },
];
export const AUXPANEL = { size: [0.205, 0.205 * AH / AW] as [number, number], dials: AUX.map((d) => [d.x, d.y, d.r * 0.205 * AH / AW] as [number, number, number]) };
export function auxFace(): OffscreenCanvas { const { cv, c } = blank(AW, AH); faces(c, AUX, AW, AH, WHITE); return cv; }
export function drawAux(c: OffscreenCanvasRenderingContext2D, face: OffscreenCanvas, car: Car | null) { c.drawImage(face, 0, 0); needles(c, AUX, AW, AH, WHITE.needle, car); lamps(c, car, (i) => [AW * 0.72 + (i % 2) * 100, AH * 0.24 + (i >> 1) * 92]); }

function needles(c: OffscreenCanvasRenderingContext2D, list: Dial[], W: number, H: number, col: string, car: Car | null) {
  for (const d of list) {
    const x = d.x * W, y = d.y * H, r = d.r * H, a = angle(d, car ? d.read(car) : d.lo); c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = col; c.beginPath(); c.moveTo(-r * 0.18, -r * 0.035); c.lineTo(r * 0.84, -r * 0.012); c.lineTo(r * 0.84, r * 0.012); c.lineTo(-r * 0.18, r * 0.035); c.fill(); c.fillStyle = '#1d1f21'; c.beginPath(); c.arc(0, 0, r * 0.10, 0, 7); c.fill(); c.restore();
  }
}
function lamps(c: OffscreenCanvasRenderingContext2D, car: Car | null, place: (i: number) => [number, number]) {
  const D = car?.damage, all: [string, boolean, string][] = [['OIL', (D?.engine ?? 0) > 0.12, '#ff3524'], ['HOT', (D?.water ?? 0) > 108, '#ff3524'], ['BRAKE', (car?.controls.handbrake ?? 0) > 0.3, '#ff3524'], ['SHIFT', (car?.rpm ?? 0) > SPEC.redline - 700, '#ffd02e']];
  all.forEach(([s, on, col], i) => { const [x, y] = place(i); c.beginPath(); c.arc(x, y, 14, 0, 7); c.fillStyle = on ? col : '#23150f'; c.fill(); c.fillStyle = '#8f8a7a'; c.font = '600 17px Bahnschrift, Arial'; c.textAlign = 'center'; c.fillText(s, x, y + 36); });
}
/** Needles, warning lamps. */
export function drawCluster(c: OffscreenCanvasRenderingContext2D, face: OffscreenCanvas, car: Car | null) { c.drawImage(face, 0, 0); needles(c, DIALS, W, H, ROAD ? WHITE.needle : DARK.needle, car); if (!ROAD) lamps(c, car, (i) => [W * (0.735 + i * 0.078), H * 0.80]); }
