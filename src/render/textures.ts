import { Texture } from 'idev-engine';
import { clamp, hash2, lerp, rng, smoothstep } from '../core/math';

/**
 * Ground, wood and foliage textures made in code: a height field is painted first (stones, needles, twigs are splatted one by one, like scattering them on a tray), then colour, normals, cavity
 * shading and roughness are derived from it, so everything lines up the way a scanned material does. All tile.
 */
export interface Surf { n: number; h: Float32Array; rgb: Float32Array; rough: Float32Array }

const wrap = (i: number, n: number) => ((i % n) + n) % n;
/** Tileable value noise; `p` = cells across the tile. */
export function tnoise(x: number, y: number, p: number, s: number): number {
  x *= p; y *= p; const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), a0 = wrap(xi, p), a1 = wrap(xi + 1, p), b0 = wrap(yi, p), b1 = wrap(yi + 1, p);
  const a = hash2(a0, b0, s), b = hash2(a1, b0, s), c = hash2(a0, b1, s), d = hash2(a1, b1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function tfbm(x: number, y: number, p: number, oct: number, s: number): number { let v = 0, a = 0.5, t = 0; for (let i = 0; i < oct; i++) { v += tnoise(x, y, p << i, s + i * 13) * a; t += a; a *= 0.55; } return v / t; }

const hex = (c: number): [number, number, number] => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
function blank(n: number, f: (u: number, v: number) => { h: number; c: [number, number, number]; r: number }): Surf {
  const s: Surf = { n, h: new Float32Array(n * n), rgb: new Float32Array(n * n * 3), rough: new Float32Array(n * n) };
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const q = f(x / n, y / n); s.h[i] = q.h; s.rgb[i * 3] = q.c[0]; s.rgb[i * 3 + 1] = q.c[1]; s.rgb[i * 3 + 2] = q.c[2]; s.rough[i] = q.r; }
  return s;
}
/** Drop one lumpy stone (radius in pixels, half buried). */
function stone(s: Surf, rand: () => number, r: number, pal: [number, number, number][], sink: number, hk = 0.62) {
  const n = s.n, cx = rand() * n, cy = rand() * n, a = rand() * 6.28, el = 0.6 + rand() * 0.4, ca = Math.cos(a), sa = Math.sin(a), p1 = rand() * 6.28, p2 = rand() * 6.28, c = pal[Math.floor(rand() * pal.length)], tone = 0.75 + rand() * 0.45;
  const R = Math.ceil(r * 1.25), tx = (rand() - 0.5) * 0.5, ty = (rand() - 0.5) * 0.5, base = s.h[wrap(Math.round(cy), n) * n + wrap(Math.round(cx), n)];
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const u = (i * ca + j * sa) / r, v = (-i * sa + j * ca) / (r * el), th = Math.atan2(v, u), edge = 1 + 0.11 * Math.sin(th * 3 + p1) + 0.07 * Math.sin(th * 5 + p2), q = Math.hypot(u, v) / edge;
    if (q >= 1) continue;
    const dome = Math.min(0.78, Math.sqrt(1 - q * q)) + (u * tx + v * ty) * 0.35, k = wrap(Math.round(cy) + j, n) * n + wrap(Math.round(cx) + i, n), h = base + r * (dome * hk - sink);
    if (h <= s.h[k]) continue;
    const g = tone * (0.9 + 0.2 * hash2(k % n, (k / n) | 0, 5)) * (0.72 + 0.28 * smoothstep(1, 0.7, q));
    s.h[k] = h; s.rgb[k * 3] = c[0] * g; s.rgb[k * 3 + 1] = c[1] * g; s.rgb[k * 3 + 2] = c[2] * g; s.rough[k] = 0.82;
  }
}
/** Lay one thin strand (a needle, a twig, a dead grass blade). */
function strand(s: Surf, rand: () => number, L: number, w: number, pal: [number, number, number][], lift: number) {
  const n = s.n; let x = rand() * n, y = rand() * n, a = rand() * 6.28; const bend = (rand() - 0.5) * 0.06, c = pal[Math.floor(rand() * pal.length)], t = 0.7 + rand() * 0.5, b = s.h[wrap(Math.round(y), n) * n + wrap(Math.round(x), n)] + lift;
  for (let d = 0; d < L; d += 0.6) {
    x += Math.cos(a) * 0.6; y += Math.sin(a) * 0.6; a += bend;
    for (let q = -w; q <= w; q += 0.6) { const k = wrap(Math.round(y + Math.cos(a) * q), n) * n + wrap(Math.round(x - Math.sin(a) * q), n), h = b + (w - Math.abs(q)) * 0.6; if (h > s.h[k]) { s.h[k] = h; const e = t * (1 - 0.25 * Math.abs(q) / (w + 0.01)); s.rgb[k * 3] = c[0] * e; s.rgb[k * 3 + 1] = c[1] * e; s.rgb[k * 3 + 2] = c[2] * e; } }
  }
}
function blur(a: Float32Array, n: number, r: number): Float32Array {
  const t = new Float32Array(n * n), o = new Float32Array(n * n), w = 2 * r + 1;
  for (let y = 0; y < n; y++) { let s = 0; for (let i = -r; i <= r; i++) s += a[y * n + wrap(i, n)]; for (let x = 0; x < n; x++) { t[y * n + x] = s / w; s += a[y * n + wrap(x + r + 1, n)] - a[y * n + wrap(x - r, n)]; } }
  for (let x = 0; x < n; x++) { let s = 0; for (let i = -r; i <= r; i++) s += t[wrap(i, n) * n + x]; for (let y = 0; y < n; y++) { o[y * n + x] = s / w; s += t[wrap(y + r + 1, n) * n + x] - t[wrap(y - r, n) * n + x]; } }
  return o;
}
/** Darken cavities and lighten what stands proud. */
function cavity(s: Surf, r: number, k: number) { const b = blur(s.h, s.n, r); for (let i = 0; i < s.h.length; i++) { const e = clamp(1 + (s.h[i] - b[i]) * k, 0.38, 1.22); s.rgb[i * 3] *= e; s.rgb[i * 3 + 1] *= e; s.rgb[i * 3 + 2] *= e; } }
const byte = (v: number) => clamp(Math.round(v * 255), 0, 255);

