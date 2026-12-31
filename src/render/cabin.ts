import { WetGlass } from './wetglass';
import { Group, Material, Mesh, PolyMesh, Texture, type Engine, type Geometry } from 'idev-engine';
import { add, CELLS as C, clamp, cross, ease, fbm2, lerp, mul, noise2, norm, qAxis, qMul, qRot, rng, smoothstep, sub, type Q4, type V3 } from '../core/math';
import { SPEC, type Car } from '../sim/car';
import { PLACE } from '../stage/places';
import type { PaceNote } from '../stage/stage';
import { Builder } from './builder';
import { DESIGN } from './design';
import { auxFace, AUXPANEL, clusterFace, drawAux, drawCluster, PANEL } from './dials';
import { tfbm, tnoise } from './textures';

/**
 * The inside of the Kestrel: dash, switchgear, cage, seats, the crew at work. Heights are ABOVE THE GROUND in metres (`Y` converts to the car's frame), the driver sits on the left (+x).
 * Light: every fixed part is shaded once by casting rays through the finished cabin, so the footwells are dark and the dash top under the screen is bright without any lamp.
 */
const Y = (h: number) => h - SPEC.cgHeight, DX = 0.36, WHEEL: V3 = [DX, Y(0.865), 0.17], TILT = -0.36, RIM = 0.168;
const D = DESIGN.cabin, AN = D.style === 'analog', ROAD = D.road === true, HATCH = D.hatch === true, CLASSIC = D.classic === true, SOFT = 0x37393d, HOT = 0xf2521b, GREY = 0x8f9296, SUIT = 0x24272c;
const FACE: Q4 = qAxis([0, 1, 0], Math.PI);                                                 // a frame whose x is the driver's right, y up, z towards the driver
const WHEELQ: Q4 = qMul(FACE, qAxis([1, 0, 0], TILT));

/** The windscreen's outer surface: x across, `u` metres up the slope from the base. */
const W = D.screen, SLOPE = AN ? Math.hypot(W.h1 - W.h0, W.z1 - W.z0) : 0.82, TALL = SLOPE * 0.86 / 0.82;
const screenAt = (x: number, u: number): V3 => { const t = clamp(u / SLOPE, 0, 1.05), k = (x / W.w0) ** 2, q = (x / W.w1) ** 2; return [x, Y(lerp(W.h0 - W.dh0 * k, W.h1 - W.dh1 * q, t)), lerp(W.z0 - W.dz0 * k, W.z1 - W.dz1 * q, t)]; };
/** Whatever stands above the belt keeps under the roof of this car. */
const under = (p: V3): V3 => { const h = p[1] + SPEC.cgHeight; return h > 0.95 ? [p[0], Y(0.95 + (h - 0.95) * D.roof), p[2]] : p; };
const WIPERS = AN ? [{ x: 0.08, r: 0.43, a0: 0.04, a1: 1.62 }, { x: -0.47, r: 0.41, a0: 0.04, a1: 1.62 }] : [{ x: 0.10, r: 0.53, a0: 0.05, a1: 1.78 }, { x: -0.50, r: 0.48, a0: 0.05, a1: 1.70 }];

// Keep layers at least 3 mm apart: a kilometre from the origin the engine's 32-bit world positions cannot tell thinner ones apart and they flicker through each other.

/** Rotation that turns +z to `z` and keeps +y near `y`. */
function look(z0: V3, y0: V3): Q4 {
  const z = norm(z0), x = norm(cross(y0, z)), y = cross(z, x), t = x[0] + y[1] + z[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
const at = (p: V3): V3 => [p[0] * C, p[1] * C, p[2] * C];

/** A canvas the game can redraw while it runs. */
class Live {
  readonly cv: OffscreenCanvas; readonly c: OffscreenCanvasRenderingContext2D; readonly tex: Texture;
  constructor(readonly d: GPUDevice, w: number, h: number) { this.cv = new OffscreenCanvas(w, h); this.c = this.cv.getContext('2d')!; this.c.fillStyle = '#000'; this.c.fillRect(0, 0, w, h); this.tex = Texture.fromPixels(d, w, h, this.c.getImageData(0, 0, w, h).data, { mips: false }); }
  send() { this.d.queue.copyExternalImageToTexture({ source: this.cv }, { texture: this.tex.gpu }, [this.cv.width, this.cv.height]); }
}
function painted(d: GPUDevice, w: number, h: number, f: (c: OffscreenCanvasRenderingContext2D) => void) { const cv = new OffscreenCanvas(w, h), c = cv.getContext('2d')!; f(c); return Texture.fromPixels(d, w, h, c.getImageData(0, 0, w, h).data); }
/** Colour and normal textures from a height function, both tiling. */
function grain(d: GPUDevice, n: number, k: number, h: (u: number, v: number) => number, c: (u: number, v: number, h: number) => number) {
  const H = new Float32Array(n * n), a = new Uint8Array(n * n * 4), b = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) H[y * n + x] = h(x / n, y / n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = (y * n + x) * 4, dx = (H[y * n + (x + 1) % n] - H[y * n + (x + n - 1) % n]) * k, dy = (H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x]) * k, l = Math.hypot(dx, dy, 1), q = clamp(c(x / n, y / n, H[y * n + x]) * 255, 0, 255); a.set([q, q, q, 255], o); b.set([(-dx / l) * 127 + 128, (-dy / l) * 127 + 128, 127 / l + 128, 255], o); }
  return { map: Texture.fromPixels(d, n, n, a), normalMap: Texture.fromPixels(d, n, n, b, { srgb: false }) };
}
/** A smooth sheet from a function of two parameters, wound so `flip` false faces u x v. */
function sheet(nu: number, nv: number, f: (u: number, v: number) => V3, flip = false) { const verts: V3[] = [], faces: number[][] = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) verts.push(f(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, q = [a, a + 1, a + nu + 2, a + nu + 1]; faces.push(flip ? q.reverse() : q); } return { verts, faces }; }

/** Cracks in laminated glass: long wandering lines from the blow, joined by rings close to it. */
function crazed(c: OffscreenCanvasRenderingContext2D, level: number) {
  const r = rng(level * 31 + 5), ox = level > 1 ? 560 : 640, oy = 470, N = level > 1 ? 34 : 9, line = (p: [number, number][], w: number, a: number) => { for (const [o, col] of [[1.5, 'rgba(8,12,14,' + a * 0.6 + ')'], [0, 'rgba(226,236,238,' + a + ')']] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x + o, y + o) : c.moveTo(x + o, y + o))); c.stroke(); } };
  if (level > 1) { const g = c.createRadialGradient(ox, oy, 10, ox, oy, 230); g.addColorStop(0, 'rgba(214,226,228,.62)'); g.addColorStop(0.4, 'rgba(205,218,221,.24)'); g.addColorStop(1, 'rgba(200,214,218,0)'); c.fillStyle = g; c.fillRect(0, 0, 1024, 640); }
  const rays: [number, number][][] = []; for (let i = 0; i < N; i++) { let a = ((i + 0.6 * r()) / N) * Math.PI * 2, x = ox, y = oy; const p: [number, number][] = [[x, y]], long = (level > 1 ? 14 : 10) + r() * 26; for (let k = 0; k < long; k++) { a += (r() - 0.5) * 0.24; const s = 9 + r() * 17; x += Math.cos(a) * s; y += Math.sin(a) * s; p.push([x, y]); } rays.push(p); line(p, level > 1 ? 1.6 : 2, 0.75); }
  for (let k = 1; k < (level > 1 ? 15 : 3); k++) for (let i = 0; i < N; i++) { const a = rays[i][k], b = rays[(i + 1) % N][k]; if (!a || !b || r() < 0.10 + k * 0.045) continue; line([a, [(a[0] + b[0]) / 2 + (r() - 0.5) * 9, (a[1] + b[1]) / 2 + (r() - 0.5) * 9], b], 1.2, 0.6 - k * 0.02); }
}

export interface CabinLive { time: number; delta: number | null; s: number; notes: PaceNote[]; dirt: number }

export class Cabin {
  private wheel = new Group(); private gear = new Group(); private brake = new Group(); private driver = new Group(); private mate = new Group(); private blades: Group[] = [];
  private fine: Mesh[] = []; private display!: Live; private repeater: Live | null = null; private face: OffscreenCanvas | null = null; private book: Live; private mud: Material; private strip: Mesh; private film: Mesh; private cracks: Mesh[] = [];
  private pull = 0; private lever = 0; private push = 0; private lastGear = 1; private redraw = 0; private noteAt = -1; private wipe = 0; private wait = 3; private inside = false;

