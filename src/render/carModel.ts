import { Geometry, Group, Material, Mesh, PointLight, PolyMesh, SpotLight, Texture, type Engine, type RenderView } from 'idev-engine';
import { add, CELLS as C, clamp, lerp, mul, qAxis, qMul, qRot, smoothstep, type Q4, type V3 } from '../core/math';
import { SPEC, type Car } from '../sim/car';
import type { Crush, Part } from '../sim/damage';
import { PLACE } from '../stage/places';
import { Builder } from './builder';
import { Cabin, type CabinLive } from './cabin';
import { Crumple, sections } from './crumple';
import { DESIGN as D } from './design';
import { lampSheet, mudSheet, sheetUV, type View } from './livery';
import { Loose } from './loose';

/**
 * The Kestrel RS-R: a three-box-cage hatchback in the shape of a modern top-class rally car (wide box arches, short overhangs, a two-plane rear wing). The shell is a 12 x 14 control cage smoothed by
 * subdivision; everything bolted to it is modelled separately. Heights in this file are ABOVE THE GROUND; `Y` converts to the car's frame, whose origin is the centre of mass.
 */
const CG = SPEC.cgHeight, Y = (h: number) => h - CG, WZ = [SPEC.axleF, -SPEC.axleR], R = SPEC.radius;

// cage stations nose to tail; columns: bottom centre, sill, lower side, mid side, belt, cantrail / bonnet edge, inner, centre line. Each entry is [x, height, z].
type P3 = [number, number, number];
const S = (z: number, sill: P3 | number[], low: number[], mid: number[], belt: P3, edge: P3, inner: P3, top: P3): P3[] => [[0, sill[1], z], [sill[0], sill[1], sill[2] ?? z], [low[0], low[1], low[2] ?? z], [mid[0], mid[1], mid[2] ?? z], belt, edge, inner, top];
const CAGE: P3[][] = D.cage ?? [
  S(1.99, [0.46, 0.27, 1.97], [0.58, 0.40, 2.01], [0.58, 0.53, 2.01], [0.54, 0.64, 1.98], [0.40, 0.725, 1.965], [0.20, 0.745, 1.975], [0, 0.75, 1.98]),
  S(1.88, [0.78, 0.23, 1.86], [0.86, 0.38, 1.82], [0.86, 0.54, 1.80], [0.81, 0.70, 1.72], [0.63, 0.80, 1.80], [0.33, 0.815, 1.88], [0, 0.82, 1.90]),
  S(1.62, [0.84, 0.23], [0.885, 0.40], [0.885, 0.60], [0.825, 0.815, 1.55], [0.64, 0.865, 1.58], [0.33, 0.88, 1.60], [0, 0.885, 1.61]),
  S(1.2, [0.84, 0.23], [0.875, 0.42], [0.875, 0.66], [0.825, 0.875, 1.2], [0.655, 0.925, 1.2], [0.34, 0.95, 1.2], [0, 0.955, 1.2]),
  S(0.88, [0.83, 0.23], [0.86, 0.42], [0.865, 0.68], [0.82, 0.915, 0.86], [0.69, 0.975, 0.90], [0.36, 1.005, 0.96], [0, 1.012, 0.98]),
  S(0.68, [0.83, 0.23], [0.86, 0.42], [0.865, 0.68], [0.815, 0.93, 0.70], [0.695, 0.995, 0.80], [0.37, 1.025, 0.89], [0, 1.032, 0.915]),
  S(0.20, [0.83, 0.23], [0.86, 0.42], [0.865, 0.68], [0.815, 0.945, 0.16], [0.575, 1.335, 0.06], [0.31, 1.378, 0.15], [0, 1.388, 0.175]),
  S(-0.42, [0.83, 0.23], [0.86, 0.42], [0.865, 0.68], [0.815, 0.96, -0.42], [0.58, 1.365, -0.42], [0.31, 1.41, -0.42], [0, 1.418, -0.42]),
  S(-1.02, [0.83, 0.23], [0.87, 0.42], [0.875, 0.68], [0.82, 0.98, -1.04], [0.565, 1.345, -1.0], [0.30, 1.395, -1.0], [0, 1.403, -1.0]),
  S(-1.46, [0.83, 0.24], [0.88, 0.42], [0.88, 0.70], [0.82, 1.0, -1.52], [0.535, 1.30, -1.44], [0.29, 1.352, -1.48], [0, 1.36, -1.49]),
  S(-1.80, [0.82, 0.28], [0.875, 0.44], [0.87, 0.70], [0.79, 0.975, -1.80], [0.62, 1.0, -1.86], [0.32, 1.01, -1.90], [0, 1.013, -1.92]),
  S(-1.97, [0.72, 0.33, -1.94], [0.79, 0.44, -2.0], [0.78, 0.62, -1.98], [0.735, 0.86, -1.93], [0.56, 0.90, -1.965], [0.30, 0.905, -1.985], [0, 0.908, -1.99]),
  S(-2.05, [0.50, 0.36, -2.0], [0.58, 0.44, -2.075], [0.58, 0.60, -2.06], [0.54, 0.76, -1.995], [0.40, 0.82, -1.99], [0.20, 0.83, -1.995], [0, 0.832, -2.0]),
];
const K = PLACE.lamps;
const T = { floor: 0, side: 1, top: 2, front: 3, rear: 4, sideGlass: 5, screen: 6, rearGlass: 7, rubber: 8 };
const viewOf = (tag: number, x: number): View => (tag === T.top ? 'top' : tag === T.front ? 'front' : tag === T.rear ? 'rear' : x >= 0 ? 'left' : 'right');

