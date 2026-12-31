import { InstancedMesh, Material } from 'idev-engine';
import { CELLS as C, noise2, qAxis, qMul, type V3 } from '../core/math';
import { Builder } from './builder';
import type { World } from './world';

const LONG = 4.6, THICK = 0.19;
/** A felled trunk lying along z: rough bark, pale sawn ends with a ring or two. */
function trunk() {
  const b = new Builder(), N = 14, ring = (r: number, seed = 0): [number, number][] => Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2, e = r * (1 + 0.05 * (noise2(i * 1.7, seed, 3) - 0.5)); return [Math.cos(a) * e, Math.sin(a) * e]; });
  b.plate(ring(THICK), -LONG / 2, LONG, (p) => p, { color: 0x3a3029, angle: 40 });
  for (const [r, over, color] of [[0.93, 0.004, 0xb08a58], [0.72, 0.0075, 0xc49c66], [0.42, 0.011, 0xa87c4a], [0.34, 0.0145, 0xc8a06c]]) b.plate(ring(THICK * r, r), -LONG / 2 - over, LONG + over * 2, (p) => p, { color, angle: 40 });
  return b.geometry();
}

/** Stacks of timber waiting for the lorry, where the road runs straight and the ground beside it is flat enough. They do not give way. */
export function timberStacks(w: World) {
  const st = w.stage, logs: { p: V3; q: [number, number, number, number] }[] = []; let last = 60;
  for (let s = 110; s < st.finishS - 60; s += 14) {
    if (s - last < 330 || Math.abs(st.curvAt(s)) > 0.006 || Math.abs(st.curvAt(s + 25)) > 0.012 || Math.abs(st.curvAt(s - 25)) > 0.012) continue;
    const side = noise2(s, 3, 71) > 0.5 ? 1 : -1, d = side * (st.halfAt(s) + 5.4), c = st.pose(s, d), own = st.project(c.pos[0], c.pos[2]), n = st.normal(c.pos[0], c.pos[2], 1.4); if (!own || Math.abs(own.s - s) > 3 || n[1] < 0.93) continue;
    last = s; const f: V3 = [Math.sin(c.heading), 0, Math.cos(c.heading)], l: V3 = [Math.cos(c.heading), 0, -Math.sin(c.heading)], base = [-1.9, 0, 1.9].reduce((m, e) => Math.max(m, st.height(c.pos[0] + f[0] * e, c.pos[2] + f[2] * e)), c.pos[1]) + 0.02, rows = 4 + Math.round(noise2(s, 5, 72)), D = THICK * 2.02;
    for (let j = 0; j < rows; j++) for (let i = 0; i < rows + 1 - j; i++) { const x = (i - (rows - j) / 2) * D, e = (noise2(i * 3.1 + s, j * 2.3, 73) - 0.5) * 0.5; logs.push({ p: [c.pos[0] + l[0] * x + f[0] * e, base + THICK * 0.9 + j * D * 0.866, c.pos[2] + l[2] * x + f[2] * e], q: qMul(qAxis([0, 1, 0], c.heading), qAxis([0, 0, 1], noise2(i + s, j, 74) * 6.283)) }); }
    for (const e of [-1.9, -0.65, 0.65, 1.9]) w.posts.push({ x: c.pos[0] + f[0] * e, z: c.pos[2] + f[2] * e, r: 0.85 });
  }
  if (!logs.length) return; const m = new InstancedMesh(trunk(), new Material({ color: 0xffffff, roughness: 0.82 }), logs.length); m.castShadow = true; logs.forEach((o, i) => m.setTRSAt(i, [o.p[0] * C, o.p[1] * C, o.p[2] * C], o.q, [1, 1, 1])); w.engine.scene.add(m);
}
