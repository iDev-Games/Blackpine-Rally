import { barkTextures, FoliageField, generateRock, generateTree, Geometry, grassTuft, InstancedMesh, Material, Mesh, Texture, type FoliageOptions, type FoliageVariant, type TreeSpecies } from 'idev-engine';
import { CELLS as C, clamp, fbm2, lerp, noise2, qAxis, qMul, rng, smoothstep, type V3 } from '../core/math';
import { PLACE } from '../stage/places';
import { Builder } from './builder';
import type { Outline } from './design';
import { crag } from './coast';
import { gravel, leafSpray, limestone, acaciaSpray, twigSpray, upload } from './textures';
import { smoothRock, type Step, type World } from './world';

/** The savanna: flat-topped acacias, dry gold grass, thorn bushes, termite mounds, table hills with broken edges, and the parked car of somebody who drove out to watch. */

type Raw = { positions: ArrayLike<number>; normals: ArrayLike<number>; colors?: ArrayLike<number>; uvs?: ArrayLike<number>; indices: ArrayLike<number> };
/** An umbrella acacia is wide and flat on top. Everything above `from` is pressed down and pulled out, wood and leaves alike. */
function flatten(g: Raw, from: number, wide: number, squash: number, leaves: boolean): Geometry {
  const P = Float32Array.from(g.positions), N = Float32Array.from(g.normals);
  // a spray of leaves is four corners: it moves as one and keeps its size
  const group = leaves ? 4 : 1;
  for (let q = 0; q < P.length; q += 3 * group) {
    const m = [0, 0, 0]; for (let v = 0; v < group; v++) for (let x = 0; x < 3; x++) m[x] += P[q + v * 3 + x] / group;
    const over = m[1] - from; if (over <= 0) continue; const k = 1 + (wide - 1) * smoothstep(0, from * 0.3, over), D = [m[0] * (k - 1), over * (squash - 1), m[2] * (k - 1)];
    for (let v = 0; v < group; v++) { for (let x = 0; x < 3; x++) P[q + v * 3 + x] += D[x]; if (leaves) P[q + v * 3 + 1] = m[1] + D[1] + (P[q + v * 3 + 1] - m[1] - D[1]) * 0.6; }
  }
  for (let i = 0; i < P.length; i += 3) {
    if (leaves) { const n = [N[i] * 0.55, N[i + 1] * 0.55 + 0.6, N[i + 2] * 0.55], l = Math.hypot(n[0], n[1], n[2]) || 1; N[i] = n[0] / l; N[i + 1] = n[1] / l; N[i + 2] = n[2] / l; }
  }
  return new Geometry({ positions: P, normals: N, uvs: Float32Array.from(g.uvs ?? []), ...(g.colors ? { colors: g.colors as never } : {}), indices: Uint32Array.from(g.indices) });
}

