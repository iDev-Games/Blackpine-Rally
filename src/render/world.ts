import {
  barkTextures, Environment, FoliageField, generateRock, generateTree, Geometry, grassTuft, Group, InstancedMesh, boxGeometry, Material, Mesh, Terrain, Texture,
  type Engine, type FoliageOptions, type FoliageVariant, type TreeSpecies,
} from 'idev-engine';
import { CELLS as C, clamp, fbm2, lerp, noise2, qAxis, qMul, smoothstep, type Q4, type V3 } from '../core/math';
import type { Post } from '../sim/car';
import { PLACE } from '../stage/places';
import type { Stage } from '../stage/stage';
import { makeSea, plantCoast, wallsAndLights } from './coast';
import { Puddles, waterline, type Run } from './puddles';
import { markings, plantAlps, skyline } from './alps';
import { crowd, plantSnow, poles } from './snow';
import { timberStacks } from './mire';
import { Rain } from './rain';
import { parked, plantSavanna, tables } from './savanna';
import { asphalt, shoulder, fernFrond, forestFloor, gravel, iceOverlay, mudRoad, packedSnow, snowfield, limestone, needleSpray, puddleMask, rock, rutOverlay, terrainAtlas, timber, upload, uploadAlpha } from './textures';

/** Everything the player sees that is not the car. Positions on the engine's side are in cells (0.5 m). */
export type Step = (label: string) => Promise<void>;

const ROW = 0.6;                       // metres between rows of the road mesh
const INNER = [-1.24, -1.04, -0.84, -0.64, -0.44, -0.15, 0.15, 0.44, 0.64, 0.84, 1.04, 1.24];
const OUT = [0.3, 0.62, 1.05, 1.5, 2.1, 2.9, 4.0];

export interface Look { sunDir: V3; sun: number }

const MIRE = () => PLACE.soak > 0;

export class World {
  readonly fields: FoliageField[] = [];
  trees: { field: FoliageField; radius: number; min: number }[] = [];
  readonly fences: { x: number; z: number; id: string; mesh: InstancedMesh; index: number[] }[] = [];
  terrain!: Terrain;
  /** Null where it is dry. */ rain: Rain | null = null; posts: Post[] = []; private runs: Run[] = []; puddles: Puddles | null = null;
  readonly tmp = 0;

  constructor(readonly engine: Engine, readonly stage: Stage) {}

  async build(step: Step, quality: number) {
    await step('Setting the sky'); this.light();
    await step(PLACE.tar ? 'Rolling asphalt' : PLACE.snow ? 'Ploughing the road' : 'Crushing gravel'); await this.road(step);
    await step('Raising the hills'); this.land();
    if (PLACE.id === 'vesper') { await step('Filling the sea'); this.tide = makeSea(this); await plantCoast(this, step, Math.min(1, quality + 0.25)); await step('Laying dry stone walls'); wallsAndLights(this); this.gates(); return; }
    if (PLACE.tar) { await step('Painting the lines'); markings(this); await plantAlps(this, step, quality); await step('Building the parapet'); wallsAndLights(this); this.tide = skyline(this); this.gates(); return; }
    if (PLACE.snow) { await plantSnow(this, step, quality); await step('Letting people in'); const a = poles(this), b = crowd(this); this.living = (car, eye, t) => { a(car); b(car, eye, t); }; this.gates(); return; }
    if (PLACE.id === 'marabou') { await plantSavanna(this, step, Math.min(1, quality + 0.1)); await step('Letting people in'); tables(this); parked(this); const b = crowd(this, 'summer'); this.living = (car, eye, t) => b(car, eye, t); this.gates(); return; }
    await step('Planting the forest'); await this.forest(step, quality);
    await step('Building fences'); this.furniture();
    if (MIRE()) { await step('Letting people in'); timberStacks(this); const b = crowd(this, 'rain'); this.living = (car, eye, t) => b(car, eye, t); this.rain = new Rain(this.engine, this.stage, PLACE.rain, quality); }
  }