export function albedoPixels(s: Surf, alpha?: (i: number) => number): Uint8Array { const o = new Uint8Array(s.n * s.n * 4); for (let i = 0; i < s.n * s.n; i++) { o[i * 4] = byte(s.rgb[i * 3]); o[i * 4 + 1] = byte(s.rgb[i * 3 + 1]); o[i * 4 + 2] = byte(s.rgb[i * 3 + 2]); o[i * 4 + 3] = alpha ? byte(alpha(i)) : 255; } return o; }
export function normalPixels(s: Surf, k: number): Uint8Array {
  const n = s.n, o = new Uint8Array(n * n * 4), h = s.h;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, dx = (h[y * n + wrap(x + 1, n)] - h[y * n + wrap(x - 1, n)]) * k, dy = (h[wrap(y + 1, n) * n + x] - h[wrap(y - 1, n) * n + x]) * k, l = Math.hypot(dx, dy, 1); o[i * 4] = byte(-dx / l * 0.5 + 0.5); o[i * 4 + 1] = byte(-dy / l * 0.5 + 0.5); o[i * 4 + 2] = byte(1 / l * 0.5 + 0.5); o[i * 4 + 3] = 255; }
  return o;
}
export function roughPixels(s: Surf): Uint8Array { const o = new Uint8Array(s.n * s.n * 4); for (let i = 0; i < s.n * s.n; i++) { o[i * 4] = 255; o[i * 4 + 1] = byte(s.rough[i]); o[i * 4 + 2] = 0; o[i * 4 + 3] = 255; } return o; }
export function upload(d: GPUDevice, s: Surf, normalK: number) {
  return { map: Texture.fromPixels(d, s.n, s.n, albedoPixels(s)), normalMap: Texture.fromPixels(d, s.n, s.n, normalPixels(s, normalK), { srgb: false }), metalnessRoughnessMap: Texture.fromPixels(d, s.n, s.n, roughPixels(s), { srgb: false }) };
}