/** A termite mound: a leaning cone of baked earth with buttresses and a few lesser spires. Its foot is 1 cell wide, `h` cells high. */
function mound(seed: number, h: number, detail: 0 | 1 | 2): Geometry {
  const r = rng(seed * 57 + 3), U = [9, 18, 34][detail], M = [6, 12, 24][detail], P: number[] = [], I: number[] = [], lean = [(r() - 0.5) * 0.5, (r() - 0.5) * 0.5], lobes = 3 + Math.floor(r() * 3), turn = r() * 6;
  const spires = Array.from({ length: 2 + Math.floor(r() * 2) }, () => { const a = r() * 6.28; return { x: Math.cos(a) * (0.35 + 0.25 * r()), z: Math.sin(a) * (0.35 + 0.25 * r()), h: h * (0.35 + 0.35 * r()), k: 0.5 + 0.2 * r() }; });
  const cone = (x0: number, z0: number, H: number, k: number) => { const o = P.length / 3;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= U; i++) { const a = ((i % U) / U) * Math.PI * 2, t = j / M, prof = 0.30 * (1 - t) ** 2.2 + 0.70 * Math.pow(1 - Math.pow(t, 1.7), 0.75), rib = 1 + 0.13 * Math.cos(a * lobes + turn + t * 2) * (1 - t), rough = 1 + 0.42 * (fbm2(Math.cos(a) * 1.7 + seed, Math.sin(a) * 1.7 + t * H * 1.6, 4, seed + 7) - 0.5), R = prof * rib * rough * k * (j === M ? 0 : 1); P.push(x0 + Math.cos(a) * R + lean[0] * t * t, (t - 0.06) * H, z0 + Math.sin(a) * R + lean[1] * t * t); if (i < U && j < M) { const b = o + j * (U + 1) + i; I.push(b, b + U + 1, b + 1, b + 1, b + U + 1, b + U + 2); } } };
  cone(0, 0, h, 1.25); for (const s of spires) cone(s.x, s.z, s.h, s.k);
  const N = new Float32Array(P.length); for (let k = 0; k < I.length; k += 3) { const [a, b, c] = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3], e = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], f = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; for (const q of [a, b, c]) for (let x = 0; x < 3; x++) N[q + x] += m[x]; }
  for (let o = 0; o < P.length / 3; o += U + 1) for (let x = 0; x < 3; x++) { const s = N[o * 3 + x] + N[(o + U) * 3 + x]; N[o * 3 + x] = s; N[(o + U) * 3 + x] = s; }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return new Geometry({ positions: P, normals: Array.from(N), indices: I });
}