function shell(): PolyMesh {
  const J = 14, V: V3[] = [], F: number[][] = [], tags: number[] = [], nS = CAGE.length;
  for (const st of CAGE) for (let j = 0; j < J; j++) { const p = st[j <= 7 ? j : J - j], s = j <= 7 ? 1 : -1; V.push([p[0] * s, Y(p[1]), p[2]]); }
  const id = (i: number, j: number) => i * J + (j % J), col = (j: number) => (j < 7 ? j : 13 - j);
  const face = new Map<string, number>();
  for (let i = 0; i + 1 < nS; i++) for (let j = 0; j < J; j++) {
    const c = col(j); let t = T.side; if (c === 0) t = T.floor; else if (i === 0) t = T.front; else if (i === nS - 2) t = T.rear; else if (i === nS - 3) t = c >= 4 ? T.rear : T.side; else if (c >= 5) t = T.top; else if (c === 4) t = i < 5 ? T.top : T.side;
    face.set(i + ',' + j, F.length); F.push([id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i + 1, j)]); tags.push(t);
  }
  for (const [i, t] of [[0, T.front], [nS - 1, T.rear]] as const) { F.push([id(i, 0), id(i, 1), id(i, 13)]); tags.push(t); for (let k = 1; k < 6; k++) { F.push([id(i, k), id(i, k + 1), id(i, J - k - 1), id(i, J - k)]); tags.push(t); } F.push([id(i, 6), id(i, 7), id(i, 8)]); tags.push(t); }
  const m = new PolyMesh(V, F, tags); m.orient();
  const g = (is: number[], js: number[]) => is.flatMap((i) => js.map((j) => face.get(i + ',' + j)!)), line = (j: number, a: number, b: number, s: number) => { for (let i = a; i < b; i++) for (const q of [j, (J - j) % J]) m.setCrease(id(i, q), id(i + 1, q), s); };
  line(1, 1, nS - 2, 2); line(4, 5, 10, 2); line(5, 5, 9, 1); line(3, 1, 11, 1);
  for (let j = 4; j < 10; j++) { m.setCrease(id(5, j), id(5, j + 1), 2); m.setCrease(id(10, j), id(10, j + 1), 1); m.setCrease(id(9, j), id(9, j + 1), 2); }
  m.insetRegion(g([5], [5, 6, 7, 8]), 0.028, { lift: -0.008, crease: 2, tag: T.screen, ringTag: T.rubber });
  for (const j of [4, 9]) m.insetRegion(g([5, 6, 7, 8], [j]), 0.034, { lift: -0.012, crease: 2, tag: T.sideGlass, ringTag: T.rubber });
  m.insetRegion(g([9], [5, 6, 7, 8]), 0.045, { lift: -0.010, crease: 2, tag: T.rearGlass, ringTag: T.rubber });
  return m.subdivide(3);
}

export class CarModel {
  readonly root = new Group(); readonly cabin: Cabin;
  private chrome: Mesh[] = []; private crumple: Crumple; private loose: Loose | null = null; private parts: Record<Part, Mesh[]> = { wing: [], splitter: [], mirrorL: [], mirrorR: [] }; private gone = new Set<string>(); private panes: Record<string, Mesh> = {}; private lamps: Mesh[] = []; private lit!: Material; private dead = new Material({ color: 0x1b1d1f, roughness: 0.3 });
  /** Something broke (for the sparks and the sound): what, and where in the car's frame. */ onBreak: ((what: 'glass' | 'part' | 'lamp', at: V3) => void) | null = null;
  private rear: { view: RenderView; glass: Mesh; side: number }[] = []; mirrorsOn = false;
  private hubs: { hub: Group; spin: Group; tyre: Group; sag: Group; side: number; front: boolean }[] = [];
  private outside: Mesh[] = []; private mud: Mesh[][] = []; private layers = new Map<Mesh, Mesh>(); private mudArch: Mesh[] = [];
  private brakeLamp: Material; private painted = new Set<Mesh>(); private glass: Material[];

