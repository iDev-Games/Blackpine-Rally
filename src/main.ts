import { again, choice } from './game/choice';
import { Engine } from 'idev-engine';
import './style.css';
import { CELLS as C, clamp, lerp, qRot, smoothstep, add, type V3 } from './core/math';
import { Cameras } from './game/cameras';
import { CoDriver, Sound } from './game/audio';
import { Fx } from './game/fx';
import { loadBest, loadSettings, saveBest, saveSettings, type Best } from './game/settings';
import { Ui } from './game/ui';
import { CarModel } from './render/carModel';
import { Stick } from './game/stick';
import { install as installUncovered } from './render/uncovered';
import { World } from './render/world';
import { Car } from './sim/car';
import { AutoDriver, Hands } from './sim/driver';
import { PLACE } from './stage/places';
import { Stage } from './stage/stage';

/** Blackpine Rally. `?auto` lets the autopilot drive (used by the tests), `?quality=low|medium|high` overrides the setting. */
type State = 'menu' | 'count' | 'drive' | 'pause' | 'finish';
const HERO = PLACE.hero, PENALTY = 5, WHEEL = 15, TRACE = 25;
const query = new URLSearchParams(location.search), auto = query.has('auto');
const canvas = document.getElementById('view') as HTMLCanvasElement, app = document.getElementById('app') as HTMLElement;
const settings = loadSettings(); if (['low', 'medium', 'high'].includes(query.get('quality') ?? '')) settings.quality = query.get('quality') as typeof settings.quality;
let best: Best | null = loadBest(choice);

const course = PLACE.courses[choice.course], stage = new Stage({ seed: course.seed, name: course.name, length: course.length, size: PLACE.size });
const ui = new Ui(app, stage, settings, { start, resume, restart: start, menu, changed, click: () => sound?.click() }, best);
let sound: Sound | null = null;
if (!navigator.gpu) { ui.loading('This game needs WebGPU. Use a current version of Chrome, Edge or Safari.', 0); throw new Error('WebGPU is not available'); }

const patched = installUncovered(), engine = await Engine.create(canvas, { particles: false, shadowSize: settings.quality === 'high' ? 4608 : 4096 }).finally(patched);
const K = { low: 0.25, medium: 0.6, high: 1 }[settings.quality], times: [string, number][] = []; const t0 = performance.now(); let steps = 0;
const step = async (l: string) => { times.push([l, Math.round(performance.now() - t0)]); ui.loading(l, Math.min(0.96, ++steps / 25)); await new Promise((r) => setTimeout(r)); };
const world = new World(engine, stage); await world.build(step, K); world.mirrorWater({ low: 0, medium: 512, high: 768 }[settings.quality], 2);
await step('Building the car'); const model = new CarModel(engine); engine.scene.add(model.root); model.setDirt(0.3); model.ground((x, z) => stage.height(x, z));
const car = new Car(stage), pilot = new AutoDriver(car, stage), hands = new Hands(), fx = new Fx(engine, stage), cams = new Cameras(engine, stage); sound = new Sound(engine, settings);
const crew = new CoDriver(stage.notes, (t) => sound!.say(t)); car.posts = world.near;

const I = engine.input; I.deadZone = 0; /* the sticks have their own: see stick.ts */ const stick = new Stick(), lookX = new Stick(), lookY = new Stick(), trigger = (v: number) => (v < 0.04 ? 0 : v); let keys = true; addEventListener('keydown', () => { keys = true; });
I.bindAxis('steer', { neg: ['a', 'arrowleft'], pos: ['d', 'arrowright'], pad: 'ls.x', touch: 'stick.x' }).bindAxis('gas', { pos: ['w', 'arrowup'], pad: 'rt' }).bindAxis('stop', { pos: ['s', 'arrowdown'], pad: 'lt' });
I.bind('hand', ' ', 'pad:a').bind('up', 'e', 'shift', 'pad:rb').bind('down', 'q', 'control', 'pad:lb').bind('cam', 'c', 'pad:y').bind('back', 'b', 'pad:x').bind('reset', 'r', 'pad:select').bind('pause', 'escape', 'p', 'pad:start');
I.bind('m.up', 'arrowup', 'w', 'pad:up').bind('m.down', 'arrowdown', 's', 'pad:down').bind('m.left', 'arrowleft', 'a', 'pad:left').bind('m.right', 'arrowright', 'd', 'pad:right').bind('m.ok', 'enter', ' ', 'pad:a').bind('m.back', 'escape', 'backspace', 'pad:b', 'pad:start');
addEventListener('keydown', (e) => { if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.key)) e.preventDefault(); });

