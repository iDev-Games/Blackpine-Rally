import { barkTextures, FoliageField, generateRock, generateTree, Geometry, InstancedMesh, Material, Mesh, Texture, type FoliageOptions, type FoliageVariant, type TreeSpecies } from 'idev-engine';
import { CELLS as C, clamp, fbm2, lerp, noise2, qAxis, qMul, rng, smoothstep, type V3 } from '../core/math';
import { Builder } from './builder';
import { rock, snowSpray, snowfield, twigSpray, upload } from './textures';
import { smoothRock, type Step, type World } from './world';

/** Winter: spruces bent under snow, bare birches, rocks with white caps, the poles the plough driver steers by, and people who came to watch. */

/** The snow that lies on a rock: its upper side, lifted and rounded; the rest of the copy hides inside the stone. */
function cap(g: Geometry): Geometry {
  const P = new Float32Array(g.positions), N = g.normals, n = P.length / 3;
  for (let i = 0; i < n; i++) { const up = N[i * 3 + 1], k = smoothstep(0.28, 0.62, up); P[i * 3] += N[i * 3] * lerp(-0.10, 0.03, k); P[i * 3 + 1] += lerp(-0.10, 0.17, k); P[i * 3 + 2] += N[i * 3 + 2] * lerp(-0.10, 0.03, k); }
  return new Geometry({ positions: P, normals: new Float32Array(N), uvs: new Float32Array(P.length / 3 * 2), indices: g.indices });
}
/** Snow lies on the upper boughs, the lower and inner ones keep some green. */
function frost(g: { positions: ArrayLike<number>; normals: ArrayLike<number>; colors?: ArrayLike<number>; uvs?: ArrayLike<number>; indices: ArrayLike<number> }, seed: number): Geometry {
  const n = g.positions.length / 3, col = new Uint8Array(n * 4); let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, g.positions[i * 3 + 1]);
  for (let q = 0; q < n; q += 4) { const y = g.positions[q * 3 + 1] / top, k = 0.60 + 0.34 * smoothstep(0.1, 0.9, y) + 0.35 * (noise2(q * 0.37, seed, 5) - 0.5); for (let i = q; i < Math.min(n, q + 4); i++) { col[i * 4] = clamp(k * 246, 0, 255); col[i * 4 + 1] = clamp(k * 250, 0, 255); col[i * 4 + 2] = clamp(k * 255, 0, 255); col[i * 4 + 3] = 255; } }
  return new Geometry({ positions: Float32Array.from(g.positions), normals: Float32Array.from(g.normals), uvs: Float32Array.from(g.uvs ?? []), colors: col, indices: Uint32Array.from(g.indices) });
}

