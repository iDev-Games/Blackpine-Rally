/** Prints facts about candidate stages and draws them on one sheet: npx tsx tools/stage-map.ts 1,2,3 [length] */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Stage } from '../src/stage/stage';

mkdirSync('shots', { recursive: true });
const seeds = (process.argv[2] ?? '1').split(',').map(Number), cols = Math.min(4, seeds.length), rows = Math.ceil(seeds.length / cols);
let svg = '';
seeds.forEach((seed, q) => {
  const t = performance.now(), st = new Stage({ seed, name: 'x', length: Number(process.argv[3] ?? 5200), size: 2000 });
  const g = [0, 0, 0, 0, 0, 0, 0]; st.notes.forEach((n) => n.kind === 'corner' && g[n.grade]++);
  let lo = 1e9, hi = -1e9; for (const y of st.y) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  let gap = 0; for (const n of st.notes) gap = Math.max(gap, n.gap);
  console.log(JSON.stringify({ seed, ms: Math.round(performance.now() - t), length: st.length, cornersByGrade: g, jumps: st.jumps, crests: st.notes.filter((n) => n.kind === 'crest').length, elev: [lo, hi].map(Math.round), longestGap: Math.round(gap) }));
  let d = ''; for (let i = 0; i < st.n; i += 5) d += (i ? 'L' : 'M') + st.x[i].toFixed(0) + ' ' + (2000 - st.z[i]).toFixed(0);
  svg += `<g transform="translate(${(q % cols) * 2000} ${Math.floor(q / cols) * 2000})"><rect width="1980" height="1980" fill="#223"/><path d="${d}" stroke="#fff" fill="none" stroke-width="12"/><text x="60" y="160" fill="#fc6" font-size="140">${seed}</text></g>`;
});
writeFileSync('shots/maps.html', `<body style="margin:0;background:#000"><svg xmlns="http://www.w3.org/2000/svg" style="width:100vw;height:100vh" viewBox="0 0 ${cols * 2000} ${rows * 2000}">${svg}</svg>`);
