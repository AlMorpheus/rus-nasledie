'use strict';
/* ===== Ядро: математика, ввод, сохранения, звук ===== */
const G = {
  flags: {}, time: 0, dt: 0, timeScale: 1, hitStop: 0, paused: true, mode: 'menu',
  settings: { quality: 'high', sens: 1, vol: 0.8, music: 0.7, invert: false },
};
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const dampAng = (a, b, k, dt) => a + angDiff(a, b) * (1 - Math.exp(-k * dt));
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
function RNG(s) { s = s >>> 0 || 1; const f = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; f.r = (a, b) => a + (b - a) * f(); f.pick = a => a[f() * a.length | 0]; return f; }
const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }
function noise2(x, y, per = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const w = (a) => per ? ((a % per) + per) % per : a;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash2(w(xi), w(yi)), hash2(w(xi + 1), w(yi)), u), lerp(hash2(w(xi), w(yi + 1)), hash2(w(xi + 1), w(yi + 1)), u), v);
}
function fbm(x, y, o = 4) { let s = 0, a = .5, n = 0; for (let i = 0; i < o; i++) { s += a * noise2(x, y); n += a; a *= .5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; } return s / n; }

/* ---------- Ввод ---------- */
const Input = {
  keys: {}, hit: {}, mdx: 0, mdy: 0, btn: {}, locked: false, wheel: 0, lastLook: 0,
  init(canvas) {
    this.canvas = canvas;
    const code = e => e.code;
    addEventListener('keydown', e => {
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.hit[code(e)] = true; this.keys[code(e)] = true;
      Sound.unlock();
      if (!e.repeat) UI.key(e.code);
    });
    addEventListener('keyup', e => { this.keys[code(e)] = false; });
    addEventListener('blur', () => { this.keys = {}; this.btn = {}; });
    document.addEventListener('mousemove', e => {
      if (this.locked || this.btn[0] || this.btn[2]) { this.mdx += e.movementX; this.mdy += e.movementY; this.lastLook = G.time; }
    });
    canvas.addEventListener('mousedown', e => {
      Sound.unlock();
      this.btn[e.button] = true;
      if (!this.locked && G.mode === 'play' && !G.paused) { this.lock(); if (this.lockOK !== false) return; }
      this.hit['M' + e.button] = true;
    });
    addEventListener('mouseup', e => { this.btn[e.button] = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('wheel', e => { this.wheel += e.deltaY; }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked; this.locked = document.pointerLockElement === canvas; if (this.locked) this.lockOK = true;
      if (was && !this.locked && !this.selfExit && G.mode === 'play' && !G.paused) UI.pause(true);
      this.selfExit = false;
    });
    document.addEventListener('pointerlockerror', () => { this.lockOK = false; });
  },
  lock() { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { this.lockOK = false; }); } catch (e) { this.lockOK = false; } },
  unlock() { if (this.locked) { this.selfExit = true; document.exitPointerLock(); } },
  pressed(...c) { return c.some(k => this.hit[k]); },
  down(...c) { return c.some(k => this.keys[k]); },
  end() { this.hit = {}; this.mdx = this.mdy = 0; this.wheel = 0; },
};

/* ---------- Сохранения ---------- */
const Store = {
  k: 'rus-nasledie-1',
  load() { try { return JSON.parse(localStorage.getItem(this.k)) || {}; } catch (e) { return {}; } },
  save(o) { try { localStorage.setItem(this.k, JSON.stringify(Object.assign(this.load(), o))); } catch (e) { } },
};