export async function plantSnow(w: World, step: Step, quality: number) {
  const st = w.stage, d = w.engine.device, scene = w.engine.scene, r = w.engine.renderer, seed = st.seed;
  const ground = { heightAt: (x: number, z: number) => st.height(x / C, z / C) * C, normalAt: (x: number, z: number) => st.normal(x / C, z / C, 0.6) };
  const outside = (x: number, z: number) => { const p = st.project(x / C, z / C); if (!p) return 99; if (p.s < 70 && Math.abs(p.d) < 13) return Math.abs(p.d) - 13; return Math.abs(p.d) - st.halfAt(p.s); };
  const px = (n: number, a: Uint8Array) => Texture.fromPixels(d, n, n, a), gpu = { device: d, renderer: r } as FoliageOptions['gpu'], imp = (from: number, tile: number) => ({ device: d, renderer: r, from, frames: 10, tile, gpu: true }), add = (f: FoliageField, radius = 0) => { w.fields.push(f); if (radius) w.trees.push({ field: f, radius, min: 0 }); return f; };
  w.shade = lerp(80, 120, smoothstep(0.25, 1, quality));
  const base = (o: Partial<FoliageOptions>): FoliageOptions => ({ ground, cell: 12, radius: 420, perCell: 3, ...o }), solid = lerp(90, 210, quality), mid = lerp(52, 88, quality);
  /** Open bog and dense wood by turns. */ const wood = (x: number, z: number) => smoothstep(0.40, 0.56, fbm2(x / 170, z / 170, 3, seed + 70));

  await step('Letting it snow');
  const bark = (kind: 'conifer' | 'birch', s: number, color: number) => { const b = barkTextures(kind === 'birch' ? 'birch' as never : 'conifer', s, 256); return new Material({ color, roughness: 0.95, normalScale: 1.4, map: Texture.fromPixels(d, b.width, b.height, b.albedo), normalMap: Texture.fromPixels(d, b.width, b.height, b.normal, { srgb: false }) }); };
  const barkS = bark('conifer', 3, 0x8d8580), barkB = bark('birch', 5, 0xd8d6d4), still = { strength: 0.12, scale: 0.05, speed: 0.8, height: 50 };
  const needles = new Material({ color: 0xffffff, map: px(256, snowSpray(256, 1)), alphaCutoff: 0.4, keepNormals: true, roughness: 0.92, translucency: 0.2, wind: still });
  const spruce: TreeSpecies = {
    name: 'snow spruce', height: [36, 54], trunkLength: 0.97, trunkRadius: 0.0088, taper: 0.1, lean: 0.012, trunkWobble: 0.01,
    levels: [{ count: [56, 66], start: 0.06, angle: [98, 122], length: [0.74, 1.06], radius: 0.2, up: -0.02, wobble: 0.05, segments: 4, sides: 3 }, { count: [9, 12], start: 0.12, angle: [46, 64], length: [0.3, 0.46], radius: 0.4, up: -0.07, wobble: 0.08, segments: 2, sides: 3 }],
    crown: (t) => Math.pow(Math.max(0, 1 - t), 0.8) * 0.145 + 0.012, leaf: { kind: 'needle', size: [1.5, 2.3], density: 1.5, colors: [0xffffff], clump: 0.5, hang: 0.75 }, bark: [0x8d9290, 0xaeb2ac],
  };
  const young: TreeSpecies = { ...spruce, height: [6, 15], trunkRadius: 0.016, levels: [{ ...spruce.levels[0], count: [24, 30], start: 0.02 }, { ...spruce.levels[1], count: [6, 8] }], crown: (t) => Math.pow(Math.max(0, 1 - t), 0.8) * 0.27 + 0.04, leaf: { ...spruce.leaf, size: [0.9, 1.5], density: 2.2 } };
  const conifer = (sp: TreeSpecies, seeds: number[]): FoliageVariant[] => seeds.map((s) => { const mk = (lod: 0 | 1 | 2) => { const t = generateTree(sp, s, { lod }), castShadow = lod < 2; return [{ geometry: new Geometry(t.trunk), material: barkS, castShadow }, { geometry: frost(t.leaves as never, s), material: needles, castShadow }]; }; return { lods: ([0, 1, 2] as const).map(mk), bake: mk(0) }; });
  add(new FoliageField(scene, conifer(spruce, [1, 2, 3, 4]), base({ seed: 1, perCell: 5, radius: 560 * lerp(0.7, 1, quality), edgeFade: 0.05, plantHeight: 56, sink: 0.5, minNormalY: 0.4, scale: [0.6, 1.12], lodDistances: [lerp(16, 26, quality), mid], fadeWidth: 0.05, impostor: imp(solid, 192), minInterval: 40, buildMs: 2.5, density: (x, z) => { const o = outside(x, z); return o < 4.6 ? 0 : (0.02 + wood(x, z) * lerp(0.12, 0.42, smoothstep(5, 16, o))); } })), 0.0088 * 46);
  await step('Growing birches');
  const twig = new Material({ color: 0xffffff, map: px(256, twigSpray(256, 2)), alphaCutoff: 0.46, keepNormals: true, roughness: 0.95, wind: { ...still, strength: 0.2, height: 26 } });
  const birch: TreeSpecies = {
    name: 'winter birch', height: [22, 34], trunkLength: 0.95, trunkRadius: 0.0095, taper: 0.18, lean: 0.07, trunkWobble: 0.05,
    levels: [{ count: [20, 26], start: 0.26, angle: [26, 50], length: [0.24, 0.40], radius: 0.36, up: 0.05, wobble: 0.13, segments: 5, sides: 4 }, { count: [7, 10], start: 0.2, angle: [26, 50], length: [0.3, 0.5], radius: 0.5, up: -0.03, wobble: 0.2, segments: 3, sides: 3 }],
    crown: (t) => 0.45 + 0.55 * Math.sin(Math.PI * clamp((t - 0.15) / 0.9, 0, 1)), leaf: { kind: 'needle', size: [1.6, 2.5], density: 0.62, colors: [0xffffff, 0xe6e2e4, 0xd6d0d0], clump: 0.5, hang: 0.35 }, bark: [0xf2f0ee, 0x6a5a56],
  };
  const bare = (sp: TreeSpecies, seeds: number[]): FoliageVariant[] => seeds.map((s) => { const mk = (lod: 0 | 1 | 2) => { const t = generateTree(sp, s + 20, { lod }), castShadow = lod < 2; return [{ geometry: new Geometry(t.trunk), material: barkB, castShadow }, { geometry: new Geometry(t.leaves), material: twig, castShadow: false }]; }; return { lods: ([0, 1, 2] as const).map(mk), bake: mk(0) }; });
  add(new FoliageField(scene, bare(birch, [1, 2, 3]), base({ seed: 2, perCell: 4, radius: 460 * lerp(0.7, 1, quality), edgeFade: 0.05, plantHeight: 36, sink: 0.4, minNormalY: 0.4, scale: [0.6, 1.15], lodDistances: [lerp(16, 24, quality), mid], fadeWidth: 0.05, impostor: imp(solid * 0.85, 192), minInterval: 40, buildMs: 2, density: (x, z) => { const o = outside(x, z); return o < 3.6 ? 0 : 0.03 + 0.34 * smoothstep(0.48, 0.66, fbm2(x / 70, z / 70, 3, seed + 71)); } })), 0.0095 * 28);
  const small = add(new FoliageField(scene, conifer(young, [7, 8, 9]), base({ seed: 3, perCell: 4, radius: 280, plantHeight: 16, sink: 0.25, minNormalY: 0.4, scale: [0.5, 1.3], lodDistances: [22, 60], fadeWidth: 0.05, impostor: imp(solid * 0.6, 96), minInterval: 50, buildMs: 1.5, density: (x, z) => { const o = outside(x, z); return o < 3.4 ? 0 : 0.05 + 0.5 * smoothstep(0.50, 0.68, fbm2(x / 34, z / 34, 3, seed + 72)); } })));
  const scrub: TreeSpecies = { ...birch, height: [3.4, 6.5], trunkLength: 0.3, trunkRadius: 0.012, lean: 0.25, levels: [{ count: [11, 15], start: 0.02, angle: [10, 46], length: [0.55, 0.9], radius: 0.6, up: 0.05, wobble: 0.14, segments: 4, sides: 3 }, { count: [4, 6], start: 0.3, angle: [22, 42], length: [0.3, 0.5], radius: 0.5, up: 0.04, wobble: 0.2, segments: 2, sides: 3 }], crown: () => 1, leaf: { ...birch.leaf, size: [0.9, 1.5], density: 0.55 }, bark: [0x5a4640, 0x7a625a] };
  const bush = add(new FoliageField(scene, bare(scrub, [11, 12, 13]), base({ seed: 4, cell: 9, perCell: 4, radius: lerp(130, 240, quality), plantHeight: 7, sink: 0.3, minNormalY: 0.3, scale: [0.45, 1.15], lodDistances: [18, 50], minInterval: 40, buildMs: 1.2, density: (x, z) => { const o = outside(x, z); return o < 2.3 ? 0 : 0.03 + 0.55 * smoothstep(0.52, 0.68, fbm2(x / 26, z / 26, 3, seed + 73)); } })));

  await step('Rolling snowballs');
  const sf = upload(d, snowfield(512, 11), 0.5), white = new Material({ color: 0xf2f6fb, roughness: 0.9, triplanar: 4, map: sf.map, normalMap: sf.normalMap }), rk = upload(d, rock(512, 5), 0.55), stone = new Material({ color: 0xa9a7aa, roughness: 0.92, triplanar: 3, map: rk.map, normalMap: rk.normalMap });
  const shape = (s: number, detail: 0 | 1 | 2) => smoothRock(generateRock(s, { detail, kind: 'granite' }));
  // lumps the plough threw up on the banks
  add(new FoliageField(scene, [1, 2, 3, 4].map((s): FoliageVariant => ({ lods: ([2, 1] as const).map((k) => [{ geometry: shape(s, k), material: white, castShadow: false }]) })), { ground, cell: 6, radius: lerp(90, 140, quality), perCell: 9, seed: 13, scale: [0.12, 0.42], tilt: 0.8, sink: -0.10, minNormalY: 0.1, lodDistances: [30], plantHeight: 2, buildMs: 1.2, gpu, density: (x, z) => { const o = outside(x, z); return o < -0.1 || o > 3 ? 0 : 0.7 * (1 - smoothstep(1.2, 3, o)) * smoothstep(0.3, 0.6, noise2(x / 9, z / 9, 84)); } }));
  const boulders = add(new FoliageField(scene, [11, 12, 13, 14].map((s): FoliageVariant => ({ lods: ([2, 1, 0] as const).map((k) => { const g = shape(s, k); return [{ geometry: g, material: stone, castShadow: k > 0 }, { geometry: cap(g), material: white, castShadow: false }]; }) })), { ground, cell: 18, radius: 340, perCell: 2, seed: 14, scale: [0.9, 3.4], tilt: 0.3, sink: 0.45, minNormalY: 0.3, lodDistances: [90, 180], plantHeight: 7, buildMs: 1, minInterval: 60, density: (x, z) => (outside(x, z) < 3.4 ? 0 : 0.10 + 0.6 * smoothstep(0.52, 0.66, fbm2(x / 46, z / 46, 2, seed + 74))) }));
  w.trees.push({ field: boulders, radius: 0.55, min: 0 }); w.soft = [small, bush];
}

