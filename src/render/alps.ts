import { barkTextures, FoliageField, generateRock, generateTree, Geometry, grassTuft, InstancedMesh, Material, Mesh, Texture, type FoliageOptions, type FoliageVariant, type TreeSpecies } from 'idev-engine';
import { CELLS as C, clamp, fbm2, hash2, lerp, noise2, qAxis, rng, smoothstep, type V3 } from '../core/math';
import { PLACE, river } from '../stage/places';
import { Builder } from './builder';
import { crag } from './coast';
import { mistPuff, brokenRock, needleSpray, roadLine, upload } from './textures';
import { smoothRock, type Step, type World } from './world';

/** The mountain pass: larches turning gold among dark spruces, wet crags over the road, forest across the gorge, cloud hanging in it, and more mountains behind. */
export async function plantAlps(w: World, step: Step, quality: number) {
  const st = w.stage, d = w.engine.device, scene = w.engine.scene, r = w.engine.renderer, seed = PLACE.land ?? st.seed;
  const ground = { heightAt: (x: number, z: number) => st.height(x / C, z / C) * C, normalAt: (x: number, z: number) => st.normal(x / C, z / C, 0.6) };
  const outside = (x: number, z: number) => { const p = st.project(x / C, z / C); if (!p) return 99; if (p.s < 70 && Math.abs(p.d) < 13) return Math.abs(p.d) - 13; return Math.abs(p.d) - st.halfAt(p.s); };
  /** Metres above the river's bed line, sideways: negative across the water. */ const flank = (x: number, z: number) => river(z / C, seed) - x / C;
  const px = (n: number, a: Uint8Array) => Texture.fromPixels(d, n, n, a), gpu = { device: d, renderer: r } as FoliageOptions['gpu'], imp = (from: number, tile: number) => ({ device: d, renderer: r, from, frames: 10, tile, gpu: true }), add = (f: FoliageField, radius = 0) => { w.fields.push(f); if (radius) w.trees.push({ field: f, radius, min: 0 }); return f; };
  w.shade = lerp(80, 120, smoothstep(0.25, 1, quality)); const base = (o: Partial<FoliageOptions>): FoliageOptions => ({ ground, cell: 12, radius: 420, perCell: 3, ...o }), solid = lerp(80, 190, quality), mid = lerp(50, 85, quality);
  /** The valley side of the road stays open, so that the view does. */
  const valley = (x: number, z: number) => { const p = st.project(x / C, z / C); if (!p) return 0; return (1 - smoothstep(24, 55, Math.abs(p.d))) * smoothstep(0, 3, st.elevAt(p.s) - st.hill(x / C, z / C)); };
  const wood = (x: number, z: number) => smoothstep(0.36, 0.54, fbm2(x / 150, z / 150, 3, seed + 70));

  await step('Growing larches');
  const bark = (s: number, color: number) => { const b = barkTextures('conifer', s, 256); return new Material({ color, roughness: 0.92, normalScale: 1.6, map: Texture.fromPixels(d, b.width, b.height, b.albedo), normalMap: Texture.fromPixels(d, b.width, b.height, b.normal, { srgb: false }) }); }, barkS = bark(3, 0x837a72), barkL = bark(5, 0x9a8878), wind = { strength: 0.3, scale: 0.05, speed: 1.0, height: 45 };
  const needles = new Material({ color: 0xffffff, map: px(256, needleSpray(256, 1)), alphaCutoff: 0.36, keepNormals: true, roughness: 0.85, wind, translucency: 0.3 });
  const spruce: TreeSpecies = {
    name: 'mountain spruce', height: [34, 54], trunkLength: 0.97, trunkRadius: 0.0092, taper: 0.1, lean: 0.02, trunkWobble: 0.012,
    levels: [{ count: [54, 64], start: 0.10, angle: [84, 106], length: [0.74, 1.06], radius: 0.2, up: -0.012, wobble: 0.05, segments: 4, sides: 3 }, { count: [9, 12], start: 0.12, angle: [48, 66], length: [0.3, 0.46], radius: 0.4, up: -0.05, wobble: 0.08, segments: 2, sides: 3 }],
    crown: (t) => Math.pow(Math.max(0, 1 - t), 0.8) * 0.165 + 0.012, leaf: { kind: 'needle', size: [1.3, 2.0], density: 1.5, colors: [0x7f9276, 0x72866c, 0x8a9c7c, 0x657a62], clump: 0.5, hang: 0.6 }, bark: [0x8d9290, 0xaeb2ac],
  };
  const larch: TreeSpecies = {
    ...spruce, name: 'larch', height: [30, 48], lean: 0.035, levels: [{ ...spruce.levels[0], count: [36, 46], start: 0.16, angle: [74, 104] }, { ...spruce.levels[1], count: [7, 10] }], crown: (t) => Math.pow(Math.max(0, 1 - t), 0.9) * 0.18 + 0.016,
    leaf: { kind: 'needle', size: [1.0, 1.6], density: 1.5, colors: [0xe8e4a0, 0xffe49a, 0xd4e0a0, 0xffd890, 0xc4d8a0], clump: 0.55, hang: 0.5 }, bark: [0xa08c7c, 0xc0aa94],
  };
  const gilt = needleSpray(256, 2); for (let i = 0; i < gilt.length; i += 4) { const l = 0.3 * gilt[i] + 0.6 * gilt[i + 1] + 0.1 * gilt[i + 2]; gilt[i] = Math.min(255, l * 1.42); gilt[i + 1] = Math.min(255, l * 1.26); gilt[i + 2] = l * 0.42; } const gold = new Material({ color: 0xffffff, map: px(256, gilt), alphaCutoff: 0.36, keepNormals: true, roughness: 0.85, wind, translucency: 0.35 });
  const conifer = (sp: TreeSpecies, seeds: number[], b: Material): FoliageVariant[] => seeds.map((s) => { const mk = (lod: 0 | 1 | 2) => { const t = generateTree(sp, s, { lod }), castShadow = lod < 2; return [{ geometry: new Geometry(t.trunk), material: b, castShadow }, { geometry: new Geometry(t.leaves), material: b === barkL ? gold : needles, castShadow }]; }; return { lods: ([0, 1, 2] as const).map(mk), bake: mk(0) }; });
  const S = conifer(spruce, [1, 2, 3], barkS), L = conifer(larch, [4, 5, 6], barkL), lods = [lerp(16, 26, quality), mid];
  const tall = (x: number, z: number, k: number, from: number) => { const o = outside(x, z); return o < from ? 0 : (0.02 + k * wood(x, z) * lerp(0.35, 1, smoothstep(5, 16, o))) * (1 - 0.85 * valley(x, z)); };
  add(new FoliageField(scene, S, base({ seed: 1, perCell: 4, radius: 560 * lerp(0.7, 1, quality), edgeFade: 0.05, plantHeight: 56, sink: 0.7, minNormalY: 0.55, scale: [0.5, 1.1], lodDistances: lods, fadeWidth: 0.05, impostor: imp(solid, 192), minInterval: 40, buildMs: 2.5, density: (x, z) => tall(x, z, 0.40, 4.6) })), 0.0092 * 46);
  add(new FoliageField(scene, L, base({ seed: 2, perCell: 3, radius: 560 * lerp(0.7, 1, quality), edgeFade: 0.05, plantHeight: 50, sink: 0.7, minNormalY: 0.5, scale: [0.45, 1.1], lodDistances: lods, fadeWidth: 0.05, impostor: imp(solid, 192), minInterval: 40, buildMs: 2, density: (x, z) => tall(x, z, 0.55 * smoothstep(0.38, 0.54, fbm2(x / 95, z / 95, 3, seed + 71)), 3.8) })), 0.0092 * 40);
  const young: TreeSpecies = { ...larch, height: [6, 14], trunkRadius: 0.016, levels: [{ ...larch.levels[0], count: [22, 28], start: 0.03 }, { ...larch.levels[1], count: [5, 8] }], crown: (t) => Math.pow(Math.max(0, 1 - t), 0.8) * 0.28 + 0.03, leaf: { ...larch.leaf, size: [0.8, 1.2], density: 2.0 } };
  const small = add(new FoliageField(scene, conifer(young, [7, 8], barkL), base({ seed: 3, perCell: 3, radius: 260, plantHeight: 16, sink: 0.25, minNormalY: 0.4, scale: [0.5, 1.3], lodDistances: [22, 60], fadeWidth: 0.05, impostor: imp(solid * 0.6, 96), minInterval: 50, buildMs: 1.5, density: (x, z) => { const o = outside(x, z); return o < 3 ? 0 : (0.03 + 0.4 * smoothstep(0.50, 0.68, fbm2(x / 34, z / 34, 3, seed + 72))) * (1 - 0.5 * valley(x, z)); } })));
  // the forest across the gorge and up the mountain: pictures of trees only, thinner and larger
  await step('Foresting the other side'); const reach = 560 * lerp(0.7, 1, quality);
  add(new FoliageField(scene, [...conifer(spruce, [8], barkS), ...conifer(larch, [9], barkL)], base({ seed: 5, cell: 26, perCell: 5, radius: lerp(1100, 1700, quality), innerRadius: reach * 0.95, innerFade: 0.05, edgeFade: 0.1, plantHeight: 60, sink: 1, minNormalY: 0.45, scale: [0.9, 1.5], lodDistances: [], impostor: imp(1, 96), minInterval: 90, buildMs: 2, density: (x, z) => (outside(x, z) < 6 ? 0 : 0.15 + 0.75 * wood(x, z)) })));

  await step('Sowing mountain grass');
  const blade = new Material({ color: 0xffffff, roughness: 0.8, keepNormals: true, translucency: 0.2, wind: { strength: 0.2, scale: 0.12, speed: 1.7, height: 1.6 } }), tuft = (s: number, h: number, n: number, width: number, spread: number, segments: number, dry: number) => new Geometry(grassTuft({ seed: s, blades: n, height: h, width, spread, bend: 0.7, segments, root: 0x3a3a1c, tip: 0x9a8c4c, dry }));
  const verge = (x: number, z: number) => { const o = outside(x, z); if (o < 0.5) return 0; const n = noise2(x / 6, z / 6, 81); return smoothstep(0.5, 1.3, o) * (0.16 + 0.8 * smoothstep(0.32, 0.7, n)) * (o < 9 ? 1 : 0.5); }, grassR = lerp(80, 125, quality);
  const grass = add(new FoliageField(scene, ([[1, 0.7, 0.4], [2, 1.05, 0.6], [3, 0.5, 0.3]] as const).map(([s, h, dry]): FoliageVariant => ({ lods: [[{ geometry: tuft(s, h, 22, 0.035, 0.6, 3, dry), material: blade, castShadow: false }], [{ geometry: tuft(s, h, 9, 0.08, 0.65, 2, dry), material: blade, castShadow: false }]] })), { ground, cell: 4, radius: grassR, perCell: Math.round(18 * lerp(0.5, 1, quality)), seed: 11, scale: [0.55, 1.2], tilt: 0.6, sink: 0.05, minNormalY: 0.4, lodDistances: [34], plantHeight: 3, buildMs: 2.5, gpu, density: verge }));
  const far = add(new FoliageField(scene, ([[5, 0.8, 0.4], [6, 1.1, 0.6]] as const).map(([s, h, dry]): FoliageVariant => ({ lods: [[{ geometry: tuft(s, h, 11, 0.14, 1.2, 2, dry), material: blade, castShadow: false }]] })), { ground, cell: 8, radius: lerp(150, 270, quality), innerRadius: grassR * 0.8, innerFade: 0.2, perCell: Math.round(12 * lerp(0.5, 1, quality)), seed: 15, scale: [0.7, 1.3], tilt: 0.6, sink: 0.05, minNormalY: 0.4, plantHeight: 3, buildMs: 1.5, gpu, density: verge }));

  await step('Breaking rock'); rockWalls(w);
  const t = upload(d, brokenRock(512, 3), 0.6), stone = new Material({ color: 0xb4b2b0, roughness: 0.6, triplanar: 6, map: t.map, normalMap: t.normalMap }), rocks = (seeds: number[]): FoliageVariant[] => seeds.map((s) => ({ lods: ([2, 1, 0] as const).map((detail) => [{ geometry: smoothRock(generateRock(s, { detail, kind: 'granite' })), material: stone, castShadow: detail > 0 }]) }));
  add(new FoliageField(scene, rocks([1, 2, 3, 4]), { ground, cell: 7, radius: 140, perCell: 3, seed: 13, scale: [0.10, 0.5], tilt: 0.7, sink: 0.10, minNormalY: 0.2, lodDistances: [30, 70], plantHeight: 2, buildMs: 1, gpu, density: (x, z) => { const o = outside(x, z); return o < 0.5 ? 0 : 0.4 * (1 - smoothstep(1.4, 4, o)) + 0.10; } }));
  /** Faces of rock: where the road was cut into the mountain, and wherever the ground is too steep to hold soil. */
  const face = (x: number, z: number) => { const p = st.project(x / C, z / C), wild = 0.8 * smoothstep(0.80, 0.62, st.normal(x / C, z / C, 1.5)[1]); if (!p) return wild; const o = Math.abs(p.d) - st.halfAt(p.s); if (o > 13) return wild; if (p.s < 60 || o < 3.4) return 0; const e = st.pose(p.s, Math.sign(p.d) * (st.halfAt(p.s) + 9)).pos, up = st.hill(e[0], e[2]) - st.elevAt(p.s); return Math.max(o > 7 ? wild : 0, smoothstep(0.8, 3.2, up) * (o < 8 ? 0.05 : 0.35)); };
  const cliffs = add(new FoliageField(scene, [31, 32, 33, 34, 35].map((s): FoliageVariant => ({ lods: ([2, 1, 0] as const).map((k) => [{ geometry: crag(s, k), material: stone, castShadow: k > 0 }]) })), { ground, cell: 9, radius: lerp(260, 560, quality), perCell: 6, seed: 16, scale: [1.2, 3.6], tilt: 0.35, sink: 0.3, minNormalY: 0, lodDistances: [45, 110], plantHeight: 7, buildMs: 1.5, minInterval: 40, density: face }));
  // great slabs on the walls of the gorge, seen from far away
  add(new FoliageField(scene, [41, 42, 43].map((s): FoliageVariant => ({ lods: [[{ geometry: crag(s, 1), material: stone, castShadow: false }], [{ geometry: crag(s, 0), material: stone, castShadow: false }]] })), { ground, cell: 30, radius: lerp(800, 1500, quality), innerRadius: 90, perCell: 4, seed: 17, scale: [9, 24], tilt: 0.25, sink: 3, minNormalY: 0, lodDistances: [320], plantHeight: 40, buildMs: 1.5, minInterval: 80, density: (x, z) => { const o = outside(x, z); if (o < 34) return 0; const n = st.normal(x / C, z / C, 3)[1], e = flank(x, z); return smoothstep(0.80, 0.64, n) * (e < 0 ? 0.8 * smoothstep(0.42, 0.54, fbm2(x / 210, z / 210, 3, seed + 90)) : 0.6); } }));
  const boulders = add(new FoliageField(scene, rocks([11, 12, 13]), { ground, cell: 20, radius: 320, perCell: 1, seed: 14, scale: [0.8, 2.6], tilt: 0.4, sink: 0.5, minNormalY: 0.2, lodDistances: [80, 170], plantHeight: 6, buildMs: 1, minInterval: 60, density: (x, z) => (outside(x, z) < 3.2 ? 0 : 0.45) }));
  w.trees.push({ field: boulders, radius: 0.55, min: 0 }, { field: cliffs, radius: 0.8, min: 0 }); w.soft = [small, grass, far, grass];
}