const STONES = [0x8d867b, 0x766f66, 0x9c9488, 0x6b6156, 0x857663, 0x5e5a55, 0xa59d92].map(hex), DAMP = STONES;
/** Forest-road gravel: damp brown fines with stones of every size. `dens` scales the stone count for other resolutions. */
const PALE = [0xb9ad98, 0xa59a86, 0xcabfa9, 0x968a76, 0xb3a184, 0x8d857a, 0xd2c8b4].map(hex);
/** Laterite: earth the colour of brick, with stones that have taken it on. */
const RED = [0xb07a5c, 0x94583e, 0xc49a7c, 0x7a4632, 0xa58068, 0x8c6652, 0xb88a6c].map(hex);
export function gravel(n: number, seed = 1, tone?: 'pale' | 'red'): Surf {
  const k = n / 1024, red = tone === 'red', STONES = red ? RED : tone ? PALE : DAMP, a = hex(red ? 0x96583c : tone ? 0x9d8b6c : 0x6a5844), b = hex(red ? 0x6e3e2a : tone ? 0x7c6c52 : 0x4c3e30), c = hex(red ? 0xae7656 : tone ? 0xb3a282 : 0x837159);
  const s = blank(n, (u, v) => { const f = tfbm(u, v, 5, 6, seed), g = tfbm(u, v, 24, 4, seed + 40), t = clamp(f * 1.5 - 0.25, 0, 1), m = clamp(g * 1.6 - 0.5, 0, 1); return { h: (f * 16 + g * 7) * k, c: [0, 1, 2].map((i) => lerp(lerp(b[i], a[i], t), c[i], m * 0.55)) as [number, number, number], r: 0.8 + 0.16 * g }; });
  const r = rng(seed * 31 + 5);
  for (let i = 0; i < 15000; i++) stone(s, r, (1.2 + r() * 1.8) * k, STONES, 0.2, 0.7);
  for (let i = 0; i < 3400; i++) stone(s, r, (2.6 + r() * 3.6) * k, STONES, 0.24);
  for (let i = 0; i < 420; i++) stone(s, r, (6 + r() * 7) * k, STONES, 0.3, 0.55);
  for (let i = 0; i < 34; i++) stone(s, r, (13 + r() * 11) * k, STONES, 0.4, 0.5);
  cavity(s, Math.max(2, Math.round(7 * k)), 0.085 / k); return s;
}
/** Forest floor: needles, twigs, moss cushions, a few stones. */
export function forestFloor(n: number, seed = 2, mossy = 0): Surf {
  const k = n / 1024, soil = hex(0x3b2d20), soil2 = hex(0x553f2a), moss = hex(0x4c5a24), moss2 = hex(0x6d7a34);
  const s = blank(n, (u, v) => { const f = tfbm(u, v, 6, 5, seed), g = tfbm(u, v, 34, 3, seed + 9), m = smoothstep(0.5 - 0.11 * mossy, 0.62 - 0.11 * mossy, tfbm(u, v, 4, 4, seed + 21)); return { h: (f * 22 + g * 8 + m * (10 + g * 22)) * k, c: [0, 1, 2].map((i) => lerp(lerp(soil[i], soil2[i], g), lerp(moss[i], moss2[i], g), m)) as [number, number, number], r: 0.93 }; });
  const r = rng(seed * 77), needles = [0x8a6238, 0x6f4a28, 0xa07a48, 0x5a3c22, 0x7a5a34].map(hex), dead = [0x9c8a5c, 0x857348].map(hex);
  for (let i = 0; i < 90; i++) stone(s, r, (4 + r() * 11) * k, STONES, 0.35, 0.5);
  for (let i = 0; i < 15000; i++) strand(s, r, (10 + r() * 14) * k, 0.55 * k, needles, 1.4 * k);
  for (let i = 0; i < 700; i++) strand(s, r, (26 + r() * 50) * k, 0.9 * k, dead, 2.2 * k);
  for (let i = 0; i < 90; i++) strand(s, r, (40 + r() * 110) * k, 2.4 * k, needles, 2 * k);
  cavity(s, Math.max(2, Math.round(6 * k)), 0.075 / k); return s;
}
export function rock(n: number, seed = 3): Surf {
  const k = n / 1024, a = hex(0x6c6a64), b = hex(0x3f3d3a), lich = hex(0x7d8460);
  const s = blank(n, (u, v) => { const w = tfbm(u, v, 4, 4, seed + 3) * 0.35, f = tfbm(u + w, v + w * 0.4, 5, 6, seed), cr = 1 - Math.abs(tfbm(u + w, v, 7, 4, seed + 60) * 2 - 1), crack = smoothstep(0.9, 1, cr), l = smoothstep(0.62, 0.72, tfbm(u, v, 9, 4, seed + 80)); return { h: (f * 60 - crack * 16) * k, c: [0, 1, 2].map((i) => lerp(lerp(b[i], a[i], clamp(f * 1.7 - 0.3, 0, 1)) * (1 - crack * 0.5), lich[i], l * 0.6)) as [number, number, number], r: 0.88 }; });
  cavity(s, Math.max(2, Math.round(9 * k)), 0.05 / k); return s;
}
/** A forest road after a week of rain: churned mud with the water standing in its hollows, some of the old gravel still showing. */
export function mudRoad(n: number, seed = 31): Surf {
  const k = n / 1024, a = hex(0x544029), b = hex(0x302317), c = hex(0x6c543a), pool = hex(0x4e3f2e);
  const s = blank(n, (u, v) => { const f = tfbm(u, v, 6, 5, seed), g = tfbm(u, v, 22, 4, seed + 40), raw = f * 0.72 + g * 0.28, low = smoothstep(0.435, 0.415, raw); return { /* water finds its level: flat where the mud lies lower */ h: Math.max(raw, 0.42) * 62 * k, c: [0, 1, 2].map((i) => lerp(lerp(lerp(b[i], a[i], clamp(f * 1.7 - 0.35, 0, 1)), c[i], clamp(g * 1.7 - 0.7, 0, 1) * 0.5), pool[i], low)) as [number, number, number], r: lerp(0.62 + 0.24 * g, 0.10, low) }; });
  const r = rng(seed * 31 + 5); for (let i = 0; i < 1500; i++) stone(s, r, (1.2 + r() * 2.2) * k, DAMP, 0.2, 0.6); for (let i = 0; i < 260; i++) stone(s, r, (3 + r() * 5) * k, DAMP, 0.24, 0.5); for (let i = 0; i < 40; i++) stone(s, r, (8 + r() * 9) * k, DAMP, 0.3, 0.45);
  cavity(s, Math.max(2, Math.round(7 * k)), 0.075 / k); return s;
}
/** Smooth wet mud with tyre-lug prints across it, as an overlay: alpha fades at both sides (u) and breaks up along the track. */
export function rutOverlay(n: number, wet: boolean, seed = 4, pale = false, red = false): { s: Surf; alpha: Float32Array } {
  const k = n / 512, a = hex(red ? 0xb06a44 : wet ? 0x3b2f24 : pale ? 0x93815f : 0x574837), b = hex(red ? 0x8a4a2e : wet ? 0x241c15 : pale ? 0x7a6a4e : 0x43362a);
  const s = blank(n, (u, v) => {
    const f = tfbm(u, v, 6, 5, seed), x = (u - 0.5) * 2, lugs = Math.max(0, Math.sin((v * 44 + Math.abs(x) * 2.6) * 6.2832)) * smoothstep(0.62, 0.42, Math.abs(x)) * smoothstep(0.4, 0.6, tfbm(u, v, 5, 3, seed + 8));
    if (wet) {
      // churned mud: lumps and pressed-in stones that stay matt, and hollows between them where the water stands and shines
      const lump = tfbm(u, v * 3, 14, 4, seed + 3), grit = tfbm(u, v * 3, 46, 2, seed + 5), stone = smoothstep(0.63, 0.70, grit), low = smoothstep(0.50, 0.36, lump) * (1 - stone), mark = lugs * 0.6 * (1 - low);
      return { h: (lump * 26 + stone * 5 - mark * 2.2) * k, c: [0, 1, 2].map((i) => lerp(lerp(b[i], a[i], clamp(lump * 1.8 - 0.4, 0, 1)) * (1 - 0.35 * low), [0.30, 0.265, 0.225][i], stone * 0.55)) as [number, number, number], r: lerp(lerp(0.86, 0.66, stone), 0.10, low) };
    }
    return { h: (f * 10 - lugs * 2.6) * k, c: [0, 1, 2].map((i) => lerp(b[i], a[i], clamp(f * 1.6 - 0.3, 0, 1)) * (1 - lugs * 0.22)) as [number, number, number], r: wet ? 0.36 + 0.45 * f : 0.72 + 0.2 * f };
  });
  const alpha = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, e = Math.abs(u - 0.5) * 2, f = tfbm(u, y / n, 8, 4, seed + 31); alpha[y * n + x] = smoothstep(0.98, 0.45, e + (f - 0.5) * 0.7) * (wet ? lerp(0.55, 0.95, smoothstep(0.30, 0.55, tfbm(u, (y / n) * 3, 9, 3, seed + 44))) : 0.35 + 0.5 * f); }
  return { s, alpha };
}
export function uploadAlpha(d: GPUDevice, o: { s: Surf; alpha: Float32Array }, normalK: number) { return { map: Texture.fromPixels(d, o.s.n, o.s.n, albedoPixels(o.s, (i) => o.alpha[i])), normalMap: Texture.fromPixels(d, o.s.n, o.s.n, normalPixels(o.s, normalK), { srgb: false }), metalnessRoughnessMap: Texture.fromPixels(d, o.s.n, o.s.n, roughPixels(o.s), { srgb: false }) }; }

/** The engine's 2 x 2 terrain atlas (grass, dirt / rock, sand), filled with OUR layers: colour relative to each layer's mean (the terrain's vertex colours carry the mean), height in alpha. */
export function terrainAtlas(layers: [Surf, Surf, Surf, Surf]): { size: number; albedo: Uint8Array; normal: Uint8Array } {
  const T = layers[0].n, P = T / 16, W = T + 2 * P, N = 2 * W, albedo = new Uint8Array(N * N * 4), normal = new Uint8Array(N * N * 4);
  layers.forEach((s, q) => {
    const ox = (q % 2) * W, oy = (q >> 1) * W, nm = normalPixels(s, q === 2 ? 0.5 : 0.75), m = [0, 0, 0]; let lo = 1e9, hi = -1e9;
    for (let i = 0; i < T * T; i++) { for (let c = 0; c < 3; c++) m[c] += s.rgb[i * 3 + c] / (T * T); lo = Math.min(lo, s.h[i]); hi = Math.max(hi, s.h[i]); }
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = wrap(y - P, T) * T + wrap(x - P, T), o = ((oy + y) * N + ox + x) * 4;
      for (let c = 0; c < 3; c++) { albedo[o + c] = byte(0.66 * s.rgb[i * 3 + c] / m[c]); normal[o + c] = nm[i * 4 + c]; }
      albedo[o + 3] = byte((s.h[i] - lo) / (hi - lo)); normal[o + 3] = 255;
    }
  });
  return { size: N, albedo, normal };
}