  constructor(engine: Engine, readonly root: Group, body: PolyMesh, tags: { shell: number[]; screen: number }) {
    const d = engine.device;
    // ---- materials
    const vinyl = new Material({ color: 0xffffff, roughness: 0.82, normalScale: 0.5, triplanar: 0.1, triplanarSpace: 'object', ...grain(d, 128, 2.2, (u, v) => Math.abs(tnoise(u, v, 22, 3) - 0.5) + 0.5 * Math.abs(tnoise(u, v, 41, 4) - 0.5), (_u, _v, h) => 0.82 + 0.3 * h) });
    const cloth = new Material({ color: 0xffffff, roughness: 0.96, normalScale: 0.45, triplanar: 0.045, triplanarSpace: 'object', ...grain(d, 64, 1.4, (u, v) => Math.sin(u * 50.265) * Math.sin(v * 50.265) * 0.5 + 0.5 * tfbm(u, v, 8, 3, 9), (_u, _v, h) => 0.86 + 0.14 * h) });
    const suede = new Material({ color: 0xffffff, roughness: 0.98, normalScale: 0.5, triplanar: 0.12, triplanarSpace: 'object', ...grain(d, 128, 1.6, (u, v) => tfbm(u, v, 30, 3, 5), (u, v) => 0.7 + 0.5 * tfbm(u, v, 5, 4, 6)) });
    const weave = (u: number, v: number) => { const N = 8, i = Math.floor(u * N), j = Math.floor(v * N), over = ((i + j) & 3) < 2, f = over ? u * N - i : v * N - j; return { over, h: Math.sin(f * Math.PI) }; };                  // 2 x 2 twill
    const carbon = new Material({ color: 0xffffff, roughness: 0.38, clearcoat: 0.55, normalScale: 0.4, triplanar: 0.04, triplanarSpace: 'object', ...grain(d, 128, 1.2, (u, v) => weave(u, v).h, (u, v) => { const w = weave(u, v); return (w.over ? 0.42 : 0.2) * (0.7 + 0.3 * w.h); }) });
    const satin = new Material({ color: 0xffffff, roughness: 0.46 }), metal = new Material({ color: 0xffffff, roughness: 0.3, metalness: 0.9 }), gloss = new Material({ color: 0xffffff, roughness: 0.18, clearcoat: 0.8 });
    const fixed: Geometry[] = [], put = (g: Geometry, m: Material, to: Group = root, o: { fixed?: boolean; fine?: boolean } = {}) => { const x = new Mesh(g, m); x.castShadow = false; to.add(x); if (o.fixed ?? to === root) fixed.push(g); if (o.fine) this.fine.push(x); return x; };

    const V = new Builder(), K = new Builder(), M = new Builder(), S = new Builder(), P = new Builder(), L = new Builder(), G = new Builder();                                       // vinyl, carbon, metal, satin (cage), plastic, cloth, gloss


    // ---- lining and tub
    const keep = body.keep((c, t) => tags.shell.includes(t) && c[2] < 0.93 && (c[1] > Y(0.76) || (c[2] < 0.72 && c[2] > -0.84 && c[1] > Y(0.25))));
    P.add({ verts: keep.verts as V3[], faces: keep.faces }, { color: D.lining, angle: 60, mirror: true, at: (p) => [p[0] * (1 - 0.018 / Math.max(0.3, Math.abs(p[0]))), p[1] - (p[1] > Y(0.99) ? 0.016 : 0), p[2] - (p[2] > 0.7 ? 0.02 : 0)] });
    P.add(sheet(16, 20, (u, v) => [lerp(-0.8, 0.8, u), Y(0.275 + 0.004 * Math.sin(v * 60)), lerp(0.86, -1.1, v)]), { color: D.floor }); P.add(sheet(16, 10, (u, v) => [lerp(-1, 1, u) * (0.81 - 0.18 * smoothstep(0.72, 1, v)), Y(lerp(0.27, 0.97, v)), 0.80 - 0.05 * v], true), { color: 0x4a4c50 }); P.add(sheet(16, 8, (u, v) => [lerp(-0.76, 0.76, u), Y(lerp(0.27, 0.98, v)), -1.1]), { color: 0x2a2c2f, angle: 60 });

    for (const s of [1, -1]) P.add(sheet(4, 6, (u, v) => [s * (0.745 - 0.035 * v), Y(lerp(0.27, 0.93, v)), lerp(0.60, 0.80, u)], s < 0), { color: 0x2a2c2f });                  // kick panels

    // ---- the dash: one moulded piece, higher over the instruments, falling away in front of the co-driver
    const dash = (x: number, t: number): V3 => {
      const side = x / 0.76, hood = Math.exp(-(((x - (AN && !ROAD ? 0.26 : DX)) / (ROAD ? 0.235 : AN ? 0.36 : 0.20)) ** 4)), front = W.z0 - 0.02 - W.dz0 * (x / 0.7) ** 2, lip = lerp(lerp(0.60, 0.515, smoothstep(-0.55, 0.1, x)), 0.43, hood), top = 0.965 + 0.032 * hood - 0.02 * side * side;
      if (t < 0.55) { const k = t / 0.55; return [x, Y(lerp(0.985 - 0.03 * side * side, top, smoothstep(0, 0.8, k)) + 0.006 * Math.sin(k * Math.PI)), lerp(front, lip, k)]; }
      const k = (t - 0.55) / 0.45, a = Math.min(1, k / 0.28), r = 0.045; return [x, Y(top - r * (1 - Math.cos((a * Math.PI) / 2)) - Math.max(0, k - 0.28) * (0.30 + 0.05 * hood)), lip - r * Math.sin((a * Math.PI) / 2) + Math.max(0, k - 0.28) * (0.10 + 0.10 * hood)];
    };
    V.add(sheet(84, 34, (u, v) => dash(lerp(0.76, -0.76, u), v), true), { color: SOFT, angle: 70 });
    for (const s of [1, -1]) for (let i = 0; i < 5; i++) P.box([s * 0.61, Y(0.972 - 0.001 * i), 0.63 - i * 0.017], [0.10, 0.008, 0.006], { color: 0x08090a });                         // demister vents
    P.round([-0.42, Y(0.80), 0.61], [0.40, 0.012, 0.012], 0.004, { color: 0x0b0c0d }); if (!AN) K.add(sheet(24, 6, (u, v) => { const p = dash(lerp(-0.17, -0.63, u), lerp(0.72, 0.90, v)); return [p[0], p[1], p[2] - 0.004]; }, true), { color: 0xffffff, angle: 60 }); for (const x of [-0.61, -0.19]) for (const t of [0.745, 0.875]) { const q = dash(x, t); M.turnX([[0, 0.004], [0.006, 0.003], [0.007, 0]], 10, { color: GREY, at: (p) => [q[0] + p[1], q[1] + p[2], q[2] - 0.005 - p[0]] }); }

    const quad = (w: number, h: number, z: number, f: (p: V3) => V3) => new Builder().add({ verts: [[-w / 2, -h / 2, z], [w / 2, -h / 2, z], [w / 2, h / 2, z], [-w / 2, h / 2, z]], faces: [[0, 1, 2, 3]] }, { at: f, uv: (() => { let i = 0; const t: [number, number][] = [[0, 1], [1, 1], [1, 0], [0, 0]]; return () => t[i++ % 4]; })() }).geometry();
    const knob = (x: number, y: number, r: number, col: number, turn: number, to: Builder, f: (p: V3) => V3) => { to.turnX([[0, 0.02], [r * 0.82, 0.02], [r * 0.9, 0.016], [r, 0.002], [r * 1.25, 0], [r * 1.25, -0.002]], 22, { color: col, at: (p) => f([x + p[1], y + p[2], p[0] + 0.004]) }); const s = Math.sin(turn), k = Math.cos(turn); to.box([0, r * 0.45, 0.0255], [0.0025, r * 0.8, 0.002], { color: 0xe8e6de, at: (p) => f([x + p[0] * k - p[1] * s, y + p[0] * s + p[1] * k, p[2]]) }); };
    if (HATCH) this.hatchDash(d, put, quad, knob, { P, M, S, G, L, K }, dash); else if (ROAD) this.roadDash(d, put, quad, knob, { P, M, S, G, L }, dash); else if (AN) this.dials(d, put, quad, knob, { P, M, S, G, L });
    else {
    // ---- instrument pod and its display
    const podQ = qMul(FACE, qAxis([1, 0, 0], -0.24)), pod = (p: V3): V3 => add([DX, Y(0.880), 0.415], qRot(podQ, p));
    P.round([0, 0, -0.02], [0.222, 0.146, 0.05], 0.014, { color: 0x0e0f11, at: pod }); for (const x of [-0.099, 0.099]) for (const y of [-0.06, 0.06]) M.box([x, y, 0.006], [0.007, 0.007, 0.003], { color: 0x6f7377, at: pod });
    this.display = new Live(d, 640, 400); 
    put(quad(0.186, 0.116, 0.010, pod), new Material({ color: 0x0a0a0a, roughness: 0.12, emissive: 0xffffff, emissiveMap: this.display.tex, emissiveIntensity: 1.25 }), root, { fixed: false });

    // ---- shift repeater on the dash top, always clear of the wheel
    const rep = (p: V3): V3 => add([DX, Y(1.034), 0.47], qRot(qMul(FACE, qAxis([1, 0, 0], -0.10)), p)); P.round([0, 0, -0.012], [0.166, 0.032, 0.026], 0.007, { color: 0x0e0f11, at: rep }); P.box([0, -0.025, -0.012], [0.03, 0.03, 0.012], { color: 0x0e0f11, at: rep });
    this.repeater = new Live(d, 512, 80); put(quad(0.154, 0.024, 0.0055, rep), new Material({ color: 0x0a0a0a, roughness: 0.2, emissive: 0xffffff, emissiveMap: this.repeater.tex, emissiveIntensity: 1.6 }), root, { fixed: false });

    // ---- centre console, turned to the driver
    const conQ = qMul(qMul(FACE, qAxis([0, 1, 0], 0.20)), qAxis([1, 0, 0], -0.20)), con = (p: V3): V3 => add([0.015, Y(0.775), 0.435], qRot(conQ, p));
    K.round([0, 0, -0.022], [0.262, 0.37, 0.05], 0.014, { color: 0xaeb2b8, at: con }); P.box([-0.045, 0.142, 0.004], [0.13, 0.055, 0.006], { color: 0x08090b, at: con }); G.box([-0.045, 0.142, 0.011], [0.118, 0.045, 0.002], { color: 0x10161b, at: con });
    const labels = painted(d, 512, 720, (c) => { c.clearRect(0, 0, 512, 720); c.fillStyle = 'rgba(215,215,205,.92)'; c.textAlign = 'center'; c.font = '700 17px Bahnschrift, Arial'; const T = [['WIPER', 'LIGHTS', 'HORN', 'RADIO'], ['FUEL', 'IGN', 'FAN', 'PUMP'], ['ALS', 'MAP', 'DIFF', 'COOL']]; T.forEach((r, j) => r.forEach((t, i) => c.fillText(t, 74 + i * 121, 300 + j * 132))); c.fillText('START', 74, 700); c.fillText('KILL', 438, 700); c.fillText('KESTREL', 256, 700); c.fillText('BIAS', 405, 178); });
    put(quad(0.25, 0.352, 0.0075, con), new Material({ color: 0xffffff, map: labels, alphaCutoff: 0.35, roughness: 0.8 }), root, { fixed: false, fine: true });
    const cx = (i: number) => -0.089 + i * 0.059;
    for (let i = 0; i < 4; i++) { P.round([cx(i), 0.060, 0.006], [0.030, 0.044, 0.012], 0.003, { color: 0x0a0b0c, at: con }); G.box([cx(i), 0.066 - (i % 2) * 0.012, 0.0135], [0.021, 0.018, 0.004], { color: [0xb52a1a, 0xb52a1a, 0x2f8a47, 0xb52a1a][i], at: con }); }
    for (let i = 0; i < 4; i++) { M.turnX([[0.0085, -0.002], [0.0085, 0.004], [0.005, 0.005]], 14, { color: 0x9b9ea3, at: (p) => con([cx(i) + p[1], -0.008 + p[2], p[0] + 0.004]) }); M.tube([[cx(i), -0.008, 0.006], [cx(i), -0.008 + (i % 2 ? 0.009 : -0.009), 0.028]], 0.0033, { color: 0xd5d7da, at: con }, 8); }
    for (let i = 0; i < 4; i++) knob(cx(i), -0.073, 0.0125, [0x1a1b1e, 0x1a1b1e, 0x1a1b1e, 0x204b78][i], i * 1.3 - 1.5, P, con); knob(0.075, 0.137, 0.021, 0x18191c, 0.8, P, con); G.turnX([[0.0255, 0], [0.0255, 0.003], [0.0285, 0.003], [0.0285, 0]], 26, { color: 0x2f6da8, at: (p) => con([0.075 + p[1], 0.137 + p[2], p[0] + 0.004]) });
    G.turnX([[0, 0.013], [0.012, 0.012], [0.014, 0.008], [0.014, 0]], 20, { color: 0x2a8f4c, at: (p) => con([-0.089 + p[1], -0.137 + p[2], p[0] + 0.004]) }); G.box([0.088, -0.137, 0.012], [0.034, 0.03, 0.018], { color: 0xc2301c, at: con });

    }

    // ---- tunnel, levers, pedals, foot rest, looms, extinguisher
    (ROAD || HATCH ? P : AN ? M : K).add(sheet(10, 26, (u, v) => { const a = lerp(-1, 1, u), e = Math.abs(a); return [0.03 - a * (0.125 + 0.015 * smoothstep(0.5, 1, e)), Y(e > 0.7 ? lerp(0.50, 0.275, (e - 0.7) / 0.3) : 0.505), lerp(0.55, -0.75, v)]; }, true), { color: HATCH ? D.floor : ROAD ? 0x1b1c1f : AN ? 0xc4c6c8 : 0xa4a8ae, angle: 28 }); P.round([0.095, Y(0.51), 0.19], [0.07, 0.02, 0.10], 0.008, { color: 0x0c0d0e }); P.round([0.02, Y(0.515), 0.15], [0.05, 0.03, 0.16], 0.008, { color: 0x101113 });
    const gl = new Builder(); gl.tube([[0, 0, 0], [0, 0.05, 0.004], [0, 0.235, 0.0]], 0.0075, { color: 0x8a8d92 }, 12); gl.turnX(AN ? [[0, 0.284], [0.011, 0.281], [0.019, 0.273], [0.0225, 0.260], [0.019, 0.246], [0.011, 0.238], [0.007, 0.234]] : [[0, 0.31], [0.014, 0.309], [0.02, 0.303], [0.0215, 0.29], [0.0215, 0.245], [0.017, 0.235], [0.009, 0.231]], 22, { color: AN ? 0x3a3b3d : 0xaeb1b5, at: (p) => [p[1], p[0], -p[2]] }); gl.turnX(AN ? [[0.062, -0.01], [0.050, 0.012], [0.046, 0.024], [0.032, 0.034], [0.028, 0.052], [0.011, 0.075]] : [[0.024, 0.0], [0.02, 0.02], [0.01, 0.045]], 16, { color: 0x2a2b2e, at: (p) => [p[1], p[0], -p[2]] }); this.gear.position = at([0.095, Y(0.515), 0.19]); put(gl.geometry(), metal, this.gear);
    const hb = new Builder(), hs = new Builder(); hb.box([0, 0.15, 0], [0.017, 0.30, 0.03], { color: 0x74777c }); hb.box([0.016, 0.03, 0.01], [0.012, 0.07, 0.09], { color: 0x7d8085 }); hs.tube([[0, 0.27, 0], [0, 0.415, 0]], 0.0175, { color: 0x1a1b1d }, 14); for (let i = 0; i < 7; i++) hs.tube([[0, 0.285 + i * 0.018, 0], [0, 0.292 + i * 0.018, 0]], 0.0192, { color: 0x111214 }, 14); this.brake.position = at([0.02, Y(0.51), 0.17]); put(hb.geometry(), metal, this.brake); put(hs.geometry(), suede, this.brake);
    root.add(this.gear, this.brake);
    [[0.47, 0.07], [0.36, 0.07], [0.255, 0.055]].forEach(([x, w], i) => { M.box([x, Y(0.42 - i * 0.004), 0.66], [w, 0.085, 0.008], { color: 0x9da0a4, at: (p) => [p[0], p[1], p[2] + (p[1] - Y(0.42)) * 0.35] }); for (let q = 0; q < 6; q++) P.box([x + ((q % 3) - 1) * w * 0.3, Y(0.40 + Math.floor(q / 3) * 0.04), 0.648], [0.011, 0.011, 0.006], { color: 0x090a0b, at: (p) => [p[0], p[1], p[2] + (p[1] - Y(0.42)) * 0.35] }); S.tube([[x, Y(0.46), 0.68], [x, Y(0.60), 0.74]], 0.008, { color: 0x3a3c40 }, 8); });
    M.add(sheet(8, 6, (u, v) => [lerp(-0.18, -0.58, u), Y(lerp(0.30, 0.52, v)), lerp(0.56, 0.70, v)]), { color: 0x6f7276 }); for (let i = 0; i < 24; i++) P.turnX([[0, 0.001], [0.013, 0.001]], 12, { color: 0x060708, at: (p) => { const x = -0.21 - (i % 6) * 0.066, t = 0.14 + Math.floor(i / 6) * 0.24; return [x + p[1], Y(lerp(0.30, 0.52, t)) + p[2] * 0.84, lerp(0.56, 0.70, t) - 0.003 + p[2] * 0.54]; } });
    const loom = (a: V3, b: V3, sag: number, r: number, col: number) => P.tube(Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [lerp(a[0], b[0], t) + 0.012 * Math.sin(t * 9 + a[0] * 30), lerp(a[1], b[1], t) - sag * Math.sin(t * Math.PI), lerp(a[2], b[2], t)] as V3; }), r, { color: col }, 7);
    [[0xb5321d, 0.006], [0x111214, 0.011], [0xc96a1d, 0.005], [0x1a1b1e, 0.014], [0x3a4a7a, 0.005], [0x111214, 0.009]].forEach(([c, r], i) => loom([-0.12 - i * 0.02, Y(0.80 - i * 0.012), 0.60 + i * 0.012], [-0.70 + i * 0.03, Y(0.66 + i * 0.016), 0.70], 0.05 + i * 0.016, r, c)); P.round([-0.42, Y(0.71), 0.70], [0.20, 0.11, 0.06], 0.012, { color: 0x2b2d31 }); G.turnX([[0, 0.17], [0.04, 0.165], [0.05, 0.14], [0.05, -0.14], [0.04, -0.16], [0, -0.16]], 20, { color: 0xb5231a, at: (p) => [-0.36 + p[0], Y(0.33) + p[1], -0.62 + p[2]] });

    // ---- doors: carbon cards, pull, net, sill
    for (const s of [1, -1]) {
      const X = (h: number, z: number) => s * (0.798 - 0.012 * smoothstep(0.55, 0.94, h) - 0.07 * smoothstep(0.42, 0.72, z)); (AN ? P : K).add(sheet(26, 14, (u, v) => { const z = lerp(0.62, -0.52, u), h = lerp(0.30, 0.945, v), dish = smoothstep(0.02, 0.08, Math.min(z + 0.02, 0.44 - z)) * smoothstep(0.02, 0.07, Math.min(h - 0.66, 0.84 - h)); return [X(h, z) + s * (AN ? 0.006 : 0.03) * dish, Y(h), z]; }, s > 0), { color: AN ? 0x1c1d1f : 0xa6aab0, angle: 50 });
      V.round([s * 0.782, Y(0.945), 0.01], [0.05, 0.03, 1.02], 0.012, { color: SOFT }); P.round([s * 0.775, Y(0.775), 0.21], [0.026, 0.045, 0.19], 0.011, { color: 0x101113 }); M.round([s * 0.765, Y(0.79), 0.21], [0.012, 0.016, 0.10], 0.005, { color: 0x8c8f93 });
      if (CLASSIC) {
        // a flat black card over the door, a chrome winder
        P.add(PolyMesh.roundedBox([0.016, 0.52, 0.94], [s * 0.772, Y(0.655), 0.03], { radius: 0.007, levels: 2 }), { color: 0x17181a, angle: 60 }); const wx = s * 0.758, wz = 0.36, wh = 0.70;
        M.turnX([[0.024, -0.006], [0.022, 0.004], [0.012, 0.010], [0, 0.011]], 24, { color: 0xdfe3e6, mirror: s > 0, at: (p) => [wx - s * p[0], Y(wh) + p[1], wz + p[2]] }); M.tube([[wx - s * 0.008, Y(wh), wz], [wx - s * 0.016, Y(wh - 0.045), wz - 0.03], [wx - s * 0.018, Y(wh - 0.085), wz - 0.055]], 0.0062, { color: 0xdfe3e6 }, 10); P.turnX([[0.012, -0.016], [0.014, 0], [0.011, 0.016], [0, 0.018]], 16, { color: 0x0c0d0e, mirror: s > 0, at: (p) => [wx - s * (0.034 + p[0]), Y(wh - 0.085) + p[1], wz - 0.055 + p[2]] });
        V.round([s * 0.30, Y(1.262), 0.185], [0.42, 0.014, 0.085], 0.006, { color: 0x9d988a });
      }
      for (let i = 0; i < 9; i++) L.tube([[s * 0.772, Y(0.36), 0.02 + i * 0.05], [s * 0.758, Y(0.58), 0.0 + i * 0.054]], 0.0028, { color: 0x2a2c30 }, 5); for (let i = 0; i < 5; i++) L.tube([[s * (0.772 - i * 0.0035), Y(0.36 + i * 0.055), 0.0], [s * (0.772 - i * 0.0035), Y(0.36 + i * 0.055), 0.44]], i === 4 ? 0.007 : 0.0028, { color: 0x2a2c30 }, 5);
    }

    // ---- cage: dark steel, padded where heads are
    const r = 0.0205, tube = (p: V3[], low = false) => S.tube(p.map(under), r, { color: low && D.low !== undefined ? D.low : D.tube }, 14), pad = (a0: V3, b0: V3, t0: number, t1: number) => { if (AN) return; const a = under(a0), b = under(b0); V.tube([0, 1, 2, 3].map((i) => add(a, mul(sub(b, a), lerp(t0, t1, i / 3)))), 0.034, { color: 0x2c2e31 }, 14); for (const t of [t0 + 0.02, (t0 + t1) / 2, t1 - 0.02]) { const c = add(a, mul(sub(b, a), t)), e = mul(norm(sub(b, a)), 0.008); P.tube([sub(c, e), add(c, e)], 0.0352, { color: 0x090a0b }, 14); } };
    for (const s of [1, -1]) {
      const foot: V3 = [s * 0.71, Y(0.30), 0.60], knee: V3 = [s * 0.69, Y(0.95), 0.67], head: V3 = [s * 0.525, Y(1.278), 0.02], back: V3 = [s * 0.53, Y(1.318), -0.52]; if (D.low !== undefined) { tube([foot, knee], true); tube([knee, head, back]); } else tube([foot, knee, head, back]); pad(knee, head, 0.30, 0.95); pad(head, back, 0.06, 0.96); tube([[s * 0.735, Y(0.30), -0.56], [s * 0.74, Y(0.90), -0.56], [s * 0.545, Y(1.33), -0.56]]); tube([[s * 0.54, Y(1.32), -0.56], [s * 0.60, Y(0.74), -1.06]]);
      const da: V3 = [s * 0.735, Y(0.86), -0.54], db: V3 = [s * 0.71, Y(0.47), 0.60], dc: V3 = [s * 0.735, Y(0.47), -0.54], de: V3 = [s * 0.71, Y(0.76), 0.62]; tube([da, db], true); tube([dc, de], true);
    }
    const A: V3 = [0.52, Y(1.285), 0.02], B: V3 = [-0.52, Y(1.285), 0.02]; tube([A, B]); pad(A, B, 0.10, 0.90); tube([[0.545, Y(1.33), -0.56], [-0.545, Y(1.33), -0.56]]); tube([[-0.74, Y(0.36), -0.57], [0.54, Y(1.32), -0.57]]); tube([[0.53, Y(1.335), -0.54], [-0.53, Y(1.315), 0.0]]); tube([[-0.53, Y(1.335), -0.54], [0.53, Y(1.315), 0.0]]); tube([[0.70, Y(0.80), 0.655], [-0.70, Y(0.80), 0.655]]);
    if (!AN) P.round([-0.06, Y(1.262), 0.10], [0.075, 0.05, 0.045], 0.014, { color: 0x0c0d0f }); if (!AN) G.turnX([[0, 0.004], [0.012, 0.003], [0.014, 0]], 16, { color: 0x05070a, at: (p) => [-0.06 + p[1], Y(1.262) + p[2], 0.123 + p[0]] });

    // ---- seats
    for (const x of [DX, -DX]) {
      L.round([x, Y(0.42), -0.24], [0.44, 0.12, 0.46], 0.045, { color: D.seat }); L.round([x, Y(0.80), -0.555], [0.44, 0.76, 0.11], 0.045, { color: D.seat }); for (const s of [1, -1]) { (AN ? L : K).round([x + s * 0.225, Y(0.72), -0.49], [0.04, 0.46, 0.22], 0.018, { color: AN ? 0x1d1e20 : 0x9a9ea4 }); if (!AN) K.round([x + s * 0.185, Y(1.13), -0.49], [0.035, 0.22, 0.21], 0.016, { color: AN ? 0x1d1e20 : 0x9a9ea4 }); (AN ? L : K).round([x + s * 0.23, Y(0.45), -0.22], [0.035, 0.15, 0.42], 0.016, { color: AN ? 0x1d1e20 : 0x9a9ea4 }); } L.box([x, Y(1.12), -0.497], [0.2, 0.05, 0.006], { color: D.headband });
    }

    // ---- the crew, seen only from outside: in the cockpit their seats are empty
    const helmet = (x: number, z: number, col: number, m: Builder, to: Builder) => {
      type Part = { verts: V3[]; faces: number[][] }; const N = 64, R = 40, TAU = Math.PI * 2, hard: Part = { verts: [], faces: [] }, dark: Part = { verts: [], faces: [] }, band: Part = { verts: [], faces: [] };
      const pt = (i: number, j: number, k = 1): V3 => { const a = (i / N) * TAU - Math.PI, e = (j / R) * Math.PI - Math.PI / 2, f = Math.cos(a), low = smoothstep(-0.05, 0.75, -e), front = Math.max(0, f), ce = Math.max(0, Math.cos(e)) ** 0.82, se = Math.sign(e) * Math.abs(Math.sin(e)) ** 0.92; return [x + Math.sin(a) * ce * 0.124 * k * (1 - 0.10 * low * front), Y(1.155) + se * (0.142 - 0.02 * low * (1 - front)) * k, z + 0.004 + f * ce * (0.146 + 0.024 * low * front) * k]; };
      const visor = (i: number, j: number) => { const a = Math.abs(((i + 0.5) / N) * TAU - Math.PI), e = ((j + 0.5) / R) * Math.PI - Math.PI / 2; return a < 1.28 && e > -0.16 && e < 0.44; };
      for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) {
        const v = visor(i, j), mid = Math.abs(i + 0.5 - N / 2), o = v ? dark : j > 25 && (mid < 3 || Math.abs(mid - 6) < 1) ? band : hard, k = v ? 0.965 : 1, n = o.verts.length; o.verts.push(pt(i, j, k), pt(i + 1, j, k), pt(i + 1, j + 1, k), pt(i, j + 1, k)); o.faces.push([n, n + 1, n + 2, n + 3]); if (v) continue;
        for (const [di, dj, p, q] of [[1, 0, [i + 1, j], [i + 1, j + 1]], [-1, 0, [i, j + 1], [i, j]], [0, 1, [i + 1, j + 1], [i, j + 1]], [0, -1, [i, j], [i + 1, j]]] as [number, number, number[], number[]][]) if (visor((i + di + N) % N, j + dj)) { const w = band.verts.length; band.verts.push(pt(p[0], p[1]), pt(p[0], p[1], 0.96), pt(q[0], q[1], 0.96), pt(q[0], q[1])); band.faces.push([w, w + 1, w + 2, w + 3]); }
      }
      m.add(hard, { color: col, angle: 70 }); m.add(band, { color: 0x15161a, angle: 50 }); m.add(dark, { color: 0x06070a, angle: 70 });
      const peak = (u: number, v: number, o: number): V3 => { const a = lerp(-1.0, 1.0, u), p = pt(((a + Math.PI) / TAU) * N, 26.6); return [p[0], p[1] + o + 0.004 * v, p[2] + v * 0.05 * Math.cos(a) ** 0.8]; }; m.add(sheet(18, 3, (u, v) => peak(u, v, 0.004), true), { color: 0x15161a, angle: 50 }); m.add(sheet(18, 3, (u, v) => peak(u, v, 0)), { color: 0x15161a, angle: 50 });
      to.tube([[x - 0.105, Y(1.09), z + 0.07], [x - 0.09, Y(1.05), z + 0.14], [x - 0.03, Y(1.075), z + 0.183]], 0.005, { color: 0x0a0a0b }, 6); to.tube([[x, Y(0.99), z - 0.01], [x, Y(1.08), z]], 0.062, { color: 0x1a1b1d }, 14);
    };
    const limb = (to: Builder, p: V3[], r0: number, r1: number, col: number) => to.add(PolyMesh.sweep(Array.from({ length: 14 }, (_, k) => { const a = (k / 14) * Math.PI * 2; return [Math.cos(a), Math.sin(a)] as [number, number]; }), Array.from({ length: (p.length - 1) * 7 + 1 }, (_, i) => { const t = i / 7, k = Math.min(p.length - 2, Math.floor(t)); return add(p[k], mul(sub(p[k + 1], p[k]), t - k)); }), { scale: (t) => lerp(r0, r1, t) * (1 + 0.05 * Math.sin(t * 41) * Math.sin(t * 17 + 1)) }).orient(), { angle: 70, color: col });
    const body2 = (to: Builder, x: number) => { to.round([x, Y(0.76), -0.37], [0.40, 0.52, 0.25], 0.09, { color: SUIT }); to.round([x, Y(0.97), -0.37], [0.46, 0.13, 0.17], 0.06, { color: SUIT }); for (const s of [1, -1]) to.tube([[x + s * 0.08, Y(1.01), -0.30], [x + s * 0.085, Y(0.90), -0.243], [x + s * 0.05, Y(0.60), -0.232]], 0.019, { color: 0xb3261a }, 8); };
    const guests: Geometry[] = [], sit = (x: number, col: number, to: Group) => { const c = new Builder(), g = new Builder(); body2(c, x); helmet(x, -0.32, col, g, c); for (const s of [1, -1]) { limb(c, [[x + s * 0.09, Y(0.52), -0.18], [x + s * (x > 0 ? 0.125 : 0.10), Y(0.605), 0.24], [x + s * 0.09, Y(0.37), 0.53]], 0.082, 0.052, SUIT); c.round([x + s * 0.09, Y(0.345), 0.575], [0.085, 0.075, 0.19], 0.03, { color: 0x111214, at: (p) => [p[0], p[1] + Math.max(0, p[2] - 0.55) * 0.35, p[2]] }); } for (const [b, m] of [[c, cloth], [g, gloss]] as const) { const q = b.geometry(); put(q, m, to); guests.push(q); } root.add(to); };
    sit(DX, 0xeceae4, this.driver); sit(-DX, HOT, this.mate);
    for (const x of [DX, -DX]) for (const s of [1, -1]) { const belt: V3[] = [[x + s * 0.085, Y(1.10), -0.488], [x + s * 0.080, Y(0.92), -0.486], [x + s * 0.066, Y(0.66), -0.484], [x + s * 0.030, Y(0.515), -0.40], [x + s * 0.012, Y(0.488), -0.31]]; for (let i = 0; i < 4; i++) L.tube([belt[i], belt[i + 1]], 0.016, { color: D.belt }, 8); L.tube([[x + s * 0.19, Y(0.50), -0.40], [x + s * 0.10, Y(0.487), -0.33], [x + s * 0.02, Y(0.487), -0.30]], 0.016, { color: D.belt }, 8); }
    for (const x of [DX, -DX]) M.round([x, Y(0.492), -0.295], [0.062, 0.026, 0.062], 0.012, { color: 0xa9acb0 });

    // ---- the pace notes, pinned to the dash in front of the co-driver and turned to the driver
    const bookQ = qMul(FACE, qMul(qAxis([0, 1, 0], 0.24), qAxis([1, 0, 0], -0.20))), bk = (p: V3): V3 => add([-0.375, Y(0.884), 0.478], qRot(bookQ, p)), card = new Builder(), wire = new Builder(); this.book = new Live(d, 640, 460);
    card.box([0, 0, -0.008], [0.264, 0.186, 0.006], { color: 0xe9e6da, at: bk }); K.round([0, 0.004, -0.017], [0.296, 0.222, 0.008], 0.003, { color: 0xb4b8be, at: bk }); P.round([0, -0.01, -0.052], [0.10, 0.07, 0.066], 0.008, { color: 0x0c0d0f, at: bk });
    for (let i = 0; i < 17; i++) wire.tube([[-0.118 + i * 0.01475, 0.086, 0.004], [-0.118 + i * 0.01475, 0.099, 0.006], [-0.118 + i * 0.01475, 0.099, -0.010]], 0.0014, { color: 0x222326, at: bk }, 5);
    for (const x of [-0.122, 0.122]) for (const y of [-0.082, 0.078]) wire.turnX([[0, 0.013], [0.0045, 0.0125], [0.006, 0.010], [0.0035, 0.007], [0.0035, 0.002]], 14, { color: 0xc8301c, at: (p) => bk([x + p[1], y + p[2], p[0]]) });
    put(quad(0.264, 0.186, 0.001, bk), new Material({ color: 0xffffff, map: this.book.tex, roughness: 0.95, ...(PLACE.night ? { emissive: 0xffe2b0, emissiveMap: this.book.tex, emissiveIntensity: 0.16 } : {}) }), root, { fixed: false });
    put(card.geometry(), satin); put(wire.geometry(), gloss);

    put(V.geometry(), vinyl); put(K.geometry(), carbon); put(M.geometry(), metal); put(S.geometry(), satin); put(P.geometry(), satin); put(L.geometry(), cloth); put(G.geometry(), gloss);
    shade(fixed, guests);

    const column = new Group(); column.position = at(WHEEL); column.quaternion = WHEELQ; column.add(this.wheel); root.add(column); if (AN) this.plainWheel(put, suede, metal, satin); else {
    // ---- steering wheel: flat-bottomed suede rim, carbon plate with the buttons a driver needs in a hurry
    const rim = new Builder(), plate = new Builder(), wm = new Builder(), wp = new Builder(), RP: V3[] = Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return [Math.sin(a) * RIM, Math.max(-0.135, Math.cos(a) * RIM), 0]; });
    rim.add(PolyMesh.sweep(Array.from({ length: 14 }, (_, k) => { const a = (k / 14) * Math.PI * 2; return [Math.cos(a) * 0.0155, Math.sin(a) * 0.0185] as [number, number]; }), RP.slice(0, 72), { closed: true }).orient(), { color: 0x2b2a29, angle: 70 }); rim.tube([[-0.011, RIM - 0.0005, 0], [0.011, RIM - 0.0005, 0]], 0.0195, { color: HATCH ? 0xd9a81e : 0xb09a62 }, 14);
    const spokes: [number, number][][] = [[[-0.158, 0.016], [-0.105, 0.036], [-0.05, 0.042], [0.05, 0.042], [0.105, 0.036], [0.158, 0.016], [0.158, -0.012], [0.085, -0.040], [-0.085, -0.040], [-0.158, -0.012]], [[-0.085, -0.040], [0.085, -0.040], [0.040, -0.075], [-0.040, -0.075]], [[-0.040, -0.075], [0.040, -0.075], [0.028, -0.128], [-0.028, -0.128]]]; for (const o of spokes) plate.add(PolyMesh.prism(o, 0.004, 0.007).orient(), { color: 0xb4b8be, angle: 20 });
    wm.turnX([[0.020, 0.024], [0.034, 0.024], [0.037, 0.020], [0.037, 0.008]], 32, { color: 0x3a3c40, at: (p) => [p[1], p[2], p[0]] }); wp.turnX([[0, 0.013], [0.020, 0.013], [0.0205, 0.024]], 28, { color: 0x0a0b0c, at: (p) => [p[1], p[2], p[0]] }); for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; wm.turnX([[0, 0.0135], [0.004, 0.013], [0.0045, 0.011]], 8, { color: 0xa5a8ac, at: (p) => [Math.cos(a) * 0.047 + p[1], Math.sin(a) * 0.047 + p[2], p[0]] }); }
    const btn = (x: number, y: number, col: number, rr = 0.0085) => { wp.turnX([[rr * 1.4, 0.011], [rr * 1.4, 0.014], [rr * 1.05, 0.015]], 18, { color: 0x0c0d0f, at: (p) => [x + p[1], y + p[2], p[0]] }); wp.turnX([[0, 0.0195], [rr * 0.8, 0.019], [rr, 0.017], [rr, 0.012]], 18, { color: col, at: (p) => [x + p[1], y + p[2], p[0]] }); };
    btn(-0.116, 0.019, 0xe6e4dc); btn(-0.090, 0.022, 0x2f7fc4); btn(0.090, 0.022, 0xc8301c); btn(0.116, 0.019, 0xc8301c); btn(-0.064, 0.014, 0x2b2d31); btn(0.064, 0.014, 0x2b2d31); btn(-0.066, -0.022, 0x3a9a55, 0.007); btn(0.060, -0.036, 0x2b2d31, 0.007); knob(-0.098, -0.012, 0.0125, 0x1a1b1e, 0.7, wp, (p) => [p[0], p[1], p[2] + 0.007]); knob(0.100, -0.014, 0.014, 0xd2b21f, -0.5, wp, (p) => [p[0], p[1], p[2] + 0.007]);
    for (const s of [1, -1]) plate.add(PolyMesh.prism([[s * 0.075, 0.035], [s * 0.128, 0.052], [s * 0.128, -0.02], [s * 0.085, -0.02]], -0.026, 0.004).orient(), { color: 0x9da1a7, angle: 20 });
    wm.tube([[0, 0, 0.004], [0, 0, -0.10]], 0.024, { color: 0x4a4d52 }, 18); put(rim.geometry(), suede, this.wheel); put(plate.geometry(), carbon, this.wheel); put(wm.geometry(), metal, this.wheel); put(wp.geometry(), gloss, this.wheel);
    }

    // ---- windscreen: sun strip, mud and the arcs the wipers keep clear, the wipers themselves
    const glass = body.part(tags.screen) as { verts: V3[]; faces: number[][] }, slope = (p: V3) => { let lo = 0, hi = TALL; for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (screenAt(p[0], m)[2] > p[2]) lo = m; else hi = m; } return lo; }, over = (lift: number) => { const g = new Builder().add(glass, { angle: 80, uv: (p) => [p[0] / 1.5 + 0.5, 1 - slope(p) / TALL] }).geometry(); for (let i = 0; i < g.positions.length; i++) g.positions[i] += g.normals[i] * lift * C; return g; };
    this.mud = new Material({ color: 0xffffff, map: mudOnGlass(d), roughness: 0.95, transparent: true, opacity: 0.8 }); this.film = new Mesh(over(0.005), this.mud); this.strip = new Mesh(over(0.003), new Material({ color: 0xffffff, map: painted(d, 1024, 512, (c) => { c.fillStyle = '#0a0b0c'; c.fillRect(0, 0, 1024, AN ? 20 : 46); if (!AN) for (let y = 0; y < 9; y++) for (let x = 0; x < 170; x++) { c.beginPath(); c.arc(x * 6 + (y % 2) * 3, 48 + y * 6, 2.7 - y * 0.26, 0, 7); c.fill(); } }), roughness: 0.6, transparent: true, opacity: 0.96 })); for (const m of [this.film, this.strip]) { m.castShadow = false; m.renderOrder = 4; root.add(m); }
    if (PLACE.rain) { this.wet = new WetGlass(d, WIPERS, TALL, PLACE.rain); const m = (this.drops = new Mesh(over(0.007), new Material({ color: 0x000000, emissive: 0xffffff, emissiveMap: this.wet.tex, emissiveIntensity: 0.62, map: this.wet.tex, roughness: 0.3, transparent: true }))); m.castShadow = false; m.renderOrder = 7; root.add(m); }
    for (const n of [1, 2]) { const m = new Mesh(over(0.004), new Material({ color: 0xffffff, map: painted(d, 1024, 640, (c) => crazed(c, n)), roughness: 0.35, transparent: true, emissive: 0xdde6e8, emissiveIntensity: 0 })); m.castShadow = false; m.renderOrder = 5; m.visible = false; root.add(m); this.cracks.push(m); }
    for (const w of WIPERS) { const b = new Builder(), g = new Group(); b.tube([[0, 0.012, 0], [0, 0.03, 0.18], [0, 0.018, 0.62]], 0.007, { color: 0x0b0c0d }, 7); b.box([0, 0.006, 0.66], [0.008, 0.012, 0.68], { color: 0x070808 }); b.box([0, 0.015, 0.66], [0.013, 0.006, 0.40], { color: 0x141517 }); b.turnX([[0, 0.03], [0.014, 0.028], [0.016, 0]], 12, { color: 0x0b0c0d, at: (p) => [p[1], p[0], -p[2]] }); const m = new Mesh(b.geometry(), satin); m.castShadow = false; g.scale = [1, 1, w.r]; g.add(m); root.add(g); this.blades.push(g); }
    this.setWipers(0); this.pose(0, 0); this.draw(null, null);
  }

  private wet: WetGlass | null = null; private drops: Mesh | null = null; private sweep = 0;
  /** The windscreen: 0 whole, 1 cracked, 2 crazed all over (laminated glass stays in its frame). */
  crack(level: number) { this.cracks.forEach((m, i) => { m.visible = i === level - 1; }); }

  /** The driver's eyes: the crew are not drawn, so nothing hides the car. `near` = close enough to see the small print. */
  view(inside: boolean, near: boolean) { this.inside = inside; this.driver.visible = this.mate.visible = !inside; for (const m of this.cracks) m.material.emissiveIntensity = inside ? 0.45 : 0;      /* seen from behind, the daylight comes through them */ for (const m of this.fine) m.visible = inside || near; this.strip.visible = true; if (this.drops) this.drops.visible = inside || near; }

  private setWipers(t: number) { this.sweep = t; WIPERS.forEach((w, i) => { const a = lerp(w.a0, w.a1, t), p = screenAt(w.x, 0.015), e = screenAt(w.x + Math.cos(a) * w.r, 0.015 + Math.sin(a) * w.r), n = norm(cross(sub(screenAt(w.x + 0.05, 0.3), screenAt(w.x - 0.05, 0.3)), sub(screenAt(w.x, 0.35), screenAt(w.x, 0.25)))), up: V3 = n[1] < 0 ? mul(n, -1) : n, g = this.blades[i]; g.position = at(add(p, mul(up, 0.004))); g.quaternion = look(sub(e, p), up); g.scale = [1, 1, Math.hypot(...sub(e, p))]; }); }

  /** How far the doors have come in, left and right, and the roof down (metres). */ squeeze = [0, 0, 0];
  /** Put wheel and levers where they belong: `turn` = steering wheel angle (+ = left), `h` = 0..1 how far the handbrake is pulled. */
  private pose(turn: number, h: number) {
    this.driver.position = [-this.squeeze[0] * 0.6 * C, -this.squeeze[2] * 0.9 * C, 0]; this.mate.position = [this.squeeze[1] * 0.6 * C, -this.squeeze[2] * 0.9 * C, 0]; this.wheel.quaternion = qAxis([0, 0, 1], turn); this.gear.quaternion = AN ? qMul(qAxis([0, 0, 1], this.across * 0.16), qAxis([1, 0, 0], this.lever * 0.2)) : qAxis([1, 0, 0], this.lever * 0.2); this.brake.quaternion = qAxis([1, 0, 0], 0.10 - h * 0.30);
  }

  update(car: Car, dt: number, live: CabinLive | null) {
    // the lever is thrown forwards or back for a change and springs to the middle
    if (car.gear !== this.lastGear) { this.push = car.gear < this.lastGear ? -1 : 1; this.lastGear = car.gear; this.hold = 0.16; }
    this.hold = Math.max(0, this.hold - dt); if (AN) { const g = car.gear, busy = car.shifting > 0, row = g < 0 ? -1 : g % 2 ? 1 : -1, col = g < 0 ? -1.6 : g < 3 ? 1 : g < 5 ? 0 : -1; this.lever += ((busy ? 0 : row) - this.lever) * ease(busy ? 40 : 26, dt); this.across += (col - this.across) * ease(24, dt); } else this.lever += ((this.hold > 0 ? this.push : 0) - this.lever) * ease(this.hold > 0 ? 34 : 13, dt);
    const on = car.controls.handbrake > 0.3 && !car.held; this.pull += ((on ? 1 : 0) - this.pull) * ease(on ? 24 : 9, dt); this.pose((car.steerAngle / SPEC.maxSteer) * 2.35, this.pull);
    if (!live) return;
    // wipers: a pass now and then, more often in the wet
    let wet = 0; for (const w of car.wheels) wet += w.wet / 4; this.wait -= dt * (1 + 2.5 * wet) * (live.dirt > 0.15 ? 1 : 0.4); if (this.wait <= 0 && this.wipe <= 0) { this.wipe = 1.15; this.wait = PLACE.rain ? 0.1 : 6; } if (this.wipe > 0) { this.wipe = Math.max(0, this.wipe - dt); this.setWipers(0.5 - 0.5 * Math.cos((1 - this.wipe / 1.15) * Math.PI * 2)); }
    if (this.drops?.visible) this.wet!.update(dt, this.sweep, Math.abs(car.speed));
    this.mud.opacity = (0.25 + 0.7 * live.dirt) * (1 - 0.45 * PLACE.rain);
    if (this.inside && (this.redraw -= dt) <= 0) { this.redraw = 0.05; this.draw(car, live); }
  }
  private hold = 0; private across = 1;

  /** Six round dials in a flat binnacle, three more over the console, rows of plain switches. */
  private dials(d: GPUDevice, put: (g: Geometry, m: Material, to?: Group, o?: { fixed?: boolean; fine?: boolean }) => Mesh, quad: (w: number, h: number, z: number, f: (p: V3) => V3) => Geometry, knob: (x: number, y: number, r: number, col: number, turn: number, to: Builder, f: (p: V3) => V3) => void, b: { P: Builder; M: Builder; S: Builder; G: Builder; L: Builder }) {
    const { P, M, G } = b, [w, h] = PANEL.size, q = qMul(FACE, qAxis([1, 0, 0], -0.20)), at0 = (p: V3): V3 => add([0.265, Y(0.905), 0.378], qRot(q, p));
    P.round([0, 0, -0.045], [w + 0.03, h + 0.03, 0.10], 0.012, { color: 0x141517, at: at0 }); P.box([0, h / 2 + 0.012, 0.022], [w + 0.03, 0.006, 0.05], { color: 0x1a1b1e, at: at0 });
    this.face = clusterFace(); this.display = new Live(d, this.face.width, this.face.height); put(quad(w, h, 0.0085, at0), new Material({ color: 0x0a0a0a, roughness: 0.3, emissive: 0xffffff, emissiveMap: this.display.tex, emissiveIntensity: PLACE.night ? 0.75 : 0.9 }), this.root, { fixed: false });
    for (const [x, y, r] of PANEL.dials) M.turnX([[r * 1.10, 0.004], [r * 1.10, 0.0125], [r * 1.02, 0.0135], [r * 1.0, 0.0095]], 40, { color: 0x3c3e41, at: (p) => at0([(x - 0.5) * w + p[1], (0.5 - y) * h + p[2], p[0]]) });
    if (CLASSIC) { const m: V3 = add(screenAt(0, SLOPE * 0.84), [0, -0.050, -0.075]), mq = qMul(FACE, qAxis([0, 1, 0], 0.22)), f = (o: V3): V3 => add(m, qRot(mq, o)); P.round([0, 0, -0.014], [0.215, 0.062, 0.030], 0.012, { color: 0x101114, at: f }); put(quad(0.198, 0.046, 0.0045, f), new Material({ color: 0xf4f7f8, roughness: 0.04, metalness: 1 }), this.root, { fixed: false }); P.tube([add(m, [0, 0.02, 0.02]), add(m, [0, 0.075, 0.045])], 0.006, { color: 0x101114 }, 8); }
    // the switch panel, turned a little to the driver
    const cq = qMul(qMul(FACE, qAxis([0, 1, 0], 0.14)), qAxis([1, 0, 0], -0.16)), con = (p: V3): V3 => add([0.015, Y(0.690), 0.425], qRot(cq, p)); P.round([0, 0, -0.03], [0.235, 0.25, 0.07], 0.008, { color: 0x16181a, at: con });
    for (let i = 0; i < 7; i++) { P.round([-0.096 + i * 0.032, 0.090, 0.006], [0.024, 0.038, 0.012], 0.002, { color: 0x090a0b, at: con }); G.box([-0.096 + i * 0.032, 0.095 - (i % 3 === 1 ? 0.010 : 0), 0.0135], [0.018, 0.019, 0.005], { color: i < 2 || i > 4 ? 0xb52a1a : 0x2b2d30, at: con }); }
    for (let i = 0; i < 4; i++) knob(-0.082 + i * 0.055, 0.030, i ? 0.0125 : 0.014, i ? 0x1a1b1e : 0x9c1f16, i * 1.1 - 1.2, P, con); for (let i = 0; i < 6; i++) { M.turnX([[0.0075, -0.002], [0.0075, 0.004], [0.0045, 0.005]], 14, { color: 0x9b9ea3, at: (p) => con([-0.088 + i * 0.035 + p[1], -0.030 + p[2], p[0] + 0.004]) }); M.tube([[-0.088 + i * 0.035, -0.030, 0.006], [-0.088 + i * 0.035, -0.030 + (i % 2 ? 0.008 : -0.008), 0.025]], 0.003, { color: 0xd5d7da, at: con }, 8); }
    for (let i = 0; i < 8; i++) G.box([-0.091 + i * 0.026, -0.082, 0.007], [0.018, 0.032, 0.006], { color: [0xb5432a, 0xc9a02a, 0x3a6fa8, 0xc9a02a, 0xb5432a, 0x4b8a52, 0xd8d6cc, 0x3a6fa8][i], at: con });
    const labels = painted(d, 512, 544, (c) => { c.clearRect(0, 0, 512, 544); c.fillStyle = 'rgba(220,218,206,.9)'; c.textAlign = 'center'; c.font = '700 15px Bahnschrift, Arial'; ['LAMPS', 'PODS', 'WIPER', 'FAN', 'HORN', 'PUMP', 'IGN'].forEach((s, i) => c.fillText(s, 47 + i * 69.8, 132)); [SPEC.spool[0] > 1e5 ? 'CHOKE' : 'BOOST', 'HEAT', 'DASH', 'BIAS'].forEach((s, i) => c.fillText(s, 77 + i * 120, 262)); c.fillText('FUSES', 256, 510); });
    put(quad(0.235, 0.25, 0.0075, con), new Material({ color: 0xffffff, map: labels, alphaCutoff: 0.35, roughness: 0.8 }), this.root, { fixed: false, fine: true });
  }
  /** A road car's dash: three white dials under a hood, two more and the warning lamps on top of the middle, vents, heater, radio, glovebox. */
  private roadDash(d: GPUDevice, put: (g: Geometry, m: Material, to?: Group, o?: { fixed?: boolean; fine?: boolean }) => Mesh, quad: (w: number, h: number, z: number, f: (p: V3) => V3) => Geometry, knob: (x: number, y: number, r: number, col: number, turn: number, to: Builder, f: (p: V3) => V3) => void, b: { P: Builder; M: Builder; S: Builder; G: Builder; L: Builder }, dash: (x: number, t: number) => V3) {
    const { P, M, G } = b, [w, h] = PANEL.size, q = qMul(FACE, qAxis([1, 0, 0], -0.22)), at0 = (p: V3): V3 => add([DX, Y(0.925), 0.385], qRot(q, p)), lit = (t: Live, k: number) => new Material({ color: 0x0a0a0a, roughness: 0.3, emissive: 0xffffff, emissiveMap: t.tex, emissiveIntensity: k }), DK = 0x2c2f33;
    P.round([0, -0.004, -0.045], [w + 0.03, h + 0.024, 0.09], 0.02, { color: 0x0d0e10, at: at0 });
    // the hood arches over the binnacle
    P.add(sheet(20, 5, (u, v) => { const x = lerp(-1, 1, u), e = 0.012 + 0.052 * Math.pow(Math.max(0, 1 - x * x), 0.55); return at0([x * (w / 2 + 0.026), h / 2 - 0.022 + e, lerp(-0.075, 0.062, v)]); }), { color: DK, angle: 70 }); P.add(sheet(20, 5, (u, v) => { const x = lerp(-1, 1, u), e = 0.005 + 0.050 * Math.pow(Math.max(0, 1 - x * x), 0.55); return at0([x * (w / 2 + 0.024), h / 2 - 0.024 + e, lerp(-0.02, 0.062, v)]); }, true), { color: 0x0c0d0e, angle: 70 });
    for (const s of [1, -1]) P.add(PolyMesh.box([0.012, h + 0.02, 0.085], [s * (w / 2 + 0.02), -0.012, 0.01]), { color: DK, angle: 1, at: at0 });
    this.face = clusterFace(); this.display = new Live(d, this.face.width, this.face.height); put(quad(w, h, 0.0085, at0), lit(this.display, PLACE.night ? 0.62 : 0.8), this.root, { fixed: false });
    for (const [x, y, r] of PANEL.dials) M.turnX([[r * 1.06, 0.004], [r * 1.06, 0.0125], [r * 1.02, 0.0135], [r * 1.0, 0.0095]], 40, { color: 0x3c3e41, at: (p) => at0([(x - 0.5) * w + p[1], (0.5 - y) * h + p[2], p[0]]) });
    // the block in the middle: small dials on top, vents, heater, radio
    const cq = qMul(qMul(FACE, qAxis([0, 1, 0], 0.08)), qAxis([1, 0, 0], -0.16)), con = (p: V3): V3 => add([-0.015, Y(0.800), 0.470], qRot(cq, p)), [aw, ah] = AUXPANEL.size, up = (p: V3): V3 => con([p[0], p[1] + 0.182, p[2] + 0.004]);
    P.round([0, 0.182, -0.045], [aw + 0.034, ah + 0.026, 0.10], 0.014, { color: DK, at: con }); this.auxFace = auxFace(); this.aux = new Live(d, this.auxFace.width, this.auxFace.height); put(quad(aw, ah, 0.0085, up), lit(this.aux, PLACE.night ? 0.62 : 0.8), this.root, { fixed: false }); for (const [x, y, r] of AUXPANEL.dials) M.turnX([[r * 1.07, 0.004], [r * 1.07, 0.012], [r * 1.0, 0.0095]], 32, { color: 0x4a4c50, at: (p) => up([(x - 0.5) * aw + p[1], (0.5 - y) * ah + p[2], p[0]]) });
    P.round([0, -0.055, -0.045], [0.262, 0.37, 0.10], 0.014, { color: 0x33363b, at: con });
    const vent = (x: number, y: number, ww: number, hh: number, f: (p: V3) => V3) => { P.round([x, y, 0.004], [ww + 0.012, hh + 0.012, 0.012], 0.005, { color: 0x17181b, at: f }); P.box([x, y, 0.0105], [ww, hh, 0.003], { color: 0x030304, at: f }); for (let i = 0; i < 5; i++) P.box([x, y - hh / 2 + (i + 0.5) * hh / 5, 0.0125], [ww, 0.0035, 0.007], { color: 0x43474d, at: f }); P.round([x, y, 0.017], [0.012, 0.012, 0.006], 0.003, { color: 0x2f3135, at: f }); };
    for (const s of [1, -1]) vent(s * 0.060, 0.098, 0.104, 0.052, con); G.box([0, 0.054, 0.008], [0.036, 0.012, 0.005], { color: 0xa32018, at: con });
    P.round([0, 0.012, 0.004], [0.232, 0.060, 0.010], 0.008, { color: 0x121316, at: con }); for (let i = 0; i < 3; i++) knob(-0.072 + i * 0.072, 0.012, 0.0195, 0x1a1b1e, i * 0.9 - 1.0, P, con);
    const face = painted(d, 512, 288, (c) => { c.clearRect(0, 0, 512, 288); c.lineWidth = 7; for (const x of [98, 256, 414]) { c.strokeStyle = '#2f62c8'; c.beginPath(); c.arc(x, 60, 53, 2.4, 4.6); c.stroke(); c.strokeStyle = '#c2301f'; c.beginPath(); c.arc(x, 60, 53, 4.8, 7.0); c.stroke(); } c.fillStyle = '#0c1512'; c.fillRect(120, 176, 270, 44); c.fillStyle = '#6fd6a0'; c.font = '700 34px Bahnschrift, Arial'; c.textAlign = 'center'; c.fillText('STAGE  FM', 255, 210); c.fillStyle = 'rgba(214,214,206,.85)'; c.font = '700 13px Bahnschrift, Arial'; ['1', '2', '3', '4', '5', '6'].forEach((t, i) => c.fillText(t, 142 + i * 45, 252)); });
    P.round([0, -0.072, 0.004], [0.212, 0.062, 0.010], 0.004, { color: 0x0c0d0f, at: con }); put(quad(0.233, 0.131, 0.0115, (p) => con([p[0], p[1] - 0.030, p[2]])), new Material({ color: 0xffffff, map: face, alphaCutoff: 0.35, roughness: 0.6 }), this.root, { fixed: false, fine: true });
    for (const s of [1, -1]) knob(s * 0.090, -0.072, 0.0105, 0x202226, s * 0.6, P, con); for (let i = 0; i < 6; i++) P.round([-0.052 + i * 0.0205, -0.093, 0.010], [0.016, 0.009, 0.006], 0.002, { color: 0x2a2c30, at: con });
    P.round([0, -0.150, 0.002], [0.200, 0.050, 0.010], 0.006, { color: 0x141518, at: con }); for (let i = 0; i < 4; i++) { P.round([-0.066 + i * 0.044, -0.150, 0.009], [0.032, 0.026, 0.008], 0.003, { color: 0x0a0b0c, at: con }); G.box([-0.066 + i * 0.044, -0.144, 0.0145], [0.012, 0.004, 0.002], { color: i ? 0x3f9a58 : 0xc03020, at: con }); }
    // glovebox, and a vent at each end
    P.add(sheet(16, 6, (u, v) => { const p = dash(lerp(-0.20, -0.60, u), lerp(0.70, 0.93, v)); return [p[0], p[1], p[2] - 0.006]; }, true), { color: 0x42454b, angle: 60 }); { const p = dash(-0.40, 0.74); M.round([p[0], p[1], p[2] - 0.010], [0.075, 0.020, 0.010], 0.005, { color: 0x202226 }); }
    for (const x of [0.655, -0.655]) { const p = dash(x, 0.66), f = (o: V3): V3 => add([p[0], p[1] - 0.012, p[2] - 0.004], qRot(FACE, o)); vent(0, 0, 0.085, 0.052, f); }
    // the mirror on the screen
    { const m: V3 = add(screenAt(0, SLOPE * 0.86), [0, -0.050, -0.075]), mq = qMul(FACE, qAxis([0, 1, 0], 0.22)), f = (o: V3): V3 => add(m, qRot(mq, o)); P.round([0, 0, -0.014], [0.235, 0.066, 0.034], 0.016, { color: 0x101114, at: f }); put(quad(0.216, 0.050, 0.0065, f), new Material({ color: 0xf4f7f8, roughness: 0.04, metalness: 1 }), this.root, { fixed: false }); P.tube([add(m, [0, 0.02, 0.02]), add(m, [0, 0.062, 0.055])], 0.008, { color: 0x101114 }, 8); }
  }
  /** The dash of a production hatch, stripped for work: a hood over one screen, vents, a coloured keypad, a small box of switches on the floor. */
  private hatchDash(d: GPUDevice, put: (g: Geometry, m: Material, to?: Group, o?: { fixed?: boolean; fine?: boolean }) => Mesh, quad: (w: number, h: number, z: number, f: (p: V3) => V3) => Geometry, knob: (x: number, y: number, r: number, col: number, turn: number, to: Builder, f: (p: V3) => V3) => void, b: { P: Builder; M: Builder; S: Builder; G: Builder; L: Builder; K: Builder }, dash: (x: number, t: number) => V3) {
    const { P, M, G, K } = b, w = 0.205, h = 0.128, q = qMul(FACE, qAxis([1, 0, 0], -0.22)), at0 = (p: V3): V3 => add([DX, Y(0.918), 0.405], qRot(q, p)), DK = 0x34373b, SHELL = 0x3d4045;
    // binnacle: a dark bowl under a hood, the screen, lamps for the driver either side
    P.round([0, -0.004, -0.045], [w + 0.085, h + 0.030, 0.09], 0.028, { color: 0x0b0c0e, at: at0 });
    P.add(sheet(22, 5, (u, v) => { const x = lerp(-1, 1, u), e = 0.012 + 0.056 * Math.pow(Math.max(0, 1 - x * x), 0.5); return at0([x * (w / 2 + 0.062), h / 2 - 0.026 + e, lerp(-0.085, 0.066, v)]); }), { color: DK, angle: 70 }); P.add(sheet(22, 5, (u, v) => { const x = lerp(-1, 1, u), e = 0.005 + 0.054 * Math.pow(Math.max(0, 1 - x * x), 0.5); return at0([x * (w / 2 + 0.060), h / 2 - 0.028 + e, lerp(-0.02, 0.066, v)]); }, true), { color: 0x0c0d0e, angle: 70 });
    for (const s of [1, -1]) { P.add(PolyMesh.box([0.014, h + 0.012, 0.085], [s * (w / 2 + 0.056), -0.014, 0.008]), { color: DK, angle: 1, at: at0 }); for (let i = 0; i < 3; i++) G.turnX([[0, 0.006], [0.0045, 0.005], [0.006, 0]], 12, { color: [0xc2301c, 0x2f9a50, 0xd2a01f][i], at: (p) => at0([s * (w / 2 + 0.024) + p[1], 0.024 - i * 0.026 + p[2], p[0] + 0.004]) }); }
    this.display = new Live(d, 640, 400); put(quad(w, h, 0.0085, at0), new Material({ color: 0x0a0a0a, roughness: 0.14, emissive: 0xffffff, emissiveMap: this.display.tex, emissiveIntensity: 1.2 }), this.root, { fixed: false });
    const rep = (p: V3): V3 => add([DX, Y(1.040), 0.47], qRot(qMul(FACE, qAxis([1, 0, 0], -0.10)), p)); P.round([0, 0, -0.012], [0.166, 0.030, 0.026], 0.007, { color: 0x0e0f11, at: rep }); P.box([0, -0.022, -0.012], [0.03, 0.03, 0.012], { color: 0x0e0f11, at: rep }); this.repeater = new Live(d, 512, 80); put(quad(0.154, 0.024, 0.0055, rep), new Material({ color: 0x0a0a0a, roughness: 0.2, emissive: 0xffffff, emissiveMap: this.repeater.tex, emissiveIntensity: 1.6 }), this.root, { fixed: false });
    // the middle: two vents, a row of switches, sixteen keys
    const cq = qMul(qMul(FACE, qAxis([0, 1, 0], 0.10)), qAxis([1, 0, 0], -0.16)), con = (p: V3): V3 => add([-0.005, Y(0.830), 0.455], qRot(cq, p));
    P.round([0, -0.020, -0.045], [0.255, 0.330, 0.10], 0.018, { color: SHELL, at: con });
    const vent = (x: number, y: number, ww: number, hh: number, f: (p: V3) => V3) => { P.round([x, y, 0.004], [ww + 0.014, hh + 0.014, 0.012], 0.006, { color: 0x15161a, at: f }); P.box([x, y, 0.0105], [ww, hh, 0.003], { color: 0x030304, at: f }); for (let i = 0; i < 5; i++) P.box([x, y - hh / 2 + (i + 0.5) * hh / 5, 0.0125], [ww, 0.0035, 0.007], { color: 0x4a4e54, at: f }); for (let i = -1; i <= 1; i++) P.box([x + i * ww * 0.28, y, 0.0120], [0.003, hh, 0.005], { color: 0x2a2d31, at: f }); P.round([x, y, 0.017], [0.014, 0.012, 0.006], 0.003, { color: 0x2f3135, at: f }); };
    if (D.panel) {
      // a closed cap, and under it one carbon plate: knobs with bright rings, breakers, toggles, the guarded switch and the starter in its red frame
      P.round([0, 0.092, 0.002], [0.236, 0.090, 0.018], 0.012, { color: 0x2b2d31, at: con }); K.round([0, -0.066, 0.001], [0.232, 0.222, 0.016], 0.010, { color: 0xffffff, at: con }); for (const x of [-0.106, 0.106]) for (const y of [-0.166, 0.034]) M.turnX([[0, 0.004], [0.004, 0.003], [0.005, 0]], 10, { color: GREY, at: (p) => con([x + p[1], y + p[2], p[0] + 0.009]) });
      const kn = (x: number, y: number, r: number, turn: number, ring: number) => { knob(x, y, r, 0x141517, turn, P, (p) => con([p[0], p[1], p[2] + 0.006])); M.turnX([[r * 1.22, 0.002], [r * 1.22, 0.007], [r * 1.42, 0.006], [r * 1.45, 0]], 26, { color: ring, at: (p) => con([x + p[1], y + p[2], p[0] + 0.009]) }); }, lab: [string, number, number][] = [['FAN', -0.078, 0.004], ['FIRE', 0, 0.004], ['LAMPS', 0.078, 0.004], ['WASH', -0.078, -0.144], ['START', -0.070, -0.160], ['MAP', 0.076, -0.158]];
      kn(-0.078, 0.022, 0.0085, -0.7, 0x9b9ea3); P.round([0, 0.022, 0.012], [0.030, 0.034, 0.010], 0.003, { color: 0x0a0b0c, at: con }); G.round([0, 0.024, 0.020], [0.019, 0.025, 0.012], 0.004, { color: 0xd02a1c, at: con }); kn(0.078, 0.022, 0.0085, 0.5, 0x9b9ea3);
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { const x = -0.078 + i * 0.052, y = -0.022 - j * 0.036; if (i === 3) { kn(0.080, y, 0.0085, j * 1.2 - 1, 0x9b9ea3); continue; } M.turnX([[0.0072, 0], [0.0072, 0.005], [0.004, 0.006]], 12, { color: 0x9b9ea3, at: (p) => con([x + p[1], y + p[2], p[0] + 0.009]) }); M.tube([[x, y, 0.012], [x, y + ((i + j) % 3 ? -0.008 : 0.008), 0.031]], 0.003, { color: 0xd5d7da, at: con }, 8); lab.push([[['PUMP', 'FUEL', 'IGN'], ['ALS', 'DIFF', 'PODS'], ['WIPER', 'HEAT', 'HORN']][j][i], x, y - 0.0165]); }
      for (const [x, y, ww, hh] of [[-0.070, -0.121, 0.050, 0.004], [-0.070, -0.153, 0.050, 0.004], [-0.095, -0.137, 0.004, 0.036], [-0.045, -0.137, 0.004, 0.036]]) G.box([x, y, 0.0105], [ww, hh, 0.004], { color: 0xd02a1c, at: con }); G.turnX([[0, 0.013], [0.009, 0.012], [0.0105, 0.007], [0.0105, 0]], 20, { color: 0x1b1d20, at: (p) => con([-0.070 + p[1], -0.137 + p[2], p[0] + 0.008]) }); kn(0.060, -0.134, 0.0150, -0.4, 0xc4c7ca); for (const [x, col] of [[-0.012, 0x2f9a50], [0.012, 0xd2a01f]] as const) G.turnX([[0, 0.006], [0.004, 0.005], [0.0055, 0]], 12, { color: col, at: (p) => con([x + p[1], -0.137 + p[2], p[0] + 0.009]) });
      const text = painted(d, 512, 490, (c) => { c.clearRect(0, 0, 512, 490); c.textAlign = 'center'; c.fillStyle = 'rgba(236,236,230,.95)'; c.font = '700 15px Bahnschrift, Arial'; for (const [s, x, y] of lab) c.fillText(s, 256 + (x / 0.232) * 512, 245 - ((y + 0.066) / 0.222) * 490 + 5); });
      put(quad(0.232, 0.222, 0.0102, (p) => con([p[0], p[1] - 0.066, p[2]])), new Material({ color: 0xffffff, map: text, alphaCutoff: 0.35, roughness: 0.7 }), this.root, { fixed: false, fine: true });
    } else {
    for (const s of [1, -1]) vent(s * 0.060, 0.098, 0.100, 0.066, con); P.round([0, 0.038, 0.004], [0.226, 0.026, 0.010], 0.005, { color: 0x15161a, at: con }); for (let i = 0; i < 5; i++) { P.round([-0.088 + i * 0.044, 0.038, 0.010], [0.036, 0.017, 0.007], 0.003, { color: 0x24262a, at: con }); G.box([-0.088 + i * 0.044, 0.041, 0.0145], [0.012, 0.003, 0.001], { color: i === 2 ? 0xc03020 : 0x8a8d90, at: con }); }
    P.round([0, -0.068, 0.006], [0.196, 0.158, 0.016], 0.008, { color: 0x0f1012, at: con }); const KEYS = [0x2f9a50, 0x2f9a50, 0xc2301c, 0xc2301c, 0x2f6fc0, 0xd2a01f, 0xd2a01f, 0x7a3fb0, 0x2f6fc0, 0x2f6fc0, 0xd8dadb, 0xd8dadb, 0x1fa0a8, 0xd06a1c, 0xd06a1c, 0xc2301c]; KEYS.forEach((col, i) => { const x = -0.069 + (i % 4) * 0.046, y = -0.014 - Math.floor(i / 4) * 0.036; P.round([x, y, 0.016], [0.037, 0.028, 0.010], 0.005, { color: 0x1d1f23, at: con }); G.round([x, y, 0.020], [0.024, 0.017, 0.006], 0.003, { color: col, at: con }); });
    const text = painted(d, 512, 412, (c) => { c.clearRect(0, 0, 512, 412); c.textAlign = 'center'; c.fillStyle = 'rgba(248,248,244,.95)'; c.font = '700 19px Bahnschrift, Arial'; ['IGN', 'FUEL', 'KILL', 'FIRE', 'ALS', 'MAP', 'DIFF', 'NOTE', 'RAIN', 'ROAD', 'LAMP', 'POD', 'WASH', 'FAN', 'PUMP', 'START'].forEach((k, i) => { c.fillStyle = i === 10 || i === 11 ? '#16181b' : 'rgba(248,248,244,.95)'; c.fillText(k, 76 + (i % 4) * 120, 66 + Math.floor(i / 4) * 94); }); });
    put(quad(0.196, 0.158, 0.0245, (p) => con([p[0], p[1] - 0.068, p[2]])), new Material({ color: 0xffffff, map: text, alphaCutoff: 0.35, roughness: 0.6 }), this.root, { fixed: false, fine: true });
    for (let i = 0; i < 3; i++) knob(-0.066 + i * 0.066, -0.166, 0.0135, [0x1a1b1e, 0x204b78, 0x1a1b1e][i], i * 1.1 - 1.0, P, con);
    }
    // glovebox lid, vents at the ends, light switch by the door
    P.add(sheet(16, 6, (u, v) => { const p = dash(lerp(-0.20, -0.60, u), lerp(0.70, 0.93, v)); return [p[0], p[1], p[2] - 0.006]; }, true), { color: 0x42454a, angle: 60 }); { const p = dash(-0.40, 0.74); M.round([p[0], p[1], p[2] - 0.010], [0.075, 0.020, 0.010], 0.005, { color: 0x202226 }); }
    for (const x of [0.650, -0.650]) { const p = dash(x, 0.66), f = (o: V3): V3 => add([p[0], p[1] - 0.012, p[2] - 0.004], qRot(FACE, o)); vent(0, 0, 0.088, 0.066, f); if (x > 0) { const p2 = dash(x, 0.84), g = (o: V3): V3 => add([p2[0], p2[1], p2[2] - 0.006], qRot(FACE, o)); knob(0, 0, 0.018, 0x1a1b1e, 0.6, P, g); } }
    // a small box on the tunnel: three lit buttons and breakers
    const bx = (p: V3): V3 => add([0.03, Y(0.585), 0.34], qRot(qMul(FACE, qAxis([1, 0, 0], -0.75)), p)); P.round([0, 0, -0.020], [0.150, 0.080, 0.05], 0.008, { color: 0x1a1b1e, at: bx }); [0xc2301c, 0x2f9a50, 0xc2301c].forEach((col, i) => { M.turnX([[0.0125, 0.004], [0.0125, 0.009], [0.0095, 0.010]], 18, { color: 0x9b9ea3, at: (p) => bx([-0.044 + i * 0.044 + p[1], 0.012 + p[2], p[0]]) }); G.turnX([[0, 0.013], [0.008, 0.012], [0.0095, 0.008]], 18, { color: col, at: (p) => bx([-0.044 + i * 0.044 + p[1], 0.012 + p[2], p[0]]) }); }); for (let i = 0; i < 5; i++) P.turnX([[0, 0.012], [0.004, 0.011], [0.005, 0.004]], 10, { color: 0x4a4d52, at: (p) => bx([-0.052 + i * 0.026 + p[1], -0.022 + p[2], p[0]]) });
  }
  private aux: Live | null = null; private auxFace: OffscreenCanvas | null = null;
  /** Three drilled spokes and a round suede rim. */
  private plainWheel(put: (g: Geometry, m: Material, to?: Group) => Mesh, suede: Material, metal: Material, satin: Material) {
    const R0 = 0.178, rim = new Builder(), sp = new Builder(), hub = new Builder(); rim.add(PolyMesh.sweep(Array.from({ length: 14 }, (_, k) => { const a = (k / 14) * Math.PI * 2; return [Math.cos(a) * 0.0155, Math.sin(a) * 0.0165] as [number, number]; }), Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return [Math.sin(a) * R0, Math.cos(a) * R0, 0.012] as V3; }), { closed: true }).orient(), { color: 0x232221, angle: 70 });
    for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI]) { const s = Math.sin(a), c = Math.cos(a), f = (p: V3): V3 => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2] + 0.014 * smoothstep(0.04, 0.17, p[1])]; sp.add(PolyMesh.prism([[-0.021, 0.025], [-0.026, 0.06], [-0.019, 0.12], [-0.021, 0.172], [0.021, 0.172], [0.019, 0.12], [0.026, 0.06], [0.021, 0.025]], -0.002, 0.004).orient(), { color: CLASSIC ? 0x9a9ea2 : 0x4b4e52, angle: 20, at: f }); for (const y of [0.075, 0.105, 0.135]) hub.add(PolyMesh.prism(Array.from({ length: 20 }, (_, i) => { const t = (i / 20) * Math.PI * 2; return [Math.cos(t) * 0.0082, Math.sin(t) * 0.0082] as [number, number]; }), -0.003, 0.0062).orient(), { color: 0x060607, angle: 20, at: (p) => f([p[0], y + p[1], p[2]]) }); }
    hub.turnX([[0, 0.030], [0.022, 0.029], [0.030, 0.024], [0.032, 0.010], [0.050, 0.006], [0.052, -0.004]], 34, { color: 0x141517, at: (p) => [p[1], p[2], p[0]] }); hub.turnX([[0, 0.0315], [0.013, 0.031], [0.014, 0.029]], 24, { color: ROAD || CLASSIC ? 0x3a3c40 : 0xd6a21c, at: (p) => [p[1], p[2], p[0]] }); if (ROAD) rim.add(PolyMesh.sweep(Array.from({ length: 14 }, (_, k) => { const a = (k / 14) * Math.PI * 2; return [Math.cos(a) * 0.0163, Math.sin(a) * 0.0173] as [number, number]; }), Array.from({ length: 5 }, (_, i) => { const a = (i / 4 - 0.5) * 0.13; return [Math.sin(a) * R0, Math.cos(a) * R0, 0.012] as V3; })).orient(), { color: 0xe2c21a, angle: 70 }); hub.tube([[0, 0, 0.0], [0, 0, -0.12]], 0.028, { color: 0x1a1b1d }, 18); for (const s of [1, -1]) hub.tube([[s * 0.03, 0.01, -0.06], [s * 0.15, 0.035, -0.045]], 0.0055, { color: 0x111214 }, 8);
    put(rim.geometry(), suede, this.wheel); put(sp.geometry(), metal, this.wheel); put(hub.geometry(), satin, this.wheel);
  }

  private draw(car: Car | null, live: CabinLive | null) {
    if (this.face) { drawCluster(this.display.c, this.face, car); this.display.send(); if (this.aux) { drawAux(this.aux.c, this.auxFace!, car); this.aux.send(); } this.page(live); return; }
    const c = this.display.c, W = 640, H = 400, rpm = car?.rpm ?? 0, font = (n: number, w = 700) => { c.font = `${w} ${n}px Bahnschrift, "Roboto Condensed", Arial`; }; c.fillStyle = '#04070a'; c.fillRect(0, 0, W, H);
    // shift lights
    const on = clamp((rpm - 4600) / 2500, 0, 1) * 10, flash = rpm > 7250 && Math.floor(performance.now() / 60) % 2 === 0; for (let i = 0; i < 10; i++) { c.beginPath(); c.arc(95 + i * 50, 26, 12, 0, 7); c.fillStyle = flash ? '#4aa0ff' : i < on ? (i < 4 ? '#2fe06a' : i < 7 ? '#ffd02e' : '#ff3524') : '#15191d'; c.fill(); }
    { const q = this.repeater!.c; q.fillStyle = '#030506'; q.fillRect(0, 0, 512, 80); for (let i = 0; i < 10; i++) { q.beginPath(); q.arc((i < 5 ? 26 : 112) + i * 41, 40, 15, 0, 7); q.fillStyle = flash ? '#4aa0ff' : i < on ? (i < 4 ? '#2fe06a' : i < 7 ? '#ffd02e' : '#ff3524') : '#15191d'; q.fill(); } q.fillStyle = '#fff'; q.font = '700 76px Bahnschrift, Arial'; q.textAlign = 'center'; q.fillText(car ? (car.gear < 0 ? 'R' : car.held ? '1' : String(car.gear)) : 'N', 256, 67); this.repeater!.send(); }
    // rev band
    const x0 = 30, x1 = 610, band = (k: number, col: string) => { c.beginPath(); const w = (x1 - x0) * clamp(k, 0, 1), top = (t: number) => 112 - 44 * Math.min(1, t * 1.7); c.moveTo(x0, 132); for (let i = 0; i <= 30; i++) { const t = (i / 30) * (w / (x1 - x0)); c.lineTo(x0 + t * (x1 - x0), top(t)); } c.lineTo(x0 + w, 132); c.fillStyle = col; c.fill(); }; band(1, '#12181d'); band(rpm / 9000, rpm > 7000 ? '#ff3524' : '#f3f1ea'); c.fillStyle = '#ff3524'; c.fillRect(x0 + ((x1 - x0) * SPEC.redline) / 9000, 136, ((x1 - x0) * (9000 - SPEC.redline)) / 9000, 5); font(18, 400); c.fillStyle = '#9fa8ad'; c.textAlign = 'center'; for (let i = 1; i < 9; i++) c.fillText(String(i), x0 + ((x1 - x0) * i) / 9, 156);
    font(190); c.fillStyle = '#ffffff'; c.fillText(car ? (car.held ? '1' : car.gear < 0 ? 'R' : String(car.gear)) : 'N', W / 2, 330);
    c.textAlign = 'left'; font(84); c.fillText(car ? String(Math.round(car.kmh)) : '0', 34, 262); font(22, 400); c.fillStyle = '#9fa8ad'; c.fillText('km/h', 36, 292); c.textAlign = 'right'; const t = live?.time ?? 0; font(50); c.fillStyle = '#fff'; c.fillText(`${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`, 610, 238); if (live?.delta != null) { font(38); c.fillStyle = live.delta < 0 ? '#3fe07a' : '#ff5a40'; c.fillText((live.delta < 0 ? '−' : '+') + Math.abs(live.delta).toFixed(2), 610, 284); }
    c.fillStyle = '#12181d'; c.fillRect(0, 352, W, 48); font(22, 400); c.fillStyle = '#ff8a2a'; c.textAlign = 'left'; c.fillText(`TURBO ${((car?.boost ?? 0) * 1.6).toFixed(1)} bar`, 34, 384); c.textAlign = 'right'; const water = car?.damage.water ?? 88, hot = water > 108, hurt = (car?.damage.engine ?? 0) > 0.12; c.fillStyle = hot || hurt ? '#ff3524' : '#7fd49b'; c.fillText(hurt && !hot ? 'ENGINE' : `WATER ${Math.round(water)}°`, 610, 384); this.display.send(); this.page(live);
  }
  /** The page of notes: what comes next, the current line ringed. */
  private page(live: CabinLive | null) {
    const N = live?.notes ?? [], i0 = N.findIndex((n) => n.end > (live?.s ?? 0) - 1); if (i0 === this.noteAt) return; this.noteAt = i0; const b = this.book.c, page = Math.max(0, Math.floor(Math.max(0, i0) / 5) * 5); b.fillStyle = '#f0ede2'; b.fillRect(0, 0, 640, 460); b.strokeStyle = 'rgba(90,120,170,.35)'; b.lineWidth = 1.5; for (let y = 88; y < 460; y += 80) { b.beginPath(); b.moveTo(0, y); b.lineTo(640, y); b.stroke(); } b.strokeStyle = 'rgba(200,60,50,.5)'; b.beginPath(); b.moveTo(74, 0); b.lineTo(74, 460); b.stroke();
    b.fillStyle = b.strokeStyle = '#0d1430'; b.lineJoin = 'round'; b.textAlign = 'left'; for (let i = 0; i < 5 && page + i < N.length; i++) { const n = N[page + i]; b.save(); b.translate(96, 76 + i * 80); b.rotate((noise2(page + i, 3, 5) - 0.5) * 0.02); b.font = '700 66px "Ink Free", "Segoe Print", "Comic Sans MS", cursive'; b.fillStyle = b.strokeStyle = n.kind === 'jump' || (n.kind === 'corner' && n.caution) ? '#b3210f' : '#0d1430'; b.lineWidth = 3; b.strokeText(shorthand(n), 0, 0); b.fillText(shorthand(n), 0, 0); b.restore(); if (page + i === i0) { b.strokeStyle = '#c8301c'; b.lineWidth = 7; b.beginPath(); b.ellipse(318, 54 + i * 80, 300, 42, -0.01, 0, 7); b.stroke(); } } b.font = '700 26px "Ink Free", cursive'; b.fillStyle = '#0d1430'; b.fillText(String(page / 5 + 1), 24, 445); this.book.send();
  }
}