  constructor(readonly engine: Engine) {
    const d = engine.device, arches = WZ.map((z) => ({ z, h: R + 0.015, r: 0.372 }));
    const paint = new Material({ color: 0xffffff, map: D.paint(d, 440, arches), alphaCutoff: 0.5, roughness: 0.32, metalness: D.metallic ?? 0, clearcoat: 0.9 });
    const trim = new Material({ color: 0xffffff, roughness: 0.62 }), metal = new Material({ color: 0xffffff, roughness: 0.34, metalness: 0.9 }), rubber = new Material({ color: 0xffffff, roughness: 0.93 }), gloss = new Material({ color: 0xffffff, roughness: 0.22, clearcoat: 0.8 });
    const lamp = new Material({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: PLACE.night ? 9 * Math.max(0.6, K) : 3.2, roughness: 0.2 });
    const tint = (o: number) => new Material({ color: 0x0b0f12, roughness: 0.04, transparent: true, opacity: o }), sideGlass = tint(0.62), screen = tint(0.36), cover = new Material({ color: 0xffffff, map: lampSheet(d, 220, 'front', D.frontLamp), roughness: 0.05, transparent: true, opacity: 0.16 });
    this.glass = [sideGlass, screen]; this.brakeLamp = new Material({ color: 0xffffff, map: lampSheet(d, 220, 'rear', D.rearLamp), alphaCutoff: 0.5, emissive: 0xff1a0c, emissiveIntensity: 0.25, roughness: 0.15, clearcoat: 1 });
    const put = (g: Geometry, m: Material, o: { cast?: boolean; to?: Group; outer?: boolean; order?: number; part?: Part } = {}) => { const x = new Mesh(g, m); x.castShadow = o.cast ?? true; x.renderOrder = o.order ?? 0; (o.to ?? this.root).add(x); if (o.outer) this.outside.push(x); if (o.part) this.parts[o.part].push(x); return x; };

    // ---- the shell, in its materials
    const body = shell(), uvFor = (tag: number) => (p: V3): [number, number] => sheetUV(viewOf(tag, p[0]), p[0], p[1] + CG, p[2]);
    const splitX = (tag: number, sx: number) => { const q = body.part(tag); return { verts: q.verts as V3[], faces: q.faces.filter((f) => sx * f.reduce((a, v) => a + (q.verts[v] as V3)[0], 0) > 0) }; };
    const skin = (lift: number, tags = [T.side, T.top, T.front, T.rear]) => {
      // normals must run on across the seams between the views, so the whole shell goes in as one part and the UV picks its view by face
      const b = new Builder(), all = { verts: [] as V3[], faces: [] as number[][] }, tagOf: number[] = [];
      for (const t of tags) for (const sx of [1, -1]) { const q = splitX(t, sx), o = all.verts.length; for (const v of q.verts) { all.verts.push(v); tagOf.push(t * sx); } for (const f of q.faces) all.faces.push(f.map((v) => v + o)); }
      let k = 0; const order = all.faces.flat(); b.add(all, { angle: 50, uv: (p) => { const t = tagOf[order[k++]]; return sheetUV(Math.abs(t) === T.side ? (t > 0 ? 'left' : 'right') : viewOf(Math.abs(t), t), p[0], p[1] + CG, p[2]); } });
      const g = b.geometry(); if (lift) { for (let i = 0; i < g.positions.length; i++) g.positions[i] += g.normals[i] * lift * C; } return g;
    };
    const plates = sections(skin(0)).map((g) => put(g, paint, { outer: true })); for (const p of plates) this.painted.add(p);
    const part = (tag: number, o: { angle?: number; color?: number } = {}) => new Builder().add(body.part(tag) as { verts: V3[]; faces: number[][] }, { angle: 50, ...o }).geometry();
    put(part(T.rubber, { color: 0x101214 }), gloss, { outer: true });
    for (const s of [1, -1]) this.panes[s > 0 ? 'sideL' : 'sideR'] = put(new Builder().add(splitX(T.sideGlass, s), { angle: 50 }).geometry(), sideGlass, { cast: false, order: 3 });
    this.panes.screen = put(part(T.screen), screen, { cast: false, order: 3 }); this.panes.rear = put(part(T.rearGlass), sideGlass, { cast: false, order: 3 });
    put(skin(0.002, [T.front]), cover, { cast: false, order: 4, outer: true }); put(skin(0.003, [T.rear]), this.brakeLamp, { cast: false, outer: true });
    const slime = sections(skin(0.0025)); [0.42, 0.72, 1].forEach((l) => { const mat = new Material({ color: 0xffffff, map: mudSheet(d, 230, l, WZ), roughness: 0.94, transparent: true }); this.mud.push(slime.map((g, i) => { const m = put(g, mat, { cast: false, order: 1, outer: true }); m.visible = false; this.layers.set(m, plates[i]); return m; })); });

    // ---- arches: broad boxed flares that grow out of the sides
    const side = splitX(T.side, 1), sv = [...new Set(side.faces.flat())].map((i) => side.verts[i]);
    const skinX = (z: number, h: number) => { let a = 1e9, b = 0.86; for (const v of sv) { const e = (v[2] - z) ** 2 + (v[1] + CG - h) ** 2; if (e < a) { a = e; b = v[0]; } } return a < 0.01 ? b : 0.84; };
    const flare = new Builder();
    for (const [w, z0] of WZ.entries()) {
      const N = 40, prof: [number, number][] = [[0.378, 0.74], [0.378, 0.925], [0.392, 0.941], [0.445, 0.944], [0.50, 0.932], [0.565, 0], [0.60, -1]].map(([r, x]) => [r, x > 0.9 ? x - (D.flare ?? 0) : x] as [number, number]), V: V3[] = [], F: number[][] = [], M = prof.length, a0 = -0.24, a1 = Math.PI + 0.24;
      for (let i = 0; i <= N; i++) { const a = lerp(a0, a1, i / N), top = Math.max(0, Math.sin(a)), stretch = 1 + 0.05 * Math.pow(Math.abs(Math.cos(a)), 6);
        for (const [r, x] of prof) { const rr = r > 0.4 ? 0.378 + (r - 0.378) * (1 - 0.18 * top) * stretch : r, z = z0 + Math.cos(a) * rr, h = Math.max(0.235, R + 0.015 + Math.sin(a) * rr), sx = skinX(z, h); V.push([x > 0 ? x - 0.012 * top : x === 0 ? sx + 0.022 : sx - 0.012, Y(h), z]); } }
      for (let i = 0; i < N; i++) for (let j = 0; j + 1 < M; j++) F.push([i * M + j, (i + 1) * M + j, (i + 1) * M + j + 1, i * M + j + 1]);
      for (const s of [1, -1]) flare.add({ verts: V, faces: F }, { angle: 38, at: (p) => [p[0] * s, p[1], p[2]], mirror: s < 0, uv: (p) => { const e = Math.hypot(p[2] - z0, p[1] + CG - R - 0.015), q = Math.max(1, 0.39 / Math.max(e, 0.01)); return sheetUV(s > 0 ? 'left' : 'right', p[0], (p[1] + CG - R - 0.015) * q + R + 0.015, z0 + (p[2] - z0) * q); } }); void w;
    }
    const arch = put(flare.geometry(), paint, { outer: true }); this.painted.add(arch);
    [0.42, 0.72, 1].forEach((_, i) => { const g = flare.geometry(); for (let q = 0; q < g.positions.length; q++) g.positions[q] += g.normals[q] * 0.0025 * C; const m = put(g, this.mud[i][0].material, { cast: false, order: 1, outer: true }); m.visible = false; this.mudArch.push(m); this.layers.set(m, arch); });

    // ---- black parts: floor, wells, splitter, sills, diffuser, flaps, vents, mirrors' arms
    const k = new Builder(), split = new Builder(), wing = new Builder(), arms = [new Builder(), new Builder()], BLK = 0x15171a, CARB = 0x1b1e22, own = !D.extras, me = new Builder();
    k.box([0, Y(0.225), 0.0], [1.1, 0.03, D.belly ?? 3.8], { color: 0x101113 }); k.box([0, Y(0.5), 1.42], [1.0, 0.44, 0.7], { color: 0x08090a }); k.box([0, Y(0.52), -1.5], [1.04, 0.52, 0.76], { color: 0x08090a });
    for (const s of [1, -1]) {
      k.box([s * 0.70, Y(0.24), -0.07], [0.34, 0.05, 1.72], { color: BLK }); k.round([s * 0.875, Y(0.235), -0.06], [0.075, 0.055, 1.66], 0.015, { color: CARB });
      for (const z0 of WZ) { const V: V3[] = [], F: number[][] = [], N = 18; for (let i = 0; i <= N; i++) { const a = lerp(-0.3, Math.PI + 0.3, i / N); for (const x of [0.5, 0.86]) V.push([x, Y(R + 0.015 + Math.sin(a) * 0.40), z0 + Math.cos(a) * 0.40]); if (i) F.push([i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2]); } F.push(Array.from({ length: N + 1 }, (_, i) => i * 2)); k.add({ verts: V, faces: F }, { angle: 60, color: 0x0a0b0c, at: (p) => [p[0] * s, p[1], p[2]], mirror: s < 0 }); }
      k.box([s * 0.80, Y(0.255), WZ[0] - 0.455], [0.27, 0.30, 0.012], { color: D.flaps }); k.box([s * 0.80, Y(0.255), WZ[1] - 0.455], [0.29, 0.31, 0.012], { color: D.flaps });
      if (own) split.plate([[1.62, 0.36], [1.86, 0.34], [1.93, 0.365], [1.62, 0.40]].map(([a, b]) => [a, b] as [number, number]), 0, 0.09, (p) => [s * (0.80 + p[2]), Y(p[1]), p[0]], { color: CARB, mirror: s > 0 });
      const door = (h: number, z: number) => { let e = 9, x = 0.8; for (const v of body.verts as V3[]) { const q = Math.hypot(v[1] + CG - h, v[2] - z); if (v[0] > 0.5 && q < e) { e = q; x = v[0]; } } return x; }, foot = door(0.955, 0.61), arm = arms[s > 0 ? 0 : 1];
      arm.add(PolyMesh.box([1, 0.022, 0.062], [0.5, 0, 0]), { angle: 1, color: BLK, mirror: s < 0, at: (p) => [s * lerp(foot - 0.03, 0.93, p[0]), Y(lerp(0.952, 1.002, p[0])) + p[1], 0.605 + p[2] * lerp(1.25, 0.85, p[0])] }); arm.round([s * (foot - 0.004), Y(0.952), 0.605], [0.03, 0.05, 0.115], 0.012, { color: BLK });
      if (own) for (let i = 0; i < 4; i++) k.box([s * 0.29, Y(0.878 - i * 0.004), 1.475 - i * 0.034], [0.25, 0.006, 0.034], { color: 0x090a0b, at: undefined });
      if (own) k.box([s * 0.33, Y(0.86), 1.05], [0.32, 0.02, 0.16], { color: 0x060708 });
    }
    let coat: Material | null = null; if (D.extras) { const paint2 = new Builder(); D.extras({ trim: k, lip: split, wing, paint: paint2, metal: me, Y }); coat = D.metallic ? new Material({ color: 0xffffff, roughness: 0.32, metalness: D.metallic, clearcoat: 0.9 }) : null; put(paint2.geometry(), coat ?? gloss, { outer: true }); k.box([0, Y(0.872), 1.28], [1.25, 0.02, 0.44], { color: 0x060708, at: (p) => [p[0], p[1] - (p[2] - 1.28) * 0.11, p[2]] }); }
    if (own) {
    split.plate([[-0.86, 1.55], [-0.86, 1.86], [-0.62, 2.06], [-0.2, 2.105], [0.2, 2.105], [0.62, 2.06], [0.86, 1.86], [0.86, 1.55]], 0, 0.018, (p) => [p[0], Y(0.212 + p[2]), p[1]], { color: CARB, mirror: true });
    for (let i = -3; i <= 3; i++) k.box([i * 0.17, Y(0.29), -1.93], [0.012, 0.15, 0.34], { color: CARB }); k.box([0, Y(0.345), -1.9], [1.34, 0.02, 0.3], { color: BLK });
    // nose: what is behind the openings
    k.box([0, Y(0.47), 1.84], [1.16, 0.5, 0.02], { color: 0x090a0b });
    for (let i = 0; i < 8; i++) k.box([0, Y(0.595 + i * 0.0155), 1.955 - i * 0.001], [0.86, 0.004, 0.012], { color: 0x202327 }); for (let i = -13; i <= 13; i++) k.box([i * 0.033, Y(0.645), 1.955], [0.003, 0.115, 0.01], { color: 0x202327 });
    for (let i = 0; i < 10; i++) k.box([0, Y(0.32 + i * 0.02), 1.93], [1.08, 0.004, 0.012], { color: 0x1c1f23 });
    // roof scoop, aerial, wipers
    k.plate([[0.17, 1.375], [0.20, 1.435], [0.06, 1.452], [-0.18, 1.44], [-0.36, 1.405]], -0.17, 0.34, (p) => [p[2] * (1 - 0.25 * smoothstep(0.1, -0.36, p[0])), Y(p[1]), p[0]], { color: BLK }); k.box([0, Y(1.41), 0.189], [0.29, 0.032, 0.012], { color: 0x020202 }); k.tube([[0.2, Y(1.38), -1.0], [0.2, Y(1.72), -1.12]], 0.0035, { color: BLK }, 5);
    // rear wing: two planes between end plates
    const foil = (h: number, z: number, chord: number, tilt: number, span: number, col: number) => { const o: [number, number][] = [[0, 0], [0.12, 0.05], [0.4, 0.075], [0.75, 0.05], [1, 0.012], [1, 0], [0.7, 0.006], [0.35, -0.006], [0.1, -0.02]].map(([a, b]) => { const u = -a * chord, v = b * chord * 1.1; return [u * Math.cos(tilt) + v * Math.sin(tilt), -u * Math.sin(tilt) + v * Math.cos(tilt)] as [number, number]; }); wing.plate(o, -span, span * 2, (p) => [p[2], Y(h) + p[1], z + p[0]], { color: col, mirror: true, angle: 45 }); };
    foil(1.40, -1.52, 0.32, 0.10, 0.69, CARB); foil(1.50, -1.77, 0.25, 0.32, 0.69, CARB);
    for (const s of [1, -1]) { wing.plate([[-1.49, 1.33], [-1.50, 1.45], [-1.74, 1.575], [-2.04, 1.60], [-2.04, 1.38], [-1.88, 1.26]], 0, 0.014, (p) => [s * 0.70 + (s > 0 ? p[2] : -p[2]), Y(p[1]), p[0]], { color: CARB, mirror: s < 0 }); wing.plate([[-1.42, 1.30], [-1.55, 1.40], [-1.76, 1.42], [-1.62, 1.22]], 0, 0.014, (p) => [s * 0.27 + p[2], Y(p[1]), p[0]], { color: BLK }); }
    }
    put(k.geometry(), trim, { outer: true }); put(split.geometry(), trim, { outer: true, part: 'splitter' }); put(wing.geometry(), coat ?? trim, { outer: true, part: 'wing' }); put(arms[0].geometry(), trim, { outer: true, part: 'mirrorL' }); put(arms[1].geometry(), trim, { outer: true, part: 'mirrorR' });

    // ---- painted and metal extras
    for (const s of [1, -1]) put(new Builder().round([s * 0.955, Y(1.035), 0.59], [0.15, 0.105, 0.085], 0.032, { color: D.mirror }).geometry(), gloss, { outer: true, part: s > 0 ? 'mirrorL' : 'mirrorR' });
    me.turnX([[0.047, 0], [0.047, 0.16], [0.041, 0.16], [0.041, 0.0]], 20, { color: 0x8d8983, at: (p) => [D.exhaust[0] + p[2], Y(D.exhaust[1]) + p[1], D.exhaust[2] + p[0]] });
    for (const s of [1, -1]) { const v = D.frontLamp.map(([x, h]) => [x * s, Y(h), D.lampZ(x)] as V3), ring = v.map((_, i) => i); me.add({ verts: v, faces: [s > 0 ? ring.reverse() : ring] }, { color: 0x3c4146 }); }
    put(me.geometry(), metal, { outer: true });
    const shiny = new Material({ color: 0xffffff, roughness: 0.03, metalness: 1 }); for (const s of [1, -1]) this.chrome.push(put(new Builder().box([s * 0.95, Y(1.035), 0.540], [0.106, 0.066, 0.004], { color: 0xf4f7f8 }).geometry(), shiny, { cast: false, outer: true, part: s > 0 ? 'mirrorL' : 'mirrorR' }));
    // the driver's view of them: a small picture from each mirror, looking back along the car
    for (const s of [1, -1]) {
      const view = engine.renderer.addView({ width: 320, height: 200, mirror: true, every: 2, fov: 0.42 }), x = s * 0.95 * C, y = Y(1.035) * C, z = 0.536 * C, w = 0.054 * C, h = 0.034 * C, uv = [0, 1, 1, 1, 1, 0, 0, 0]; view.enabled = false; view.near = 0.35;
      const glass = put(new Geometry({ positions: [x + w, y - h, z, x - w, y - h, z, x - w, y + h, z, x + w, y + h, z], normals: [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], uvs: uv, indices: [0, 1, 2, 0, 2, 3] }), view.material(), { cast: false }); glass.visible = false; this.rear.push({ view, glass, side: s });
    }
    this.lit = lamp; for (const s of [1, -1]) { const la = new Builder(); for (const [x, h, z, r] of D.bulbs) la.turnX([[0, 0.012], [r * 0.6, 0.010], [r, 0]], 22, { at: (p) => [s * x + p[2], Y(h) + p[1], z + p[0]] }); if (own) for (const [x, z] of [[0.55, 1.80], [0.68, 1.765]]) la.turnX([[0, 0.02], [0.018, 0.016], [0.028, 0]], 16, { at: (p) => [s * x + p[2], Y(0.638 + (x - 0.55) * 0.12) + p[1], z + p[0]] }); if (own) la.tube([[s * 0.48, Y(0.608), 1.86], [s * 0.62, Y(0.588), 1.835], [s * 0.765, Y(0.608), 1.775]], 0.0055, {}, 6); this.lamps.push(put(la.geometry(), lamp, { cast: false, outer: true })); }

    this.cabin = new Cabin(engine, this.root, body, { shell: [T.side, T.top, T.rubber, T.rear], screen: T.screen }); this.wheels(put, rubber, gloss, metal, trim); this.crumple = new Crumple(this.root, this.painted, new Set([...this.outside, ...Object.values(this.panes)]), new Set(Object.values(this.parts).flat()), this.layers); if (PLACE.night || PLACE.rain) this.nightLights(); void part; void uvFor;
  }

