import { barkTextures, boxGeometry, FoliageField, generateRock, generateTree, Geometry, grassTuft, InstancedMesh, Material, Mesh, Texture, type FoliageOptions, type FoliageVariant, type TreeSpecies } from 'idev-engine';
import { CELLS as C, clamp, fbm2, lerp, noise2, qAxis, qMul, rng, smoothstep, type V3 } from '../core/math';
import { PLACE } from '../stage/places';
import { leafSpray, limestone, moonDisc, needleSpray, normalPixels, rubble, tnoise, upload, type Surf } from './textures';
import { smoothRock, type Step, type World } from './world';

/** The coast: umbrella pines, scrub and straw, rock faces above the road, dry stone walls over the drop, the sea and the lights of a town across the bay. */

/** A block of broken rock: what is left of a lump after a dozen planes have cut it, with some roughness on top. `detail` 2 near, 0 far. */
export function crag(seed: number, detail: 0 | 1 | 2): Geometry {
  const r = rng(seed * 131 + 7), U = [12, 22, 40][detail], Vn = [7, 12, 22][detail], planes: [V3, number][] = Array.from({ length: 15 }, () => { const a = r() * Math.PI * 2, y = r() * 1.9 - 0.9, k = Math.sqrt(Math.max(0, 1 - y * y)); return [[Math.cos(a) * k, y, Math.sin(a) * k], 0.62 + 0.42 * r()]; }), st: V3 = [1.25 + 0.5 * r(), 0.95 + 0.45 * r(), 0.85 + 0.3 * r()], P: number[] = [], I: number[] = [];
  for (let j = 0; j <= Vn; j++) for (let i = 0; i <= U; i++) {
    const a = ((i % U) / U) * Math.PI * 2, b = (j / Vn) * Math.PI, d: V3 = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]; let R = 1.25; for (const [n, k] of planes) { const c = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; if (c > 0.02) R = Math.min(R, k / c); }
    const y = d[1] * R, ledge = 0.035 * Math.sin(y * 13 + seed + 2 * d[0]), rough = 0.13 * (fbm2(d[0] * 2.6 + seed, d[1] * 3.4 + d[2] * 2.1, 3, seed) - 0.5); R += ledge + rough; P.push(d[0] * R * st[0], d[1] * R * st[1], d[2] * R * st[2]);
    if (i < U && j < Vn) { const q = j * (U + 1) + i; I.push(q, q + 1, q + U + 1, q + 1, q + U + 2, q + U + 1); }
  }
  const N = new Float32Array(P.length), w = U + 1; for (let k = 0; k < I.length; k += 3) { const [a, b, c] = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3], e = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], f = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; for (const q of [a, b, c]) for (let x = 0; x < 3; x++) N[q + x] += m[x]; }
  for (let j = 0; j <= Vn; j++) { const a = j * w * 3, b = (j * w + U) * 3; for (let x = 0; x < 3; x++) { const s = N[a + x] + N[b + x]; N[a + x] = s; N[b + x] = s; } }
  let flip = 0; for (let i = 0; i < P.length; i += 3) flip += N[i] * P[i] + N[i + 1] * P[i + 1] + N[i + 2] * P[i + 2]; if (flip < 0) { for (let i = 0; i < N.length; i++) N[i] = -N[i]; for (let k = 0; k < I.length; k += 3) [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]; }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return new Geometry({ positions: P, normals: Array.from(N), indices: I });
}