/** White lines at both edges, worn and broken, and the reflector posts along the parapet. */
export function markings(w: World) {
  const st = w.stage, d = w.engine.device, l = roadLine(256), paint = new Material({ color: 0xffffff, roughness: 0.42, transparent: true, map: Texture.fromPixels(d, 256, 256, l) }), STEP = 0.6, per = 120;
  const rows = Math.floor((st.length - 2) / STEP);
  for (let r0 = 0; r0 < rows; r0 += per) {
    const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], n = Math.min(per, rows - r0);
    for (const side of [1, -1]) for (let r = 0; r <= n; r++) { const s = (r0 + r) * STEP, e = side * (st.halfAt(s) - 0.24), h = st.headAt(s), c0 = st.pose(s).pos, b = P.length / 3; for (const u of [0, 1]) { const q = e + (u - 0.5) * 0.15, x = c0[0] + Math.cos(h) * q, z = c0[2] - Math.sin(h) * q, nn = st.normal(x, z, 0.16); P.push(x * C, (st.height(x, z) + 0.007) * C, z * C); N.push(...nn); U.push(u, s / 4.1 + (side > 0 ? 0 : 0.43)); } if (r < n) I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    // the sheet must face up whichever way the strip runs
    for (let k = 0; k < I.length; k += 3) { const [a, b, c] = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3], y = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]); if (y < 0) [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]; }
    const m = new Mesh(new Geometry({ positions: P, normals: N, uvs: U, indices: I }), paint); m.castShadow = false; m.renderOrder = 1; w.engine.scene.add(m);
  }
  const b = new Builder(); b.round([0, 0.36, 0], [0.11, 1.0, 0.06], 0.02, { color: 0xe4e6e4 }); b.box([0, 0.70, 0], [0.114, 0.14, 0.064], { color: 0x131416 }); b.box([0, 0.70, 0.034], [0.04, 0.09, 0.004], { color: 0xf0c060 }); b.box([0, 0.70, -0.034], [0.04, 0.09, 0.004], { color: 0xf0c060 });
  const at: [V3, number][] = []; for (const side of [1, -1]) for (let s = 30 + (side > 0 ? 0 : 12); s < st.length - 10; s += Math.abs(st.curvAt(s)) > 0.015 ? 13 : 26) { const p = st.pose(s, side * (st.halfAt(s) + 0.85)), own = st.project(p.pos[0], p.pos[2]); if (own && Math.abs(own.s - s) < 6) at.push([p.pos, p.heading]); }
  const m = new InstancedMesh(b.geometry(), new Material({ color: 0xffffff, roughness: 0.5 }), Math.max(1, at.length)); at.forEach(([p, h], i) => { m.setTRSAt(i, [p[0] * C, p[1] * C, p[2] * C], qAxis([0, 1, 0], h), [1, 1, 1]); w.posts.push({ x: p[0], z: p[2], r: 0.06, soft: true }); }); w.engine.scene.add(m);
}