  // ---- 15 inch gravel wheels: blocky tread, eight spokes, big calipers
  private wheels(put: (g: Geometry, m: Material, o?: { cast?: boolean; to?: Group }) => Mesh, rubber: Material, gloss: Material, metal: Material, trim: Material) {
    const ty = new Builder(), RUB = 0x2a2622, hw = 0.108; ty.turnX([[0.193, -0.088], [0.205, -0.104], [0.245, -0.113], [0.285, -0.111], [0.306, -hw + 0.006], [0.312, -0.085], [0.313, 0], [0.312, 0.085], [0.306, hw - 0.006], [0.285, 0.111], [0.245, 0.113], [0.205, 0.104], [0.193, 0.088]], 56, { color: RUB, angle: 40 });
    const block = (a: number, x: number, sx: number, sz: number, skew: number, col: number) => ty.box([x, 0, 0], [sx, 0.018, sz], { color: col, at: (p) => { const z = p[2] + (p[0] - x) * skew, y = p[1] + 0.3185, t = a + 0; return [p[0], y * Math.cos(t) - z * Math.sin(t), y * Math.sin(t) + z * Math.cos(t)]; } });
    for (let i = 0; i < 38; i++) { const a = (i / 38) * Math.PI * 2, h = Math.PI / 38, c = i % 3 ? 0x3b342c : 0x4a4035; block(a, 0.027, 0.045, 0.034, 0.25, c); block(a + h, -0.027, 0.045, 0.034, -0.25, c); block(a + h * 0.4, 0.082, 0.047, 0.030, -0.15, c); block(a + h * 1.4, -0.082, 0.047, 0.030, 0.15, c); }
    const rm = new Builder(), WHT = D.wheel.color, SP = D.wheel.spokes; rm.turnX([[0.193, 0.09], [0.199, 0.103], [0.191, 0.106], [0.183, 0.094], [0.178, 0.045], [0.165, 0.02], [0.165, -0.085], [0.197, -0.10], [0.197, -0.106]], 48, { color: WHT, angle: 40 });
    for (let i = 0; i < SP; i++) { const a = ((D.wheel.pair ? 2 * Math.floor(i / 2) + (i % 2 ? D.wheel.pair : -D.wheel.pair) : i) / SP) * Math.PI * 2; rm.box([0.055, 0.112, 0], [0.03, 0.15, D.wheel.width], { color: WHT, at: (p) => { const t = (p[1] - 0.037) / 0.15, z = p[2] * lerp(1.35, 0.85, t), x = p[0] + 0.022 * t * t, y = p[1]; return [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; } }); }
    rm.turnX([[0, 0.085], [0.03, 0.083], [0.034, 0.076], [0.055, 0.072], [0.062, 0.05], [0.062, 0.02]], 24, { color: 0xb9b6ae, angle: 30 });
    const nut = new Builder(); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; nut.box([0.078, Math.cos(a) * 0.045, Math.sin(a) * 0.045], [0.018, 0.014, 0.014], { color: 0x55585c }); }
    const disc = new Builder(); disc.turnX([[0.05, 0.012], [0.155, 0.012], [0.155, -0.016], [0.05, -0.016]], 40, { color: 0x77736d, angle: 20 }); const cal = new Builder(); cal.round([0.0, 0.03, -0.128], [0.075, 0.15, 0.062], 0.02, { color: 0xc4231c });
    const G = { ty: ty.geometry(), rm: rm.geometry(), nut: nut.geometry(), disc: disc.geometry(), cal: cal.geometry() };
    for (let i = 0; i < 4; i++) {
      const hub = new Group(), face = new Group(), spin = new Group(), sag = new Group(), tyre = new Group(), sd = i % 2 === 0 ? 1 : -1; face.quaternion = sd > 0 ? [0, 0, 0, 1] : qAxis([0, 1, 0], Math.PI); hub.add(face); face.add(spin); face.add(sag); sag.add(tyre);
      put(G.ty, rubber, { to: tyre }); put(G.rm, gloss, { to: spin }); put(G.nut, metal, { to: spin, cast: false }); put(G.disc, metal, { to: spin, cast: false }); put(G.cal, gloss, { to: face, cast: false }); this.root.add(hub); this.hubs.push({ hub, spin, tyre, sag, side: sd, front: i < 2 });
    }
    void trim;
  }