export async function plantCoast(w: World, step: Step, quality: number) {
  const st = w.stage, d = w.engine.device, scene = w.engine.scene, r = w.engine.renderer, seed = PLACE.land ?? st.seed;
  const ground = { heightAt: (x: number, z: number) => st.height(x / C, z / C) * C, normalAt: (x: number, z: number) => st.normal(x / C, z / C, 0.6) }, dry = (x: number, z: number) => st.hill(x / C, z / C) > PLACE.sea! + 5;
  const outside = (x: number, z: number) => { const p = st.project(x / C, z / C); if (!p) return 99; if (p.s < 70 && Math.abs(p.d) < 13) return Math.abs(p.d) - 13; return Math.abs(p.d) - st.halfAt(p.s); };
  const px = (n: number, a: Uint8Array) => Texture.fromPixels(d, n, n, a), gpu = { device: d, renderer: r } as FoliageOptions['gpu'], imp = (from: number, tile: number) => ({ device: d, renderer: r, from, frames: 10, tile, gpu: true }), add = (f: FoliageField, radius = 0) => { w.fields.push(f); if (radius) w.trees.push({ field: f, radius, min: 0 }); return f; };
  w.shade = lerp(80, 130, smoothstep(0.25, 1, quality));

  /** Open on the side of the sea, so the road looks out over it. */
  const seaward = (x: number, z: number) => { const p = st.project(x / C, z / C); if (!p) return 0; const near = 1 - smoothstep(26, 60, Math.abs(p.d)); return near * smoothstep(-1, 2.5, st.elevAt(p.s) - st.hill(x / C, z / C)); };
  await step('Growing umbrella pines');
  const b = barkTextures('conifer', 5, 256), bark = new Material({ color: 0xb09880, roughness: 0.95, normalScale: 1.6, map: Texture.fromPixels(d, b.width, b.height, b.albedo), normalMap: Texture.fromPixels(d, b.width, b.height, b.normal, { srgb: false }) });
  const needles = new Material({ color: 0xffffff, map: px(256, needleSpray(256, 3)), alphaCutoff: 0.36, keepNormals: true, roughness: 0.9, translucency: 0.3, wind: { strength: 0.25, scale: 0.05, speed: 0.9, height: 30 } });
  const pine: TreeSpecies = {
    name: 'umbrella', height: [16, 25], trunkLength: 0.64, trunkRadius: 0.020, taper: 0.5, lean: 0.16, trunkWobble: 0.13,
    levels: [{ count: [15, 19], start: 0.70, angle: [18, 84], length: [0.52, 0.72], radius: 0.42, up: 0.06, wobble: 0.16, segments: 4, sides: 4 }, { count: [12, 15], start: 0.34, angle: [34, 74], length: [0.30, 0.46], radius: 0.5, up: 0.12, wobble: 0.22, segments: 2, sides: 3 }],
    crown: () => 1, leaf: { kind: 'needle', size: [1.25, 1.85], density: 3.6, colors: [0xb4bd8a, 0xa2ae78, 0xc2c896], clump: 0.85, hang: 0 }, bark: [0xb09a86, 0xd0b69c],
  };
  const solid = lerp(80, 190, quality), base = (o: Partial<FoliageOptions>): FoliageOptions => ({ ground, cell: 12, radius: 420, perCell: 2, ...o });
  const trees: FoliageVariant[] = [1, 2, 3, 4].map((s) => { const mk = (lod: 0 | 1 | 2) => { const t = generateTree(pine, s + 40, { lod }), castShadow = lod < 2; return [{ geometry: new Geometry(t.trunk), material: bark, castShadow }, { geometry: new Geometry(t.leaves), material: needles, castShadow }]; }; return { lods: ([0, 1, 2] as const).map(mk), bake: mk(0) }; });
  add(new FoliageField(scene, trees, base({ seed: 1, radius: 520 * lerp(0.7, 1, quality), edgeFade: 0.05, plantHeight: 30, sink: 0.4, minNormalY: 0.5, scale: [0.75, 1.25], lodDistances: [lerp(18, 28, quality), lerp(55, 90, quality)], fadeWidth: 0.05, impostor: imp(solid, 192), minInterval: 40, buildMs: 2.5, density: (x, z) => { const o = outside(x, z); return o < 4.2 || !dry(x, z) ? 0 : (0.012 + 0.2 * smoothstep(0.50, 0.68, fbm2(x / 110, z / 110, 3, seed + 70))) * (1 - 0.8 * seaward(x, z)); } })), 0.019 * 22);

  await step('Growing scrub');
  const leaf = new Material({ color: 0xffffff, map: px(256, leafSpray(256, 4)), alphaCutoff: 0.4, keepNormals: true, roughness: 0.85, translucency: 0.25, wind: { strength: 0.1, scale: 0.1, speed: 1.4, height: 3 } }), stem = new Material({ color: 0xffffff, roughness: 0.95 });
  const maquis = (height: [number, number], colors: number[]): TreeSpecies => ({ name: 'maquis', height, trunkLength: 0.34, trunkRadius: 0.03, taper: 0.5, lean: 0.2, trunkWobble: 0.2, levels: [{ count: [13, 17], start: 0.02, angle: [14, 82], length: [0.42, 0.66], radius: 0.5, up: 0.12, wobble: 0.22, segments: 3, sides: 3 }, { count: [5, 7], start: 0.22, angle: [28, 66], length: [0.32, 0.5], radius: 0.5, up: 0.1, wobble: 0.25, segments: 2, sides: 3 }], crown: () => 1, leaf: { kind: 'needle', size: [0.75, 1.15], density: 2.7, colors, clump: 0.8, hang: 0 }, bark: [0x8d7c68, 0xb09c84] });
  const bushes: FoliageVariant[] = ([[1, [3.2, 4.6], [0xb8c088, 0xa4ae76, 0xc6c896]], [2, [2.4, 3.4], [0xc0b886, 0xaeb07c, 0xccc296]], [3, [4, 5.6], [0x9caa74, 0xaab480, 0x8f9e6c]], [4, [2.6, 3.8], [0xb2ba94, 0xc4c8a6, 0xa2ac84]]] as [number, [number, number], number[]][]).map(([s, h, col]) => { const mk = (lod: 0 | 1 | 2) => { const g = generateTree(maquis(h, col), s + 60, { lod }); return [{ geometry: new Geometry(g.trunk), material: stem, castShadow: false }, { geometry: new Geometry(g.leaves), material: leaf, castShadow: lod === 0 }]; }; return { lods: [mk(0), mk(1), mk(2)], bake: mk(0) }; });
  const scrub = add(new FoliageField(scene, bushes, base({ seed: 4, cell: 9, perCell: 6, radius: lerp(170, 380, quality), plantHeight: 5, sink: 0.15, minNormalY: 0.25, scale: [0.4, 1.2], lodDistances: [16, 45], minInterval: 40, buildMs: 1.5, impostor: imp(lerp(70, 110, quality), 96), density: (x, z) => { const o = outside(x, z); return o < 1.9 || !dry(x, z) ? 0 : (0.10 + 0.88 * smoothstep(0.46, 0.62, fbm2(x / 34, z / 34, 3, seed + 72))) * smoothstep(1.9, 3.4, o); } })));

  await step('Drying the grass');
  const blade = new Material({ color: 0xffffff, roughness: 0.88, keepNormals: true, translucency: 0.25, wind: { strength: 0.2, scale: 0.12, speed: 1.7, height: 1.6 } }), straw = (s: number, h: number, n: number, width: number, spread: number, segments: number) => new Geometry(grassTuft({ seed: s, blades: n, height: h, width, spread, bend: 0.7, segments, root: 0x5d5236, tip: 0xb8a672, dry: 0.8 }));
  const verge = (x: number, z: number) => { const o = outside(x, z); if (o < 0.5 || !dry(x, z)) return 0; const n = noise2(x / 6, z / 6, 81); return smoothstep(0.5, 1.4, o) * (0.10 + 0.75 * smoothstep(0.38, 0.75, n)) * (o < 9 ? 1 : 0.55); }, grassR = lerp(80, 125, quality);
  const grass = add(new FoliageField(scene, ([[1, 0.9], [2, 1.3], [3, 0.65]] as const).map(([s, h]): FoliageVariant => ({ lods: [[{ geometry: straw(s, h, 22, 0.035, 0.55, 3), material: blade, castShadow: false }], [{ geometry: straw(s, h, 9, 0.08, 0.6, 2), material: blade, castShadow: false }]] })), { ground, cell: 4, radius: grassR, perCell: Math.round(15 * lerp(0.5, 1, quality)), seed: 11, scale: [0.55, 1.2], tilt: 0.5, sink: 0.05, minNormalY: 0.35, lodDistances: [34], plantHeight: 3, buildMs: 2.5, gpu, density: verge }));
  const far = add(new FoliageField(scene, ([[5, 1.0], [6, 1.35]] as const).map(([s, h]): FoliageVariant => ({ lods: [[{ geometry: straw(s, h, 11, 0.14, 1.2, 2), material: blade, castShadow: false }]] })), { ground, cell: 8, radius: lerp(150, 270, quality), innerRadius: grassR * 0.8, innerFade: 0.2, perCell: Math.round(11 * lerp(0.5, 1, quality)), seed: 15, scale: [0.7, 1.3], tilt: 0.5, sink: 0.05, minNormalY: 0.35, plantHeight: 3, buildMs: 1.5, gpu, density: verge }));

  await step('Breaking rock');
  const t = upload(d, limestone(512, 5), 0.55), stone = new Material({ color: 0xffffff, roughness: 0.96, triplanar: 6, map: t.map, normalMap: t.normalMap }), rocks = (seeds: number[]): FoliageVariant[] => seeds.map((s) => ({ lods: ([2, 1, 0] as const).map((detail) => [{ geometry: smoothRock(generateRock(s, { detail, kind: 'granite' })), material: stone, castShadow: detail > 0 }]) }));
  add(new FoliageField(scene, rocks([1, 2, 3, 4]), { ground, cell: 7, radius: 140, perCell: 4, seed: 13, scale: [0.14, 0.6], tilt: 0.7, sink: 0.12, minNormalY: 0.2, lodDistances: [30, 70], plantHeight: 2, buildMs: 1, gpu, density: (x, z) => { const o = outside(x, z); return o < 0.2 || !dry(x, z) ? 0 : 0.55 * (1 - smoothstep(1.4, 4, o)) + 0.12; } }));
  /** The rock the road was cut from: big blocks half buried in the steep face above it. */
  const face = (x: number, z: number) => { const p = st.project(x / C, z / C), wild = 0.55 * smoothstep(0.86, 0.70, st.normal(x / C, z / C, 1.5)[1]) * (dry(x, z) || st.hill(x / C, z / C) > PLACE.sea! - 1 ? 1 : 0); if (!p) return wild; const o = Math.abs(p.d) - st.halfAt(p.s); if (o > 13) return wild; if (p.s < 60 || o < 3.7) return 0; const e = st.pose(p.s, Math.sign(p.d) * (st.halfAt(p.s) + 9)).pos, up = st.hill(e[0], e[2]) - st.elevAt(p.s); return Math.max(o > 7 ? wild : 0, smoothstep(1.5, 4.5, up) * (o < 8 ? 0.95 : 0.4)); };
  const cliffs = add(new FoliageField(scene, [21, 22, 23, 24, 25].map((s): FoliageVariant => ({ lods: ([2, 1, 0] as const).map((k) => [{ geometry: crag(s, k), material: stone, castShadow: k > 0 }]) })), { ground, cell: 9, radius: lerp(240, 480, quality), perCell: 6, seed: 16, scale: [1.2, 3.2], tilt: 0.35, sink: 0.3, minNormalY: 0, lodDistances: [45, 110], plantHeight: 6, buildMs: 1.5, minInterval: 40, density: face }));
  const boulders = add(new FoliageField(scene, rocks([11, 12, 13]), { ground, cell: 20, radius: 320, perCell: 1, seed: 14, scale: [1, 3], tilt: 0.4, sink: 0.5, minNormalY: 0.2, lodDistances: [80, 170], plantHeight: 6, buildMs: 1, minInterval: 60, density: (x, z) => (outside(x, z) < 3 || st.hill(x / C, z / C) < PLACE.sea! - 3 ? 0 : 0.5) }));
  w.trees.push({ field: boulders, radius: 0.55, min: 0 }, { field: cliffs, radius: 0.8, min: 0 }); w.soft = [scrub, grass, far, grass];
}