/** More mountains behind the map, and cloud in the gorge that drifts and turns to the camera. */
export function skyline(w: World): (t: number, eye: V3) => void {
  const d = w.engine.device, scene = w.engine.scene, st = w.stage, mid = st.size / 2, SEG = 220;
  [[1010, 1290, 250, 0x4f5a55, 3], [1320, 1580, 430, 0x66737a, 4], [1600, 1800, 600, 0x7f8c95, 5]].forEach(([r0, r1, high, color, s]) => {
    const P: number[] = [], N: number[] = [], K: number[] = [], I: number[] = [], M = 9;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= SEG; i++) { const a = ((i % SEG) / SEG) * Math.PI * 2, u = j / M, r = lerp(r0, r1, u), x = Math.cos(a), z = Math.sin(a), peak = high * (0.25 + 1.0 * fbm2(x * 3.1 + 9, z * 3.1 + s * 7, 4, 200 + s)), h = 10 + peak * Math.pow(u, 0.85) * (0.88 + 0.35 * fbm2(x * 16, z * 16 + u * 3, 3, 210 + s)); P.push((mid + x * r) * C, h * C, (mid + z * r) * C); const g = 0.78 + 0.5 * fbm2(x * 24, z * 24 + u * 5, 3, 220 + s); K.push(g * 255 * 0.8, g * 255 * 0.8, g * 255 * 0.8, 255); if (i < SEG && j < M) { const b = j * (SEG + 1) + i; I.push(b, b + 1, b + SEG + 1, b + 1, b + SEG + 2, b + SEG + 1); } }
    N.length = P.length; N.fill(0); for (let k = 0; k < I.length; k += 3) { const [a, b, c] = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3], e = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], f = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]; let m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; if (m[1] < 0) { m = m.map((v) => -v); [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]; } for (const q of [a, b, c]) for (let x = 0; x < 3; x++) N[q + x] += m[x]; }
    for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
    const m = new Mesh(new Geometry({ positions: P, normals: N, colors: Uint8Array.from(K.map((v) => clamp(v, 0, 255))) as never, indices: I }), new Material({ color, roughness: 1 })); m.castShadow = false; m.frustumCulled = false; scene.add(m);
  });
  const r = rng(91), seed = PLACE.land ?? st.seed, puffs = [0, 1].map((k) => Texture.fromPixels(d, 256, 256, mistPuff(256, 3 + k))), all: { m: Mesh; p: V3; v: number; w: number; o: number }[] = [];
  for (let i = 0; i < 80; i++) {
    const z = 60 + (1880 * (i + r())) / 80, side = r() < 0.55 ? -1 : 1, off = side < 0 ? 40 + 260 * r() : -(4 + 40 * r()), x = river(z, seed) + off * side, g = st.hill(x, z), W = 70 + 110 * r(), H = W * (0.30 + 0.2 * r()), y = g + H * 0.25 + 40 * r() * r();
    const mat = new Material({ color: 0xffffff, map: puffs[i % 2], transparent: true, roughness: 1, opacity: 0, emissive: 0xd4dbe0, emissiveMap: puffs[i % 2], emissiveIntensity: 0.72 }), m = new Mesh(new Geometry({ positions: [-W / 2, -H / 2, 0, W / 2, -H / 2, 0, W / 2, H / 2, 0, -W / 2, H / 2, 0].map((v) => v * C), normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], uvs: [0, 1, 1, 1, 1, 0, 0, 0], indices: [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2] }), mat); m.castShadow = false; m.renderOrder = 2; scene.add(m); all.push({ m, p: [x, y, z], v: 0.6 + 1.2 * r(), w: W, o: 0.6 + 0.35 * r() });
  }
  return (t, eye) => { const e = eye.map((v) => v / C); for (const c of all) { const z = ((c.p[2] + t * c.v) % 1960 + 1960) % 1960 + 20, y = c.p[1] + 5 * Math.sin(t * 0.03 + c.w), dx = e[0] - c.p[0], dz = e[2] - z, l = Math.hypot(dx, dz), k = smoothstep(c.w * 0.55, c.w * 1.3, l) * smoothstep(20, 160, z) * smoothstep(1980, 1840, z); c.m.visible = k > 0.01; if (!c.m.visible) continue; c.m.position = [c.p[0] * C, y * C, z * C]; c.m.quaternion = qAxis([0, 1, 0], Math.atan2(dx, dz)); (c.m.material as Material).opacity = c.o * k; } };
}