  /** At night: a wide and a long beam, the glow of the tail lamps, the flash of flames. */
  private beams: SpotLight[] = []; private tail: PointLight | null = null; private fire: PointLight | null = null; private lamp: PointLight | null = null; private burn = 0;
  private nightLights() {
    for (const s of [1, -1]) { const l = new SpotLight([s * 0.5 * C, Y(0.66) * C, 2.18 * C], [s * 0.05, -0.085, 1], 0.62, 0.75, 0xffeccb, 2200 * K, 160); this.beams.push(l); this.root.add(l); }
    const long = new SpotLight([0, Y(0.74) * C, 2.18 * C], [0, -0.012, 1], 0.25, 0.8, 0xfff1d6, 15000 * K, 420); long.castShadow = PLACE.night; this.beams.push(long); this.root.add(long);
    this.tail = new PointLight([0, Y(0.68) * C, -2.35 * C], 0xff2a14, 1.2 * K, 9); this.fire = new PointLight([D.exhaust[0] * C, Y(D.exhaust[1]) * C, -2.6 * C], 0xff8a30, 0, 26); this.lamp = new PointLight([0, Y(1.19) * C, -0.08 * C], 0xffd9a8, 0, 3.4); this.root.add(this.tail, this.fire, this.lamp);
  }
  /** The exhaust spat fire. */
  flash(k: number) { this.burn = Math.max(this.burn, k); }