export async function plantSavanna(w: World, step: Step, quality: number) {
  const st = w.stage, d = w.engine.device, scene = w.engine.scene, r = w.engine.renderer, seed = st.seed;
  const ground = { heightAt: (x: number, z: number) => st.height(x / C, z / C) * C, normalAt: (x: number, z: number) => st.normal(x / C, z / C, 0.6) };
  const outside = (x: number, z: number) => { const p = st.project(x / C, z / C); if (!p) return 99; if (p.s < 70 && Math.abs(p.d) < 13) return Math.abs(p.d) - 13; return Math.abs(p.d) - st.halfAt(p.s); };
  const px = (n: number, a: Uint8Array) => Texture.fromPixels(d, n, n, a), gpu = { device: d, renderer: r } as FoliageOptions['gpu'], imp = (from: number, tile: number) => ({ device: d, renderer: r, from, frames: 10, tile, gpu: true });
  const add = (f: FoliageField, radius = 0) => { w.fields.push(f); if (radius) w.trees.push({ field: f, radius, min: 0 }); return f; }, base = (o: Partial<FoliageOptions>): FoliageOptions => ({ ground, cell: 12, radius: 420, perCell: 2, ...o });
  w.shade = lerp(90, 140, smoothstep(0.25, 1, quality));

  await step('Growing acacias');
  const b = barkTextures('conifer', 9, 256), bark = new Material({ color: 0x9a8a78, roughness: 0.95, normalScale: 1.5, map: Texture.fromPixels(d, b.width, b.height, b.albedo), normalMap: Texture.fromPixels(d, b.width, b.height, b.normal, { srgb: false }) });
  const feather = new Material({ color: 0xffffff, map: px(256, acaciaSpray(256, 7)), alphaCutoff: 0.36, keepNormals: true, roughness: 0.95, translucency: 0.15, wind: { strength: 0.18, scale: 0.05, speed: 0.9, height: 20 } });
  const acacia = (height: [number, number], limbs: [number, number], start: number, colors: number[]): TreeSpecies => ({
    name: 'acacia', height, trunkLength: 0.62, trunkRadius: 0.021, taper: 0.55, lean: 0.22, trunkWobble: 0.16,
    levels: [{ count: limbs, start, angle: [30, 62], length: [0.62, 0.95], radius: 0.55, up: 0.05, wobble: 0.2, segments: 5, sides: 4 }, { count: [11, 14], start: 0.38, angle: [30, 72], length: [0.28, 0.46], radius: 0.45, up: 0.08, wobble: 0.24, segments: 2, sides: 3 }],
    crown: () => 1, leaf: { kind: 'needle', size: [1.0, 1.5], density: 7, colors, clump: 0.6, hang: 0 }, bark: [0x8f8070, 0xb5a48e],
  });
  const tree = (sp: TreeSpecies, s: number, from: number, wide: number, squash: number): FoliageVariant => { const mk = (lod: 0 | 1 | 2) => { const t = generateTree(sp, s, { lod }) as unknown as { trunk: Raw; leaves: Raw }, castShadow = lod < 2; return [{ geometry: flatten(t.trunk, from, wide, squash, false), material: bark, castShadow }, { geometry: flatten(t.leaves, from, wide, squash, true), material: feather, castShadow }]; }; return { lods: ([0, 1, 2] as const).map(mk), bake: mk(0) }; };
  const GREEN = [0xd8d8b4, 0xc6c9a4, 0xe4e2c2], big = acacia([15, 20], [8, 11], 0.52, GREEN), low = acacia([9, 12], [9, 12], 0.22, [0xe0d8b4, 0xccc8a2, 0xe8e0c0]);
  const solid = lerp(80, 190, quality), treeR = 700 * lerp(0.7, 1, quality), wood = (x: number, z: number) => smoothstep(0.42, 0.66, fbm2(x / 190, z / 190, 3, seed + 70));
  add(new FoliageField(scene, [tree(big, 41, 8.5, 1.75, 0.17), tree(big, 42, 8, 1.9, 0.15), tree(big, 43, 9.5, 1.7, 0.18), tree(big, 44, 7.5, 1.8, 0.16)], base({ seed: 1, cell: 20, perCell: 2, radius: treeR, edgeFade: 0.05, plantHeight: 16, sink: 0.3, minNormalY: 0.6, scale: [0.75, 1.35], lodDistances: [lerp(20, 32, quality), lerp(60, 100, quality)], fadeWidth: 0.05, impostor: imp(solid, 192), minInterval: 40, buildMs: 2.5, density: (x, z) => { const o = outside(x, z); return o < 4.5 ? 0 : 0.07 + 0.36 * wood(x, z); } })), 0.42);
  add(new FoliageField(scene, [tree(low, 51, 4, 1.6, 0.26), tree(low, 52, 3.6, 1.7, 0.24), tree(low, 53, 4.4, 1.5, 0.28)], base({ seed: 2, cell: 16, perCell: 2, radius: treeR * 0.75, edgeFade: 0.05, plantHeight: 10, sink: 0.2, minNormalY: 0.55, scale: [0.6, 1.25], lodDistances: [22, 70], fadeWidth: 0.05, impostor: imp(solid * 0.8, 128), minInterval: 40, buildMs: 2, density: (x, z) => { const o = outside(x, z); return o < 4 ? 0 : 0.10 + 0.40 * smoothstep(0.48, 0.66, fbm2(x / 80, z / 80, 3, seed + 71)); } })), 0.25);

  await step('Growing thorns');
  const leaf = new Material({ color: 0xffffff, map: px(256, leafSpray(256, 6)), alphaCutoff: 0.4, keepNormals: true, roughness: 0.88, translucency: 0.25, wind: { strength: 0.1, scale: 0.1, speed: 1.4, height: 3 } }), twig = new Material({ color: 0xffffff, map: px(256, twigSpray(256, 4)), alphaCutoff: 0.4, keepNormals: true, roughness: 0.95, wind: { strength: 0.06, scale: 0.1, speed: 1.4, height: 3 } }), stem = new Material({ color: 0xffffff, roughness: 0.95 });
  const shrub = (height: [number, number], colors: number[], density: number): TreeSpecies => ({ name: 'thorn', height, trunkLength: 0.34, trunkRadius: 0.03, taper: 0.5, lean: 0.2, trunkWobble: 0.2, levels: [{ count: [12, 16], start: 0.02, angle: [14, 80], length: [0.42, 0.68], radius: 0.5, up: 0.1, wobble: 0.24, segments: 3, sides: 3 }, { count: [5, 7], start: 0.22, angle: [28, 66], length: [0.32, 0.5], radius: 0.5, up: 0.1, wobble: 0.25, segments: 2, sides: 3 }], crown: () => 1, leaf: { kind: 'needle', size: [0.8, 1.2], density, colors, clump: 0.8, hang: 0 }, bark: [0x8a7a68, 0xa89880] });
  const bush: FoliageVariant[] = ([[1, [3, 4.4], [0xa6ae88, 0x949e78, 0xb6ba96], 2.6, leaf], [2, [2.2, 3.4], [0xb4b28c, 0xa0a27c, 0xc4c09a], 2.4, leaf], [3, [4, 5.4], [0x929c74, 0xa0a880, 0x868f6a], 2.6, leaf], [4, [2.2, 3.6], [0xa08e78, 0x8e7c68, 0xb4a48c], 2.0, twig]] as [number, [number, number], number[], number, Material][]).map(([s, h, col, den, mat]) => { const mk = (lod: 0 | 1 | 2) => { const g = generateTree(shrub(h, col, den), s + 80, { lod }); return [{ geometry: new Geometry(g.trunk), material: stem, castShadow: false }, { geometry: new Geometry(g.leaves), material: mat, castShadow: lod === 0 }]; }; return { lods: [mk(0), mk(1), mk(2)], bake: mk(0) }; });
  const scrub = add(new FoliageField(scene, bush, base({ seed: 4, cell: 10, perCell: 4, radius: lerp(190, 400, quality), plantHeight: 5, sink: 0.15, minNormalY: 0.25, scale: [0.4, 1.25], lodDistances: [16, 45], minInterval: 40, buildMs: 1.5, impostor: imp(lerp(70, 110, quality), 96), density: (x, z) => { const o = outside(x, z); return o < 2.4 ? 0 : (0.05 + 0.70 * smoothstep(0.50, 0.66, fbm2(x / 30, z / 30, 3, seed + 72))) * smoothstep(2.4, 5, o); } })));

  await step('Drying the grass');
  const blade = new Material({ color: 0xffffff, roughness: 0.88, keepNormals: true, translucency: 0.35, wind: { strength: 0.26, scale: 0.10, speed: 1.6, height: 1.8 } }), straw = (s: number, h: number, n: number, width: number, spread: number, segments: number) => new Geometry(grassTuft({ seed: s, blades: n, height: h, width, spread, bend: 0.6, segments, root: 0x6e5a3e, tip: 0xc2ab80, dry: 0.6 }));
  /** Red earth shows through in patches and always beside the road. */
  const sward = (x: number, z: number) => { const o = outside(x, z); if (o < 0.6) return 0; const n = noise2(x / 6, z / 6, 81), bare = smoothstep(0.34, 0.50, fbm2(x / 40, z / 40, 3, 83)); return smoothstep(0.6, 2.4, o) * (0.12 + 0.85 * smoothstep(0.28, 0.68, n)) * (0.10 + 0.90 * bare); }, grassR = lerp(85, 135, quality);
  const grass = add(new FoliageField(scene, ([[1, 1.1], [2, 1.6], [3, 0.8]] as const).map(([s, h]): FoliageVariant => ({ lods: [[{ geometry: straw(s, h, 24, 0.035, 0.6, 3), material: blade, castShadow: false }], [{ geometry: straw(s, h, 9, 0.09, 0.65, 2), material: blade, castShadow: false }]] })), { ground, cell: 4, radius: grassR, perCell: Math.round(18 * lerp(0.5, 1, quality)), seed: 11, scale: [0.55, 1.25], tilt: 0.5, sink: 0.05, minNormalY: 0.35, lodDistances: [34], plantHeight: 3, buildMs: 2.5, gpu, density: sward }));
  const far = add(new FoliageField(scene, ([[5, 1.2], [6, 1.6]] as const).map(([s, h]): FoliageVariant => ({ lods: [[{ geometry: straw(s, h, 12, 0.15, 1.3, 2), material: blade, castShadow: false }]] })), { ground, cell: 8, radius: lerp(180, 340, quality), innerRadius: grassR * 0.8, innerFade: 0.2, perCell: Math.round(15 * lerp(0.5, 1, quality)), seed: 15, scale: [0.7, 1.3], tilt: 0.5, sink: 0.05, minNormalY: 0.35, plantHeight: 3, buildMs: 1.5, gpu, density: sward }));

  await step('Building termite mounds');
  const earth = upload(d, gravel(512, 33, 'red'), 0.7), clay = new Material({ color: 0xf0d8c8, roughness: 0.97, triplanar: 3, normalScale: 0.8, map: earth.map, normalMap: earth.normalMap });
  const alley = PLACE.courses.findIndex((c) => c.name === st.name) === 2 ? 2.2 : 1;
  add(new FoliageField(scene, ([[1, 2.9], [2, 3.7], [3, 2.2], [4, 1.7]] as const).map(([s, h]): FoliageVariant => ({ lods: ([2, 1, 0] as const).map((k) => [{ geometry: mound(s, h, k), material: clay, castShadow: k > 0 }]) })), { ground, cell: 16, radius: lerp(260, 460, quality), perCell: 2, seed: 17, scale: [0.6, 1.35], tilt: 0.05, sink: 0.1, minNormalY: 0.6, lodDistances: [36, 110], plantHeight: 7, buildMs: 1, minInterval: 50, density: (x, z) => { const o = outside(x, z); return o < 2.8 ? 0 : alley * (0.05 + 0.22 * smoothstep(0.52, 0.66, fbm2(x / 60, z / 60, 2, seed + 75))); } }), 0.9);

  await step('Breaking rock');
  const t = upload(d, limestone(512, 5), 0.55), stone = new Material({ color: 0xe0a07c, roughness: 0.96, triplanar: 6, map: t.map, normalMap: t.normalMap }), rocks = (seeds: number[]): FoliageVariant[] => seeds.map((s) => ({ lods: ([2, 1, 0] as const).map((detail) => [{ geometry: smoothRock(generateRock(s, { detail, kind: 'granite' })), material: stone, castShadow: detail > 0 }]) }));
  add(new FoliageField(scene, rocks([1, 2, 3, 4]), { ground, cell: 7, radius: 150, perCell: 4, seed: 13, scale: [0.12, 0.55], tilt: 0.7, sink: 0.12, minNormalY: 0.2, lodDistances: [30, 70], plantHeight: 2, buildMs: 1, gpu, density: (x, z) => { const o = outside(x, z); return o < 0.15 ? 0 : 0.6 * (1 - smoothstep(1.2, 4, o)) + 0.08; } }));
  add(new FoliageField(scene, rocks([11, 12, 13]), { ground, cell: 24, radius: 380, perCell: 3, seed: 14, scale: [0.9, 4.2], tilt: 0.3, sink: 0.45, minNormalY: 0.3, lodDistances: [80, 180], plantHeight: 8, buildMs: 1, minInterval: 60, density: (x, z) => (outside(x, z) < 4 ? 0 : 0.03 + 0.75 * smoothstep(0.62, 0.72, fbm2(x / 70, z / 70, 2, seed + 74))) }), 0.55);
  /** The broken edge of the table hills. */
  add(new FoliageField(scene, [21, 22, 23, 24, 25].map((s): FoliageVariant => ({ lods: ([2, 1, 0] as const).map((k) => [{ geometry: crag(s, k), material: stone, castShadow: k > 0 }]) })), { ground, cell: 12, radius: lerp(420, 800, quality), perCell: 4, seed: 16, scale: [2.0, 5.5], tilt: 0.25, sink: 0.3, minNormalY: 0, lodDistances: [60, 150], plantHeight: 10, buildMs: 1.5, minInterval: 40, density: (x, z) => (outside(x, z) < 6 ? 0 : 0.85 * smoothstep(0.90, 0.74, st.normal(x / C, z / C, 2)[1])) }), 0.8);
  w.soft = [scrub, grass, far, grass];

  // ---- flat rock worn level with the road: the wheels feel every one of them
  const flat: { p: V3; h: number; k: number; v: number }[] = [];
  for (let s = 30; s < st.length - 20; s += 0.5) for (let e = -3.2; e <= 3.2; e += 0.4) { const v = st.slab(s, e); if (v < 0.55 || Math.abs(e) > st.halfAt(s) - 0.4) continue; if (v < st.slab(s - 0.5, e) || v <= st.slab(s + 0.5, e) || v < st.slab(s, e - 0.4) || v <= st.slab(s, e + 0.4)) continue; const o = st.pose(s, e); flat.push({ p: o.pos, h: o.heading, k: v, v: (((s * 7.3 + e * 3.1) % 1) + 1) % 1 }); }
  for (let q = 0; q < 3; q++) { const own = flat.filter((_, i) => i % 3 === q), m = new InstancedMesh(crag(31 + q, 1), stone, Math.max(1, own.length)); own.forEach((f, i) => { const z = (0.42 + 0.30 * f.v) * C * f.k; m.setTRSAt(i, [f.p[0] * C, f.p[1] * C - 0.03, f.p[2] * C], qMul(qAxis([0, 1, 0], f.h + f.v * 6.28), qAxis([1, 0, 0], 0.03)), [z, 0.066, z * 0.8]); }); m.castShadow = false; if (own.length) scene.add(m); }
}