const drag = { x: 0, y: 0, down: false }; const away = (e: Event) => !!(e.target as Element | null)?.closest?.('button, .panel');
addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0 && !away(e)) drag.down = true; }); addEventListener('pointerup', () => { drag.down = false; }); addEventListener('blur', () => { drag.down = false; });
addEventListener('pointermove', (e) => { if (drag.down && e.buttons & 1) { drag.x += e.movementX; drag.y += e.movementY; } }); addEventListener('wheel', (e) => { if (state !== 'menu' && !away(e)) cams.zoom = clamp(cams.zoom * Math.exp(e.deltaY * 0.0009), 0.6, 2.2); }, { passive: true });

let state: State = 'menu', from: State = 'drive', time = 0, wait = 0, s = 0, lastCount = 9, penalty = 0, splits: number[] = [], trace: number[] = [], stuck = 0, dirt = 0.3, menuT = 0, orbitA = 0.75, shown = false, popCool = 0, done = 0;
const splitAt = [1 / 3, 2 / 3].map((k) => stage.startS + (stage.finishS - stage.startS) * k);

car.onShift = () => { if (state === 'drive') sound!.event('hit', 0.05); };
car.onBackfire = (k) => { if (popCool > 0) return; popCool = 0.055; sound!.event('pop', k); fx.flame(car, k); model.flash(k); };
car.onHit = (h) => {
  const p = add(car.pos, qRot(car.quat, h.point)), k = clamp(h.speed / 14, 0, 1); sound!.event('hit', h.kind === 'ground' ? 0.15 + k * 0.6 : 0.3 + k); cams.bump(k * (h.kind === 'ground' ? 0.6 : 1.2)); fx.crash(p, h.kind, k);
  if (h.kind === 'post') world.breakFence(p[0], p[2]);
};

car.onCrush = (c) => model.crush(c);
model.onBreak = (what, at) => { const p = add(car.pos, qRot(car.quat, at)); fx.shatter(p, what, car.before.map((v) => v * 0.5) as V3); sound!.event(what === 'part' ? 'hit' : 'pop', what === 'glass' ? 0.6 : 0.35); };

function changed() { saveSettings(settings); apply(); }
function apply() { car.aids = { auto: auto || settings.gearbox === 'auto', abs: settings.abs, traction: settings.traction, damage: settings.damage === 'real' }; hands.mode = settings.steering; hands.feet = settings.feet; engine.renderScale = { low: 0.7, medium: 0.85, high: 1 }[settings.quality]; engine.renderer.motionBlur.strength = { off: 0, film: 0.5, long: 1 }[settings.blur]; sound?.volumes(); }
function put(at: number) { const p = stage.pose(at); car.place(p.pos[0], p.pos[2], p.heading); s = at; hands.reset(); cams.cut(); engine.renderer.resetMotion(); }
function menu() { state = 'menu'; menuT = 0; car.held = false; car.controls = { throttle: 0, brake: 1, handbrake: 1, steer: -0.55, shift: 0 }; car.repair(); model.repair(); model.setDirt((dirt = 0.3)); put(HERO); fx.clear(); sound?.hush(); sound?.silence(); model.inside(false); ui.best(best); ui.show('menu'); }
function start() { state = 'count'; wait = 4.2; lastCount = 9; time = 0; penalty = 0; splits = []; trace = []; gapNow = null; stuck = 0; car.repair(); model.repair(); model.setDirt((dirt = 0.12)); fx.clear(); put(stage.startS - 1.6); car.held = true; crew.reset(s); sound?.hush(); ui.split(null); ui.count(''); ui.show('hud'); }
function pause() { if (state !== 'drive' && state !== 'count') return; from = state; state = 'pause'; sound?.silence(); sound?.hush(); ui.show('pause'); }
function resume() { if (state !== 'pause') return; state = from; ui.show('hud'); }
function recover() { const at = clamp(s, stage.startS, stage.finishS - 5), n = car.damage.mend(), t = PENALTY + n * WHEEL; put(at); time += t; penalty += t; stuck = 0; crew.reset(at); ui.message(n ? `Back on the road with ${n > 1 ? n + ' new wheels' : 'a new wheel'}, +${t} s` : `Back on the road, +${t} s`); }
document.addEventListener('visibilitychange', () => { if (document.hidden && !auto) pause(); });