  /** 0..1: how dirty the car is. */
  dirt = 0.35;
  setDirt(v: number) { this.dirt = clamp(v, 0, 1); const k = this.dirt < 0.05 ? -1 : this.dirt < 0.4 ? 0 : this.dirt < 0.75 ? 1 : 2; this.mud.forEach((l, i) => { for (const m of l) m.visible = i === k; }); this.mudArch.forEach((m, i) => { m.visible = i === k; }); }
  /** The driver's view: no helmets in the lens and clear glass. */
  /** Aim the mirrors' cameras, once the car has its place for this frame. */
  mirrors(car: Car) {
    if (this.mirrorsOn) for (const { view, side } of this.rear) { const p = add(car.drawPos, qRot(car.quat, [side * 0.95, Y(1.035), 0.53])), d = qRot(car.quat, [side * 0.24, -0.06, -1]); view.eye = mul(p, C); view.target = mul(add(p, d), C); view.up = qRot(car.quat, [0, 1, 0]); }
  }
  inside(on: boolean, near = false) { this.mirrorsOn = on; if (this.lamp) this.lamp.intensity = on ? 3 : 0; const have = (s: number) => !this.gone.has(s > 0 ? 'mirrorL' : 'mirrorR'); this.chrome.forEach((m, i) => { m.visible = !on && have(i ? -1 : 1); }); for (const m of this.rear) m.glass.visible = m.view.enabled = on && have(m.side); this.cabin.view(on, near); this.glass[1].opacity = on ? 0.04 : 0.36; this.glass[0].opacity = on ? 0.14 : 0.62; }