/** Poles with a red and white top along both banks. They bend flat under a car and stand up again once it has gone. */
export function poles(w: World) {
  const st = w.stage, b = new Builder(); b.round([0, 0.42, 0], [0.072, 1.44, 0.072], 0.012, { color: 0x5a4330 }); b.box([0, 0.99, 0], [0.078, 0.22, 0.078], { color: 0xb8211b }); b.box([0, 0.83, 0], [0.078, 0.09, 0.078], { color: 0xe9ecef }); b.round([0, 1.145, 0], [0.09, 0.05, 0.09], 0.02, { color: 0xeaf0f6 });
  const at: { p: V3; q: [number, number, number, number]; down: number; turn: number }[] = [];
  for (const side of [1, -1]) for (let s = 24 + (side > 0 ? 0 : 9); s < st.length - 10; s += Math.abs(st.curvAt(s)) > 0.015 ? 12 : 21) { const e = side * (st.halfAt(s) + 0.95 + 0.3 * noise2(s, side, 95)), p = st.pose(s, e).pos, own = st.project(p[0], p[2]); if (!own || Math.abs(own.s - s) > 6) continue; const t = noise2(s * 1.7, side + 4, 96) * 6.28; at.push({ p, q: qMul(qAxis([0, 1, 0], t), qAxis([1, 0, 0], 0.13 * noise2(s * 2.3, side + 8, 97))), down: 0, turn: t }); }
  const m = new InstancedMesh(b.geometry(), new Material({ color: 0xffffff, roughness: 0.6 }), Math.max(1, at.length)); m.castShadow = true;
  const set = (i: number) => { const a = at[i]; m.setTRSAt(i, [a.p[0] * C, a.p[1] * C, a.p[2] * C], a.down ? qMul(qAxis([0, 1, 0], a.down), qAxis([1, 0, 0], 1.42)) : a.q, [1, 1, 1]); }; at.forEach((_, i) => set(i)); w.engine.scene.add(m);
  let last: V3 = [0, 0, 0];
  return (car: V3) => { const go = Math.atan2(car[0] - last[0], car[2] - last[2]) || 0.01; if (Math.hypot(car[0] - last[0], car[2] - last[2]) < 0.05) return; last = [...car]; at.forEach((a, i) => { const e = Math.hypot(a.p[0] - car[0], a.p[2] - car[2]); if (!a.down && e < 1.45) { a.down = go; set(i); } else if (a.down && e > 90) { a.down = 0; set(i); } }); };
}