/** Table hills on the horizon, blue with distance. */
export function tables(w: World) {
  const st = w.stage, mid = st.size / 2, SEG = 360;
  [[1020, 1240, 60, 0x6a5a44, 3], [1300, 1520, 105, 0x5f6468, 4], [1600, 1780, 150, 0x64748a, 5]].forEach(([r0, r1, high, color, s]) => {
    const P: number[] = [], K: number[] = [], I: number[] = [], M = 10;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= SEG; i++) { const a = ((i % SEG) / SEG) * Math.PI * 2, u = j / M, q = lerp(r0, r1, u), x = Math.cos(a), z = Math.sin(a), m = fbm2(x * 4.2 + 9, z * 4.2 + s * 7, 4, 300 + s), top = 0.22 * fbm2(x * 9, z * 9, 3, 310 + s) + 0.30 * smoothstep(0.46, 0.55, m) + 0.55 * smoothstep(0.55, 0.585, m), edge = smoothstep(0, 0.45, u) * 0.45 + smoothstep(0.42, 0.62, u) * 0.55; P.push((mid + x * q) * C, (24 + high * top * edge) * C, (mid + z * q) * C); const g = 0.82 + 0.36 * fbm2(x * 40, z * 40 + u * 5, 3, 320 + s); K.push(g * 205, g * 205, g * 205, 255); if (i < SEG && j < M) { const b = j * (SEG + 1) + i; I.push(b, b + 1, b + SEG + 1, b + 1, b + SEG + 2, b + SEG + 1); } }
    const N: number[] = new Array(P.length).fill(0); for (let k = 0; k < I.length; k += 3) { const [a, b, c] = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3], e = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], f = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]; let m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; if (m[1] < 0) { m = m.map((v) => -v); [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]; } for (const v of [a, b, c]) for (let x = 0; x < 3; x++) N[v + x] += m[x]; }
    for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
    const m = new Mesh(new Geometry({ positions: P, normals: N, colors: Uint8Array.from(K.map((v) => clamp(v, 0, 255))) as never, indices: I }), new Material({ color, roughness: 1 })); m.castShadow = false; m.frustumCulled = false; w.engine.scene.add(m);
  });
}