/** Dry stone walls wherever the ground falls away beside the road, with gaps where they have come down. */
export function wallsAndLights(w: World) {
  const st = w.stage, d = w.engine.device, mat = new Material({ color: 0xffffff, roughness: 0.95, triplanar: PLACE.tar ? 3 : 4.2, normalScale: 1, ...(({ map, normalMap }) => ({ map, normalMap }))(upload(d, PLACE.tar ? rubble(512, 8, [0x8d8a84, 0x77746f, 0x9a958b, 0x6b6a67, 0x868073, 0x7d7f7c]) : rubble(512), 0.5)) }), L = 2, seg: { p: V3; q: [number, number, number, number]; k: number }[] = [];
  for (const side of [1, -1]) for (let s = 14; s < st.length - 12; s += L) {
    const off = side * (st.halfAt(s) + 1.55), out = st.pose(s, side * (st.halfAt(s) + 9)).pos, drop = st.elevAt(s) - st.height(out[0], out[2]); if (drop < 1.9 || noise2(s / 13, side * 3 + 5, 77) < 0.20) continue;
    const a = st.pose(s - L / 2, off).pos, b = st.pose(s + L / 2, off).pos, dx = b[0] - a[0], dz = b[2] - a[2], flat = Math.hypot(dx, dz), own = st.project((a[0] + b[0]) / 2, (a[2] + b[2]) / 2); if (!own || Math.abs(own.s - s) > 8 || flat < 0.8) continue;
    const y0 = st.elevAt(s - L / 2), y1 = st.elevAt(s + L / 2); seg.push({ p: [(a[0] + b[0]) / 2, (y0 + y1) / 2, (a[2] + b[2]) / 2], q: qMul(qAxis([0, 1, 0], Math.atan2(dx, dz)), qAxis([1, 0, 0], -Math.atan2(y1 - y0, flat))), k: flat / L });
    for (let i = 0; i < 5; i++) { const t = (i + 0.5) / 5; w.posts.push({ x: a[0] + dx * t, z: a[2] + dz * t, r: 0.25 }); }
  }
  const n = Math.max(1, seg.length), body = new InstancedMesh(boxGeometry(0.42 * C, 1.35 * C, L * C + 0.1), mat, n), cap = new InstancedMesh(boxGeometry(0.52 * C, 0.13 * C, L * C + 0.02), mat, n);
  seg.forEach(({ p, q, k }, i) => { const jit = 0.05 * (noise2(i * 3.1, 2, 9) - 0.5); body.setTRSAt(i, [p[0] * C, (p[1] + 0.06 + jit) * C, p[2] * C], q, [1, 1, k]); cap.setTRSAt(i, [p[0] * C, (p[1] + 0.79 + jit) * C, p[2] * C], q, [1, 1, k * 0.985]); });
  w.engine.scene.add(body, cap);
}

