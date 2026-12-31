import type { Engine } from 'idev-engine';
import { clamp } from '../core/math';
import { SPEC, type Car } from '../sim/car';
import { CARS } from '../sim/specs';
import { MAPS } from '../stage/maps';
import { PLACE, PLACES } from '../stage/places';
import type { PaceNote, Stage } from '../stage/stage';
import { choice, choose, type Choice } from './choice';
import { clock, delta, loadBest, type Best, type Settings } from './settings';

const $ = <T extends HTMLElement>(q: string, r: ParentNode = document) => r.querySelector(q) as T;
const GRADE = ['#ff3b2f', '#ff5a1f', '#ff8a1f', '#ffc02e', '#d6d84a', '#8fd65c', '#63d68a'];

/** The arrow a co-driver would draw: the tighter the bend, the further it turns. */
function icon(n: PaceNote): string {
  const c = n.kind === 'corner' ? GRADE[n.grade] : n.kind === 'finish' ? '#f1eee6' : n.kind === 'jump' ? '#ff5a1f' : '#d6d84a', st = `fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"`;
  if (n.kind === 'finish') return `<svg viewBox="0 0 64 64">${Array.from({ length: 16 }, (_, i) => ((i + (i >> 2)) % 2 ? '' : `<rect x="${14 + (i % 4) * 9}" y="${14 + (i >> 2) * 9}" width="9" height="9" fill="${c}"/>`)).join('')}<path d="M14 12V58" stroke="${c}" stroke-width="3"/></svg>`;
  if (n.kind !== 'corner') return `<svg viewBox="0 0 64 64"><path d="M6 50 C22 50 24 26 32 26 S42 50 58 50" ${st}/>${n.kind === 'jump' ? `<path d="M22 14L32 6L42 14" ${st}/>` : ''}</svg>`;
  const turn = [3.05, 2.2, 1.75, 1.35, 0.98, 0.64, 0.36][n.grade], pts: [number, number][] = [[32, 58], [32, 40]], L = 34, N = 14; let a = 0, x = 32, y = 40; for (let i = 0; i < N; i++) { a += turn / N; x -= Math.sin(a) * n.dir * (L / N); y -= Math.cos(a) * (L / N); pts.push([x, y]); }
  const xs = pts.map((p) => p[0]), sh = 32 - (Math.min(...xs) + Math.max(...xs)) / 2, d = (q: number): [number, number] => [x + Math.sin(a + q) * n.dir * 12 + sh, y + Math.cos(a + q) * 12], h1 = d(0.65), h2 = d(-0.65);
  return `<svg viewBox="0 0 64 64"><path d="M${pts.map((p) => `${(p[0] + sh).toFixed(1)} ${p[1].toFixed(1)}`).join('L')}M${h1.join(' ')}L${x + sh} ${y}L${h2.join(' ')}" ${st}/></svg>`;
}

type Row = { label: string; hint: string; value: () => string; step: (d: number) => void };
export type Tab = 'drive' | 'stage' | 'car' | 'settings' | 'controls';
export interface Actions { start(): void; resume(): void; restart(): void; menu(): void; changed(): void; click(): void }