function finish() {
  state = 'finish'; done = 0; shown = false; sound!.say('Finish. ' + (best && time >= best.time ? 'Good run.' : 'Brilliant drive.'), true); const old = best, record = !best || time < best.time;
  if (record && !auto) { best = { time, splits: [...splits], trace }; saveBest(choice, best); } showResult = () => ui.result(time, splits, penalty, old, record);
}
let gapNow: number | null = null; let showResult = () => {};

function progress() {
  const p = stage.project(car.pos[0], car.pos[2]); if (p && Math.abs(p.s - s) < 60) s = p.s; const off = p ? Math.abs(p.d) - stage.halfAt(p.s) : 99;
  if (state !== 'drive') return; const i = Math.floor((s - stage.startS) / TRACE); while (trace.length <= i) trace.push(time);
  if (splits.length < 2 && s >= splitAt[splits.length]) { splits.push(time); const d = best ? time - best.splits[splits.length - 1] : null; ui.message(`Split ${splits.length}`); ui.split(d); } else if (best && i > 0 && best.trace[i] !== undefined && trace[i] !== undefined) ui.split((gapNow = trace[i] - best.trace[i]));
  const away = off > 5 || car.up[1] < 0.35 || (car.kmh < 4 && time > 4); stuck = away ? stuck + 1 / 60 : 0; if (stuck > 3) { ui.message(I.gamepad ? 'Press Select to get back on the road' : 'Press R to get back on the road', 0.6); }
  if (off > 45 || (car.up[1] < 0.1 && stuck > 5)) recover(); if (s >= stage.finishS) finish();
}

function drive(dt: number) {
  popCool -= dt;
  if (state === 'count') {
    wait -= dt; const n = Math.ceil(wait - 0.2); if (n !== lastCount && n >= 1 && n <= 3) { lastCount = n; ui.count(String(n)); sound!.say(['', 'one', 'two', 'three'][n]); sound!.click(); }
    if (wait <= 0.2) { car.held = false; state = 'drive'; ui.count('Go', true); sound!.say('Go!', true); }
  } else if (state === 'drive') time += dt;
  if (state === 'finish') { done += dt; pilot.update(dt, stage.finishS + 60); if (s > stage.length - 30) { car.controls.throttle = 0; car.controls.brake = 1; } if (!shown && done > 2.2) { shown = true; showResult(); } }
  else if (auto) { if (state === 'drive') pilot.update(dt); else car.controls.throttle = 1; }
  else {
    const x = steerIn, g = trigger(I.axis('gas')), b = trigger(I.axis('stop')), part = (v: number) => v !== 0 && Math.abs(v) !== 1; if (part(x) || part(g) || part(b)) keys = false; hands.update(dt, car, -x, g, b, I.down('hand') ? 1 : 0, keys);
    if (I.pressed('up')) car.shift(1); if (I.pressed('down')) car.shift(-1); if (car.held) car.controls.brake = 0; if (I.pressed('reset') && state === 'drive') recover();
    if (car.aids.auto && state === 'drive') { if (car.gear > 0 && b > 0.5 && g < 0.1 && Math.abs(car.speed) < 0.8) car.shift(-1); }                                                    // brake at a standstill selects reverse, as in every automatic
  }
  car.update(dt); progress(); if (state === 'drive') crew.update(s, Math.abs(car.speed));
  let wet = 0; for (const w of car.wheels) wet += w.wet / 4; dirt = clamp(dirt + car.kmh / 3.6 * dt * (0.00011 + (PLACE.tar ? 0.00012 : 0.0011) * wet), 0, 1); model.setDirt(dirt); const hot = Math.max(smoothstep(98, 125, car.damage.water), car.damage.engine > 0.3 ? car.damage.engine : 0); if (Math.random() < dt * 24 * hot) fx.steam(car);
  fx.update(car, dt, (v) => sound!.event('splash', v * 0.6));
}

