/** Which car, place and course a test runs with: CAR=goshawk PLACE=vesper COURSE=2 npx tsx tests/sim.ts . Must be the first import, like src/game/choice.ts in the game. */
import { SPEC, selectCar } from '../src/sim/specs';
import { PLACE, selectPlace } from '../src/stage/places';

selectCar(process.env.CAR ?? 'kestrel'); selectPlace(process.env.PLACE ?? 'blackpine');
const c = PLACE.courses[Math.max(0, Number(process.env.COURSE ?? 1) - 1)];
export const COURSE = { seed: c.seed, name: c.name, length: c.length, size: PLACE.size };
/** For tuning: TWEAK='{"brakeR":700}' tries other numbers without touching the car. */
if (process.env.TWEAK) Object.assign(SPEC, JSON.parse(process.env.TWEAK));
