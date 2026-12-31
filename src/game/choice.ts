import { CARS, selectCar } from '../sim/specs';
import { PLACES, selectPlace } from '../stage/places';

/**
 * Which car, place and course: from the address (`?car=goshawk&place=vesper&course=2`) or the last choice.
 * Must be the first import of the program: the other modules read SPEC and PLACE when they load.
 */
export interface Choice { car: string; place: string; course: number }
const KEY = 'blackpine.choice';
const clean = (c: Partial<Choice>): Choice => { const place = c.place && PLACES[c.place] ? c.place : 'blackpine'; return { car: c.car && CARS[c.car] ? c.car : 'kestrel', place, course: Math.max(0, Math.min(PLACES[place].courses.length - 1, Math.floor(Number(c.course) || 0))) }; };
function load(): Choice {
  let saved: Partial<Choice> = {}; try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* private window */ }
  const q = new URLSearchParams(location.search); if (q.has('auto')) saved = {};                                             // tests always start from the same place
  return clean({ ...saved, ...(q.has('car') ? { car: q.get('car')! } : {}), ...(q.has('place') ? { place: q.get('place')! } : {}), ...(q.has('course') ? { course: Number(q.get('course')) - 1 } : {}) });
}
export const choice = load(); selectCar(choice.car); selectPlace(choice.place);

/** Set when the page was loaded again to change car or course: 'drive' goes straight to the start line. */
export const again = (() => { try { const v = sessionStorage.getItem('blackpine.again'); sessionStorage.removeItem('blackpine.again'); return v; } catch { return null; } })();

/** Load the game again with another choice: a place is far too big to keep two of. */
export function choose(c: Choice, drive = false) {
  const w = clean(c), u = new URL(location.href); for (const k of ['car', 'place', 'course']) u.searchParams.delete(k);
  try { localStorage.setItem(KEY, JSON.stringify(w)); sessionStorage.setItem('blackpine.again', drive ? 'drive' : 'menu'); } catch { u.searchParams.set('car', w.car); u.searchParams.set('place', w.place); u.searchParams.set('course', String(w.course + 1)); }
  if (u.href === location.href) location.reload(); else location.href = u.href;
}