/** Nearest and second nearest corner stone of a jittered grid: how rock breaks into blocks. */
function blocks(x: number, y: number, s: number): [number, number, number, number, number] {
  const ix = Math.floor(x), iy = Math.floor(y); let d = 9, e = 9, id = 0, dx = 0, dy = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = ix + i, cy = iy + j, px = cx + 0.1 + 0.8 * hash2(cx, cy, s), py = cy + 0.1 + 0.8 * hash2(cx, cy, s + 1), l = Math.hypot(x - px, y - py); if (l < d) { e = d; d = l; id = hash2(cx, cy, s + 2); dx = x - px; dy = y - py; } else if (l < e) e = l; }
  return [d, e, id, dx, dy];
}
/** The rock the road was blasted out of: one broken face along every cutting, wet, with moss where it can hold and rust where water runs. */
function rockWalls(w: World) {
  const st = w.stage, d = w.engine.device, t = upload(d, brokenRock(1024, 5), 0.7), mat = new Material({ color: 0xffffff, roughness: 0.62, normalScale: 1, triplanar: 7.5, map: t.map, normalMap: t.normalMap }), DS = 0.42, M = 20, CH = 90;
  for (const side of [1, -1]) {
    const high = (s: number) => { const p = st.pose(s, side * (st.halfAt(s) + 8)).pos, own = st.project(p[0], p[2]); if (s < 40 || s > st.length - 12 || !own || Math.abs(own.s - s) > 9) return 0; return st.height(p[0], p[2]) - st.elevAt(s); };
    const hs: number[] = []; for (let s = 0; s < st.length; s += 2) hs.push(high(s));
    const up = (s: number) => { const f = clamp(s / 2, 0, hs.length - 2), i = Math.floor(f), g = (j: number) => { let a = 0; for (let q = -2; q <= 2; q++) a += hs[clamp(j + q, 0, hs.length - 1)]; return a / 5; }; return lerp(g(i), g(i + 1), f - i); };
    const spot = (s: number, u: number): V3 => {
      const top = up(s), k = smoothstep(1.0, 2.6, top + 1.6 * (noise2(s / 11, side * 7, 31) - 0.5)), o = lerp(1.35, 8.6, Math.pow(u, 1.5)), p = st.pose(s, side * (st.halfAt(s) + o)).pos, g = st.height(p[0], p[2]), y = u * (4 + top), n = noise2(s / 9, y / 7, 33) - 0.5;
      const [a0, b0, i0, x0, y0] = blocks(s / 3.1 + 0.4 * n, y / 2.3 + s * 0.06, 41), [a1, b1, i1, x1, y1] = blocks(s / 1.05, y / 0.8 + 0.5 * n, 47);
      const bump = 1.05 * (i0 - 0.35) + 0.7 * (x0 * (hash2(i0 * 99, 1, 3) - 0.5) + y0 * (hash2(i0 * 99, 2, 3) - 0.7)) - 0.34 * smoothstep(0.16, 0, b0 - a0) + 0.30 * (i1 - 0.5) + 0.34 * (x1 * (hash2(i1 * 99, 1, 5) - 0.5) + y1 * (hash2(i1 * 99, 2, 5) - 0.6)) - 0.10 * smoothstep(0.2, 0, b1 - a1) + 0.8 * n;
      const env = Math.pow(Math.sin(Math.PI * clamp(u * 0.93 + 0.05, 0, 1)), 0.6), D = k * env * (1.05 + bump) * Math.min(1.4, 0.55 + top * 0.08), h = st.headAt(s), inn = -side * D * 0.7 * smoothstep(0, 0.14, u);
      return [p[0] + Math.cos(h) * inn, g + D * 0.75 - (1 - k) * 0.9 - (u < 0.02 ? 0.5 : 0) - (u > 0.98 ? 0.5 : 0), p[2] - Math.sin(h) * inn];
    };
    for (let c = 0; c * CH * DS < st.length; c++) {
      let any = false; for (let i = 0; i <= CH; i += 5) any ||= up((c * CH + i) * DS) > 0.6; if (!any) continue;
      const P: number[] = [], N: number[] = [], K: number[] = [], I: number[] = [], R = M + 1, G: V3[] = []; for (let i = -1; i <= CH + 1; i++) for (let j = 0; j <= M; j++) G.push(spot(clamp((c * CH + i) * DS, 0, st.length - 1), j / M));
      const at = (i: number, j: number) => G[(i + 1) * R + clamp(j, 0, M)];
      for (let i = 0; i <= CH; i++) { const s = (c * CH + i) * DS; for (let j = 0; j <= M; j++) {
        const p = at(i, j), a = at(i - 1, j), b = at(i + 1, j), l = at(i, j - 1), m = at(i, j + 1), e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [m[0] - l[0], m[1] - l[1], m[2] - l[2]]; let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const L = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((v) => (v / L) * side);
        P.push(p[0] * C, p[1] * C, p[2] * C); N.push(n[0], n[1], n[2]);
        const moss = smoothstep(0.50, 0.80, n[1] + 0.5 * (fbm2(p[0] / 3, p[2] / 3 + p[1], 3, 51) - 0.5)) * 0.85, rust = smoothstep(0.56, 0.70, fbm2(s / 9, p[1] / 5, 3, 52)) * 0.32, wet = smoothstep(0.52, 0.66, fbm2(s / 1.6, p[1] / 14, 3, 53)), tone = (0.92 + 0.5 * (fbm2(s / 5, p[1] / 3, 3, 54) - 0.5)) * (1 - 0.4 * wet);
        const col = [lerp(tone, tone * 1.18, rust), lerp(tone, tone * 0.92, rust), lerp(tone * 1.02, tone * 0.68, rust)], gr = [0.50, 0.47, 0.17]; for (let q = 0; q < 3; q++) K.push(clamp(lerp(col[q], gr[q], moss) * 235, 0, 255)); K.push(255);
        if (i < CH && j < M) { const v = i * R + j; if (side < 0) I.push(v, v + 1, v + R, v + 1, v + R + 1, v + R); else I.push(v, v + R, v + 1, v + 1, v + R, v + R + 1); }
      } if (up(s) > 2.4 && i % 2 === 0) { const q = st.pose(Math.min(s, st.length - 1), side * (st.halfAt(s) + 2.3)).pos; w.posts.push({ x: q[0], z: q[2], r: 0.3 }); } }
      w.engine.scene.add(new Mesh(new Geometry({ positions: P, normals: N, colors: Uint8Array.from(K) as never, indices: I }), mat));
    }
  }
}