type Pose = 'hands' | 'camera' | 'cheer' | 'wave' | 'umbrella';
const HIVIS = 0xc6dc1e;
/** Somebody dressed for minus fifteen, or with `summer` (a skin tone) for thirty in the shade. Seen from a passing car: the outline counts, not the face. */
function watcher(pose: Pose, coat: number, legs: number, hat: number, tall: number, summer = 0, rain = false): Geometry {
  const b = new Builder(), k = tall, y = (v: number) => v * k, SKIN = summer || 0xc99a80, slim = summer ? 0.84 : rain ? 0.94 : 1, BOOT = rain ? 0x2c3a2a : 0x1d1c1e, ball = (c: V3, r: number, color: number, sy = 1) => b.turnX(Array.from({ length: 9 }, (_, i) => [Math.sin((i / 8) * Math.PI) * r, -Math.cos((i / 8) * Math.PI) * r] as [number, number]), 12, { color, angle: 80, at: (p) => [c[0] + p[2], c[1] + p[0] * sy, c[2] + p[1]] });
  const limb = (pts: V3[], r: number, color: number) => { b.tube(pts, r, { color, angle: 80 }, 9); for (const p of pts) ball(p, r * 1.0, color); };
  for (const s of [1, -1]) { limb([[s * 0.095, y(0.86), 0], [s * 0.105, y(0.48), 0.025], [s * 0.115, y(0.16), -0.01]], 0.082 * slim, legs); b.round([s * 0.12, y(0.09), 0.035], [0.115, 0.18, 0.29], 0.045, { color: BOOT }); }
  // a padded jacket: hem, body, shoulders
  b.add({ verts: [], faces: [] }); const ring: [number, number, number][] = [[0.80, 0.205, 0.145], [0.84, 0.225, 0.165], [0.98, 0.215, 0.160], [1.14, 0.228, 0.168], [1.30, 0.238, 0.160], [1.40, 0.205, 0.135], [1.47, 0.115, 0.095]], N = 16, V: V3[] = [], F: number[][] = [];
  for (const [h, rx, rz] of ring) for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), f = Math.pow(Math.abs(c) ** 2.6 + Math.abs(s) ** 2.6, -1 / 2.6); V.push([c * f * rx * slim, y(h), s * f * rz * slim]); }
  for (let j = 0; j + 1 < ring.length; j++) for (let i = 0; i < N; i++) { const q = (i + 1) % N; F.push([j * N + i, (j + 1) * N + i, (j + 1) * N + q, j * N + q]); } F.push(Array.from({ length: N }, (_, i) => i)); b.add({ verts: V, faces: F }, { color: coat, angle: 70 });
  if (!summer) b.box([0, y(1.12), 0.170], [0.014, 0.52, 0.012], { color: 0x141518 });
  const arm = (s: number): V3[] => { const S: V3 = [s * 0.225, y(1.36), 0]; return pose === 'umbrella' && s > 0 ? [S, [0.30, y(1.12), 0.08], [0.20, y(1.24), 0.21]] : pose === 'hands' || pose === 'umbrella' ? [S, [s * 0.30, y(1.10), -0.03], [s * 0.20, y(0.95), 0.14]] : pose === 'camera' ? [S, [s * 0.29, y(1.22), 0.17], [s * 0.085, y(1.56), 0.25]] : pose === 'cheer' ? [S, [s * 0.33, y(1.58), 0.04], [s * 0.27, y(1.86), 0.08]] : s > 0 ? [S, [0.37, y(1.55), 0.04], [0.42, y(1.83), 0.1]] : [S, [-0.29, y(1.10), 0.02], [-0.24, y(0.88), 0.09]]; };
  for (const s of [1, -1]) { const a = arm(s); if (summer) { const m = a[0].map((v, i) => (v + a[1][i]) / 2) as V3; limb([m, a[1], a[2]], 0.042, SKIN); limb([a[0], m], 0.060, coat); } else limb(a, 0.066, coat); ball([a[2][0], a[2][1] + (pose === 'hands' || (pose === 'wave' && s < 0) ? -0.05 : 0.05), a[2][2] + 0.01], summer ? 0.048 : 0.062, summer ? SKIN : 0x202226, 1.15); }
  if (pose === 'camera') { b.round([0, y(1.60), 0.245], [0.15, 0.10, 0.07], 0.015, { color: 0x0e0f11 }); b.tube([[0, y(1.60), 0.27], [0, y(1.60), 0.42]], 0.042, { color: 0x17181b }, 12); }
  ball([0, y(1.615), 0.005], 0.100, SKIN, 1.18); if (summer) { limb([[0, y(1.40), 0], [0, y(1.52), 0.005]], 0.052, SKIN); b.turnX([[0.0, 0.10], [0.07, 0.092], [0.105, 0.05], [0.112, 0.0], [0.215, -0.014], [0.218, -0.022], [0.10, -0.02]], 18, { color: hat, angle: 45, at: (p) => [p[2], y(1.675) + p[0], p[1] - 0.005] }); return b.geometry(); }
  if (rain) {
    // a hood drawn up; bright bands on those who work here; now and then an umbrella
    b.round([0, y(1.47), 0.0], [0.24, 0.10, 0.21], 0.045, { color: coat }); b.turnX([[0.0, 0.152], [0.060, 0.142], [0.105, 0.105], [0.130, 0.045], [0.136, -0.02], [0.128, -0.09], [0.108, -0.15], [0.09, -0.17]], 18, { color: coat, angle: 70, at: (p) => [p[2], y(1.640) + p[0], p[1] - 0.052] });
    if (coat === HIVIS) for (const h of [0.97, 1.20]) for (const s of [1, -1]) b.box([0, y(h), s * 0.166], [0.40, 0.052, 0.012], { color: 0xdfe4e2 });
    if (pose === 'umbrella') { b.tube([[0.20, y(1.22), 0.22], [0.12, y(2.16), 0.10]], 0.009, { color: 0x1b1c1e }, 6); const up: V3 = [0.12, y(2.0), 0.10], R = 0.56, N2 = 16, V2: V3[] = [[up[0], up[1] + 0.20, up[2]]], F2: number[][] = []; for (let j = 1; j <= 4; j++) for (let i = 0; i < N2; i++) { const a = (i / N2) * Math.PI * 2, r = (j / 4) * R * (i % 2 && j === 4 ? 0.95 : 1), h = 0.20 * (1 - (j / 4) ** 2.2); V2.push([up[0] + Math.cos(a) * r, up[1] + h, up[2] + Math.sin(a) * r]); } for (let i = 0; i < N2; i++) { const q = (i + 1) % N2; F2.push([0, 1 + q, 1 + i]); for (let j = 0; j < 3; j++) F2.push([1 + j * N2 + i, 1 + j * N2 + q, 1 + (j + 1) * N2 + q, 1 + (j + 1) * N2 + i]); } b.add({ verts: V2, faces: F2 }, { color: hat, angle: 60 }); b.add({ verts: V2.map((v) => [v[0], v[1] - 0.006, v[2]] as V3), faces: F2.map((f) => [...f].reverse()) }, { color: 0x1a1b1e, angle: 60 }); }
    return b.geometry();
  }
  b.round([0, y(1.49), 0.01], [0.225, 0.11, 0.21], 0.05, { color: hat });
  b.turnX([[0.0, 0.135], [0.055, 0.125], [0.095, 0.085], [0.112, 0.03], [0.116, -0.02], [0.119, -0.055], [0.108, -0.058]], 16, { color: hat, angle: 60, at: (p) => [p[2], y(1.665) + p[0], p[1] - 0.012] }); ball([0, y(1.665) + 0.155, -0.012], 0.036, 0xe8e6e2);
  return b.geometry();
}