  /** Where parts that come off land. */
  ground(height: (x: number, z: number) => number) { this.loose = new Loose(this.engine.scene, height); }
  warm() { this.crumple.warm(); }
  /** The bodywork gave way. */
  crush(c: Crush) { this.crumple.crush(c); }
  repair() { this.crumple.reset(); this.loose?.clear(); this.gone.clear(); for (const l of Object.values(this.parts)) for (const m of l) m.visible = true; for (const p of Object.values(this.panes)) p.visible = true; for (const l of this.lamps) l.material = this.lit; this.cabin.crack(0); }

  /** Make the picture agree with what the simulation says is broken. */
  private broken(car: Car) {
    const d = car.damage, first = (k: string) => (this.gone.has(k) ? false : (this.gone.add(k), true)), r = Math.random;
    for (const p of d.lost) if (first(p)) {
      const at: V3 = p === 'wing' ? [0, Y(1.45), -1.75] : p === 'splitter' ? [0, Y(0.22), 1.9] : [p === 'mirrorL' ? 0.95 : -0.95, Y(1.03), 0.6], out = qRot(car.quat, p === 'wing' ? [r() - 0.5, 2.6, -1.4] : p === 'splitter' ? [(r() - 0.5) * 2, 0.8, 1.2] : [Math.sign(at[0]) * 2, 1.6, 0.4]), keep = this.parts[p];
      this.loose?.spawn(keep.map((m) => ({ geometry: this.crumple.original(m), material: m.material })), car.drawPos, car.quat, add(mul(car.before, p === 'splitter' ? 0.35 : 0.7), out), [(r() - 0.5) * 9, (r() - 0.5) * 7, (r() - 0.5) * 9]); for (const m of keep) m.visible = false; this.onBreak?.('part', at);
    }
    if (d.screen === 2 ? first('screen2') : d.screen === 1 && first('screen1')) { this.cabin.crack(d.screen); this.onBreak?.('glass', [0, Y(1.2), 0.5]); }
    if (d.sideL && first('sideL')) { this.panes.sideL.visible = false; this.onBreak?.('glass', [0.75, Y(1.1), -0.3]); } if (d.sideR && first('sideR')) { this.panes.sideR.visible = false; this.onBreak?.('glass', [-0.75, Y(1.1), -0.3]); } if (d.rearGlass && first('rear')) { this.panes.rear.visible = false; this.onBreak?.('glass', [0, Y(1.15), -1.65]); }
    if (d.lampL && first('lampL')) { this.lamps[0].material = this.dead; this.onBreak?.('lamp', [0.65, Y(0.65), 1.85]); } if (d.lampR && first('lampR')) { this.lamps[1].material = this.dead; this.onBreak?.('lamp', [-0.65, Y(0.65), 1.85]); }
  }