/** Weathered timber, grain along v. */
export function timber(n: number, seed = 6): Surf {
  const a = hex(0x6a5f52), b = hex(0x3c342b), g = hex(0x55603a);
  const s = blank(n, (u, v) => { const w = tfbm(u, v, 3, 3, seed) * 0.12, gr = tnoise(u + w, v * 0.06, 48, seed + 2) * 0.6 + tnoise(u + w, v * 0.1, 110, seed + 3) * 0.4, m = smoothstep(0.6, 0.8, tfbm(u, v, 5, 4, seed + 12)), cr = smoothstep(0.88, 0.97, tnoise(u + w, v * 0.03, 30, seed + 5)); return { h: gr * 6 - cr * 8, c: [0, 1, 2].map((i) => lerp(lerp(b[i], a[i], gr) * (1 - cr * 0.6), g[i], m * 0.45)) as [number, number, number], r: 0.9 }; });
  return s;
}

/** A conifer spray, denser and finer than the engine's own sprig: a twig with needles all round, side twigs, darker towards the stem. RGBA with alpha. */
export function needleSpray(n = 256, seed = 1): Uint8Array {
  const S = 2, N = n * S, a = new Float32Array(N * N), c = new Float32Array(N * N), r = rng(seed * 91 + 3);
  const line = (x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, tone: number) => {
    const L = Math.hypot(x1 - x0, y1 - y0) * N, steps = Math.max(2, Math.ceil(L * 1.4));
    for (let i = 0; i <= steps; i++) { const t = i / steps, x = lerp(x0, x1, t) * N, y = lerp(y0, y1, t) * N, w = lerp(w0, w1, t) * N; for (let j = -Math.ceil(w); j <= Math.ceil(w); j++) for (let k = -Math.ceil(w); k <= Math.ceil(w); k++) { if (j * j + k * k > w * w + 0.3) continue; const X = Math.round(x + k), Y = Math.round(y + j); if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const o = Y * N + X; a[o] = 1; c[o] = tone * (0.72 + 0.4 * t); } }
  };
  const twig = (x: number, y: number, ang: number, L: number, d: number) => {
    const ex = x + Math.sin(ang) * L, ey = y - Math.cos(ang) * L; line(x, y, ex, ey, 0.007 * (1 - d * 0.35), 0.003, -1);
    const m = Math.round(L * 210); for (let i = 0; i < m; i++) { const t = (i + r()) / m, px = lerp(x, ex, t), py = lerp(y, ey, t), sd = i % 2 ? 1 : -1, q = ang + sd * (0.55 + r() * 0.55), l = (0.02 + 0.012 * r()) * (1.05 - 0.5 * t * t); line(px, py, px + Math.sin(q) * l, py - Math.cos(q) * l, 0.0032, 0.0014, 0.62 + r() * 0.5); }
    if (d < 2) { const k = d === 0 ? 17 : 3; for (let i = 0; i < k; i++) { const t = 0.06 + 0.84 * (i / k) + r() * 0.03, sd = i % 2 ? 1 : -1; twig(lerp(x, ex, t), lerp(y, ey, t), ang + sd * (0.8 + r() * 0.3), L * (d === 0 ? 0.42 * (0.7 + r() * 0.5) : 0.34) * (1.08 - t * 0.8), d + 1); } }
  };
  twig(0.5, 0.99, 0, 0.9, 0);
  const o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let al = 0, g = 0, br = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (y * S + j) * N + x * S + i; if (a[k]) { al++; if (c[k] < 0) br++; else g += c[k]; } }
    const q = (y * n + x) * 4, m = Math.max(1, al - br), t = g / m, bw = al ? br / al : 0;
    o[q] = byte(lerp(0.47 * t, 0.30, bw)); o[q + 1] = byte(lerp(0.55 * t, 0.25, bw)); o[q + 2] = byte(lerp(0.37 * t, 0.19, bw)); o[q + 3] = byte(al / (S * S));
    if (!al) { o[q] = 70; o[q + 1] = 86; o[q + 2] = 48; }                                    // colour under the cut-out edge: no dark halo in the mips
  }
  return o;
}
/** One fern frond: a rib with toothed leaflets. */
export function fernFrond(n = 256, seed = 1): Uint8Array {
  const o = new Uint8Array(n * n * 4), r = rng(seed); const jit = Array.from({ length: 64 }, () => r());
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = 1 - y / n, u = x / n - 0.5, side = u < 0 ? 0 : 1, au = Math.abs(u), W = 0.47 * Math.pow(Math.sin(Math.min(1, v * 1.02 + 0.06) * Math.PI * 0.93), 0.75) * (1 - v * 0.35), K = 21, f = (v + 0.02 - au * 0.42) * K, id = Math.floor(f), fr = f - id, j = jit[(id * 2 + side + 64) % 64];
    const w = W * (0.85 + 0.2 * j), t = au / Math.max(w, 1e-3), half = 0.44 * (1 - Math.pow(t, 1.7)) * (0.86 + 0.14 * Math.sin(au * 260)), leaf = t < 1 && Math.abs(fr - 0.5) < half, rib = au < 0.008 * (1.2 - v), q = (y * n + x) * 4, tone = 0.72 + 0.3 * j + 0.15 * t - 0.25 * Math.exp(-((fr - 0.5) ** 2) * 160);
    o[q] = byte(rib ? 0.36 : 0.36 * tone); o[q + 1] = byte(rib ? 0.36 : 0.52 * tone); o[q + 2] = byte(rib ? 0.18 : 0.2 * tone); o[q + 3] = leaf || rib ? 255 : 0;
  }
  return o;
}

/** The outline of one puddle (u across, v along): ragged, soft at the rim. */
export function puddleMask(n = 256, seed = 8): Uint8Array {
  const o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x / n - 0.5) * 2, v = (y / n - 0.5) * 2, e = Math.pow(Math.abs(u), 2.4) + Math.pow(Math.abs(v), 4) + (tfbm(x / n, y / n, 6, 4, seed) - 0.5) * 0.9, q = (y * n + x) * 4; o[q] = o[q + 1] = o[q + 2] = 255; o[q + 3] = byte(smoothstep(0.9, 0.62, e)); }
  return o;
}