/** Notes the way a co-driver writes them: L3 long > 80. */
function shorthand(n: PaceNote): string { const g = n.gap >= 45 ? '   ' + Math.round(n.gap / 10) * 10 : n.gap < 18 ? '  →' : ''; return n.kind === 'corner' ? `${n.caution ? '! ' : ''}${n.grade === 0 ? 'HP ' : ''}${n.dir > 0 ? 'L' : 'R'}${n.grade || ''}${n.long ? ' long' : ''}${g}` : n.kind === 'finish' ? 'FINISH' : (n.kind === 'jump' ? '!! JUMP' : '/ crest') + g; }

/**
 * Darken what the cabin hides from the sky and let dust settle on what faces up. Casting rays from every vertex against every triangle takes most of a minute, so the cabin is first turned into a
 * grid of 3 cm cells; light is worked out once per open cell next to a surface (towards six sides) and the vertices read it from there.
 */
/* `guests` are lit by the cabin but throw no shade on it: they are not always there. */
function shade(geos: Geometry[], guests: Geometry[] = []) {
  const H = 0.06, REACH = 2.6, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const g of geos) for (let i = 0; i < g.positions.length; i++) { const k = i % 3, v = g.positions[i]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  for (let k = 0; k < 3; k++) lo[k] -= H * 3; const n = [0, 1, 2].map((k) => Math.ceil((hi[k] + H * 3 - lo[k]) / H)), [nx, ny, nz] = n, full = new Uint8Array(nx * ny * nz), done = new Uint8Array(nx * ny * nz), light = new Float32Array(nx * ny * nz * 6), at3 = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  for (const g of geos) { const P = g.positions, I = g.indices; for (let i = 0; i < I.length; i += 3) {
    const p = I[i] * 3, q = I[i + 1] * 3, r = I[i + 2] * 3, e = [P[q] - P[p], P[q + 1] - P[p + 1], P[q + 2] - P[p + 2]], d = [P[r] - P[p], P[r + 1] - P[p + 1], P[r + 2] - P[p + 2]], m = Math.max(1, Math.ceil(Math.max(Math.hypot(...e), Math.hypot(...d), Math.hypot(e[0] - d[0], e[1] - d[1], e[2] - d[2])) / (H * 0.7)));
    for (let u = 0; u <= m; u++) for (let v = 0; v <= m - u; v++) full[at3(Math.floor((P[p] + (e[0] * u + d[0] * v) / m - lo[0]) / H), Math.floor((P[p + 1] + (e[1] * u + d[1] * v) / m - lo[1]) / H), Math.floor((P[p + 2] + (e[2] * u + d[2] * v) / m - lo[2]) / H))] = 1;
  } }
  const DIRS: V3[] = Array.from({ length: 40 }, (_, i) => { const y = 1 - (2 * i + 1) / 40, a = i * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; }), STEPS = Math.ceil(REACH / H);
  const solve = (x: number, y: number, z: number, o: number) => {
    done[o] = 1; const sum = [0, 0, 0, 0, 0, 0], all = [0, 0, 0, 0, 0, 0];
    for (const d of DIRS) { let open = 1; for (let t = 1; t <= STEPS; t++) { const a = Math.floor(x + 0.5 + d[0] * t), b = Math.floor(y + 0.5 + d[1] * t), c = Math.floor(z + 0.5 + d[2] * t); if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) break; if (full[at3(a, b, c)]) { open = (t / STEPS) ** 1.5; break; } } for (let k = 0; k < 3; k++) { const s = d[k] > 0 ? k * 2 : k * 2 + 1, w = Math.abs(d[k]); sum[s] += w * open; all[s] += w; } }
    for (let k = 0; k < 6; k++) light[o * 6 + k] = sum[k] / all[k];
  };
  for (const g of [...geos, ...guests]) { const P = g.positions, N = g.normals, c = g.colors!; for (let i = 0; i < P.length / 3; i++) {
    const nn: V3 = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], w3 = nn.map((v) => v * v), side = nn.map((v, k) => (v > 0 ? k * 2 : k * 2 + 1)), g3 = nn.map((v, k) => (P[i * 3 + k] + v * H * 1.6 - lo[k]) / H - 0.5), b3 = g3.map(Math.floor); let sum = 0, all = 0;
    for (let q = 0; q < 8; q++) { const x = b3[0] + (q & 1), y = b3[1] + ((q >> 1) & 1), z = b3[2] + (q >> 2); if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue; const o = at3(x, y, z); if (full[o]) continue; const w = (1 - Math.abs(g3[0] - x)) * (1 - Math.abs(g3[1] - y)) * (1 - Math.abs(g3[2] - z)); if (w <= 0) continue; if (!done[o]) solve(x, y, z, o); sum += w * (w3[0] * light[o * 6 + side[0]] + w3[1] * light[o * 6 + side[1]] + w3[2] * light[o * 6 + side[2]]); all += w; }
    const k = all > 0.02 ? sum / all : 0.25, x = P[i * 3], z = P[i * 3 + 2], lit = 0.24 + 0.76 * Math.pow(k, 0.85), dust = smoothstep(0.55, 0.95, nn[1]) * clamp(0.2 + 0.6 * (fbm2(x * 3, z * 3, 3, 21) - 0.35) + 0.12 * noise2(x * 22, z * 22, 22), 0, 0.4); [112, 98, 80].forEach((v, q) => { c[i * 4 + q] = clamp(lerp(c[i * 4 + q], v, dust) * lit, 0, 255); });
  } }
}

