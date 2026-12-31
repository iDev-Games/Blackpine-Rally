/** What the player chose, and their best run. Kept in the browser. */
export type CameraMode = 'chase' | 'far' | 'bonnet' | 'cockpit' | 'bumper';
export interface Settings { gearbox: 'auto' | 'manual'; abs: boolean; traction: boolean; steering: 'assist' | 'direct'; /** The feet feel for grip (see Hands). */ feet: boolean; camera: CameraMode; quality: 'low' | 'medium' | 'high'; volume: number; voice: number; codriver: boolean; shake: boolean; /** Motion blur. */ blur: 'off' | 'film' | 'long'; /** Crashes change how the car drives, or only how it looks. */ damage: 'real' | 'looks'; /** Dead zone of the gamepad sticks, 0..1. */ dead: number }
export interface Best { time: number; splits: number[]; /** Stage time at every 25 m. */ trace: number[] }

const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: settings last as long as the page */ } };

export const DEFAULTS: Settings = { gearbox: 'auto', abs: false, traction: false, steering: 'assist', feet: true, camera: 'chase', quality: 'medium', volume: 0.8, voice: 1, codriver: true, shake: true, blur: 'film', damage: 'real', dead: 0.1 };
export const loadSettings = (): Settings => ({ ...DEFAULTS, ...read<Settings>('blackpine.settings') });
export const saveSettings = (s: Settings) => write('blackpine.settings', s);
/** Every car has its own best on every course. The first course with the first car keeps the name it always had. */
const bestKey = (c: { car: string; place: string; course: number }) => (c.car === 'kestrel' && c.place === 'blackpine' && !c.course ? 'blackpine.best' : `blackpine.best.${c.car}.${c.place}.${c.course + 1}`);
export const loadBest = (c: { car: string; place: string; course: number }) => read<Best>(bestKey(c));
export const saveBest = (c: { car: string; place: string; course: number }, b: Best) => write(bestKey(c), b);
/** 3:58.42 */
export const clock = (t: number) => { const c = Math.round(t * 100); return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
export const delta = (t: number) => (t < 0 ? '−' : '+') + Math.abs(t).toFixed(2);