  update(car: Car, dt = 0, live: CabinLive | null = null) {
    const p = car.drawPos; this.root.position = [p[0] * C, p[1] * C, p[2] * C]; this.root.quaternion = [...car.quat] as Q4;
    car.wheels.forEach((w, i) => { const h = this.hubs[i]; h.hub.position = [w.mount[0] * C, (w.mount[1] + w.q) * C, w.mount[2] * C]; const toe = car.damage.toe[i], flat = car.damage.flat[i], st = (h.front ? car.steerAngle : 0) + toe, off = this.crumple.at(w.mount); for (let k = 0; k < 3; k += 2) h.hub.position[k] += clamp(off[k] * 0.5, -0.09, 0.09) * C;
      h.hub.quaternion = qMul(qAxis([0, 1, 0], st), qAxis([0, 0, 1], h.side * (Math.abs(toe) * 1.1 - w.q * 0.22))); h.spin.quaternion = h.tyre.quaternion = qAxis([1, 0, 0], h.side * w.angle); h.sag.scale = [1 + 0.14 * flat, 1 - 0.17 * flat, 1 + 0.02 * flat]; });
    this.cabin.squeeze[0] = Math.max(0, -this.crumple.at([0.84, 0.25, -0.1])[0]); this.cabin.squeeze[1] = Math.max(0, this.crumple.at([-0.84, 0.25, -0.1])[0]); this.cabin.squeeze[2] = Math.max(0, -this.crumple.at([0.36, 0.93, -0.3])[1]); this.broken(car); this.crumple.update(dt, car.gforce); this.loose?.update(dt);
    this.cabin.update(car, dt, live);
    const stop = car.controls.brake > 0.05; this.brakeLamp.emissiveIntensity = stop ? (PLACE.night ? 3.2 : 5) : PLACE.night ? 1 : 0.25;
    if (this.tail) { const L = !car.damage.lampL, R2 = !car.damage.lampR; this.beams[0].intensity = L ? 2200 * K : 0; this.beams[1].intensity = R2 ? 2200 * K : 0; this.beams[2].intensity = K * (L && R2 ? 15000 : L || R2 ? 7000 : 0); this.tail.intensity = (stop ? 6 : 1.2) * K; this.burn *= Math.exp(-dt * 18); this.fire!.intensity = this.burn * 34; }
  }
}
export type { Texture };