/* ---------- Звук: всё синтезируется на лету ---------- */
const Sound = {
  ctx: null, choirDist: 1e9, choirMax: 0, mood: 'none', heat: 0,
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !this.muted) this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = this.ctx = new C(), o = this;
    this.master = c.createGain(); this.master.gain.value = G.settings.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5;
    this.master.connect(comp).connect(c.destination);
    // реверберация
    const len = c.sampleRate * 3.2, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { const t = i / len; lp += ((Math.random() * 2 - 1) - lp) * lerp(.7, .12, t); d[i] = lp * Math.pow(1 - t, 2.6); } }
    this.rev = c.createConvolver(); this.rev.buffer = ir; this.revG = c.createGain(); this.revG.gain.value = .9; this.rev.connect(this.revG).connect(this.master);
    this.sfx = c.createGain(); this.sfx.connect(this.master); this.sfxR = c.createGain(); this.sfxR.gain.value = .12; this.sfx.connect(this.sfxR).connect(this.rev);
    this.mus = c.createGain(); this.mus.gain.value = G.settings.music; this.mus.connect(this.master); const mr = c.createGain(); mr.gain.value = .45; this.mus.connect(mr).connect(this.rev);
    // шум
    const nb = this.noiseB = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(o.master); s.start(0, Math.random()); return { fl, g }; };
    this.wind = loop('bandpass', 420, .7); this.river = loop('lowpass', 700, .3); this.fire = loop('bandpass', 1500, .5); this.crowd = loop('bandpass', 620, 1.2);
    // хор: шина с расстоянием
    this.chLP = c.createBiquadFilter(); this.chLP.type = 'lowpass'; this.chLP.frequency.value = 500; this.chG = c.createGain(); this.chG.gain.value = 0;
    this.chLP.connect(this.chG); this.chG.connect(this.master); const cr = c.createGain(); cr.gain.value = 1.1; this.chG.connect(cr).connect(this.rev);
    this.plucks = {}; this.nextBar = c.currentTime + .3; this.nextCh = c.currentTime + .3; this.phrase = 0;
  },
  env: { wind: 0, river: 0, fire: 0, crowd: 0 },
  setVol() { if (!this.ctx) return; this.master.gain.value = G.settings.vol; this.mus.gain.value = G.settings.music; },
  noise(t, dur, f0, f1, vol, q = 1, type = 'bandpass', out) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noiseB; const fl = c.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(fl).connect(g).connect(out || this.sfx); s.start(t, Math.random() * 1.5); s.stop(t + dur + .02);
  },
  tone(t, dur, f0, f1, vol, type = 'sine', out, att = .002) {
    const c = this.ctx, s = c.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + att); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(g).connect(out || this.sfx); s.start(t); s.stop(t + dur + .02);
  },
  vat(pos) { if (!pos || !G.player) return 1; return 1 / (1 + Math.pow(d2(pos, G.player.pos) / 9, 2)); },
  play(n, pos, k = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return; const t = this.ctx.currentTime, v = this.vat(pos) * k; if (v < .015) return; const r = () => .9 + Math.random() * .2;
    switch (n) {
      case 'step': this.noise(t, .07, 900 * r(), 250, .1 * v, .8); break;
      case 'snow': this.noise(t, .11, 2600 * r(), 900, .09 * v, .7); break;
      case 'wood': this.tone(t, .09, 190 * r(), 90, .16 * v); this.noise(t, .05, 1200, 400, .08 * v); break;
      case 'splash': this.noise(t, .35, 1500 * r(), 400, .22 * v, .6); break;
      case 'hoof': this.tone(t, .07, 130 * r(), 55, .3 * v); this.noise(t, .05, 700 * r(), 200, .16 * v); break;
      case 'swing': this.noise(t, .2, 700, 2300 * r(), .2 * v, 1.6); break;
      case 'heavy': this.noise(t, .32, 350, 1700 * r(), .32 * v, 1.4); break;
      case 'clash': for (const f of [1870, 2790, 4130, 5570]) this.tone(t, .35 * r(), f * r(), f * .985, .07 * v, 'triangle'); this.noise(t, .05, 5000, 2500, .28 * v); break;
      case 'parry': for (const f of [1320, 2640, 3370, 5100, 6900]) this.tone(t, .9, f, f * .995, .09 * v, 'sine'); this.noise(t, .06, 6000, 3000, .35 * v); break;
      case 'block': this.tone(t, .16, 170 * r(), 70, .5 * v, 'triangle'); this.noise(t, .1, 900 * r(), 250, .4 * v); break;
      case 'hit': this.tone(t, .13, 120 * r(), 45, .5 * v); this.noise(t, .1, 700 * r(), 180, .35 * v, .8); break;
      case 'fall': this.tone(t, .25, 85, 35, .5 * v); this.noise(t, .25, 500, 120, .25 * v); break;
      case 'arrow': this.noise(t, .25, 3500, 1200, .12 * v, 4); break;
      case 'chop': this.tone(t, .1, 230 * r(), 80, .5 * v, 'triangle'); this.noise(t, .09, 2200, 500, .4 * v); break;
      case 'knock': for (let i = 0; i < 3; i++) { this.tone(t + i * .27, .12, 150, 75, .6 * v, 'triangle'); this.noise(t + i * .27, .05, 700, 300, .3 * v); } break;
      case 'oar': this.noise(t, .5, 500, 1100, .16 * v, .7); this.tone(t, .22, 320 * r(), 250, .025 * v, 'sawtooth'); break;
      case 'door': this.tone(t, .5, 130, 210, .05 * v, 'sawtooth'); this.tone(t + .5, .12, 110, 60, .4 * v); break;
      case 'page': this.noise(t, .3, 2500, 5500, .12 * v, .6); break;
      case 'ui': this.pluckAt(t, 440, .12); break;
      case 'good': [0, 4, 7, 12].forEach((s, i) => this.pluckAt(t + i * .09, 293.66 * 2 ** (s / 12), .22)); break;
      case 'sad': [7, 3, 0].forEach((s, i) => this.pluckAt(t + i * .22, 220 * 2 ** (s / 12), .2)); break;
      case 'neigh': { const c = this.ctx, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(), l = c.createOscillator(), lg = c.createGain(); o.type = 'sawtooth'; f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 1.4; l.frequency.value = 15; lg.gain.value = 90; l.connect(lg).connect(o.frequency); o.frequency.setValueAtTime(700, t); o.frequency.linearRampToValueAtTime(1150, t + .2); o.frequency.exponentialRampToValueAtTime(380, t + 1); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16 * v, t + .08); g.gain.exponentialRampToValueAtTime(.001, t + 1.05); o.connect(f).connect(g).connect(this.sfx); o.start(t); l.start(t); o.stop(t + 1.1); l.stop(t + 1.1); break; }
      case 'grunt': case 'shout': { const c = this.ctx, o = c.createOscillator(), g = c.createGain(), dur = n === 'shout' ? .5 : .16, b = (n === 'shout' ? 190 : 120) * (.8 + Math.random() * .4); o.type = 'sawtooth'; o.frequency.setValueAtTime(b * 1.2, t); o.frequency.exponentialRampToValueAtTime(b * .75, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.2 * v, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + dur); for (const [fr, q] of [[650, 5], [1150, 7]]) { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fr * r(); f.Q.value = q; o.connect(f).connect(g); } g.connect(this.sfx); o.start(t); o.stop(t + dur + .02); break; }
      case 'horn': { const c = this.ctx; for (const [f, d] of [[110, 0], [165, .02], [220, .03]]) { const o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * .94, t); o.frequency.linearRampToValueAtTime(f, t + .25); l.type = 'lowpass'; l.frequency.setValueAtTime(200, t); l.frequency.linearRampToValueAtTime(900, t + .6); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.13 * v, t + .2 + d); g.gain.setValueAtTime(.13 * v, t + 1.6); g.gain.linearRampToValueAtTime(0, t + 2.4); o.connect(l).connect(g).connect(this.sfx); g.connect(this.rev); o.start(t); o.stop(t + 2.5); } break; }
      case 'cannon': this.tone(t, 1.2, 75, 24, 1.1 * v); this.noise(t, 1.4, 900, 60, .9 * v, .4, 'lowpass'); break;
      case 'bell': this.bell(t, 196, .3 * v); break;
      case 'bellS': this.bell(t, 440, .12 * v); break;
    }
  },
  bell(t, f, v) { for (const [m, a, d] of [[.5, .7, 7], [1, 1, 5], [1.19, .6, 4], [1.56, .35, 3], [2, .5, 2.6], [2.74, .25, 1.6], [3.76, .16, 1]]) this.tone(t, d, f * m, f * m * .999, a * v, 'sine', this.rev, .004), this.tone(t, d * .7, f * m, f * m, a * v * .5, 'sine', this.sfx, .003); },
  pluckBuf(f) {
    const c = this.ctx, k = Math.round(f); if (this.plucks[k]) return this.plucks[k];
    const sr = c.sampleRate, n = sr * 2.2 | 0, b = c.createBuffer(1, n, sr), d = b.getChannelData(0), p = Math.round(sr / f), ln = new Float32Array(p); for (let i = 0; i < p; i++) ln[i] = (Math.random() * 2 - 1) * (i < p * .5 ? 1 : .5);
    let pr = 0; for (let i = 0; i < n; i++) { const j = i % p, v = ln[j]; d[i] = v; ln[j] = (v * .52 + pr * .48) * .9962; pr = v; } return this.plucks[k] = b;
  },
  pluckAt(t, f, v, out) { const c = this.ctx, s = c.createBufferSource(); s.buffer = this.pluckBuf(f); const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + 2); s.connect(g).connect(out || this.mus); s.start(t); },
  voice(t, dur, f, vol, vow, out) {
    const c = this.ctx, F = { a: [650, 1080, 2650], o: [430, 780, 2500], u: [320, 640, 2300], i: [300, 1900, 2700] }[vow];
    const o = c.createOscillator(), o2 = c.createOscillator(), l = c.createOscillator(), lg = c.createGain(), g = c.createGain(); o.type = o2.type = 'sawtooth'; o.frequency.value = f; o2.frequency.value = f * (1.003 + Math.random() * .004); l.frequency.value = 4.6 + Math.random(); lg.gain.value = f * .006; l.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(.28, dur * .3)); g.gain.setValueAtTime(vol, t + dur * .82); g.gain.linearRampToValueAtTime(0, t + dur + .12);
    F.forEach((fr, i) => { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fr; b.Q.value = [6, 9, 11][i]; const bg = c.createGain(); bg.gain.value = [1, .55, .18][i]; o.connect(b); o2.connect(b); b.connect(bg).connect(g); });
    g.connect(out); for (const x of [o, o2, l]) { x.start(t); x.stop(t + dur + .15); }
  },
  /* Распев: поступенная мелодия узкого диапазона над исоном */
  chant: [[0, 1], [2, 1], [3, 2], [2, 1], [0, 1], [2, 2], [3, 1], [5, 1], [3, 1], [2, 1], [0, 2], [-2, 1], [0, 3], [3, 1], [5, 1], [7, 2], [5, 1], [3, 1], [5, 2], [3, 1], [2, 1], [3, 1], [2, 1], [0, 4]],
  solo: false,
  update(dt) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime, e = this.env, k = (p, v, s = .4) => p.setTargetAtTime(v, t, s);
    k(this.wind.g.gain, e.wind * (.09 + .05 * Math.sin(G.time * .31)) * (1 + .5 * Math.sin(G.time * .83))); this.wind.fl.frequency.value = 420 + 160 * Math.sin(G.time * .4);
    k(this.river.g.gain, e.river * .16); k(this.fire.g.gain, e.fire * .045 * (1 + Math.random())); k(this.crowd.g.gain, e.crowd * .06 * (1 + .4 * Math.sin(G.time * 2.3)));
    // хор
    const near = clamp(1 - this.choirDist / 130), nv = Math.pow(near, 1.7) * this.choirMax;
    k(this.chG.gain, nv * .55, .5); k(this.chLP.frequency, lerp(420, 5200, Math.pow(near, 3)), .5);
    if (this.choirMax > 0) {
      while (this.nextCh < t + .5) {
        if (this.nextCh < t) this.nextCh = t + .05;
        const [st, b] = this.chant[this.phrase % this.chant.length], dur = b * .72, f = 146.83 * 2 ** (st / 12), at = this.nextCh, vow = 'aouaoi'[this.phrase % 6], j = () => at + Math.random() * .03;
        if (this.solo) this.voice(at, dur, f * 2, .5, vow, this.chLP);
        else {
          this.voice(j(), dur, f, .34, vow, this.chLP);
          if (near > .35) { this.voice(j(), dur, f * .5, .3, vow, this.chLP); this.voice(j(), dur, f * 1.002, .2, vow, this.chLP); }
          if (near > .6) { this.voice(j(), dur, 73.42, .32, 'o', this.chLP); this.voice(j(), dur, f * 1.4983, .12, vow, this.chLP); }
        }
        this.phrase++; this.nextCh += dur; if (this.phrase % this.chant.length === 0) this.nextCh += 1.6;
        if (this.phrase % this.chant.length === 13) this.nextCh += .5; // общий вдох
      }
    }
    // музыка
    while (this.nextBar < t + .4) {
      if (this.nextBar < t - 1) this.nextBar = t + .05;
      const b = this.nextBar, q = { calm: .5, tense: .42, battle: .3, ride: .27, none: .5, sad: .66 }[this.mood] || .5, D = 146.83, sc = [0, 2, 3, 5, 7, 9, 10, 12, 14, 15], n = (i, o = 1) => D * o * 2 ** (sc[i] / 12);
      this.bar = (this.bar || 0) + 1; const roots = [0, 0, 6, 3, 0, 4, 6, 0], r = roots[this.bar % 8];
      const dr = (at, v, f = 62) => { this.tone(at, .35, f * 1.5, f * .6, v, 'sine', this.mus); this.noise(at, .06, 400, 120, v * .4, .7, 'bandpass', this.mus); };
      const pad = (st, dur, v) => { for (const m of [.5, 1]) { const o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = D * m * 2 ** (st / 12); o.detune.value = rnd(-6, 6); l.type = 'lowpass'; l.frequency.value = 420; g.gain.setValueAtTime(0, b); g.gain.linearRampToValueAtTime(v, b + dur * .4); g.gain.linearRampToValueAtTime(0, b + dur * 1.15); o.connect(l).connect(g).connect(this.mus); o.start(b); o.stop(b + dur * 1.2); } };
      const L = q * 8;
      if (this.mood === 'calm') { for (let i = 0; i < 8; i++) if (i % 2 === 0 ? Math.random() < .85 : Math.random() < .35) this.pluckAt(b + i * q, n([0, 4, 7, 2, 4, 3, 1, 5][(i + this.bar * 3) % 8]), .12 + (i === 0) * .06); this.pluckAt(b, D * .5 * 2 ** (sc[r] / 12), .2); pad(sc[r], L, .018); }
      else if (this.mood === 'sad') { for (const i of [0, 3, 5]) if (Math.random() < .7) this.pluckAt(b + i * q, n(pick([0, 2, 4, 3])), .13); pad(sc[r], L, .03); }
      else if (this.mood === 'tense') { pad(0, L, .05); pad(7, L, .03); dr(b, .3); dr(b + q * 3, .16); if (Math.random() < .5) this.pluckAt(b + q * 5, n(2), .1); }
      else if (this.mood === 'battle') { for (const [i, v] of [[0, .55], [1.5, .3], [3, .42], [4, .55], [5.5, .3], [6, .38], [7, .42]]) dr(b + i * q, v, i % 4 ? 72 : 55); pad(sc[r], L, .06); pad(sc[r] + 7, L, .04); for (let i = 0; i < 8; i++) this.pluckAt(b + i * q, n([0, 2, 4, 2, 0, 4, 3, 2][i], i % 4 === 0 ? 1 : 2), .09); }
      else if (this.mood === 'ride') { for (let i = 0; i < 8; i++) { if (i % 3 !== 1) dr(b + i * q, i % 4 === 0 ? .4 : .2, 66); this.pluckAt(b + i * q, n([0, 4, 7, 4, 5, 4, 2, 1][(i + (this.bar % 2) * 2) % 8]), .16); } pad(sc[r], L, .045); }
      this.nextBar += L;
    }
  },
};
