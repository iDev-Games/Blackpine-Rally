/** Every course of every place, as numbers: npx tsx tests/map.ts [place] . Checks that each road was laid at its full length and keeps to the land. */
import { PLACE, PLACES, selectPlace } from '../src/stage/places';
import { Stage } from '../src/stage/stage';

let failed = 0;
for (const id of process.argv[2] ? [process.argv[2]] : Object.keys(PLACES)) {
  selectPlace(id);
  for (const c of PLACE.courses) {
    const t0 = performance.now(), st = new Stage({ seed: c.seed, name: c.name, length: c.length, size: PLACE.size }), ms = performance.now() - t0, N = st.notes.filter((n) => n.kind === 'corner'), by = [0, 1, 2, 3, 4, 5, 6].map((g) => N.filter((n) => n.grade === g).length);
    let lo = 1e9, hi = -1e9, cut = 0, drop = 0, steep = 0; for (let s = 20; s < st.length - 20; s += 5) {
      const y = st.elevAt(s); lo = Math.min(lo, y); hi = Math.max(hi, y); const a = [14, -14].map((d) => { const p = st.pose(s, d).pos; return st.hill(p[0], p[2]) - y; }); if (Math.max(...a) > 4) cut++; if (Math.min(...a) < -4) drop++;
      for (const d of [-3, 0, 3]) { const p = st.pose(s, d).pos, h = st.headAt(s), q = Math.abs(st.height(p[0], p[2]) - st.height(p[0] + Math.sin(h) * 0.1, p[2] + Math.cos(h) * 0.1)) / 0.1; steep = Math.max(steep, q); }
    }
    const n = (st.length - 40) / 5, ok = st.length > c.length && steep < 0.8 && (PLACE.sea === null || lo > PLACE.sea + 2); if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} / ${c.name}: ${(st.length / 1000).toFixed(2)} km, ${N.length} corners (hairpin..six ${by.join(' ')}), jumps ${st.jumps.length}, height ${lo.toFixed(0)}..${hi.toFixed(0)}, bank above ${(cut / n * 100).toFixed(0)} %, drop ${(drop / n * 100).toFixed(0)} %, steepest ${steep.toFixed(2)}, ${ms.toFixed(0)} ms`);
  }
}
console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