export class Ui {
  tab: Tab = 'drive'; private inPanel = false; private item = 0; private row = 0; private btn = 0; private sets: Partial<Record<Tab, Row[]>> = {}; private get rows(): Row[] { return this.sets[this.tab] ?? []; } /** What is chosen in the menu; it is loaded when the player starts. */ private sel: Choice = { ...choice }; private noteKey = ''; private msgT = 0; private countT = 0;
  constructor(readonly app: HTMLElement, readonly stage: Stage, readonly settings: Settings, readonly act: Actions, best: Best | null) {
    app.innerHTML = `
<section class="layer on" id="load"><h1 class="wide">${PLACE.id === 'blackpine' ? 'Blackpine<br>Rally' : PLACE.name.replace(' ', '<br>')}</h1><div class="bar"><i></i></div><p class="what">Starting</p></section>
<section class="layer" id="menu"><div class="shade"></div><div class="side"><h1 class="wide">Black<br>pine <b>Rally</b></h1>
 <nav class="wide"><button data-tab="drive">Start stage</button><button data-tab="stage">Stage</button><button data-tab="car">Car</button><button data-tab="settings">Settings</button><button data-tab="controls">Controls</button></nav>
 <div class="foot"><p class="pickd"></p><p class="best"></p><p><kbd>↑</kbd> <kbd>↓</kbd> choose &nbsp; <kbd>Enter</kbd> select &nbsp; <kbd>Esc</kbd> back</p></div></div>
 <div class="panel" data-p="stage"><div class="info"></div></div>
 <div class="panel" data-p="car"><div class="info"></div></div>
 <div class="panel" data-p="settings"><h2 class="wide">Settings</h2><div class="rows"></div></div>
 <div class="panel" data-p="controls"><h2 class="wide">Controls</h2><div class="keys"><span class="h"></span><span class="h">Keyboard</span><span class="h">Gamepad</span>${[['Throttle', 'W ↑', 'RT'], ['Brake', 'S ↓', 'LT'], ['Steer', 'A D ← →', 'Left stick'], ['Handbrake', 'Space', 'A'], ['Gear up / down', 'E / Q', 'RB / LB'], ['Camera', 'C', 'Y'], ['Look back', 'B', 'X'], ['Look around', 'Drag mouse', 'Right stick'], ['Zoom', 'Mouse wheel', '–'], ['Put car back on road (+5 s)', 'R', 'Select'], ['Pause', 'Esc', 'Start']].map(([a, b, c]) => `<span>${a}</span><span><kbd>${b}</kbd></span><span><kbd>${c}</kbd></span>`).join('')}</div></div>
</section>
<section class="layer" id="hud"><div class="clock"><div class="t num">0:00.00</div><div class="d num"></div></div><div class="notes"></div><div class="prog"><u style="bottom:33.3%"></u><u style="bottom:66.6%"></u><u style="bottom:100%"></u><i></i></div><div class="hurt"></div><div class="msg"></div>
 <div class="dash"><svg viewBox="0 0 250 250"><circle cx="125" cy="125" r="112" fill="rgba(9,12,15,.6)"/><path class="arc0" fill="none" stroke="rgba(241,238,230,.2)" stroke-width="13"/><path class="red" fill="none" stroke="rgba(255,60,40,.55)" stroke-width="13"/><path class="arc" fill="none" stroke="#f1eee6" stroke-width="13"/><g class="ticks" fill="#b8b5ac" font-size="14" text-anchor="middle"></g></svg><div class="gear num">N</div><div class="kmh num"></div><div class="turbo"><i></i></div></div></section>
<div id="count" class="num"></div>
<section class="layer sheet" id="pause"><div class="card"><h2 class="wide">Paused</h2><div class="btns wide"><button data-a="resume">Continue</button><button data-a="restart">Restart stage</button><button data-a="menu">Main menu</button></div></div></section>
<section class="layer sheet" id="result"><div class="card"><p class="tag what"></p><h2 class="wide">Finish</h2><div class="time num"></div><table class="num"></table><div class="btns wide"><button data-a="restart">Drive again</button><button data-a="menu">Main menu</button></div></div></section>`;
    const arc = (a: number, b: number) => { const p = (t: number) => { const q = (0.75 + t * 1.5) * Math.PI; return `${125 + Math.cos(q) * 96} ${125 + Math.sin(q) * 96}`; }; return `M${p(a)}A96 96 0 ${b - a > 0.667 ? 1 : 0} 1 ${p(b)}`; };
    $('.arc0', app).setAttribute('d', arc(0, 1)); $('.red', app).setAttribute('d', arc(SPEC.redline / 9000, 1)); $('.arc', app).setAttribute('d', arc(0, 1)); $('.arc', app).setAttribute('pathLength', '1');
    $('.ticks', app).innerHTML = Array.from({ length: 10 }, (_, i) => { const q = (0.75 + (i / 9) * 1.5) * Math.PI; return `<text x="${125 + Math.cos(q) * 76}" y="${130 + Math.sin(q) * 76}">${i}</text>`; }).join('');
    this.makeRows(); this.best(best);
    app.querySelectorAll<HTMLElement>('#menu nav button').forEach((b, i) => { b.onmouseenter = () => { if (!this.inPanel) this.pick(i); }; b.onclick = () => { this.pick(i); this.enter(); b.blur(); }; });
    app.querySelectorAll<HTMLElement>('.btns button').forEach((b) => { b.onmouseenter = () => { this.btn = [...b.parentElement!.children].indexOf(b); this.paintButtons(); }; b.onclick = () => { b.blur(); this.act.click(); (this.act as unknown as Record<string, () => void>)[b.dataset.a!](); }; });
    this.pick(0);
  }