/** Mud on the windscreen: thick where the wipers never go, thin arcs where they do, a ridge pushed up along the edge of each sweep. Alpha carries the thickness. */
const GRIME = PLACE.snow ? [150, 160, 174] : PLACE.id === 'marabou' ? [150, 92, 62] : [116, 96, 72];
function mudOnGlass(d: GPUDevice): Texture {
  const W = 1024, H = 576, px = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = (i / W - 0.5) * 1.5, u = (1 - j / H) * TALL, big = fbm2(x * 5 + 9, u * 5, 4, 31), fine = fbm2(x * 40, u * 40 + 7, 3, 32); let clean = 0, ridge = 0, arc = 0;
    for (const w of WIPERS) { const dx = x - w.x, dy = u - 0.015, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), wob = 0.010 * (fbm2(a * 6, w.x * 9, 3, 33) - 0.5), inR = Math.min(w.r - r + wob, r - w.r * 0.30), inA = Math.min(a - w.a0 + 0.06, w.a1 - a) * r, e = Math.min(inR, inA); clean = Math.max(clean, smoothstep(-0.004, 0.012, e)); ridge = Math.max(ridge, Math.exp(-((e + 0.006) ** 2) / 0.00009)); if (e > 0) arc = Math.max(arc, smoothstep(0.60, 0.86, tnoise(0.5, r, 190, 34)) * (0.4 + 0.6 * noise2(a * 5, r * 30, 35))); }
    const wx = x + 0.030 * (fbm2(x * 24, u * 24, 3, 51) - 0.5) + 0.010 * (fine - 0.5), wu = u + 0.045 * (fbm2(x * 20 + 5, u * 20, 3, 52) - 0.5); let drop = 0; for (const [cell, seed, need] of [[22, 41, 0.16], [60, 42, 0.30], [140, 43, 0.40]]) { const cx = Math.floor(wx * cell), cy = Math.floor(wu * cell); if (noise2(cx * 1.37, cy * 2.11, seed) < need) { const ox = 0.3 + 0.4 * noise2(cx * 3.1, cy * 1.7, seed + 9), oy = 0.3 + 0.4 * noise2(cx * 2.3, cy * 4.7, seed + 8), run = 0.55 + 0.45 * noise2(cx, cy, seed + 7); drop = Math.max(drop, smoothstep(0.34, 0.2, Math.hypot(wx * cell - cx - ox, (wu * cell - cy - oy) * run))); } }
    const rim = smoothstep(0.12, 0.0, u) * 0.35, dirty = clamp(0.16 + 0.75 * smoothstep(0.46, 0.75, big) * (0.6 + 0.6 * fine) + rim + drop * 0.6, 0, 0.92), wiped = 0.035 + 0.20 * arc + 0.10 * smoothstep(0.6, 0.8, big), a = lerp(dirty, wiped, clean) + ridge * 0.38 * (1 - 0.4 * clean) * (0.4 + fine), t = 0.8 + 0.5 * (fine - 0.5), o = (j * W + i) * 4; px[o] = GRIME[0] * t; px[o + 1] = GRIME[1] * t; px[o + 2] = GRIME[2] * t; px[o + 3] = clamp(a, 0, 0.95) * 255;
  }
  return Texture.fromPixels(d, W, H, px);
}