  // ------------------------------------------------------------------------------------------------ light and air: low sun after rain
  light() {
    const r = this.engine.renderer, A = PLACE.light, dir: V3 = A.dir, night = PLACE.night;
    r.sun.direction = dir; r.sun.intensity = A.sun;
    Object.assign(r.atmosphere, A.atmosphere);
    r.volumetricFog = { ...A.fog };
    r.bloom = { strength: 0.16, threshold: 1.1, knee: 0.6 };
    r.taa = true;
    r.grade = { exposure: A.exposure, contrast: 1.03, saturation: A.saturation, temperature: A.temperature, shadows: 0x7f8285, highlights: 0x86827c };
    // what paint and puddles mirror, and the light under the trees: a pale sky ringed by dark conifers
    const W = 256, H = 128, data = new Float32Array(W * H * 4), L = Math.hypot(...dir), s = dir.map((v) => v / L);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const lon = (x / W) * Math.PI * 2, lat = Math.PI * (0.5 - (y + 0.5) / H), d: V3 = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
      const u = x / W, tooth = Math.abs(((u * 46 + noise2(u * 30, 1, 3)) % 1) - 0.5) * 2, wrapN = lerp(noise2(u * 12, 0, 9), noise2(u * 12 - 12, 0, 9), smoothstep(0.85, 1, u)), line = 0.26 + 0.3 * wrapN + 0.13 * (1 - tooth);
      const up = clamp(d[1], 0, 1), cloud = smoothstep(0.42, 0.72, fbm2(d[0] / (d[1] + 0.25) * 1.6, d[2] / (d[1] + 0.25) * 1.6, 4, 12)), g = Math.max(0, d[0] * s[0] + d[1] * s[1] + d[2] * s[2]);
      let c: V3 = [lerp(0.6, 0.34, Math.sqrt(up)), lerp(0.62, 0.41, Math.sqrt(up)), lerp(0.62, 0.5, Math.sqrt(up))]; c = [lerp(c[0], 0.85, cloud * 0.75), lerp(c[1], 0.86, cloud * 0.75), lerp(c[2], 0.88, cloud * 0.75)];
      const glow = Math.pow(g, 24) * 1.6 + Math.pow(g, 5) * 0.35; c = [c[0] + glow * 1.1, c[1] + glow * 0.9, c[2] + glow * 0.62];
      const t = smoothstep(line + 0.015, line - 0.015, d[1]); if (t > 0) { const k = 0.6 + 0.8 * noise2(u * 220, d[1] * 30, 4); c = [lerp(c[0], 0.052 * k, t), lerp(c[1], 0.06 * k, t), lerp(c[2], 0.045 * k, t)]; }
      if (d[1] < 0) { const k = smoothstep(0, -0.15, d[1]); c = [lerp(c[0], 0.15, k), lerp(c[1], 0.125, k), lerp(c[2], 0.095, k)]; }
      if (PLACE.id === 'marabou') { const e = Math.pow(1 - up, 3), cl = cloud * 0.35; c = [lerp(0.16, 0.72, e), lerp(0.30, 0.68, e), lerp(0.62, 0.62, e)]; c = [lerp(c[0], 0.95, cl) + glow * 1.2, lerp(c[1], 0.92, cl) + glow * 0.85, lerp(c[2], 0.88, cl) + glow * 0.5]; const t = smoothstep(line * 0.22 + 0.01, line * 0.22 - 0.01, d[1]); c = [lerp(c[0], 0.20, t), lerp(c[1], 0.17, t), lerp(c[2], 0.10, t)]; if (d[1] < 0) { const k = smoothstep(0, -0.12, d[1]); c = [lerp(c[0], 0.36, k), lerp(c[1], 0.17, k), lerp(c[2], 0.09, k)]; } }
      else if (MIRE()) { const e = Math.pow(1 - up, 2), sh = 0.92 + 0.16 * cloud; c = [lerp(0.60, 0.40, e) * sh, lerp(0.65, 0.45, e) * sh, lerp(0.68, 0.46, e) * sh]; const w2 = smoothstep(line * 1.25 + 0.03, line * 1.25 - 0.03, d[1]), k = 0.6 + 0.8 * noise2(u * 220, d[1] * 30, 4); c = [lerp(c[0], 0.050 * k, w2), lerp(c[1], 0.062 * k, w2), lerp(c[2], 0.046 * k, w2)]; if (d[1] < 0) { const k2 = smoothstep(0, -0.15, d[1]); c = [lerp(c[0], 0.085, k2), lerp(c[1], 0.075, k2), lerp(c[2], 0.055, k2)]; } }
      else if (PLACE.snow) { const e = Math.pow(1 - up, 3.2), side = 0.5 + 0.5 * (d[0] * s[0] + d[2] * s[2]) / Math.max(0.2, Math.hypot(d[0], d[2])), hz: V3 = [lerp(0.21, 0.46, side), lerp(0.23, 0.34, side), lerp(0.30, 0.33, side)]; c = [lerp(0.085, hz[0], e), lerp(0.115, hz[1], e), lerp(0.18, hz[2], e)]; const w2 = smoothstep(line * 0.55 + 0.015, line * 0.55 - 0.015, d[1]); c = [lerp(c[0], 0.050, w2 * 0.85), lerp(c[1], 0.062, w2 * 0.85), lerp(c[2], 0.088, w2 * 0.85)]; if (d[1] < 0) { const k = smoothstep(0, -0.12, d[1]); c = [lerp(c[0], 0.20, k), lerp(c[1], 0.22, k), lerp(c[2], 0.26, k)]; } }
      else if (night) { const e = Math.pow(1 - up, 5), gl = Math.pow(g, 60) * 5 + Math.pow(g, 8) * 0.22; c = [0.012 + 0.05 * e + gl * 0.75, 0.020 + 0.075 * e + gl * 0.88, 0.042 + 0.12 * e + gl]; if (d[1] < 0) { const k = smoothstep(0, -0.1, d[1]); c = [lerp(c[0], 0.022, k), lerp(c[1], 0.022, k), lerp(c[2], 0.024, k)]; } }
      const o = (y * W + x) * 4; data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 1;
    }
    const env = Environment.fromEquirect(this.engine.device, { width: W, height: H, data }, { size: 128, intensity: A.env }); env.showBackground = false; r.environment = env;
  }

  // ------------------------------------------------------------------------------------------------ the road: a fine mesh, wheel tracks laid over it, puddles
  private async road(step: Step) {
    const st = this.stage, d = this.engine.device, pale = PLACE.id === 'vesper', red = PLACE.id === 'marabou', cold = PLACE.snow > 0, tar = PLACE.tar, g = tar ? asphalt(1024) : cold ? packedSnow(1024) : MIRE() ? mudRoad(1024) : gravel(1024, 1, red ? 'red' : pale ? 'pale' : undefined);
    const mat = new Material({ color: 0xffffff, roughness: 1, normalScale: 1.15, ...upload(d, g, 0.95) });
    const drift = cold || tar || MIRE() ? new Material({ color: 0xffffff, roughness: 1, normalScale: 1, ...upload(d, tar ? shoulder(1024) : cold ? snowfield(1024, 17) : forestFloor(1024, 5, 1.1), tar || !cold ? 0.9 : 0.55) }) : null;
    const dry = new Material({ color: 0xffffff, roughness: 1, transparent: true, normalScale: 0.9, ...uploadAlpha(d, cold ? iceOverlay(512, false) : rutOverlay(512, false, 4, pale, red), 0.7) });
    const wet = new Material({ color: 0xffffff, roughness: 1, transparent: true, normalScale: 0.8, ...uploadAlpha(d, cold ? iceOverlay(512, true) : rutOverlay(512, true, 5), 0.6) });
    const water = this.water = new Material({ color: tar ? 0x15171a : MIRE() ? 0x3b3024 : 0x1f1913, roughness: tar ? 0.16 : 0.2, transparent: true, opacity: 0.88, map: Texture.fromPixels(d, 256, 256, puddleMask()) });
    await step('Laying the road');
    const rows = Math.floor((st.length - 1) / ROW), per = 66, cols = (s: number, w: number) => { const l = st.line(s), a: number[] = []; for (const o of [...OUT].reverse()) a.push(-(w + o)); for (let k = 0; k < 4; k++) a.push(lerp(-w, l - 1.24, k / 4)); for (const o of INNER) a.push(l + o); for (let k = 1; k <= 4; k++) a.push(lerp(l + 1.24, w, k / 4)); for (const o of OUT) a.push(w + o); return a; };
    const N = OUT.length * 2 + 8 + INNER.length, first = OUT.length + 4, soft = MIRE() ? OUT.length - 3 : OUT.length;                   // columns at each side that wear the verge's material
    for (let r0 = 0; r0 < rows; r0 += per) {
      const n = Math.min(per, rows - r0) + 1, P = new Float32Array(n * N * 3), Nn = new Float32Array(n * N * 3), U = new Float32Array(n * N * 2), K = new Uint8Array(n * N * 4), I: number[] = [], J: number[] = [];
      const wetness: number[] = [];
      for (let r = 0; r < n; r++) {
        const s = (r0 + r) * ROW, w = st.halfAt(s), h = st.headAt(s), ch = Math.cos(h), sh = Math.sin(h), c0 = st.pose(s).pos, ds = cols(s, w), wt = st.wetAt(s); wetness.push(wt);
        for (let q = 0; q < N; q++) {
          const o = r * N + q, e = ds[q], x = c0[0] + ch * e, z = c0[2] - sh * e, a = Math.abs(e); let y = st.height(x, z); const nr = st.normal(x, z, 0.16);
          if (q === 0 || q === N - 1) y -= 0.5; else if (q === 1 || q === N - 2) y -= 0.04;
          P[o * 3] = x * C; P[o * 3 + 1] = y * C; P[o * 3 + 2] = z * C; Nn[o * 3] = nr[0]; Nn[o * 3 + 1] = nr[1]; Nn[o * 3 + 2] = nr[2]; const wide = tar ? 5.3 : 2.9; U[o * 2] = e / wide; U[o * 2 + 1] = s / wide;
          // tone: paler, drier crown; darker damp tracks and ditches; the verge turns to soil and moss
          const big = fbm2(x / 7, z / 7, 3, 61), l = st.line(s), rut = Math.exp(-((Math.abs(e - l) - 0.84) ** 2) * 9), off = cold ? smoothstep(w - 0.5, w + 0.3, a) : smoothstep(w + 0.2, w + 1.5, a);
          let t = 0.8 + 0.42 * (big - 0.5) + 0.1 * (1 - rut) - 0.12 * rut - 0.3 * wt; if (!cold && !tar) t *= 1 - 0.28 * Math.exp(-((a - w - 1.05) ** 2) * 5);
          if (cold) { const old = smoothstep(0.55, 0.75, fbm2(x / 2.2, z / 2.2, 3, 62)); t = lerp(0.90 + 0.16 * (big - 0.5) - 0.05 * rut - 0.12 * wt, 1.02 - 0.10 * old * (1 - smoothstep(w + 0.8, w + 2, a)), off); } if (tar) { t = a > w ? 0.95 + 0.4 * (big - 0.5) : (0.98 + 0.3 * (big - 0.5) - 0.10 * rut - 0.16 * wt) * (1 - 0.32 * smoothstep(0.50, 0.62, fbm2(s / 9, e / 2.6, 3, 64))); } const c: V3 = tar ? [t, t, t] : cold ? [t * lerp(0.95, 1, off), t * lerp(0.97, 1, off), t] : red ? [t * lerp(1.0, 0.90, off), t * lerp(1.0, 0.88, off), t * lerp(1.0, 0.84, off)] : pale ? [t * lerp(1.0, 0.84, off), t * lerp(0.98, 0.80, off), t * lerp(0.94, 0.70, off)] : MIRE() ? ((q < soft || q > N - soft - 1) ? (() => { const g = smoothstep(w + 1.3, w + 2.3, a + 0.6 * (big - 0.5)), m = 0.80 + 0.7 * (big - 0.5); return [lerp(0.42, 1.0, g) * m, lerp(0.42, 1.06, g) * m, lerp(0.40, 0.86, g) * m] as V3; })() : [t * lerp(1, 0.62, off), t * lerp(0.98, 0.62, off), t * lerp(0.95, 0.52, off)]) : [t * lerp(1.0, 0.62, off), t * lerp(0.97, 0.66, off), t * lerp(0.92, 0.46, off)];
          K[o * 4] = clamp(c[0] * 255, 0, 255); K[o * 4 + 1] = clamp(c[1] * 255, 0, 255); K[o * 4 + 2] = clamp(c[2] * 255, 0, 255); K[o * 4 + 3] = 255;
          if (r < n - 1 && q < N - 1) { const b = o + N; (drift && (q < soft || q > N - soft - 2) ? J : I).push(o, b, o + 1, o + 1, b, b + 1); }
        }
      }
      const m = new Mesh(new Geometry({ positions: P, normals: Nn, uvs: U, colors: K, indices: I }), mat); m.castShadow = false; this.engine.scene.add(m); if (drift) { const e = new Mesh(new Geometry({ positions: P, normals: Nn, uvs: U, colors: K, indices: J }), drift); e.castShadow = false; this.engine.scene.add(e); }
      // the two wheel tracks: the same vertices a hair higher
      if (!tar) for (const [mt, lo, hi, lift] of [[dry, -1, 0.42, 0.006], [wet, 0.12, 2, 0.011]] as [Material, number, number, number][]) {
        const p: number[] = [], nn: number[] = [], uv: number[] = [], id: number[] = [], cl: number[] = [];
        for (const start of [0, 7]) for (let r = 0; r < n; r++) {
          for (let q = 0; q < 5; q++) { const o = r * N + first + start + q; p.push(P[o * 3], P[o * 3 + 1] + lift * C, P[o * 3 + 2]); nn.push(Nn[o * 3], Nn[o * 3 + 1], Nn[o * 3 + 2]); uv.push(0.02 + q * 0.24, ((r0 + r) * ROW) / 3.1 + (start ? 0.37 : 0)); let soak = 0; for (const j of [-2, -1, 0, 1, 2]) { const o = (r0 + r + j) * ROW; soak = Math.max(soak, st.puddle(o, st.line(o) + (start ? 0.84 : -0.84)) * (1 - 0.18 * Math.abs(j))); } const v = (175 + 60 * noise2((r0 + r) * 0.11, start, 8)) * (1 - 0.5 * smoothstep(0.05, 0.5, soak)); /* the ground round a puddle is soaked */ cl.push(v, v, v, 255); }
          if (r < n - 1 && wetness[r] >= lo && wetness[r] < hi) { const b = p.length / 3 - 5; for (let q = 0; q < 4; q++) id.push(b + q, b + q + 5, b + q + 1, b + q + 1, b + q + 5, b + q + 6); }
        }
        if (id.length) { const t = new Mesh(new Geometry({ positions: p, normals: nn, uvs: uv, colors: cl, indices: id }), mt); t.castShadow = false; this.engine.scene.add(t); }
      }
      // puddles: flat water a few centimetres deep in the ruts, so the banks of the rut draw the shoreline
      const p: number[] = [], id: number[] = [], nn: number[] = [], uv: number[] = [];
      for (const side of [-0.84, 0.84]) {
        const deep = (r: number) => { const s = (r0 + r) * ROW; return st.puddle(s, st.line(s) + side) > 0.2; };
        for (let r = 0; r < n; r++) {
          if (!deep(r)) continue; let e = r; while (e + 1 < n && deep(e + 1)) e++; const a = Math.max(0, r - 2), z = Math.min(n - 1, e + 2); this.runs.push({ side, a: (r0 + a) * ROW, z: (r0 + z) * ROW });
          for (let q = a; q <= z; q++) {
            const o = waterline(st, side, (r0 + q) * ROW, ROW);
            const b = p.length / 3; for (const u of [0, 1]) { const e2 = (u - 0.5) * o.w; p.push((o.x + o.ch * e2) * C, o.y * C, (o.z - o.sh * e2) * C); nn.push(0, 1, 0); uv.push(u, (q - a) / Math.max(1, z - a)); }
            if (q < z) id.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
          r = z;
        }
      }
      if (id.length) { const t = new Mesh(new Geometry({ positions: p, normals: nn, uvs: uv, indices: id }), water); t.castShadow = false; this.engine.scene.add(t); }
      if (r0 % (per * 12) === 0) await step('Laying the road');
    }
  }

  // ------------------------------------------------------------------------------------------------ the land
  private land() {
    const st = this.stage, res = 1025, size = st.size * C, h = new Float32Array(res * res), c = size / (res - 1) / C;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const x = i * c, z = j * c, p = st.project(x, z); let y = st.height(x, z);
      if (p) { const a = Math.abs(p.d), w = st.halfAt(p.s); y -= 0.9 * (1 - smoothstep(w + 1.7, w + 3.6, a)); }         // under the road mesh the coarse terrain ducks out of the way
      const e = Math.min(i, j, res - 1 - i, res - 1 - j); if (e < 60 && (PLACE.sea === null || st.hill(x, z) > PLACE.sea)) y += (1 - e / 60) ** 2 * 34;                         // the map's rim climbs, so its edge is never a horizon
      h[j * res + i] = y * C;
    }
    const tarry = PLACE.tar; const t = (this.terrain = new Terrain(h, res, {
      size, resolution: res, edgeBlend: 0, sandLevel: 0, castShadow: false, chunk: 64, lod: { distances: [150, 340] },
      palette: tarry ? { grass: 0x45461f, grass2: 0x574f28, dirt: 0x3f3627, rock: 0x66635f, snow: 0x66635f, sand: 0x3f3627 } : PLACE.snow ? { grass: 0xdfe6ef, grass2: 0xe6ebf2, dirt: 0xd9e1ec, rock: 0x77767c, snow: 0xe6ebf2, sand: 0xdfe6ef } : PLACE.id === 'marabou' ? { grass: 0x8a7350, grass2: 0x80593e, dirt: 0x7c4a34, rock: 0x86634e, snow: 0x86634e, sand: 0x7c4a34 } : PLACE.id === 'vesper' ? { grass: 0x6e6246, grass2: 0x796a48, dirt: 0x75664d, rock: 0x9b907c, snow: 0x9b907c, sand: 0x75664d } : MIRE() ? { grass: 0x2f3719, grass2: 0x3c431c, dirt: 0x33281c, rock: 0x45463c, snow: 0x45463c, sand: 0x33281c } : { grass: 0x3d3a20, grass2: 0x47401f, dirt: 0x3f3324, rock: 0x55524a, snow: 0x55524a, sand: 0x44331f },
      tint: (x, z) => { const p = st.project(x / C, z / C); if (tarry && !p) { const k = smoothstep(0.36, 0.54, fbm2(x / 150, z / 150, 3, (PLACE.land ?? 0) + 70)) * (0.75 + 0.4 * noise2(x / 9, z / 9, 6)) * smoothstep(0.45, 0.65, st.normal(x / C, z / C, 1.5)[1]); return k > 0.03 ? [0x232c1b, Math.min(0.85, k * 0.8)] : null; } if (PLACE.snow) { if (p) return null; const k = smoothstep(0.40, 0.56, fbm2(x / 170, z / 170, 3, st.seed + 70)) * (0.75 + 0.4 * noise2(x / 9, z / 9, 6)); return k > 0.03 ? [0x47515f, Math.min(0.85, k * 0.8)] : null; } const dry = PLACE.id === 'vesper'; if (dry && (!p || Math.abs(p.d) - st.halfAt(p.s) > 5)) { const n = smoothstep(0.42, 0.62, fbm2(x / 34, z / 34, 3, (PLACE.land ?? 0) + 72)), k = n > 0.05 ? n * smoothstep(0.62, 0.85, st.normal(x / C, z / C, 1.5)[1]) : 0; return k > 0.03 ? [0x35371f, k * 0.62] : null; } if (!p) return null; const a = Math.abs(p.d) - st.halfAt(p.s), k = 1 - smoothstep(1.2, 3.4, a + 1.2 * (noise2(x / 5, z / 5, 5) - 0.5)); return k > 0.02 ? [PLACE.id === 'marabou' ? 0x7e4630 : PLACE.id === 'vesper' ? 0x86765a : MIRE() ? 0x38301c : 0x4d3f2c, k * (MIRE() ? 0.6 : 0.85)] : null; },
    }));
    const a = terrainAtlas(PLACE.snow ? [snowfield(512, 14), snowfield(512, 15), rock(512, 3), snowfield(512, 14)] : [PLACE.id === 'vesper' || PLACE.id === 'marabou' ? gravel(512, 14, 'pale') : forestFloor(512, 2, MIRE() ? 1 : 0), gravel(512, 9), PLACE.id === 'vesper' || PLACE.id === 'marabou' ? limestone(512, 6) : rock(512, 3), gravel(512, 9)]), d = this.engine.device;
    t.addSplat(d, { tile: 5, macro: 0.9 });
    t.material.map = Texture.fromPixels(d, a.size, a.size, a.albedo, { srgb: false }); t.material.normalMap = Texture.fromPixels(d, a.size, a.size, a.normal, { srgb: false }); t.material.normalScale = 1; t.material.roughness = 0.95;
    this.engine.scene.add(t); this.engine.useTerrain(t);
  }

  // ------------------------------------------------------------------------------------------------ plants
  private async forest(step: Step, quality: number) {
    const st = this.stage, d = this.engine.device, scene = this.engine.scene, r = this.engine.renderer;
    const ground = { heightAt: (x: number, z: number) => st.height(x / C, z / C) * C, normalAt: (x: number, z: number) => st.normal(x / C, z / C, 0.6) };
    /** Metres outside the road's edge (negative on it), 99 when far. */
    const outside = (x: number, z: number) => { const p = st.project(x / C, z / C); if (!p) return 99; const s = p.s; if (s < 70 && Math.abs(p.d) < 13) return Math.abs(p.d) - 13; return Math.abs(p.d) - st.halfAt(s); };
    const px = (n: number, rgba: Uint8Array) => Texture.fromPixels(d, n, n, rgba);
    const bark = (seed: number, color: number) => { const b = barkTextures('conifer', seed, 256); for (let i = 0; i < b.albedo.length; i += 4) { const g = 0.4 * b.albedo[i] + 0.45 * b.albedo[i + 1] + 0.15 * b.albedo[i + 2]; for (let k = 0; k < 3; k++) b.albedo[i + k] = clamp((g + (b.albedo[i + k] - g) * 0.3) * 1.35, 0, 255); } return new Material({ color, roughness: 0.95, normalScale: 1.6, map: Texture.fromPixels(d, b.width, b.height, b.albedo), normalMap: Texture.fromPixels(d, b.width, b.height, b.normal, { srgb: false }) }); };
    const wind = { strength: 0.35, scale: 0.05, speed: 1.1, height: 50 };
    const needles = new Material({ color: 0xffffff, map: px(256, needleSpray(256, 1)), alphaCutoff: 0.36, keepNormals: true, roughness: 0.9, wind, translucency: 0.35 });
    /** The wet wood: older, darker spruce with bare trunks below, moss, bracken; the mist hides what is far, so less of it is planted. */ const wetWood = MIRE();
    const spruce: TreeSpecies = {
      name: 'spruce', height: wetWood ? [50, 68] : [44, 62], trunkLength: 0.97, trunkRadius: 0.0088, taper: 0.1, lean: 0.012, trunkWobble: 0.01,
      levels: [{ count: [58, 70], start: wetWood ? 0.20 : 0.13, angle: [82, 104], length: [0.74, 1.06], radius: 0.2, up: -0.012, wobble: 0.05, segments: 4, sides: 3 }, { count: [9, 12], start: 0.12, angle: [48, 66], length: [0.3, 0.46], radius: 0.4, up: -0.05, wobble: 0.08, segments: 2, sides: 3 }],
      crown: (t) => Math.pow(Math.max(0, 1 - t), 0.8) * 0.17 + 0.012, leaf: { kind: 'needle', size: [1.3, 2.0], density: 1.5, colors: wetWood ? [0x7f9a74, 0x6f8c69, 0x8ba67c, 0x638060] : [0x9aa886, 0x8b9c7c, 0xa8b48c, 0x7c8f70], clump: 0.5, hang: 0.6 }, bark: [0x8d9290, 0xaeb2ac],
    };
    const pine: TreeSpecies = {
      name: 'pine', height: [46, 60], trunkLength: 0.9, trunkRadius: 0.0088, taper: 0.35, lean: 0.03, trunkWobble: 0.025,
      levels: [{ count: [22, 30], start: 0.5, angle: [62, 98], length: [0.12, 0.2], radius: 0.28, up: 0.01, wobble: 0.13, segments: 4, sides: 3 }, { count: [7, 10], start: 0.25, angle: [35, 62], length: [0.3, 0.5], radius: 0.5, up: 0.03, wobble: 0.18, segments: 2, sides: 3 }],
      crown: (t) => 0.35 + 0.65 * Math.sin(Math.PI * clamp((t - 0.42) / 0.6, 0, 1)), leaf: { kind: 'needle', size: [1.6, 2.3], density: 2.0, colors: [0xaab890, 0x9cac84, 0xb8c298], clump: 0.6, hang: 0.25 }, bark: [0x9f9c94, 0xc4b8a8],
    };
    const young: TreeSpecies = { ...spruce, height: [9, 18], trunkRadius: 0.016, levels: [{ ...spruce.levels[0], count: [26, 34], start: 0.03 }, { ...spruce.levels[1], count: [6, 9] }], crown: (t) => Math.pow(Math.max(0, 1 - t), 0.8) * 0.3 + 0.03, leaf: { ...spruce.leaf, size: [0.8, 1.3], density: 2.2, colors: [0xaebf90, 0x9fb286, 0xbcc89a] } };
    const barkS = bark(3, wetWood ? 0x7a7f68 : 0x8b9490), barkP = bark(5, 0xa3968a);
    const variants = (sp: TreeSpecies, seeds: number[], b: Material, lods: (0 | 1 | 2)[]): FoliageVariant[] => seeds.map((seed) => { const mk = (lod: 0 | 1 | 2) => { const t = generateTree(sp, seed, { lod }), castShadow = lod < 2 || quality > 0.3; return [{ geometry: new Geometry(t.trunk), material: b, castShadow }, { geometry: new Geometry(t.leaves), material: needles, castShadow }]; }; return { lods: lods.map(mk), bake: mk(0) }; });
    const base = (o: Partial<FoliageOptions>): FoliageOptions => ({ ground, cell: 12, radius: 420, perCell: 3, ...o });
    const wood = (x: number, z: number) => smoothstep(0.2, 0.42, fbm2(x / 150, z / 150, 3, st.seed + 70));
    const imp = (from: number, tile: number) => ({ device: d, renderer: r, from, frames: 10, tile, gpu: true });
    this.shade = lerp(92, 150, smoothstep(0.25, 1, quality));
    const treeR = (wetWood ? 400 : 560) * lerp(0.7, 1, quality);
    /** Real trees as far as this (cells); flat pictures of trees beyond it. */
    const solid = lerp(90, 230, quality), mid = lerp(52, 92, quality);
    const add = (f: FoliageField, radius = 0, min = 0) => { this.fields.push(f); if (radius) this.trees.push({ field: f, radius, min }); return f; };
    await step('Growing spruce');
    add(new FoliageField(scene, variants(spruce, [1, 2, 3], barkS, [0, 1, 2]), base({ seed: 1, perCell: 5, radius: treeR, edgeFade: 0.05, plantHeight: 64, sink: 0.5, minNormalY: 0.4, scale: [0.72, 1.12], lodDistances: [lerp(16, 26, quality), mid], fadeWidth: 0.05, impostor: imp(solid, 192), minInterval: 40, buildMs: 2.5, density: (x, z) => { const o = outside(x, z); return o < 4.2 ? 0 : wetWood ? lerp(0.28, 0.62, smoothstep(5, 13, o)) * (0.45 + 0.55 * wood(x, z)) : wood(x, z) * lerp(0.16, 0.62, smoothstep(5, 15, o)); } })), 0.0088 * 53, 0);
    await step('Growing pine');
    add(new FoliageField(scene, variants(pine, [4, 5, 6], barkP, [0, 1, 2]), base({ seed: 2, perCell: 4, radius: treeR, edgeFade: 0.05, plantHeight: 64, sink: 0.5, minNormalY: 0.4, scale: [0.8, 1.15], lodDistances: [lerp(16, 26, quality), mid], fadeWidth: 0.05, impostor: imp(solid, 192), minInterval: 40, buildMs: 2.5, density: (x, z) => (outside(x, z) < 3.4 ? 0 : (wetWood ? 0.12 : 0.34) * smoothstep(0.35, 0.6, fbm2(x / 90, z / 90, 3, st.seed + 71))) })), 0.0088 * 53, 0);
    await step('Growing saplings');
    add(new FoliageField(scene, variants(young, [7, 8, 9], barkS, [0, 1, 2]), base({ seed: 3, perCell: 3, radius: 260, plantHeight: 20, sink: 0.2, minNormalY: 0.4, scale: [0.6, 1.3], lodDistances: [22, 60], fadeWidth: 0.05, impostor: imp(solid * 0.6, 96), minInterval: 50, buildMs: 1.5, density: (x, z) => { const o = outside(x, z); return o < 3 ? 0 : 0.5 * smoothstep(0.52, 0.7, fbm2(x / 34, z / 34, 3, st.seed + 72)); } })));

    await step('Sowing grass');
    const blade = new Material({ color: 0xffffff, roughness: 0.85, keepNormals: true, translucency: 0.2, wind: { strength: 0.22, scale: 0.12, speed: 1.9, height: 1.7 } });
    const tuft = (seed: number, h: number, dry: number, lod: number): Geometry => new Geometry(grassTuft({ seed, blades: lod ? 9 : 26, height: h, width: lod ? 0.085 : 0.04, spread: 0.62, bend: 0.62, segments: lod ? 2 : 4, root: 0x23270f, tip: wetWood ? 0x5c7a34 : 0x6d763c, dry: wetWood ? dry * 0.55 : dry }));
    const grassR = lerp(90, wetWood ? 120 : 140, quality), farR = wetWood ? lerp(140, 210, quality) : lerp(180, 340, quality);
    const grassV = ([[1, 1.0, 0.25], [2, 1.35, 0.4], [3, 0.7, 0.2], [4, 1.7, 0.55]] as const).map(([s, h, dry]): FoliageVariant => ({ lods: [[{ geometry: tuft(s, h, dry, 0), material: blade, castShadow: false }], [{ geometry: tuft(s, h, dry, 1), material: blade, castShadow: false }]] }));
    const gpu = { device: d, renderer: r } as FoliageOptions['gpu'];
    add(new FoliageField(scene, grassV, { ground, cell: 4, radius: grassR, perCell: Math.round(26 * lerp(0.5, 1, quality)), seed: 11, scale: [0.6, 1.25], tilt: 0.5, sink: 0.05, minNormalY: 0.4, lodDistances: [38], plantHeight: 3, buildMs: 3, gpu, density: (x, z) => {
      const o = outside(x, z); if (o < 0.45) return 0; const n = noise2(x / 5, z / 5, 81), verge = smoothstep(0.4, 1.3, o) * (1 - smoothstep(5, 11, o)); return verge * (0.22 + 0.9 * smoothstep(0.25, 0.7, n)) + 0.13 * smoothstep(0.5, 0.75, fbm2(x / 26, z / 26, 2, 82)); } }));
    /* Further out: fewer, broader tufts that take over where the fine ones shrink away. */
    const wide = (seed: number, h: number, dry: number): Geometry => new Geometry(grassTuft({ seed, blades: 12, height: h, width: 0.15, spread: 1.25, bend: 0.62, segments: 2, root: 0x23270f, tip: wetWood ? 0x5c7a34 : 0x6d763c, dry: wetWood ? dry * 0.55 : dry }));
    add(new FoliageField(scene, ([[5, 1.1, 0.25], [6, 1.4, 0.4], [7, 1.7, 0.55]] as const).map(([s, h, dry]): FoliageVariant => ({ lods: [[{ geometry: wide(s, h, dry), material: blade, castShadow: false }]] })), { ground, cell: 8, radius: farR, innerRadius: grassR * 0.8, innerFade: 0.2, perCell: Math.round(20 * lerp(0.5, 1, quality)), seed: 15, scale: [0.7, 1.3], tilt: 0.5, sink: 0.05, minNormalY: 0.4, plantHeight: 3, buildMs: 1.5, gpu, density: (x, z) => {
      const o = outside(x, z); if (o < 0.45) return 0; const n = noise2(x / 5, z / 5, 81), verge = smoothstep(0.4, 1.3, o) * (1 - smoothstep(5, 11, o)); return verge * (0.22 + 0.9 * smoothstep(0.25, 0.7, n)) + 0.13 * smoothstep(0.5, 0.75, fbm2(x / 26, z / 26, 2, 82)); } }));
    await step('Unrolling ferns');
    const fern = new Material({ color: wetWood ? 0xa9c28a : 0xc8cfa4, map: px(256, fernFrond(256, 2)), alphaCutoff: 0.5, roughness: 0.8, keepNormals: true, translucency: 0.4, wind: { strength: 0.16, scale: 0.12, speed: 1.6, height: 1.8 } });
    add(new FoliageField(scene, [1, 2, 3].map((s): FoliageVariant => ({ lods: [[{ geometry: fernPlant(s, 4), material: fern, castShadow: true }], [{ geometry: fernPlant(s, 2), material: fern, castShadow: false }]] })), { ground, cell: 8, radius: lerp(110, wetWood ? 130 : 180, quality), perCell: 7, seed: 12, scale: [0.7, 1.45], tilt: 0.3, sink: 0.05, minNormalY: 0.4, lodDistances: [45], plantHeight: 3, buildMs: 1.5, gpu, density: (x, z) => { const o = outside(x, z); return o < 1.7 ? 0 : (wetWood ? 0.9 : 0.75) * smoothstep(wetWood ? 0.36 : 0.46, wetWood ? 0.54 : 0.64, fbm2(x / 22, z / 22, 3, 83)) * smoothstep(1.5, 4, o); } }));
    const bracken = wetWood ? new FoliageField(scene, [4, 5].map((s): FoliageVariant => ({ lods: [[{ geometry: fernPlant(s, 4), material: new Material({ color: 0xc08a50, map: px(256, fernFrond(256, 2)), alphaCutoff: 0.5, roughness: 0.85, keepNormals: true, translucency: 0.3, wind: { strength: 0.16, scale: 0.12, speed: 1.6, height: 1.8 } }), castShadow: false }]] })), { ground, cell: 8, radius: lerp(80, 120, quality), perCell: 4, seed: 16, scale: [0.6, 1.2], tilt: 0.45, sink: 0.12, minNormalY: 0.4, plantHeight: 3, buildMs: 1, gpu, density: (x, z) => { const o = outside(x, z); return o < 1.7 ? 0 : 0.6 * smoothstep(0.50, 0.66, fbm2(x / 14, z / 14, 3, 84)) * smoothstep(1.5, 3.4, o); } }) : null;
    await step('Scattering stones');
    const rk = rock(512, 5), stoneMat = new Material({ color: wetWood ? 0x8f9a72 : 0xd8d4c8, roughness: 0.95, triplanar: 3, ...pick(upload(d, rk, 0.55)) });
    const rocks = (seeds: number[]): FoliageVariant[] => seeds.map((s) => ({ lods: ([2, 1, 0] as const).map((detail) => { const g = generateRock(s, { detail, kind: 'granite' }); return [{ geometry: smoothRock(g), material: stoneMat, castShadow: detail > 0 }]; }) }));
    add(new FoliageField(scene, rocks([1, 2, 3, 4]), { ground, cell: 7, radius: 150, perCell: 4, seed: 13, scale: [0.16, 0.62], tilt: 0.7, sink: 0.12, minNormalY: 0.3, lodDistances: [30, 70], plantHeight: 2, buildMs: 1, gpu, density: (x, z) => { const o = outside(x, z); return o < 0.2 ? 0 : 0.5 * (1 - smoothstep(1.4, 4, o)) + 0.08; } }));
    const boulders = add(new FoliageField(scene, rocks([11, 12, 13]), { ground, cell: 22, radius: 300, perCell: 1, seed: 14, scale: [1.0, 2.6], tilt: 0.4, sink: 0.5, minNormalY: 0.3, lodDistances: [90, 180], plantHeight: 6, buildMs: 1, minInterval: 60, density: (x, z) => (outside(x, z) < 3 ? 0 : 0.35) }));
    this.soft = this.fields.slice(2, 6);                                          // saplings, grass, far grass, ferns
    if (bracken) { add(bracken); this.soft.push(bracken); }
    this.trees.push({ field: boulders, radius: 0.55, min: 0 });
  }

  // ------------------------------------------------------------------------------------------------ fences on the outside of bends, start and finish
  private furniture() {
    const st = this.stage, d = this.engine.device, wood = new Material({ color: 0xffffff, roughness: 0.95, ...upload(d, timber(256, 6), 0.8) });
    const spans: { a: V3; b: V3; id: string }[] = [];
    for (const n of st.notes) if (n.kind === 'corner' && n.grade <= 5 && noise2(n.s, 1, 91) > 0.32) {
      const side = -n.dir, pt = (s: number): V3 => { const e = side * (st.halfAt(s) + 2.3 + 0.5 * noise2(s / 20, 3, 92)); return st.pose(s, e).pos; };
      for (let s = n.s - 8; s + 2.6 < n.end + 6; s += 2.6) spans.push({ a: pt(s), b: pt(s + 2.6), id: 'f' + Math.round(s) });
    }
    const K = Math.max(1, spans.length), posts = new InstancedMesh(boxGeometry(0.24, 2.5, 0.2), wood, K), rails = new InstancedMesh(boxGeometry(0.1, 0.26, 1), wood, K * 3);
    spans.forEach((f, i) => {
      const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], dz = f.b[2] - f.a[2], yaw = Math.atan2(dx, dz), L = Math.hypot(dx, dy, dz), jit = (k: number) => (noise2(i * 3.7, k * 5.1, 93) - 0.5), q = qMul(qAxis([0, 1, 0], yaw), qAxis([1, 0, 0], -Math.atan2(dy, Math.hypot(dx, dz))));
      posts.setTRSAt(i, [f.a[0] * C, f.a[1] * C + 0.95, f.a[2] * C], qMul(qAxis([0, 1, 0], yaw), qAxis([0, 0, 1], jit(1) * 0.12)), [1, 1 + jit(2) * 0.15, 1]);
      const idx: number[] = []; for (let k = 0; k < 3; k++) { const h = 0.62 + k * 0.62 + jit(k + 3) * 0.1; idx.push(i * 3 + k); rails.setTRSAt(i * 3 + k, [(f.a[0] + dx / 2) * C, (f.a[1] + dy / 2) * C + h, (f.a[2] + dz / 2) * C], qMul(q, qAxis([1, 0, 0], jit(k + 6) * 0.05)), [1, 1, L * C + 0.25]); }
      this.posts.push({ x: f.a[0], z: f.a[2], r: 0.12, soft: true, id: f.id }); this.fences.push({ x: f.a[0], z: f.a[2], id: f.id, mesh: rails, index: idx }); this.postMesh = posts;
    });
    this.engine.scene.add(posts, rails);
    this.gates();
  }
  private gates() { const st = this.stage;
    this.gate(st.startS + 2.6, 'START', 0xd8d3c6, 0x14181d); this.gate(st.finishS, 'FINISH', 0xb3261e, 0xffffff);
  }
  private postMesh: InstancedMesh | null = null;
  /** Knock a fence span down where the car went through it. */
  breakFence(x: number, z: number): V3[] {
    const out: V3[] = [];
    this.fences.forEach((f, i) => { if (Math.hypot(f.x - x, f.z - z) > 2.4) return; const y = this.stage.height(f.x, f.z); for (const k of f.index) f.mesh.setTRSAt(k, [f.x * C, y * C + 0.08, f.z * C], qMul(qAxis([0, 1, 0], k * 2.1), qAxis([1, 0, 0], 0.05)), [1, 1, 4.6]); this.postMesh!.setTRSAt(i, [f.x * C, y * C + 0.2, f.z * C], qMul(qAxis([0, 1, 0], i), qAxis([1, 0, 0], 1.4)), [1, 1, 1]); out.push([f.x, y, f.z]); });
    this.posts = this.posts.filter((p) => !(p.soft && Math.hypot(p.x - x, p.z - z) <= 2.4)); return out;
  }
  private gate(s: number, text: string, back: number, fore: number) {
    const st = this.stage, w = st.halfAt(s) + 1.0, p = st.pose(s), g = new Group(), steel = new Material({ color: 0x24272b, roughness: 0.5, metalness: 0.7 }), css = (c: number) => '#' + c.toString(16).padStart(6, '0');
    const cv = new OffscreenCanvas(2048, 256), c = cv.getContext('2d')!; c.fillStyle = css(back); c.fillRect(0, 0, 2048, 256); c.fillStyle = css(fore); c.font = '900 italic 190px "Arial Black", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 1024, 138); c.font = '700 52px Arial, sans-serif'; c.fillText(PLACE.name.toUpperCase(), 270, 100, 430); c.fillText('RALLY', 270, 164); c.fillText('iDEV', 1778, 100); c.fillText('GAMES', 1778, 164);
    for (let k = 0; k < 8; k++) { c.fillStyle = k % 2 ? css(back) : css(fore); c.globalAlpha = 0.9; c.fillRect(0, k * 32, 32, 32); c.fillRect(2016, k * 32, 32, 32); c.fillStyle = k % 2 ? css(fore) : css(back); c.fillRect(32, k * 32, 32, 32); c.fillRect(1984, k * 32, 32, 32); }
    const tex = Texture.fromPixels(this.engine.device, 2048, 256, c.getImageData(0, 0, 2048, 256).data), cloth = new Material({ color: 0xffffff, map: tex, roughness: 0.75 });
    const W = w * C, H = 9.4, b = 1.7;
    for (const x of [-W, W]) { for (const [ox, oz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) { const m = new Mesh(boxGeometry(0.11, H, 0.11), steel); m.position = [x + ox, H / 2 - 0.6, oz]; g.add(m); } for (let y = 0; y < 9; y++) for (const oz of [-0.3, 0.3]) { const m = new Mesh(boxGeometry(0.07, 1.2, 0.07), steel); m.position = [x, y + 0.2, oz]; m.setEuler(0, 0, y % 2 ? 0.55 : -0.55); g.add(m); } this.posts.push({ x: p.pos[0] + Math.cos(p.heading) * x / C, z: p.pos[2] - Math.sin(p.heading) * x / C, r: 0.28 }); }
    const quad = (z: number, f: number) => new Mesh(new Geometry({ positions: [-W * f, H - 1 - b, z, W * f, H - 1 - b, z, W * f, H - 1, z, -W * f, H - 1, z], normals: [0, 0, f, 0, 0, f, 0, 0, f, 0, 0, f], uvs: [0, 1, 1, 1, 1, 0, 0, 0], indices: [0, 1, 2, 0, 2, 3] }), cloth); g.add(quad(-0.36, -1), quad(0.36, 1));
    const beam = new Mesh(boxGeometry(W * 2 + 0.7, 0.14, 0.7), steel); beam.position = [0, H - 0.9, 0]; g.add(beam);
    g.position = [p.pos[0] * C, p.pos[1] * C, p.pos[2] * C]; g.quaternion = qAxis([0, 1, 0], p.heading) as Q4; g.traverse((o) => { if (o instanceof Mesh) o.castShadow = true; }); this.engine.scene.add(g);
  }

  // ------------------------------------------------------------------------------------------------ every frame
  /** Solid trunks and posts near the car, for the simulation (metres). */
  near = (x: number, z: number, r: number): Post[] => {
    const out: Post[] = [];
    for (const t of this.trees) for (const p of t.field.near(x * C, z * C, r * C)) out.push({ x: p.x / C, z: p.z / C, r: Math.max(0.12, (t.radius * p.scale) / C) });
    for (const p of this.posts) if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) out.push(p);
    return out;
  };
  /** Half the width of the ground the sun's shadows cover (cells). */
  shade = 92;
  private water: Material | null = null;
  /** Real reflections in the water near the camera (`res` = size of the picture, 0 = none). */
  mirrorWater(res: number, every: number) { if (!res || this.puddles || !this.runs.length) return; this.puddles = new Puddles(this.engine, this.stage, this.runs, ROW, res, every); if (this.water) this.water.roughness = 0.6; /* its own shine is a blank sky, which looks like a grey sheet under trees: the pictures do the reflecting */ }
  /** Grass, ferns and saplings bend out of the way of the car: none stand between `a` (its tail) and `b` (its nose), metres. */
  part(a: V3, b: V3) { this.car = [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2]; this.soft.forEach((f, i) => { f.clearing = { x: a[0] * C, z: a[2] * C, toX: b[0] * C, toZ: b[2] * C, radius: (i >= 3 ? 1.5 : 0.98) * C }; }); /* fern fronds reach further than grass */ }
  soft: FoliageField[] = []; private tide: ((t: number, eye: V3) => void) | null = null; private living: ((car: V3, eye: V3, t: number) => void) | null = null; private car: V3 = [0, 0, 0];
  /** `behind` = a mirror is looking back, so the trees out of the driver's sight are needed too. */
  update(eye: V3, viewProj: ArrayLike<number>, focus: V3, behind = false) {
    this.tide?.(performance.now() / 1000, eye); this.living?.(this.car, [eye[0] / C, eye[1] / C, eye[2] / C], performance.now() / 1000);
    this.fields.forEach((f, i) => f.update(eye[0], eye[2], behind && i < 3 ? undefined : viewProj));
    this.engine.renderer.shadowFocus = { center: focus, radius: this.shade };
  }
}

