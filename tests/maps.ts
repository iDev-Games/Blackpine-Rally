/** Draws the menu's course maps into src/stage/maps.ts: npx tsx tests/maps.ts . Run it after changing a course; `check` only says whether the file is up to date. */
import { readFileSync, writeFileSync } from 'node:fs';
import { PLACE, PLACES, selectPlace } from '../src/stage/places';
import { Stage } from '../src/stage/stage';

const STEP = 15, file = new URL('../src/stage/maps.ts', import.meta.url), all: Record<string, unknown[]> = {};
for (const id of Object.keys(PLACES)) {
  selectPlace(id); all[id] = PLACE.courses.map((c) => {
    const st = new Stage({ seed: c.seed, name: c.name, length: c.length, size: PLACE.size }), x: number[] = [], z: number[] = [], y: number[] = []; for (let s = 0; s < st.length - 1; s += STEP) { const p = st.pose(s).pos; x.push(Math.round(p[0])); z.push(Math.round(p[2])); y.push(Math.round(st.elevAt(s))); }
    return { km: +((st.finishS - st.startS) / 1000).toFixed(2), corners: st.notes.filter((n) => n.kind === 'corner').length, jumps: st.jumps.length, from: Math.round(st.startS / STEP), to: Math.round(st.finishS / STEP), x, z, y };
  });
}
const text = '/** Made by tests/maps.ts. Every course as the menu draws it: a point every 15 m. */\nexport interface CourseMap { km: number; corners: number; jumps: number; from: number; to: number; x: number[]; z: number[]; y: number[] }\nexport const MAPS: Record<string, CourseMap[]> = {\n' + Object.entries(all).map(([id, l]) => `  ${id}: [\n${l.map((m) => '    ' + JSON.stringify(m).replace(/"/g, '')).join(',\n')},\n  ],`).join('\n') + '\n};\n';
if (process.argv[2] === 'check') { const ok = readFileSync(file, 'utf8').replace(/\r/g, '') === text; console.log(ok ? 'ok   the maps in the menu match the courses' : 'FAIL the maps in the menu are out of date: npx tsx tests/maps.ts'); process.exit(ok ? 0 : 1); }
writeFileSync(file, text); console.log(text.length + ' bytes');
