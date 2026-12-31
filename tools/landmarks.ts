/** Prints where the jumps, hairpins and puddles are: npx tsx tools/landmarks.ts */
import { Stage } from '../src/stage/stage';
const s = new Stage({ seed: 7, name: 'Blackpine', length: 5200, size: 2000 }), w: number[] = [];
console.log('jumps', s.jumps, 'hairpins', s.notes.filter((n) => n.kind === 'corner' && n.grade === 0).map((n) => [Math.round(n.s), Math.round(n.end)]).join(' | '));
for (let i = 100; i < 5200; i++) if (s.puddle(i, s.line(i) + 0.84) > 0.5 && (w.length === 0 || i - w[w.length - 1] > 40)) w.push(i);
console.log('puddles', w.join(' '));