/** Tiling cells of jittered points: distance to the nearest and the second nearest, and which one it is. `nx`, `ny` = cells across the tile. */
function cells2(u: number, v: number, nx: number, ny: number, seed: number, jit = 0.8): [number, number, number] {
  const x = u * nx, y = v * ny, xi = Math.floor(x), yi = Math.floor(y); let a = 9, b = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = wrap(xi + i, nx), cy = wrap(yi + j, ny), d = Math.hypot(xi + i + 0.5 + (hash2(cx, cy, seed) - 0.5) * jit - x, yi + j + 0.5 + (hash2(cx, cy, seed + 7) - 0.5) * jit - y); if (d < a) { b = a; a = d; id = cy * nx + cx; } else if (d < b) b = d; }
  return [a, b, id];
}
/** Sun-bleached limestone: chipped faces at different angles, narrow cracks, rust and grey streaks. */
export function limestone(n: number, seed = 5): Surf {
  const k = n / 512, a = hex(0xbdb19c), b = hex(0x857a69), rust = hex(0xa9835a), grey = hex(0x77756f);
  const s = blank(n, (u, v) => {
    const wu = u + 0.05 * (tfbm(u, v, 5, 3, seed) - 0.5), wv = v + 0.05 * (tfbm(u, v, 5, 3, seed + 1) - 0.5), [d, e, id] = cells2(wu, wv, 5, 6, seed + 2, 0.95), [d2, e2, id2] = cells2(wu, wv, 15, 17, seed + 3, 0.95), f = tfbm(u, v, 9, 5, seed + 4), g = tfbm(u, v, 40, 3, seed + 5);
    const tilt = (hash2(id, 1, seed) - 0.5) * (wu * 5 % 1) + (hash2(id, 2, seed) - 0.5) * (wv * 6 % 1), crack = smoothstep(0.07, 0, e - d) * smoothstep(0.35, 0.6, tfbm(u, v, 6, 2, seed + 8)), chip = smoothstep(0.10, 0, e2 - d2), r = smoothstep(0.56, 0.75, tfbm(u, v, 4, 4, seed + 6)), q = smoothstep(0.52, 0.72, tfbm(u, v * 0.999, 6, 4, seed + 7));
    const tone = (0.80 + 0.22 * hash2(id2, 3, seed) + 0.26 * (g - 0.5)) * (1 - 0.55 * crack) * (1 - 0.12 * chip), t = clamp(f * 1.7 - 0.3, 0, 1);
    return { h: (hash2(id2, 4, seed) * 5 + (1 - d2) * 5 + tilt * 10 + f * 22 + g * 5 - crack * 14) * k, c: [0, 1, 2].map((i) => lerp(lerp(lerp(b[i], a[i], t), rust[i], r * 0.5), grey[i], q * 0.45) * tone) as [number, number, number], r: 0.95 };
  });
  cavity(s, Math.max(2, Math.round(8 * k)), 0.035 / k); return s;
}
/** A dry stone wall: rough field stones of every shape, chinked with small ones, tiling. */
export function rubble(n: number, seed = 8, tones = [0xc2b293, 0xb39f80, 0x9f927f, 0xcabda2, 0xa88c68, 0x8f887c]): Surf {
  const pal = tones.map(hex);
  const s = blank(n, (u, v) => {
    const wu = u + 0.028 * (tfbm(u, v, 7, 3, seed) - 0.5), wv = v + 0.034 * (tfbm(u, v, 7, 3, seed + 1) - 0.5), [d, e, id] = cells2(wu, wv, 5, 8, seed + 2, 0.72), edge = e - d, body = smoothstep(0.02, 0.24, edge), f = tfbm(u, v, 18, 4, seed + 3), c = pal[Math.floor(hash2(id, 1, seed) * pal.length)], tone = (0.78 + 0.3 * hash2(id, 2, seed) + 0.5 * (f - 0.5)) * lerp(0.42, 1, smoothstep(0, 0.13, edge));
    return { h: body * (15 + 6 * hash2(id, 3, seed)) + f * 11, c: [c[0] * tone, c[1] * tone, c[2] * tone], r: 0.95 };
  });
  cavity(s, 6, 0.03); return s;
}
/** A sprig of small leathery leaves (mastic, myrtle, wild olive), growing up from the bottom edge. */
export function leafSpray(n = 256, seed = 1): Uint8Array {
  const S = 2, N = n * S, a = new Float32Array(N * N), c = new Float32Array(N * N), r = rng(seed * 57 + 11);
  const blob = (x: number, y: number, ang: number, L: number, W: number, tone: number) => { const sn = Math.sin(ang), cs = -Math.cos(ang), R = Math.ceil(L * N * 0.6), X0 = Math.round(x * N), Y0 = Math.round(y * N); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const p = (i * sn + j * cs) / (L * N), q = (i * cs - j * sn) / (W * N); if (Math.abs(p) > 0.5 || Math.abs(q) > 0.5 * Math.sqrt(1 - 4 * p * p) * (1 - 0.5 * p)) continue; const X = X0 + i, Y = Y0 + j; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const o = Y * N + X; a[o] = 1; c[o] = tone < 0 ? -1 : tone * (0.86 + 0.28 * p + (Math.abs(q) < 0.06 ? 0.16 : 0)); } };
  const twig = (x: number, y: number, ang: number, L: number, d: number) => {
    const ex = x + Math.sin(ang) * L, ey = y - Math.cos(ang) * L; blob((x + ex) / 2, (y + ey) / 2, ang, L, 0.010 - 0.003 * d, -1);
    if (d < 2) { const k = d === 0 ? 13 : 4; for (let i = 0; i < k; i++) { const u = 0.12 + 0.86 * (i / k), sd = i % 2 ? 1 : -1; twig(lerp(x, ex, u), lerp(y, ey, u), ang + sd * (0.5 + r() * 0.5), L * (d === 0 ? 0.50 : 0.42) * (0.75 + r() * 0.4) * (1.1 - 0.55 * u), d + 1); } }
    const m = Math.round(L * 74); for (let i = 0; i < m; i++) { const u = (i + r()) / m, sd = i % 2 ? 1 : -1, l = 0.046 + 0.026 * r(), q = ang + sd * (0.5 + r() * 0.7); blob(lerp(x, ex, u) + Math.sin(q) * l * 0.5, lerp(y, ey, u) - Math.cos(q) * l * 0.5, q, l, l * 0.42, 0.55 + 0.6 * r()); }
  };
  twig(0.5, 0.99, 0, 0.84, 0);
  const o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let al = 0, g = 0, br = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (y * S + j) * N + x * S + i; if (a[k]) { al++; if (c[k] < 0) br++; else g += c[k]; } }
    const q = (y * n + x) * 4, m = Math.max(1, al - br), t = g / m, bw = al ? br / al : 0; o[q] = byte(lerp(0.52 * t, 0.32, bw)); o[q + 1] = byte(lerp(0.57 * t, 0.27, bw)); o[q + 2] = byte(lerp(0.36 * t, 0.20, bw)); o[q + 3] = byte(al / (S * S)); if (!al) { o[q] = 84; o[q + 1] = 92; o[q + 2] = 58; }
  }
  return o;
}
/** The moon as seen from Earth, lit from the side: seas, craters, a soft edge between day and night. */
export function moonDisc(n = 256): { albedo: Uint8Array } {
  const o = new Uint8Array(n * n * 4), sun = [0.80, 0.34, 0.12], l = Math.hypot(...sun);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = (x + 0.5) / n * 2 - 1, q = 1 - (y + 0.5) / n * 2, rr = Math.hypot(p, q) / 0.97, i = (y * n + x) * 4; if (rr > 1) continue; const z = Math.sqrt(1 - rr * rr), lit = smoothstep(-0.02, 0.22, (p * sun[0] + q * sun[1] + z * sun[2]) / l), u = p / (1 + z) * 0.5 + 0.5, v = q / (1 + z) * 0.5 + 0.5;
    const mare = smoothstep(0.46, 0.62, tfbm(u, v, 5, 4, 9)), [d, , id] = cells2(u, v, 11, 11, 4, 0.9), rim = smoothstep(0.05, 0, Math.abs(d - 0.16 - 0.16 * hash2(id, 5, 1))) * hash2(id, 6, 1), b = clamp((0.93 - 0.36 * mare + 0.14 * rim + 0.2 * (tfbm(u, v, 26, 3, 3) - 0.5)) * lit + 0.002, 0, 1), e = byte(smoothstep(1, 0.965, rr) * smoothstep(0.02, 0.10, lit));
    o[i] = byte(b); o[i + 1] = byte(b * 0.985); o[i + 2] = byte(b * 0.94); o[i + 3] = e;
  }
  return { albedo: o };
}