const pick = (u: ReturnType<typeof upload>) => ({ map: u.map, normalMap: u.normalMap });

/** Average the facet normals of a generated rock so it reads as weathered stone, and keep its shape. */
export function smoothRock(g: { positions: Float32Array; indices: Uint32Array; uvs: Float32Array }): Geometry {
  const n = g.positions.length / 3, key = new Map<string, V3>(), P = g.positions, k = (i: number) => `${P[i * 3].toFixed(3)},${P[i * 3 + 1].toFixed(3)},${P[i * 3 + 2].toFixed(3)}`, ks = Array.from({ length: n }, (_, i) => k(i));
  const face: Float32Array = new Float32Array(n * 3);
  for (let t = 0; t < g.indices.length; t += 3) { const [a, b, c] = [g.indices[t], g.indices[t + 1], g.indices[t + 2]], e: V3 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], f: V3 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]], m: V3 = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; for (const i of [a, b, c]) { const q = key.get(ks[i]) ?? [0, 0, 0]; q[0] += m[0]; q[1] += m[1]; q[2] += m[2]; key.set(ks[i], q); const l = Math.hypot(...m) || 1; face.set([m[0] / l, m[1] / l, m[2] / l], i * 3); } }
  const N = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const q = key.get(ks[i])!, l = Math.hypot(...q) || 1, m: V3 = [q[0] / l * 0.65 + face[i * 3] * 0.35, q[1] / l * 0.65 + face[i * 3 + 1] * 0.35, q[2] / l * 0.65 + face[i * 3 + 2] * 0.35], ml = Math.hypot(...m) || 1; N.set([m[0] / ml, m[1] / ml, m[2] / ml], i * 3); }
  return new Geometry({ positions: P, normals: N, uvs: g.uvs, indices: g.indices });
}
/** A fern: arching fronds from one crown, each a bent strip. */
function fernPlant(seed: number, seg: number): Geometry {
  const p: number[] = [], n: number[] = [], u: number[] = [], id: number[] = [], c: number[] = [], K = 8 + (seed % 3);
  for (let k = 0; k < K; k++) {
    const a = (k / K) * 6.283 + noise2(k, seed, 5) * 0.7, L = 1.7 + noise2(k, seed, 6) * 0.9, rise = 0.95 + noise2(k, seed, 7) * 0.5, ca = Math.cos(a), sa = Math.sin(a), W = 0.5 + 0.12 * noise2(k, seed, 8), b = p.length / 3, tone = 175 + 80 * noise2(k, seed, 9);
    for (let i = 0; i <= seg; i++) { const t = i / seg, r = L * (0.06 + 0.94 * t) * (1 - 0.12 * t), y = rise * Math.sin(Math.min(1, t * 1.05) * 2.25) * 0.95; for (const e of [-1, 1]) { p.push(ca * r - sa * e * W, y - 0.06 * Math.abs(e), sa * r + ca * e * W); const m = [ca * 0.35, 0.93, sa * 0.35]; n.push(m[0], m[1], m[2]); u.push(e < 0 ? 0 : 1, 1 - t); const v = tone * lerp(0.5, 1, t); c.push(v, v, v * 0.92, 255); } if (i < seg) { const o = b + i * 2; id.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); } }
  }
  return new Geometry({ positions: p, normals: n, uvs: u, colors: c, indices: id });
}