  // ---- building blocks
  private map(): string {
    const m = MAPS[this.sel.place][this.sel.course], X = m.x.map((v) => -v), Z = m.z.map((v) => -v), a = Math.min(...X), b = Math.max(...X), c = Math.min(...Z), d = Math.max(...Z), pad = 60, path = (f: number, t: number) => X.slice(f, t + 1).map((x, i) => `${i ? 'L' : 'M'}${x} ${Z[f + i]}`).join('');
    const lo = Math.min(...m.y), hi = Math.max(...m.y), n = m.y.length - 1, e = m.y.map((y, i) => `${i ? 'L' : 'M'}${i} ${(56 - ((y - lo) / (hi - lo)) * 48).toFixed(1)}`).join(''), dot = (i: number, col: string) => `<circle cx="${X[i]}" cy="${Z[i]}" r="20" fill="${col}"/>`;
    return `<svg class="map" viewBox="${a - pad} ${c - pad} ${b - a + 2 * pad} ${d - c + 2 * pad}"><path d="${path(0, n)}" fill="none" stroke="rgba(0,0,0,.5)" stroke-width="30" stroke-linejoin="round"/><path d="${path(m.from, m.to)}" fill="none" stroke="#f1eee6" stroke-width="13" stroke-linejoin="round"/>${dot(m.from, '#63d68a')}${dot(m.to, '#ff5a1f')}</svg><svg class="elev" viewBox="0 0 ${n} 60" preserveAspectRatio="none"><path d="${e}L${n} 60L0 60Z" fill="rgba(241,238,230,.2)"/></svg><p class="tag" style="letter-spacing:0;text-transform:none">Elevation, ${hi - lo} m between lowest and highest point</p><div class="facts"><div><b class="num">${m.km.toFixed(2)} km</b><span>length</span></div><div><b class="num">${m.corners}</b><span>corners</span></div><div><b class="num">${m.jumps}</b><span>jumps</span></div></div>`;
  }
  /** The choice differs from what is loaded. */
  private get other() { const a = this.sel; return a.car !== choice.car || a.place !== choice.place || a.course !== choice.course; }
  /** Write the stage and car panels, and the line under the menu, for what is chosen now. */
  private paintChoice() {
    const p = PLACES[this.sel.place], c = p.courses[this.sel.course], q = CARS[this.sel.car], t = (n: string, v: string) => `<div><span>${n}</span><b>${v}</b></div>`;
    $('[data-p=stage] .info', this.app).innerHTML = `<p>${p.text}</p>${this.map()}<p style="margin-top:14px">${c.text}</p>`;
    $('[data-p=car] .info', this.app).innerHTML = `<p>${q.blurb}</p><div class="spec num">${t('Weight', q.mass + ' kg with crew') + t('Engine', q.engineText) + t('Torque', Math.max(...q.torque.map((v) => v[1])) + ' Nm') + t('Gearbox', q.boxText) + t('Drive', q.driveText) + t('Suspension travel', Math.round((q.travelUp + q.droop) * 1000) + ' mm') + t('0–100 km/h on gravel', q.sprint) + t('Top speed', q.top)}</div>`;
    $('.pickd', this.app).innerHTML = `<b>${q.name}</b> on <b>${c.name}</b>${p.name === c.name ? '' : ', ' + p.name}`; this.best(loadBest(this.sel));
    $('#menu nav button', this.app).textContent = this.other ? 'Load and start' : 'Start stage';
  }
  private makeRows() {
    const s = this.settings, cyc = <T,>(l: readonly T[], v: T, d: number) => l[(l.indexOf(v) + d + l.length) % l.length], yes = (b: boolean) => (b ? 'On' : 'Off'), pc = (v: number) => Math.round(v * 100) + ' %', vol = (v: number, d: number) => clamp(Math.round((v + d * 0.1) * 10) / 10, 0, 1);
    const next = (l: string[], v: string, d: number) => l[(l.indexOf(v) + d + l.length) % l.length];
    this.sets.stage = [
      { label: 'Place', hint: '', value: () => PLACES[this.sel.place].name, step: (d) => { this.sel.place = next(Object.keys(PLACES), this.sel.place, d); this.sel.course = 0; } },
      { label: 'Course', hint: '', value: () => PLACES[this.sel.place].courses[this.sel.course].name, step: (d) => { const n = PLACES[this.sel.place].courses.length; this.sel.course = (this.sel.course + d + n) % n; } },
    ];
    this.sets.car = [{ label: 'Car', hint: '', value: () => CARS[this.sel.car].name, step: (d) => { this.sel.car = next(Object.keys(CARS), this.sel.car, d); } }];
    this.sets.settings = [
      { label: 'Gearbox', hint: 'Manual: you change up and down', value: () => (s.gearbox === 'auto' ? 'Automatic' : 'Manual'), step: () => { s.gearbox = s.gearbox === 'auto' ? 'manual' : 'auto'; } },
      { label: 'Steering', hint: 'Assisted for keys and pads. Direct for a wheel', value: () => (s.steering === 'assist' ? 'Assisted' : 'Direct'), step: () => { s.steering = s.steering === 'assist' ? 'direct' : 'assist'; } },
      { label: 'Stick dead zone', hint: 'Gamepad. Raise it if the car still drifts to one side', value: () => pc(s.dead), step: (d) => { s.dead = clamp(Math.round((s.dead + d * 0.05) * 20) / 20, 0.05, 0.3); } },
      { label: 'Damage', hint: 'What a crash does', value: () => (s.damage === 'real' ? 'Realistic' : 'Looks only'), step: () => { s.damage = s.damage === 'real' ? 'looks' : 'real'; } }, { label: 'Pedal feel', hint: 'Eases the pedals and catches slides, as a driver would', value: () => yes(s.feet), step: () => { s.feet = !s.feet; } }, { label: 'Anti-lock brakes', hint: 'Off on the real car', value: () => yes(s.abs), step: () => { s.abs = !s.abs; } }, { label: 'Traction control', hint: 'Off on the real car', value: () => yes(s.traction), step: () => { s.traction = !s.traction; } },
      { label: 'Camera', hint: 'Also changes while driving', value: () => ({ chase: 'Chase', far: 'Chase, far', bonnet: 'Bonnet', cockpit: 'Cockpit', bumper: 'Bumper' })[s.camera], step: (d) => { s.camera = cyc(['chase', 'far', 'bonnet', 'cockpit', 'bumper'] as const, s.camera, d); } }, { label: 'Camera shake', hint: '', value: () => yes(s.shake), step: () => { s.shake = !s.shake; } },
      { label: 'Motion blur', hint: '', value: () => ({ off: 'Off', film: 'Film', long: 'Strong' })[s.blur], step: (d) => { s.blur = cyc(['off', 'film', 'long'] as const, s.blur, d); } },
      { label: 'Graphics', hint: 'The number of plants changes after a reload', value: () => ({ low: 'Low', medium: 'Medium', high: 'High' })[s.quality], step: (d) => { s.quality = cyc(['low', 'medium', 'high'] as const, s.quality, d); } },
      { label: 'Volume', hint: '', value: () => pc(s.volume), step: (d) => { s.volume = vol(s.volume, d); } }, { label: 'Co-driver', hint: 'Reads the pace notes aloud', value: () => yes(s.codriver), step: () => { s.codriver = !s.codriver; } }, { label: 'Co-driver volume', hint: '', value: () => pc(s.voice), step: (d) => { s.voice = vol(s.voice, d); } },
    ];
    for (const tab of ['stage', 'car', 'settings'] as const) { const panel = $(`[data-p=${tab}]`, this.app); let box = panel.querySelector<HTMLElement>('.rows'); if (!box) { box = document.createElement('div'); box.className = 'rows'; panel.prepend(box); } else box.style.marginTop = '14px'; const list = box; this.sets[tab]!.forEach((r, i) => { const b = document.createElement('button'); b.className = 'row'; b.innerHTML = `<span>${r.label}${r.hint ? `<small>${r.hint}</small>` : ''}</span><span class="val num">${tab === 'settings' ? '' : '<u data-d="-1">‹</u>'}<em style="font-style:normal"></em>${tab === 'settings' ? '' : '<u data-d="1">›</u>'}</span>`; b.onmouseenter = () => { this.row = i; this.paintRows(); }; b.onclick = (e) => { this.inPanel = true; this.row = i; this.change(Number((e.target as HTMLElement).dataset.d) || 1); b.blur(); }; list.append(b); }); } this.paintRows(); this.paintChoice();
  }
  private change(d: number) { this.rows[this.row].step(d); this.paintRows(); if (this.tab === 'settings') this.act.changed(); else this.paintChoice(); this.act.click(); }
  private paintRows() { for (const [tab, rows] of Object.entries(this.sets)) this.app.querySelectorAll<HTMLElement>(`[data-p=${tab}] .row`).forEach((b, i) => { const on = this.inPanel && tab === this.tab && i === this.row; $('em', b).textContent = rows[i].value(); b.classList.toggle('sel', on); if (on) b.scrollIntoView({ block: 'nearest' }); }); }
  private paintButtons() { this.app.querySelectorAll<HTMLElement>('.layer.on .btns button').forEach((b, i) => b.classList.toggle('sel', i === this.btn)); }
  private pick(i: number) { const b = [...this.app.querySelectorAll<HTMLElement>('#menu nav button')]; if (this.item !== i) this.act.click(); this.item = i; this.row = 0; this.tab = b[i].dataset.tab as Tab; b.forEach((x, k) => x.classList.toggle('sel', k === i)); this.app.querySelectorAll<HTMLElement>('.panel').forEach((p) => p.classList.toggle('on', p.dataset.p === this.tab)); }
  private enter() { this.act.click(); if (this.tab === 'drive') { if (this.other) choose(this.sel, true); else this.act.start(); } else if (this.rows.length) { this.inPanel = true; this.paintRows(); } }