// ---------------------------------------------------------------------------------------------------- winter
/** Wind-packed snow: soft drifts, a crust with small pits. */
export function snowfield(n: number, seed = 11): Surf {
  const s = blank(n, (u, v) => { const big = tfbm(u, v, 3, 4, seed), drift = tnoise(u + 0.06 * tfbm(u, v, 4, 2, seed + 3), v * 0.5, 18, seed + 1), grain = tfbm(u, v, 60, 3, seed + 2), pit = smoothstep(0.62, 0.85, tfbm(u, v, 16, 3, seed + 4)), t = 0.86 + 0.1 * (big - 0.5) + 0.10 * (grain - 0.5); return { h: (big * 26 + drift * 2 + grain * 5 - pit * 3) * n / 512, c: [t * 0.97, t * 0.99, t * 1.03], r: 0.86 + 0.1 * grain }; });
  cavity(s, Math.round(6 * n / 512), 0.03); return s;
}
/** The road: snow rolled hard by many wheels, prints of studded treads crossing each other, crumbs on top, bluish where it is pressed to ice. */
export function packedSnow(n: number, seed = 12): Surf {
  const r = rng(seed), K = n / 1024, prints = Array.from({ length: 9 }, () => ({ x: r(), w: 0.030 + 0.014 * r(), a: 0.05 * (r() - 0.5), n: 1, p: r(), k: 0.35 + 0.65 * r(), m: 26 + Math.floor(r() * 8) }));
  const s = blank(n, (u, v) => {
    const big = tfbm(u, v, 4, 4, seed), grit = tfbm(u, v, 70, 2, seed + 1), worn = smoothstep(0.42, 0.62, tfbm(u, v, 5, 3, seed + 2)); let tread = 0, lane = 0;
    for (const q of prints) { let e = u - q.x - q.a * Math.sin(v * 6.2832); e -= Math.round(e); const z = Math.abs(e) / q.w; if (z > 1) continue; const lug = Math.sin((v * q.m + q.p + Math.abs(e) * 14) * 6.2832) > 0.1 && Math.abs(Math.abs(e) - q.w * 0.42) > q.w * 0.12 ? 1 : 0, f = q.k * smoothstep(1, 0.86, z) * smoothstep(0.35, 0.55, tfbm(u + q.p, v, 7, 2, seed + 5)); if (f > lane) { lane = f; tread = lug * f; } }
    const t = lerp(0.80, 0.66, worn * 0.75) + 0.13 * (big - 0.5) + 0.13 * (grit - 0.5) - 0.07 * lane + 0.05 * tread;
    return { h: (big * 13 + grit * 5 * (1 - 0.6 * worn) - lane * 4 + tread * 5) * K, c: [t * 0.965, t * 0.99, t * 1.035], r: lerp(0.78, 0.46, worn) + 0.12 * (grit - 0.5) - 0.08 * lane };
  });
  for (let i = 0; i < 1500; i++) stone(s, r, (1.5 + 7 * r() ** 3) * K, [[0.88, 0.90, 0.94], [0.80, 0.83, 0.88]], 0.35, 0.5);
  cavity(s, Math.round(5 * K), 0.035); return s;
}
/** The two polished tracks: grey-brown glaze with snow left in the hollows; `ice` = bare ice, dark and clear. */
export function iceOverlay(n: number, ice: boolean, seed = 14): { s: Surf; alpha: Float32Array } {
  const s = blank(n, (u, v) => {
    const f = tfbm(u, v, 5, 4, seed), scratch = tnoise(u + 0.01 * tfbm(u, v, 6, 2, seed + 2), v * 0.12, 90, seed + 3), crack = smoothstep(0.035, 0.0, Math.abs(tfbm(u, v, 6, 3, seed + 4) - 0.5)) * (ice ? 1 : 0.2), rime = smoothstep(0.55, 0.72, tfbm(u, v * 2, 12, 3, seed + 5)) * (ice ? 0.45 : 0.8), x = Math.abs(u - 0.5) * 2, lug = Math.max(0, Math.sin((v * 40 + x * 2.4) * 6.2832)) * (1 - 0.5 * f);
    const a: [number, number, number] = ice ? [0.17, 0.20, 0.235] : [0.36, 0.335, 0.315], k = 0.8 + 0.35 * f + 0.14 * (scratch - 0.5), c = a.map((q, i) => lerp(q * k, [0.70, 0.73, 0.78][i], clamp(rime + crack * 0.35 + lug * 0.10, 0, 1))) as [number, number, number];
    return { h: (f * 7 + rime * 5 + scratch * 1.2 + lug * 1.0) * n / 512, c, r: clamp(lerp(ice ? 0.09 : 0.20, 0.62, rime) + 0.12 * scratch, 0.05, 1) };
  });
  const alpha = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, e = Math.abs(u - 0.5) * 2, f = tfbm(u, y / n, 8, 4, seed + 31); alpha[y * n + x] = smoothstep(ice ? 1.0 : 0.95, ice ? 0.62 : 0.30, e + (f - 0.5) * 0.8) * (ice ? 0.92 : 0.50 + 0.6 * f); }
  return { s, alpha };
}
/** A spruce spray under snow: white pads along the twigs, needles showing below and between them. */
export function snowSpray(n = 256, seed = 1): Uint8Array {
  const o = needleSpray(n, seed), a = new Float32Array(n * n); for (let i = 0; i < n * n; i++) a[i] = o[i * 4 + 3] / 255; const soft = blur(a, n, Math.max(1, Math.round(n / 85)));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, q = i * 4, u = x / n, v = y / n, lump = tfbm(u, v, 14, 3, seed + 60), f = soft[i] * 1.1 + (lump - 0.5) * 1.5, on = smoothstep(0.55, 0.68, f), t = 0.82 + 0.30 * (tfbm(u, v, 22, 3, seed + 61) - 0.5) + 0.12 * smoothstep(0.5, 0.9, f);
    o[q] = byte(lerp(o[q] / 255 * 0.36, t * 0.96, on)); o[q + 1] = byte(lerp(o[q + 1] / 255 * 0.42, t * 0.985, on)); o[q + 2] = byte(lerp(o[q + 2] / 255 * 0.50, t * 1.02, on)); o[q + 3] = Math.max(o[q + 3], byte(on)); if (!o[q + 3]) { o[q] = 110; o[q + 1] = 120; o[q + 2] = 124; }
  }
  return o;
}
/** Acacia: thin grey thorny twigs with hundreds of leaflets a few millimetres long. */
export function acaciaSpray(n = 256, seed = 1): Uint8Array {
  const S = 2, N = n * S, r = rng(seed * 71 + 5), cv = new OffscreenCanvas(N, N), c = cv.getContext('2d')!; c.lineCap = 'round'; const tips: [number, number, number, number][] = [];
  const grow = (x: number, y: number, a: number, L: number, w: number, k: number) => { const m = 7; let px = x, py = y; for (let i = 0; i < m; i++) { a += (r() - 0.5) * 0.3; const qx = px + Math.sin(a) * L / m, qy = py - Math.cos(a) * L / m; c.strokeStyle = 'rgb(112,98,82)'; c.lineWidth = w * (1 - 0.6 * i / m); c.beginPath(); c.moveTo(px, py); c.lineTo(qx, qy); c.stroke(); if (k > 1 && r() < 0.8) tips.push([qx, qy, a, k]); if (k < 3 && i) for (const s of [1, -1]) if (r() < 0.40) grow(qx, qy, a + s * (0.5 + 0.5 * r()), L * (0.38 + 0.14 * r()), w * 0.55, k + 1); px = qx; py = qy; } };
  grow(N / 2, N * 0.99, 0, N * 0.80, 5, 0); grow(N / 2, N * 0.99, 0.45, N * 0.74, 4, 1); grow(N / 2, N * 0.99, -0.45, N * 0.74, 4, 1);
  // each leaf is a little feather: two rows of leaflets along a stalk
  for (const [x, y, a] of tips) { const b = a + (r() < 0.5 ? 1 : -1) * (0.4 + 0.8 * r()), L = N * (0.030 + 0.020 * r()), t = 0.60 + 0.55 * r(); c.fillStyle = `rgb(${128 * t},${142 * t},${96 * t})`; for (let i = 1; i <= 5; i++) for (const s of [1, -1]) { const u = (i / 5) * L, cx = x + Math.sin(b) * u + Math.cos(b) * s * 3.4, cy = y - Math.cos(b) * u + Math.sin(b) * s * 3.4; c.beginPath(); c.ellipse(cx, cy, 1.5, 3.9, b + s * 1.0, 0, 6.3); c.fill(); } }
  const p = c.getImageData(0, 0, N, N).data, o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let R = 0, G = 0, B = 0, A = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const q = ((y * S + j) * N + x * S + i) * 4, al = p[q + 3]; R += p[q] * al; G += p[q + 1] * al; B += p[q + 2] * al; A += al; } const q = (y * n + x) * 4; if (A) { o[q] = R / A; o[q + 1] = G / A; o[q + 2] = B / A; o[q + 3] = Math.min(255, A / (S * S) * 1.25); } else { o[q] = 100; o[q + 1] = 108; o[q + 2] = 76; } }
  return o;
}
/** Bare twigs with hoar frost on them. */
export function twigSpray(n = 256, seed = 2): Uint8Array {
  const S = 2, N = n * S, r = rng(seed * 57 + 1), cv = new OffscreenCanvas(N, N), c = cv.getContext('2d')!; c.lineCap = 'round';
  const grow = (x: number, y: number, a: number, L: number, w: number, k: number) => { const m = 6; let px = x, py = y; for (let i = 0; i < m; i++) { a += (r() - 0.5) * 0.22; const qx = px + Math.sin(a) * L / m, qy = py - Math.cos(a) * L / m, tone = 84 + 40 * k + 50 * r() * r(); c.strokeStyle = `rgb(${tone},${tone * 0.95},${tone * 0.95})`; c.lineWidth = w * (1 - 0.6 * i / m); c.beginPath(); c.moveTo(px, py); c.lineTo(qx, qy); c.stroke(); if (k < 3 && i) for (const s of [1, -1]) if (r() < 0.50) grow(qx, qy, a + s * (0.42 + 0.35 * r()), L * (0.42 + 0.16 * r()) * (1.1 - 0.5 * i / m), w * 0.62, k + 1); px = qx; py = qy; } };
  grow(N / 2, N * 0.99, 0, N * 0.84, 6, 0); grow(N / 2, N * 0.99, 0.3, N * 0.7, 5, 1); grow(N / 2, N * 0.99, -0.3, N * 0.7, 5, 1); const p = c.getImageData(0, 0, N, N).data, o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let R = 0, G = 0, B = 0, A = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const q = ((y * S + j) * N + x * S + i) * 4, al = p[q + 3]; R += p[q] * al; G += p[q + 1] * al; B += p[q + 2] * al; A += al; } const q = (y * n + x) * 4; if (A) { o[q] = R / A; o[q + 1] = G / A; o[q + 2] = B / A; o[q + 3] = A / (S * S); } else { o[q] = 110; o[q + 1] = 104; o[q + 2] = 104; } }
  return o;
}