function camera(dt: number) {
  if (state === 'menu') {
    menuT += dt; const p = car.drawPos, h = car.yaw, want = ui.tab === 'car' ? 0.75 + menuT * 0.32 : ui.tab === 'settings' || ui.tab === 'controls' ? 2.55 : 0.62 + Math.sin(menuT * 0.11) * 0.16; orbitA += (want - orbitA) * (1 - Math.exp(-dt * 2.2));
    if (ui.tab === 'stage') cams.fly(stage.startS + ((menuT * 24) % (stage.finishS - 200))); else { const near = ui.tab === 'car' ? 5.4 : 5.0; cams.orbit(p, h + orbitA, near, ui.tab === 'car' ? 0.75 : 0.32, 0.22, 0.72, ui.tab === 'drive' ? 1.25 : -1.0); }
  } else if (state === 'finish') cams.trackside(car, s);
  else { if (state !== 'pause') { if (I.pressed('cam')) { const l = ['chase', 'far', 'bonnet', 'cockpit', 'bumper'] as const; settings.camera = l[(l.indexOf(settings.camera) + 1) % 5]; changed(); cams.cut(); engine.renderer.resetMotion(); } cams.look(dt, lookIn[0], lookIn[1], drag.x, drag.y, drag.down, Math.abs(car.speed) > 3); drag.x = drag.y = 0; cams.drive(settings.camera, car, dt, I.down('back'), settings.shake); } }
  model.inside(state !== 'menu' && state !== 'finish' && settings.camera === 'cockpit', state === 'menu'); app.classList.toggle('cockpit', settings.camera === 'cockpit'); model.root.visible = !(settings.camera === 'bumper' && (state === 'drive' || state === 'count' || state === 'pause'));
}

let steerIn = 0, lookIn = [0, 0]; let ms = 0, fast = 1;                                    // `fast`: simulation steps per frame, for the tests
engine.onFrame((raw) => {
  const dt = Math.min(raw, 0.1), idle = state !== 'drive' || Math.abs(car.speed) < 1; steerIn = stick.read(I.axis('steer'), dt, settings.dead, idle); lookIn = [lookX.read(I.axis('look.x'), dt, settings.dead + 0.05, idle), lookY.read(I.axis('look.y'), dt, settings.dead + 0.05, idle)]; ms = lerp(ms, raw * 1000, 0.05);
  if (state === 'menu') { if (!document.getElementById('intro')) ui.navigate('menu', I); if (state === 'menu') car.update(dt); } else if (state === 'pause') ui.navigate('pause', I); else { if (I.pressed('pause') && state !== 'finish') pause(); else { for (let k = 0; k < fast; k++) drive(dt); if (state === 'finish' && shown) ui.navigate('result', I); } }
  model.update(car, state === 'pause' ? 0 : dt, { time, delta: gapNow, s, notes: stage.notes, dirt }); camera(dt);
  const m = engine.camera.matrices(canvas.width / canvas.height), far = smoothstep(0, 1, state === 'menu' ? 0 : 1) * (world.shade / C - 20); fx.clip(car); { const f = qRot(car.quat, [0, 0, 1.45]), p = car.drawPos; world.part([p[0] - f[0], p[1], p[2] - f[2]], [p[0] + f[0], p[1], p[2] + f[2]]); } world.update(m.eye, m.viewProj, m.eye.map((v, i) => v + m.forward[i] * (14 + far) * C) as V3, model.mirrorsOn);
  model.mirrors(car); world.rain?.update(state === 'pause' ? 0 : dt, m.eye.map((v) => v / C) as V3, car);
  if (world.puddles) { const e = m.eye.map((v) => v / C) as V3, q = stage.project(e[0], e[2]), h = q ? stage.headAt(q.s) : 0; if (q) world.puddles.update(dt, e, q.s, m.forward[0] * Math.sin(h) + m.forward[2] * Math.cos(h) >= 0 ? 1 : -1, car); }
  sound!.forest(dt, m.eye, state !== 'menu' && settings.camera === 'cockpit'); if (state !== 'menu' && state !== 'pause') { ui.drive(car, s, time, dt); sound!.car(car, settings.camera === 'cockpit' && state !== 'finish', !(state === 'finish' && shown && car.kmh < 3)); }
});

apply(); menu(); if (auto || again === 'drive') start(); model.warm(); fx.warm(); engine.start(); ui.loading('Ready', 1); ui.show(state === 'menu' ? 'menu' : 'hud');
Object.assign(window, { __game: { engine, stage, world, car, model, cams, ui, times, settings, get state() { return state; }, get s() { return s; }, get time() { return time; }, get ms() { return ms; }, start, menu, put, set fast(v: number) { fast = v; }, get sound() { return sound!.running; }, setState: (v: State) => { state = v; }, best: () => best } });