  // ---- called by the game
  loading(what: string, k: number) { $('#load .what', this.app).textContent = what; $('#load .bar i', this.app).style.width = Math.round(k * 100) + '%'; }
  show(id: 'menu' | 'hud' | 'pause' | 'result' | 'none') { for (const l of this.app.querySelectorAll('.layer')) l.classList.toggle('on', l.id === id || (id === 'pause' && l.id === 'hud')); this.btn = 0; this.inPanel = false; this.paintButtons(); this.paintRows(); }
  best(b: Best | null) { $('.best', this.app).innerHTML = b ? `Best time <b class="num">${clock(b.time)}</b>` : 'No time set yet'; }
  /** Menu keys and pad, once per frame. `which` is the open screen. */
  navigate(which: 'menu' | 'pause' | 'result', input: Engine['input']) {
    const dy = (input.pressed('m.down') ? 1 : 0) - (input.pressed('m.up') ? 1 : 0), dx = (input.pressed('m.right') ? 1 : 0) - (input.pressed('m.left') ? 1 : 0), ok = input.pressed('m.ok'), back = input.pressed('m.back');
    if (which === 'menu') { if (this.inPanel) { if (dy) { this.row = (this.row + dy + this.rows.length) % this.rows.length; this.paintRows(); } if (dx || (ok && this.tab === 'settings')) this.change(dx || 1); if (back || (ok && this.tab !== 'settings')) { this.inPanel = false; this.paintRows(); this.act.click(); } } else { if (dy) this.pick((this.item + dy + 5) % 5); if (ok || (dx > 0 && this.rows.length > 0)) this.enter(); } return; }
    const b = [...this.app.querySelectorAll<HTMLElement>('.layer.on .btns button')]; if (dy && b.length) { this.btn = (this.btn + dy + b.length) % b.length; this.paintButtons(); this.act.click(); } if (ok) b[this.btn]?.click(); else if (back && which === 'pause') this.act.resume();
  }
  count(t: string, go = false) { const c = $('#count', this.app); c.textContent = t; c.classList.toggle('go', go); c.classList.remove('on'); void c.offsetWidth; if (t) c.classList.add('on'); this.countT = 1; }
  message(t: string, sec = 2.5) { const m = $('.msg', this.app); m.textContent = t; m.classList.add('on'); this.msgT = sec; }
  split(d: number | null) { const e = $('.clock .d', this.app); e.textContent = d === null ? '' : delta(d); e.className = 'd num ' + (d !== null && d < 0 ? 'good' : 'bad'); }