/** A square, white, much-used cross-country estate. No make, no badge. Metres, wheels on y = 0, nose towards +Z. */
function estate(): Geometry[] {
  const b = new Builder(), g = new Builder(), W = 0xe6e2d8, DK = 0x1c1c1d, GREY = 0x55575a;
  const cut = (to: Builder, o: Outline, half: number, color: number, angle = 20) => to.plate(o, -half, half * 2, (p) => [p[2], p[1], p[0]], { color, mirror: true, angle });
  cut(b, [[2.13, 0.52], [2.17, 0.62], [2.17, 1.07], [2.08, 1.13], [0.90, 1.18], [-2.12, 1.16], [-2.15, 1.10], [-2.15, 0.56], [-2.10, 0.52]], 0.87, W); cut(b, [[2.10, 1.12], [2.02, 1.165], [0.92, 1.225], [0.92, 1.12]], 0.70, W);
  // the house: pillars and roof round dark glass
  cut(b, [[0.72, 1.86], [0.60, 1.925], [-2.04, 1.945], [-2.13, 1.90], [-2.13, 1.86]], 0.80, W); cut(g, [[0.93, 1.16], [0.68, 1.87], [-2.08, 1.87], [-2.10, 1.16]], 0.785, 0x11161a);
  for (const s of [1, -1]) {
    for (const [z0, z1, k] of [[0.93, 0.67, 0.035], [0.02, 0.02, 0.035], [-0.98, -0.98, 0.04], [-2.09, -2.08, 0.045]]) b.tube([[s * 0.79, 1.15, z0], [s * 0.775, 1.89, z1]], k, { color: W, angle: 1 }, 4);
    b.box([s * 0.876, 0.76, 0], [0.016, 0.07, 1.62], { color: DK }); b.box([s * 1.0, 1.36, 0.80], [0.17, 0.25, 0.06], { color: DK }); for (const z of [0.42, -0.5]) b.box([s * 0.878, 1.04, z], [0.02, 0.03, 0.16], { color: DK }); for (const z of [0.93, 0.0, -0.98]) b.box([s * 0.8705, 0.84, z], [0.003, 0.60, 0.012], { color: 0x4a4844 });
  }
  // face, bumpers, bull bar
  b.box([0, 0.98, 2.165], [1.24, 0.24, 0.03], { color: DK });
  for (const s of [1, -1]) { b.turnX([[0.105, 0.0], [0.09, 0.045], [0.0, 0.05]], 18, { color: 0xd8dcde, at: (p) => [s * 0.52 + p[1], 0.98 + p[2], 2.17 + p[0]] }); b.box([s * 0.80, 0.98, 2.17], [0.13, 0.10, 0.03], { color: 0xc8701c }); b.box([s * 0.76, 0.95, -2.14], [0.12, 0.26, 0.03], { color: 0x8c1a16 }); }
  b.box([0, 0.58, 2.24], [1.70, 0.16, 0.14], { color: GREY }); b.box([0, 0.58, -2.20], [1.66, 0.14, 0.12], { color: GREY }); b.tube([[-0.52, 0.58, 2.34], [-0.50, 1.18, 2.36], [0.50, 1.18, 2.36], [0.52, 0.58, 2.34]], 0.032, { color: DK }, 10);
  // roof rack with a box, a rolled tarpaulin and two cans; the spare on the back door
  for (const s of [1, -1]) b.tube([[s * 0.72, 2.03, 0.62], [s * 0.72, 2.03, -1.95]], 0.018, { color: DK }, 8);
  for (let i = 0; i < 7; i++) b.tube([[-0.72, 2.01, 0.6 - i * 0.42], [0.72, 2.01, 0.6 - i * 0.42]], 0.014, { color: DK }, 6);
  b.box([0.26, 2.15, -0.2], [0.72, 0.24, 0.9], { color: 0x5c6048 }); b.tube([[-0.5, 2.13, 0.4], [-0.5, 2.13, -1.1]], 0.11, { color: 0xa08a5c }, 12); for (const x of [0.1, 0.36]) b.box([x, 2.19, -1.35], [0.17, 0.32, 0.42], { color: 0x3e4a34 });
  const wheel = (x: number, y: number, z: number, map: (p: V3) => V3) => { const at = (p: V3): V3 => { const q = map(p); return [x + q[0], y + q[1], z + q[2]]; }; b.turnX([[0.20, -0.11], [0.34, -0.12], [0.385, -0.09], [0.39, 0.09], [0.34, 0.12], [0.20, 0.11]], 26, { color: 0x1a1816, at }); b.turnX([[0.21, 0.11], [0.20, 0.07], [0.12, 0.02], [0.07, 0.05], [0.0, 0.05]], 22, { color: 0xc9c6bc, at }); };
  for (const s of [1, -1]) for (const z of [1.36, -1.34]) { b.plate(Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * 6.2832) * 0.465, Math.sin((i / 24) * 6.2832) * 0.465] as [number, number]), 0, 0.25, (p) => [s * (0.64 + p[2]), 0.42 + p[1], z + p[0]], { color: 0x17181a, mirror: s > 0 }); wheel(s * 0.86, 0.39, z, (p) => (s > 0 ? p : [-p[0], p[1], -p[2]])); }
  wheel(0.18, 1.12, -2.28, (p) => [-p[2], p[1], -p[0]]);
  // red dust up to the door handles
  const paint = b.geometry(), P = paint.positions, K = paint.colors as unknown as Uint8Array;
  for (let i = 0; i < P.length / 3; i++) { const y = P[i * 3 + 1] / C, k = (K[i * 4] > 120 ? 0.75 : 0.30) * smoothstep(1.25, 0.35, y + 0.3 * (noise2(P[i * 3] * 2 + 9, P[i * 3 + 2] * 2, 5) - 0.5)); for (let q = 0; q < 3; q++) K[i * 4 + q] = lerp(K[i * 4 + q], [168, 98, 62][q], k); }
  return [paint, g.geometry()];
}
/** Parked well back at the start, the finish and a few bends in between. As solid as it looks. */
export function parked(w: World) {
  const st = w.stage, r = rng(st.seed * 11 + 3), [body, glass] = estate(), at: { p: V3; yaw: number }[] = [];
  const stand = (s: number, side: number) => { const o = st.pose(s, side * (st.halfAt(s) + 9.5)), own = st.project(o.pos[0], o.pos[2]); if (!own || Math.abs(own.s - s) > 9 || Math.abs(own.d) < st.halfAt(own.s) + 7 || st.normal(o.pos[0], o.pos[2], 2)[1] < 0.95) return; const yaw = o.heading + (r() - 0.5) * 1.0 + (r() < 0.5 ? Math.PI : 0); at.push({ p: o.pos, yaw }); for (const k of [-1.4, -0.45, 0.45, 1.4]) w.posts.push({ x: o.pos[0] + Math.sin(yaw) * k, z: o.pos[2] + Math.cos(yaw) * k, r: 0.85 }); };
  stand(st.startS + 24, -1); stand(st.startS + 31, 1); stand(st.finishS + 12, 1); stand(st.finishS - 14, -1);
  let last = 0; for (const n of st.notes) if (n.kind === 'corner' && n.grade <= 4 && n.s - last > 700 && n.end < st.finishS - 100) { last = n.s; stand(n.s + 6, n.dir); }
  const N = Math.max(1, at.length), a = new InstancedMesh(body, new Material({ color: 0xffffff, roughness: 0.55 }), N), b = new InstancedMesh(glass, new Material({ color: 0xffffff, roughness: 0.12 }), N);
  at.forEach(({ p, yaw }, i) => { const n = st.normal(p[0], p[2], 1.5), q = qMul(qMul(qAxis([1, 0, 0], Math.asin(clamp(n[2], -1, 1))), qAxis([0, 0, 1], -Math.asin(clamp(n[0], -1, 1)))), qAxis([0, 1, 0], yaw)); for (const m of [a, b]) m.setTRSAt(i, [p[0] * C, p[1] * C, p[2] * C], q, [1, 1, 1]); }); if (at.length) w.engine.scene.add(a, b);
}