/** Little crowds where the road bends, well behind the bank. They step back when a car comes their way; nobody is ever hit. */
export function crowd(w: World, style: 'winter' | 'summer' | 'rain' = 'winter') {
  const summer = style === 'summer', rain = style === 'rain';
  const st = w.stage, r = rng(st.seed * 31 + 5), COAT = rain ? [0x1d2c48, HIVIS, 0x8f1f1c, 0x24303a, 0x22456e, 0x2f3b2c, HIVIS, 0x17191d, 0xb06a18, 0x33475a] : summer ? [0xe8e2d4, 0xb8402c, 0x3f7fa8, 0xd9a640, 0x5f8a5c, 0xf0ece4, 0x2f4668, 0xc97a4a, 0x8a9a6a, 0xd8d0c0] : [0x8e2620, 0x23467f, 0xb4591c, 0x23262b, 0x33524a, 0x2b2f3c, 0x9a7f2a, 0x35506e, 0x74202a, 0x4a4d52], SKINS = [0x5a3826, 0x7a4e34, 0x4a2e20, 0xc4906e, 0x94624a], LEG = summer ? [0x8a7a5c, 0x3a4660, 0xb0a07c, 0x4a4438] : [0x1b1d22, 0x2a3142, 0x3a3630, 0x23262b], HAT = rain ? [0x17191d, 0x1f3f7a, 0x9c1f22, 0x1f5a3c, 0xd8d8d2] : summer ? [0xc9b27c, 0x8a7448, 0xe4dcc4, 0x4a5236, 0xb89a62] : [0x8f2a2c, 0x1f2a4a, 0xa9abae, 0x22252a, 0x2b2d31, 0x3f5a50];
  const poses: Pose[] = rain ? ['hands', 'hands', 'umbrella', 'camera', 'hands', 'wave', 'umbrella', 'hands', 'camera'] : ['hands', 'camera', 'hands', 'camera', 'wave', 'hands', 'camera', 'cheer', 'hands'], looks = Array.from({ length: 14 }, (_, i) => watcher(poses[i % poses.length], COAT[(i * 3) % COAT.length], LEG[i % LEG.length], HAT[(i * 5) % HAT.length], 0.92 + 0.13 * ((i * 7) % 10) / 10, summer ? SKINS[(i * 3) % SKINS.length] : 0, rain)), sunk = summer || rain ? 0.02 : 0.10, cloth = new Material({ color: 0xffffff, roughness: 0.88 }), tape = new Material({ color: 0xffffff, roughness: 0.55, side: 'double' } as never);
  interface One { m: Mesh; home: V3; away: V3; k: number; yaw: number; t: number } const all: { at: V3; list: One[]; tape: Mesh }[] = [];
  const group = (s0: number, side: number, n: number) => {
    const list: One[] = [];
    for (let i = 0; i < n; i++) { const s = s0 + (i - n / 2) * (0.95 + 0.4 * r()) + (r() - 0.5) * 0.5, w0 = st.halfAt(s), p = st.pose(s, side * (w0 + 4.4 + 3.2 * r() * r())), own = st.project(p.pos[0], p.pos[2]); if (!own || Math.abs(own.d) < w0 + 3.6 || Math.abs(own.s - s) > 7) continue; if (st.normal(p.pos[0], p.pos[2], 0.6)[1] < 0.8) continue;
      const m = new Mesh(looks[Math.floor(r() * looks.length)], cloth), yaw = p.heading - side * Math.PI / 2 - side * 0.35 + (r() - 0.5) * 0.7, z = 1; m.position = [p.pos[0] * C, (p.pos[1] - sunk) * C, p.pos[2] * C]; m.quaternion = qAxis([0, 1, 0], yaw); m.scale = [z, z, z]; m.castShadow = true; m.visible = false; w.engine.scene.add(m); list.push({ m, home: p.pos, away: [Math.cos(p.heading) * side, 0, -Math.sin(p.heading) * side], k: 0, yaw, t: r() * 9 }); }
    if (list.length < 2) { for (const o of list) w.engine.scene.remove(o.m); return; }
    // red and white tape on canes between them and the road
    const b = new Builder(), more = rain ? 9 : 0, a = Math.max(2, s0 - n * 0.62 - 0.8 - more), z = Math.min(st.length - 2, s0 + n * 0.62 + 0.8 + more), K = Math.max(2, Math.round((z - a) / 3)), P = Array.from({ length: K + 1 }, (_, i) => st.pose(lerp(a, z, i / K), side * (st.halfAt(lerp(a, z, i / K)) + 3.1)).pos);
    P.forEach((p, i) => { b.tube([[p[0], p[1] - 0.3, p[2]], [p[0], p[1] + 1.0, p[2]]], 0.014, { color: 0xd9c08a }, 6); if (!i) return; const q = P[i - 1], M = 12; for (let j = 0; j < M; j++) { const f = (t: number): V3 => [lerp(q[0], p[0], t), lerp(q[1], p[1], t) + 0.93 - 0.22 * Math.sin(Math.PI * t), lerp(q[2], p[2], t)], u = f(j / M), v = f((j + 1) / M), quad = [u, v, [v[0], v[1] + 0.07, v[2]], [u[0], u[1] + 0.07, u[2]]] as V3[]; b.add({ verts: quad, faces: [[0, 1, 2, 3], [3, 2, 1, 0]] }, { angle: 1, color: j % 2 ? 0xd8221c : 0xf2f2f0 }); } });
    const t = new Mesh(b.geometry(), tape); t.castShadow = false; w.engine.scene.add(t); all.push({ at: st.pose(s0, side * (st.halfAt(s0) + 4)).pos, list, tape: t });
  };
  group(st.startS + 9, 1, 9); group(st.startS + 14, -1, 7); let last = st.startS + 60;
  for (const n of st.notes) if (n.kind === 'corner' && n.grade <= 4 && n.s - last > (rain ? 140 : 210) && n.end < st.finishS - 40) { last = n.s; group(n.s + 0.25 * (n.end - n.s), n.dir, 4 + Math.floor(r() * 6)); if (r() > 0.55) group(n.s - 12, -n.dir, 3 + Math.floor(r() * 4)); }
  group(st.finishS - 8, 1, 10); group(st.finishS - 3, -1, 8);
  let before = 0;
  return (car: V3, eye: V3, t: number) => {
    const dt = clamp(t - before, 0, 0.1); before = t;
    for (const g of all) { const far = Math.min(Math.hypot(g.at[0] - eye[0], g.at[2] - eye[2]), Math.hypot(g.at[0] - car[0], g.at[2] - car[2])), on = far < 190; g.tape.visible = far < 120; for (const o of g.list) { o.m.visible = on; if (!on || far > 60) continue;
      const near = Math.hypot(o.home[0] + o.away[0] * o.k - car[0], o.home[2] + o.away[2] * o.k - car[2]), want = near < 3.4 ? 7 : Math.hypot(o.home[0] - car[0], o.home[2] - car[2]) > 9 ? 0 : o.k; o.k += clamp(want - o.k, -1.4 * dt, 9 * dt);
      const x = o.home[0] + o.away[0] * o.k, z = o.home[2] + o.away[2] * o.k, look = Math.atan2(car[0] - x, car[2] - z), turn = Math.atan2(Math.sin(look - o.yaw), Math.cos(look - o.yaw)); o.t += dt;
      o.m.position = [x * C, ((o.k > 0.01 ? st.height(x, z) : o.home[1]) - sunk + 0.008 * Math.sin(o.t * 2.1) + (o.k > 0.05 && want > o.k ? 0.06 * Math.abs(Math.sin(o.t * 11)) : 0)) * C, z * C]; o.m.quaternion = qAxis([0, 1, 0], o.yaw + clamp(turn, -0.9, 0.9)); } }
  };
}