/** The camera of the engine ends at 2 km. What lies beyond is drawn nearer, in the same direction and order, so that it looks as if it stood where it is. */
const near = (r: number) => (r < 1500 ? r : 1500 + 420 * (1 - Math.exp(-(r - 1500) / 2500)));

/** Sea, moon, stars, and the coast going on beyond the map with the lights of a town. Returns what moves them with the camera (`eye` in cells). */
export function makeSea(w: World): (t: number, eye: V3) => void {
  const d = w.engine.device, scene = w.engine.scene, sea = PLACE.sea!, keep = (m: Mesh | InstancedMesh) => { m.castShadow = false; m.frustumCulled = false; scene.add(m); return m; };
  // ---- the water: rings round the camera, out to 60 km. The waves are a normal map that drifts because the sheet itself does, by less than one tile
  const n = 1024, s: Surf = { n, h: new Float32Array(n * n), rgb: new Float32Array(n * n * 3), rough: new Float32Array(n * n) };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, warp = 0.05 * (tnoise(u, v, 4, 3) - 0.5); s.h[y * n + x] = 30 * tnoise(u + warp, v, 11, 1) + 15 * tnoise(u, v + warp, 25, 2) + 7 * (1 - Math.abs(tnoise(u + warp, v, 53, 4) * 2 - 1)) + 2.4 * tnoise(u, v, 120, 5); }
  const TILE = 58, SEG = 72, radii = [0, 60, 140, 260, 420, 640, 900, 1200, 1500, 1750, 2050, 2450, 3000, 3700, 4700, 6200, 8500, 12000, 18000, 30000, 60000], P: number[] = [], U: number[] = [], N: number[] = [], I: number[] = [];
  radii.forEach((r, j) => { for (let k = 0; k <= SEG; k++) { const a = (k / SEG) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), q = near(r) * C; P.push(x * q, 0, z * q); U.push((x * r) / TILE, (z * r) / TILE); N.push(0, 1, 0); if (j && k < SEG) { const b = j * (SEG + 1) + k, e = b - SEG - 1; I.push(e, e + 1, b, e + 1, b + 1, b); } } });
  const water = new Mesh(new Geometry({ positions: P, normals: N, uvs: U, indices: I }), new Material({ color: 0x07131c, roughness: 0.34, normalScale: 1, normalMap: Texture.fromPixels(d, n, n, normalPixels(s, 0.16), { srgb: false }) })); keep(water);

  // ---- the coast going on beyond both ends of the map
  const NX = 90, NZ = 18, far: V3[] = [], tone: number[] = [], J: number[] = [];
  const land = (u: number, v: number, side: number): V3 => { const x = lerp(300, 4300, u), z = 2150 + 1250 * u - 700 * u * u + 760 * v + 90 * (noise2(u * 9, 3, 5 + side) - 0.5), h = Math.pow(Math.sin(Math.PI * clamp(v * 0.62, 0, 1)), 0.8) * smoothstep(1, 0.8, u) * (70 + 330 * fbm2(u * 8, v * 2.4, 4, 5 + side)) - 5; return [x, sea + h, side > 0 ? z : 2000 - z]; };
  for (const side of [1, -1]) { const o = far.length; for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { far.push(land(i / NX, j / NZ, side)); if (i < NX && j < NZ) { const a = o + j * (NX + 1) + i; if (side > 0) J.push(a, a + NX + 1, a + 1, a + 1, a + NX + 1, a + NX + 2); else J.push(a, a + 1, a + NX + 1, a + 1, a + NX + 2, a + NX + 1); } } }
  const FN = new Float32Array(far.length * 3); for (let k = 0; k < J.length; k += 3) { const [a, b, e] = [far[J[k]], far[J[k + 1]], far[J[k + 2]]], p = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q = [e[0] - a[0], e[1] - a[1], e[2] - a[2]], m = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; for (const v of [J[k], J[k + 1], J[k + 2]]) for (let x = 0; x < 3; x++) FN[v * 3 + x] += m[x]; }
  for (let k = 0; k < far.length; k++) { const l = Math.hypot(FN[k * 3], FN[k * 3 + 1], FN[k * 3 + 2]) || 1, g = 0.75 + 0.5 * noise2(far[k][0] / 90, far[k][2] / 60, 3); for (let x = 0; x < 3; x++) FN[k * 3 + x] /= l; tone.push(g, g, g); }
  const hill = new Mesh(new Geometry({ positions: far.flat(), normals: Array.from(FN), colors: tone, indices: J }), new Material({ color: 0x4a4a3c, roughness: 1 })); keep(hill);
  const r = rng(77), LN = 300, at: V3[] = [], size: number[] = [], lamps = new InstancedMesh(boxGeometry(1, 1, 1), new Material({ color: 0x000000, emissive: 0xffb25c, emissiveIntensity: 7 }), LN); keep(lamps);
  for (let i = 0; i < LN; i++) { const town = i < 215, side = i > 262 ? -1 : 1, u = town ? 0.50 + 0.15 * (r() + r() - 1) : 0.15 + 0.7 * r(), v = town ? 0.03 + 0.2 * r() * r() : 0.04 + 0.4 * r(), p = land(clamp(u, 0, 0.92), v, side); at.push([p[0], Math.max(p[1], sea) + 6, p[2] - side * 4]); size.push(town ? 2.4 + 2.2 * r() : 2.2 + 1.2 * r()); }

  // ---- the moon and the stars, all at the end of what the camera sees
  const D = 1930, dir = PLACE.light.dir, dl = Math.hypot(...dir), face = (v: V3, half: number, out: number[]) => { const h = Math.hypot(v[0], v[2]) || 1, a: V3 = [-v[2] / h, 0, v[0] / h], b: V3 = [-v[1] * v[0] / h, h, -v[1] * v[2] / h]; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push(...v.map((q, i) => (q * D + (a[i] * x + b[i] * y) * half) * C)); }, u = dir.map((v) => v / dl) as V3;
  const px = Texture.fromPixels(d, 256, 256, moonDisc(256).albedo), M: number[] = []; face(u, D * 0.017, M);
  const moon = new Mesh(new Geometry({ positions: M, normals: [0, 1, 2, 3].flatMap(() => u.map((v) => -v)), uvs: [0, 1, 1, 1, 1, 0, 0, 0], indices: [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2] }), new Material({ color: 0x000000, map: px, alphaCutoff: 0.5, emissive: 0xffffff, emissiveMap: px, emissiveIntensity: 4, roughness: 1 })); keep(moon);
  const skies = [[520, 0.00062, 1.1], [150, 0.00085, 2.6], [34, 0.0011, 6]].map(([count, half, glow], q) => { const S: number[] = [], K: number[] = [], Q: number[] = []; for (let i = 0; i < count; i++) { const y = 0.03 + 0.95 * r(), a = r() * Math.PI * 2, h = Math.sqrt(1 - y * y), v: V3 = [Math.cos(a) * h, y, Math.sin(a) * h]; if (v[0] * u[0] + v[1] * u[1] + v[2] * u[2] > 0.995) continue; const b = S.length / 3; face(v, D * half * (0.8 + 0.5 * r()), S); for (let k = 0; k < 4; k++) Q.push(-v[0], -v[1], -v[2]); K.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); } return keep(new Mesh(new Geometry({ positions: S, normals: Q, indices: K }), new Material({ color: 0x000000, emissive: [0xcfdcff, 0xe6ecff, 0xfff2dc][q], emissiveIntensity: glow, roughness: 1 }))); });

  let was: V3 = [1e9, 0, 0];
  return (t, eye) => {
    const T = TILE * C, k = (v: number) => (((v * C) % T) + T) % T; water.position = [Math.floor(eye[0] / T) * T + k(t * -0.75), sea * C, Math.floor(eye[2] / T) * T + k(t * 0.4)]; moon.position = [...eye]; for (const m of skies) m.position = [...eye];
    if (Math.hypot(eye[0] - was[0], eye[1] - was[1], eye[2] - was[2]) < 2) return; was = [...eye]; const e = eye.map((v) => v / C), up = e[1] - sea;
    const W = water.geometry.positions; radii.forEach((r, j) => { if (r > 1500) { const y = up * (1 - near(r) / r) * C; for (let q = 0; q <= SEG; q++) W[(j * (SEG + 1) + q) * 3 + 1] = y; } }); water.geometry.touch();
    const pull = (p: V3): [V3, number] => { const x = p[0] - e[0], y = p[1] - e[1], z = p[2] - e[2], l = Math.hypot(x, y, z), f = near(l) / l; return [[(e[0] + x * f) * C, (e[1] + y * f) * C, (e[2] + z * f) * C], f]; }, H = hill.geometry.positions;
    for (let i = 0; i < far.length; i++) { const [p] = pull(far[i]); H[i * 3] = p[0]; H[i * 3 + 1] = p[1]; H[i * 3 + 2] = p[2]; } hill.geometry.touch();
    for (let i = 0; i < LN; i++) { const [p, f] = pull(at[i]), z = size[i] * f * C; lamps.setTRSAt(i, p, [0, 0, 0, 1], [z, z, z]); }
  };
}