// ---------------------------------------------------------------------------------------------------- the mountain road
/** Old asphalt after rain: chips of stone in dark binder, cracks sealed and unsealed, a patch or two, water in the hollows. */
export function asphalt(n: number, seed = 21): Surf {
  const r = rng(seed), K = n / 1024;
  const s = blank(n, (u, v) => {
    const big = tfbm(u, v, 3, 4, seed), mid = tfbm(u, v, 12, 3, seed + 1), chip = tnoise(u, v, 380, seed + 2), chip2 = tnoise(u, v, 230, seed + 3), stone = smoothstep(0.60, 0.74, chip) * 0.8 + smoothstep(0.66, 0.78, chip2) * 0.6;
    const wx = u + 0.05 * (tfbm(u, v, 8, 3, seed + 4) - 0.5), wy = v + 0.05 * (tfbm(u, v, 8, 3, seed + 5) - 0.5), [d, e] = cells2(wx, wy, 3, 3, seed + 6, 0.95), crack = smoothstep(0.022, 0.004, e - d) * smoothstep(0.44, 0.58, tfbm(u, v, 4, 2, seed + 7)), wet = smoothstep(0.56, 0.36, big * 0.75 + mid * 0.25);
    const tone = 0.205 + 0.05 * (mid - 0.5) + 0.11 * stone * (0.6 + 0.8 * hash2(Math.floor(u * 380), Math.floor(v * 380), seed)) - 0.10 * crack, dark = 1 - 0.10 * wet;
    return { h: (stone * 1.5 * (1 - 0.6 * wet) + mid * 5 - crack * 9) * K, c: [tone * dark, tone * 1.0 * dark, tone * 1.02 * dark], r: clamp(lerp(0.46, 0.20, wet) + 0.12 * stone + 0.2 * crack, 0.08, 1) };
  });
  for (let i = 0; i < 60; i++) strand(s, r, (4 + 8 * r()) * K, 1.6 * K, [[0.30, 0.20, 0.08], [0.24, 0.17, 0.09], [0.34, 0.26, 0.10]], 1);
  return s;
}
/** The strip beside the asphalt: washed-out grit, moss, needles. */
export function shoulder(n: number, seed = 23): Surf { const g = gravel(n, seed), r = rng(seed); for (let i = 0; i < n * n; i++) { const u = (i % n) / n, v = Math.floor(i / n) / n, m = smoothstep(0.42, 0.62, tfbm(u, v, 5, 4, seed + 3)), k = 0.62; g.rgb[i * 3] = lerp(g.rgb[i * 3] * k, 0.17, m * 0.7); g.rgb[i * 3 + 1] = lerp(g.rgb[i * 3 + 1] * k, 0.18, m * 0.7); g.rgb[i * 3 + 2] = lerp(g.rgb[i * 3 + 2] * k, 0.085, m * 0.7); g.rough[i] = 0.75; } for (let i = 0; i < 900; i++) strand(g, r, 8 + 14 * r(), 1.2, [[0.34, 0.22, 0.10], [0.28, 0.19, 0.10], [0.40, 0.30, 0.13]], 1); return g; }
/** Edge line, one length of it: thick paint, crazed and rubbed away in places. */
export function roadLine(n = 256, seed = 25): Uint8Array {
  const o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, e = Math.min(u, 1 - u), worn = tfbm(u * 0.25, v, 14, 4, seed), craze = Math.abs(tfbm(u * 0.3, v, 30, 2, seed + 1) - 0.5), t = 0.74 + 0.22 * (tfbm(u, v, 20, 3, seed + 2) - 0.5), a = smoothstep(0.0, 0.07, e + 0.05 * (tnoise(0.5, v, 60, seed + 3) - 0.5)) * smoothstep(0.30, 0.42, worn) * smoothstep(0.004, 0.02, craze), q = (y * n + x) * 4; o[q] = byte(t); o[q + 1] = byte(t * 0.99); o[q + 2] = byte(t * 0.95); o[q + 3] = byte(0.92 * a); }
  return o;
}
/** A bank of cloud, soft at every edge. */
export function mistPuff(n = 256, seed = 3): Uint8Array {
  const o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, e = Math.hypot((u - 0.5) * 2, (v - 0.55) * 2.2), f = tfbm(u, v, 4, 5, seed), g = tfbm(u + 0.12 * f, v, 3, 4, seed + 9), q = (y * n + x) * 4; o[q] = o[q + 1] = o[q + 2] = 255; o[q + 3] = byte(smoothstep(1.0, 0.15, e + (g - 0.5) * 0.9) * smoothstep(0.22, 0.72, f) * smoothstep(0, 0.12, Math.min(u, 1 - u, v, 1 - v))); }
  return o;
}
/** Broken rock face: blocks within blocks, each tilted its own way, dark in the joints. */
export function brokenRock(n: number, seed = 27): Surf {
  const s = blank(n, (u, v) => {
    const w = 0.05 * (tfbm(u, v, 5, 3, seed) - 0.5), w2 = 0.05 * (tfbm(u, v, 5, 3, seed + 1) - 0.5), [d0, e0, i0] = cells2(u + w, v + w2, 3, 5, seed + 2, 0.9), [d1, e1, i1] = cells2(u + w2, v + w, 9, 13, seed + 3, 0.9), f = tfbm(u, v, 10, 5, seed + 4), g = tfbm(u, v, 48, 3, seed + 5);
    const open = smoothstep(0.46, 0.60, tfbm(u, v, 4, 3, seed + 6)), some = smoothstep(0.48, 0.62, tfbm(u, v, 9, 3, seed + 7)), joint = (1 - smoothstep(0, 0.05, e0 - d0)) * open, split = (1 - smoothstep(0, 0.07, e1 - d1)) * some, ridge = Math.abs(tfbm(u + w, v * 1 + w2, 6, 5, seed + 8) - 0.5) * 2, fold = 1 - smoothstep(0, 0.09, ridge), h = 34 * ridge - 5 * fold + 10 * hash2(i0, 1, seed) + 4 * hash2(i1, 1, seed) - 7 * joint - 3 * split + 26 * f + 5 * g, k = (0.36 + 0.10 * hash2(i0, 2, seed) + 0.07 * hash2(i1, 2, seed) + 0.42 * (f - 0.5) + 0.20 * (g - 0.5) + 0.10 * ridge) * (1 - 0.30 * fold) * (1 - 0.35 * joint) * (1 - 0.18 * split);
    return { h, c: [k * 1.02, k, k * 0.96], r: 0.8 };
  });
  cavity(s, 6, 0.02); return s;
}