  drive(car: Car, s: number, time: number, dt: number) {
    if (this.msgT > 0 && (this.msgT -= dt) <= 0) $('.msg', this.app).classList.remove('on'); void this.countT;
    $('.clock .t', this.app).textContent = clock(time); $('.prog i', this.app).style.bottom = clamp((s - this.stage.startS) / (this.stage.finishS - this.stage.startS), 0, 1) * 100 + '%';
    const r = clamp(car.rpm / 9000, 0, 1), arc = $('.arc', this.app); arc.setAttribute('stroke-dasharray', `${r} 2`); arc.setAttribute('stroke', car.rpm > SPEC.redline - 600 ? '#ff3b2f' : car.rpm > SPEC.redline - 1300 ? '#ffc02e' : '#f1eee6'); $('.gear', this.app).textContent = car.held ? '1' : car.gear < 0 ? 'R' : String(car.gear); $('.kmh', this.app).innerHTML = `${Math.round(car.kmh)}<span>km/h</span>`; $('.turbo i', this.app).style.width = car.boost * 100 + '%';
    const N = this.stage.notes, i = N.findIndex((n) => n.end > s - 1), list = i < 0 ? [] : N.slice(i, i + 4), key = i + ''; if (key !== this.noteKey) { this.noteKey = key; $('.notes', this.app).innerHTML = list.map((n, k) => `<div class="note ${k ? '' : 'now'}" style="--c:${n.kind === 'corner' ? GRADE[n.grade] : '#f1eee6'}">${icon(n)}<b>${n.short}</b><i class="num"></i></div>`).join(''); }
    this.app.querySelectorAll('.note i').forEach((e, k) => { const n = list[k]; if (n) e.textContent = n.s > s + 3 ? Math.round((n.s - s) / 5) * 5 + ' m' : ' '; });
    const d = car.damage, h = [d.water > 108 && 'Overheating', d.engine > 0.12 && 'Engine', d.flat.some((v) => v > 0.05) && 'Puncture', d.bent > 0.012 && 'Steering', d.brakes > 0.15 && 'Brakes', (d.lost.has('wing') || d.lost.has('splitter')) && 'Aero', d.body > 0.3 && 'Body'].filter(Boolean).map((x) => `<span>${x}</span>`).join(''), box = $('.hurt', this.app); if (box.innerHTML !== h) box.innerHTML = h;
  }
  result(time: number, splits: number[], penalty: number, old: Best | null, record: boolean) {
    $('#result .what', this.app).textContent = record ? (old ? 'New best time' : 'First time set') : 'Stage complete'; $('#result .time', this.app).textContent = clock(time); const row = (n: string, a: string, d: number | null) => `<tr><td>${n}</td><td>${a}</td><td class="${d !== null && d < 0 ? 'good' : 'bad'}">${d === null ? '' : delta(d)}</td></tr>`;
    $('#result table', this.app).innerHTML = splits.map((s, i) => row(`Split ${i + 1}`, clock(s), old ? s - old.splits[i] : null)).join('') + row('Finish', clock(time), old ? time - old.time : null) + (penalty ? row('Recoveries, included', `${penalty} s`, null) : ''); this.show('result');
  }
}
