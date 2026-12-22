// Instruments et batteries, tous synthétisés ici : aucun son téléchargé, donc aucun droit à payer.
import * as B from '../dsp/beats.js';
import { rng, biquad, chain } from '../dsp/core.js';

const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const S = (nom, cat, p) => ({ nom, cat, kind: 'synth', p: { wave: 'sawtooth', uni: 1, det: 12, sub: 0, noise: 0, cut: 3000, res: 1, env: 1.5, a: 0.005, d: 0.3, s: 0.6, r: 0.2, fm: 0, ratio: 2, glide: 0, drive: 0, vib: 0, oct: 0, gain: 0.2, ...p } });
const R = (nom, cat, render, len, gain, o = {}) => ({ nom, cat, kind: 'sample', render, len, gain, p: { a: 0.002, r: 0.18, cut: 18000, oct: 0, ...o } });
export const INST = {
  piano: R('Piano feutré', 'Claviers', (sr, f, d) => B.piano(sr, f, d, 0.75), 3.2, 0.34),
  pianob: R('Piano brillant', 'Claviers', (sr, f, d) => B.piano(sr, f, d, 1.6), 3.2, 0.26),
  rhodes: R('Piano électrique', 'Claviers', (sr, f, d) => B.rhodes(sr, f, d), 3, 0.3),
  orgue: S('Orgue', 'Claviers', { wave: 'organ', cut: 6000, env: 0, a: 0.01, d: 0.1, s: 1, r: 0.08, vib: 0.15, gain: 0.16 }),
  clavi: S('Clavinet', 'Claviers', { wave: 'square', cut: 1400, res: 5, env: 3, d: 0.25, s: 0.15, r: 0.08, gain: 0.16 }),
  guitare: R('Guitare', 'Cordes', (sr, f, d) => B.guitar(sr, f, d, Math.round(f)), 2.6, 0.55),
  guitsat: R('Guitare saturée', 'Cordes', (sr, f, d) => { const x = B.guitar(sr, f, d, Math.round(f)); return x.map((v) => Math.tanh(v * 9) * 0.45); }, 2.6, 0.4, { cut: 4500 }),
  harpe: R('Harpe', 'Cordes', (sr, f, d) => chain(B.guitar(sr, f, d, Math.round(f) + 9), biquad('hp', sr, 200), biquad('hs', sr, 3000, 0.7, 5)), 2.6, 0.5),
  violons: S('Violons', 'Cordes', { uni: 5, det: 16, cut: 3400, env: 0.4, a: 0.14, s: 0.85, r: 0.4, vib: 0.25, gain: 0.12 }),
  stacc: S('Violons piqués', 'Cordes', { uni: 5, det: 14, cut: 3800, env: 1, a: 0.012, d: 0.16, s: 0.05, r: 0.12, gain: 0.17 }),
  b808: S('808', 'Basses', { wave: '808', glide: 0.06, drive: 0.45, a: 0.002, d: 1.6, s: 0.25, r: 0.08, cut: 9000, env: 0, gain: 0.6 }),
  b808d: S('808 sale', 'Basses', { wave: '808', glide: 0.08, drive: 1, a: 0.002, d: 1.8, s: 0.35, r: 0.08, cut: 9000, env: 0, gain: 0.5 }),
  sub: S('Sub pur', 'Basses', { wave: 'sine', a: 0.008, d: 0.2, s: 0.9, r: 0.08, cut: 800, env: 0, glide: 0.04, gain: 0.55 }),
  reese: S('Reese', 'Basses', { uni: 3, det: 26, sub: 0.6, cut: 700, res: 3, env: 0.6, s: 0.9, r: 0.12, gain: 0.26 }),
  bslap: S('Basse funk', 'Basses', { wave: 'square', sub: 0.5, cut: 500, res: 6, env: 3.2, d: 0.18, s: 0.3, r: 0.07, gain: 0.3 }),
  acid: S('Basse acide', 'Basses', { cut: 380, res: 16, env: 3.4, d: 0.2, s: 0.2, r: 0.06, glide: 0.05, drive: 0.4, gain: 0.2 }),
  cloche: R('Cloche', 'Mélodies', (sr, f, d) => B.bell(sr, f, d), 2.4, 0.3),
  boite: S('Boîte à musique', 'Mélodies', { wave: 'sine', fm: 1.4, ratio: 4, a: 0.001, d: 0.9, s: 0, r: 0.5, cut: 12000, env: 0, oct: 1, gain: 0.24 }),
  pluck: S('Pluck', 'Mélodies', { uni: 3, det: 10, cut: 900, res: 2, env: 3.4, d: 0.22, s: 0, r: 0.2, gain: 0.24 }),
  flute: S('Flûte', 'Mélodies', { wave: 'triangle', noise: 0.09, a: 0.05, s: 0.85, r: 0.14, cut: 4200, env: 0, vib: 0.3, gain: 0.3 }),
  sifflet: S('Sifflement', 'Mélodies', { wave: 'sine', noise: 0.03, a: 0.04, s: 0.9, r: 0.12, cut: 9000, env: 0, vib: 0.5, glide: 0.07, oct: 1, gain: 0.24 }),
  marimba: S('Marimba', 'Mélodies', { wave: 'sine', fm: 0.7, ratio: 3.9, a: 0.001, d: 0.35, s: 0, r: 0.2, cut: 8000, env: 0, gain: 0.36 }),
  lead: S('Lead', 'Leads', { uni: 3, det: 14, cut: 4200, res: 2, env: 1, s: 0.8, r: 0.16, glide: 0.05, vib: 0.2, gain: 0.17 }),
  super: S('Supersaw', 'Leads', { uni: 7, det: 28, cut: 7500, env: 0.4, a: 0.01, s: 0.85, r: 0.25, gain: 0.1 }),
  carre: S('Console 8 bits', 'Leads', { wave: 'square', cut: 14000, env: 0, a: 0.001, s: 0.7, d: 0.1, r: 0.03, gain: 0.12 }),
  cuivre: S('Cuivres', 'Leads', { uni: 3, det: 11, cut: 900, res: 1.4, env: 2.3, a: 0.05, d: 0.4, s: 0.7, r: 0.12, gain: 0.2 }),
  phonk: S('Cowbell phonk', 'Leads', { wave: 'square', fm: 0.6, ratio: 1.48, cut: 3800, res: 3, env: 0.8, a: 0.001, d: 0.22, s: 0.05, r: 0.08, gain: 0.22 }),
  nappe: R('Nappe', 'Nappes', (sr, f, d) => B.pad(sr, f, d, Math.round(f)), 6, 0.4, { a: 0.25, r: 0.7 }),
  choeur: S('Chœur', 'Nappes', { uni: 5, det: 18, wave: 'voice', a: 0.22, s: 0.9, r: 0.6, cut: 5000, env: 0, vib: 0.35, gain: 0.13 }),
  verre: S('Verre', 'Nappes', { wave: 'triangle', uni: 3, det: 9, fm: 0.5, ratio: 3, a: 0.3, s: 0.8, r: 0.9, cut: 6500, env: 0, gain: 0.16 }),
  sombre: S('Nappe sombre', 'Nappes', { uni: 5, det: 22, sub: 0.4, cut: 650, res: 2, env: 0.5, a: 0.5, d: 1.5, s: 0.8, r: 0.9, gain: 0.17 }),
  sampler: { nom: 'Sampler', cat: 'Sampler', kind: 'sampler', p: { root: 60, a: 0.003, r: 0.15, cut: 18000, start: 0, end: 1, loop: 0, gain: 0.7, oct: 0 } },
};
export const PARAMS = {
  oct: ['Octave', -3, 3, 1], uni: ['Voix', 1, 9, 1], det: ['Désaccord', 0, 60], sub: ['Sub', 0, 1], noise: ['Souffle', 0, 0.6], fm: ['Métal', 0, 4], ratio: ['Rapport', 0.5, 9], cut: ['Filtre', 80, 18000, 0, 1], res: ['Résonance', 0.3, 20], env: ['Coup de filtre', 0, 5],
  a: ['Attaque', 0.001, 2, 0, 1], d: ['Chute', 0.02, 4, 0, 1], s: ['Tenue', 0, 1], r: ['Relâche', 0.02, 4, 0, 1], glide: ['Glissé', 0, 0.4], drive: ['Saturation', 0, 1.5], vib: ['Vibrato', 0, 1], gain: ['Volume', 0, 1],
  root: ['Note de base', 24, 96, 1], start: ['Début', 0, 0.95], end: ['Fin', 0.05, 1], loop: ['Boucle', 0, 1, 1],
};

const cache = new Map();
/** Une note rendue toutes les 4 touches, puis lue plus ou moins vite. */
function sampleFor(c, id, d, m) {
  const root = Math.round(m / 4) * 4, k = id + root + c.sampleRate;
  if (!cache.has(k)) { const x = Float32Array.from(d.render(c.sampleRate, hz(root), d.len)); const b = c.createBuffer(1, x.length, c.sampleRate); b.copyToChannel(x, 0); cache.set(k, b); }
  return [cache.get(k), root];
}
const waves = new Map();
function wave(c, w) {
  const k = w + c.sampleRate;
  if (!waves.has(k)) {
    const n = 24, re = new Float32Array(n), im = new Float32Array(n);
    if (w === 'organ') [1, 2, 3, 4, 6, 8].forEach((h, i) => { im[h] = [1, 0.8, 0.5, 0.45, 0.2, 0.25][i]; });
    else for (let h = 1; h < n; h++) { const f = h * 220; im[h] = (Math.exp(-(((f - 700) / 260) ** 2)) + 0.6 * Math.exp(-(((f - 1150) / 260) ** 2)) + 0.25 * Math.exp(-(((f - 2700) / 500) ** 2)) + 0.35 / h) / 1.2; }
    waves.set(k, c.createPeriodicWave(re, im));
  }
  return waves.get(k);
}
const noiseB = new WeakMap();
function noise(c) { if (!noiseB.has(c)) { const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0), r = rng(5); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; noiseB.set(c, b); } return noiseB.get(c); }
const sh = new Map();
const drive = (k) => { k = Math.round(k * 20) / 20; if (!sh.has(k)) sh.set(k, Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1, g = 1 + k * 5; return Math.tanh(x * g) / Math.tanh(g); })); return sh.get(k); };

/**
 * Joue une note. dur absent = tenue jusqu'à off(t). from : hauteur de départ pour le glissé.
 * @returns {{ off(t:number):void, stop():void }}
 */
export function playNote(c, out, id, over, midi, vel, t, dur, o = {}) {
  const def = INST[id] || INST.piano, p = { ...def.p, ...over };
  const m = midi + 12 * (p.oct || 0), src = [], g = c.createGain(), f = c.createBiquadFilter();
  f.type = 'lowpass'; f.Q.value = p.res ?? 0.5;
  f.connect(g); g.connect(out);
  let end = null;
  const amp = vel * vel * (def.kind === 'sample' ? def.gain : p.gain);
  if (def.kind === 'sampler') {
    if (!o.buffer) return { off() {}, stop() {} };
    const s = c.createBufferSource(), D = o.buffer.duration;
    s.buffer = o.buffer; s.playbackRate.value = Math.pow(2, (m - p.root) / 12);
    if (p.loop >= 0.5) { s.loop = true; s.loopStart = p.start * D; s.loopEnd = p.end * D; s.start(t, p.start * D); } else s.start(t, p.start * D, Math.max(0.01, (p.end - p.start) * D));
    s.connect(f); src.push(s);
  } else if (def.kind === 'sample') {
    const [b, root] = sampleFor(c, id, def, m), s = c.createBufferSource();
    s.buffer = b; s.playbackRate.value = Math.pow(2, (m - root) / 12); s.connect(f); s.start(t); src.push(s);
  } else {
    const F = hz(m), glide = (prm, k = 1) => { if (p.glide && o.from != null && o.from !== midi) { prm.setValueAtTime(hz(o.from + 12 * (p.oct || 0)) * k, t); prm.exponentialRampToValueAtTime(F * k, t + p.glide); } else prm.value = F * k; };
    let dst = f;
    if (p.drive) { const w = c.createWaveShaper(); w.curve = drive(p.drive); w.oversample = '2x'; w.connect(f); dst = w; }
    const vib = p.vib ? c.createOscillator() : null, vg = p.vib ? c.createGain() : null;
    if (vib) { vib.frequency.value = 5.2; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(p.vib * 40, t + 0.5); vib.connect(vg); vib.start(t); src.push(vib); }
    const osc = (type, k, det, lvl) => {
      const q = c.createOscillator(), a = c.createGain();
      if (type === 'organ' || type === 'voice') q.setPeriodicWave(wave(c, type)); else q.type = type === '808' ? 'sine' : type;
      if (type === '808') { q.frequency.setValueAtTime((o.from != null && o.from !== midi ? hz(o.from) : F * 2.4), t); q.frequency.exponentialRampToValueAtTime(F, t + (o.from != null && o.from !== midi ? Math.max(0.03, p.glide) : 0.045)); } else glide(q.frequency, k);
      q.detune.value = det; a.gain.value = lvl;
      if (vg) vg.connect(q.detune);
      q.connect(a); a.connect(dst); q.start(t); src.push(q);
      return q;
    };
    const U = Math.round(p.uni);
    for (let i = 0; i < U; i++) {
      const q = osc(p.wave, 1, U > 1 ? p.det * ((2 * i) / (U - 1) - 1) : 0, 1 / Math.sqrt(U));
      if (p.fm) { const mo = c.createOscillator(), mg = c.createGain(); mo.frequency.value = F * p.ratio; mg.gain.setValueAtTime(F * p.fm * p.ratio * 0.5 * vel, t); mg.gain.exponentialRampToValueAtTime(F * p.fm * 0.02 + 0.01, t + p.d + 0.05); mo.connect(mg); mg.connect(q.frequency); mo.start(t); src.push(mo); }
    }
    if (p.sub) osc('sine', 0.5, 0, p.sub);
    if (p.noise) { const s = c.createBufferSource(), a = c.createGain(), b = c.createBiquadFilter(); s.buffer = noise(c); s.loop = true; b.type = 'bandpass'; b.frequency.value = Math.min(9000, F * 3); b.Q.value = 0.6; a.gain.value = p.noise * 3; s.connect(b); b.connect(a); a.connect(dst); s.start(t); src.push(s); }
  }
  const top = Math.min(20000, p.cut * Math.pow(2, (p.env || 0) * (0.5 + 0.5 * vel)));
  if (p.env) { f.frequency.setValueAtTime(Math.min(20000, p.cut), t); f.frequency.linearRampToValueAtTime(top, t + Math.min(0.02 + p.a, 0.2)); f.frequency.setTargetAtTime(Math.min(20000, p.cut), t + Math.min(0.02 + p.a, 0.2), p.d / 2.2); } else f.frequency.value = Math.min(20000, p.cut);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + p.a);
  if (p.d && def.kind === 'synth') g.gain.setTargetAtTime(amp * p.s, t + p.a, p.d / 3);
  const off = (x) => {
    if (end !== null) return;
    end = Math.max(x, t + p.a);
    if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(end); else g.gain.cancelScheduledValues(end);
    g.gain.setTargetAtTime(0, end, p.r / 4);
    for (const s of src) try { s.stop(end + p.r * 1.6 + 0.03); } catch { /* déjà fini */ }
  };
  const last = src[0];
  if (last) last.onended = () => { g.disconnect(); };
  if (dur != null) off(t + dur);
  return { off, stop() { try { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, c.currentTime, 0.008); for (const s of src) s.stop(c.currentTime + 0.06); } catch { /* fini */ } } };
}

// ---------- Batteries ----------
export const PADS = [['kick', 'Grosse caisse'], ['snare', 'Caisse claire'], ['clap', 'Clap'], ['hat', 'Charley'], ['open', 'Charley ouvert'], ['rim', 'Rim'], ['tom', 'Tom'], ['perc', 'Percu'], ['shaker', 'Shaker'], ['crash', 'Crash'], ['bell', 'Cloche'], ['fx', 'Effet']];
const shape = (x, sr, k) => { let y = x; if (k.pitch) { const r = k.pitch, n = Math.floor(x.length / r); y = Float32Array.from({ length: n }, (_, i) => { const p = i * r, a = Math.floor(p); return x[a] + ((x[a + 1] || 0) - x[a]) * (p - a); }); } if (k.f) y = chain(y, ...k.f(sr)); if (k.drive) y = y.map((v) => Math.tanh(v * k.drive) / Math.tanh(k.drive)); if (k.bits) { let h = 0; y = y.map((v, i) => { if (i % k.bits === 0) h = Math.round(v * 40) / 40; return h; }); } if (k.short) y = y.map((v, i) => v * Math.exp(-i / sr / k.short)); return y; };
const tom = (sr, f = 110) => { const n = Math.round(sr * 0.45), o = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr; ph += (6.283 * f * (1 + 0.8 * Math.exp(-t / 0.03))) / sr; o[i] = Math.sin(ph) * Math.exp(-t / 0.14); } return o; };
const conga = (sr) => { const n = Math.round(sr * 0.25), o = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr; ph += (6.283 * 310 * (1 + 0.25 * Math.exp(-t / 0.01))) / sr; o[i] = Math.sin(ph) * Math.exp(-t / 0.06); } return o; };
const crash = (sr) => { const x = B.hat(sr, 0.3, 13), y = B.noiseHit(sr, 1.8, 0.5, [biquad('hp', sr, 5000)], 21); for (let i = 0; i < x.length && i < y.length; i++) y[i] = y[i] * 0.5 + x[i] * 0.5; return y; };
const cow = (sr) => { const n = Math.round(sr * 0.3), o = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr; o[i] = ((Math.sin(6.283 * 540 * t) > 0 ? 1 : -1) + (Math.sin(6.283 * 800 * t) > 0 ? 1 : -1)) * 0.35 * Math.exp(-t / 0.09); } return chain(o, biquad('bp', sr, 1500, 0.6)); };
const riser = (sr) => { const n = Math.round(sr * 1.7), r = rng(31), o = new Float32Array(n); let z = 0; for (let i = 0; i < n; i++) { const u = i / n, a = 0.02 + 0.6 * u * u; z += (r() * 2 - 1 - z) * a; o[i] = z * u * u * 1.4; } return o; };
const base = { kick: B.kick, snare: (s) => B.snare(s), clap: B.clap, hat: (s) => B.hat(s, 0.022), open: (s) => B.hat(s, 0.12, 9), rim: B.rim, tom, perc: conga, shaker: (s) => B.noiseHit(s, 0.12, 0.03, [biquad('hp', s, 6000)], 17), crash, bell: cow, fx: riser };
export const KITS = {
  trap: { nom: 'Trap', k: {} },
  drill: { nom: 'Drill', k: { kick: { drive: 1.6 }, snare: { pitch: 1.12, short: 0.09 }, hat: { pitch: 1.1 }, perc: { pitch: 1.3 } } },
  boom: { nom: 'Boom bap', k: { kick: { pitch: 0.92, drive: 1.8, f: (s) => [biquad('lp', s, 5000)] }, snare: { pitch: 0.88, drive: 2, f: (s) => [biquad('peak', s, 200, 1, 4), biquad('lp', s, 8000)] }, hat: { pitch: 0.85, f: (s) => [biquad('lp', s, 10000)] } } },
  e909: { nom: 'House 909', k: { kick: { pitch: 1.15, drive: 2.2 }, snare: { pitch: 1.05 }, clap: { pitch: 1.05 }, hat: { pitch: 0.95 }, open: { pitch: 0.95 } } },
  phonk: { nom: 'Phonk', k: { kick: { drive: 5 }, snare: { drive: 4 }, clap: { drive: 3 }, hat: { drive: 2.5 }, bell: { pitch: 1.2, drive: 3 } } },
  lofi: { nom: 'Lo-fi', k: Object.fromEntries(PADS.map(([p]) => [p, { bits: 3, pitch: 0.9, f: (s) => (/hat|open|shaker/.test(p) ? [biquad('lp', s, 9000), biquad('peak', s, 6500, 0.8, 9)] : [biquad('lp', s, 6500)]) }])) },
  retro: { nom: 'Rétro 8 bits', k: Object.fromEntries(PADS.map(([p]) => [p, { bits: 9, drive: 3, ...(p === 'fx' ? {} : { short: 0.12 }) }])) },
  afro: { nom: 'Afro', k: { kick: { pitch: 1.05, short: 0.12 }, snare: { pitch: 1.35, short: 0.06 }, rim: { pitch: 0.8 }, perc: { pitch: 0.9 }, shaker: { short: 0.05 } } },
};
const pads = new Map();
const GAIN = { kick: 0.8, snare: 0.55, clap: 0.6, hat: 0.32, open: 0.3, rim: 0.35, tom: 0.6, perc: 0.45, shaker: 0.3, crash: 0.3, bell: 0.35, fx: 0.4 };
export function padBuffer(c, kit, pad) {
  const k = [kit, pad, c.sampleRate].join();
  if (!pads.has(k)) { const x = Float32Array.from(shape(base[pad](c.sampleRate), c.sampleRate, KITS[kit]?.k[pad] || {})); const b = c.createBuffer(1, x.length, c.sampleRate); b.copyToChannel(x, 0); pads.set(k, b); }
  return pads.get(k);
}
/** o : réglages du pad { src, vol, tune, pan, a, b } ; buf : son importé éventuel. */
export function playPad(c, out, kit, pad, vel, t, o = {}, buf = null) {
  const s = c.createBufferSource(), g = c.createGain(), pn = c.createStereoPanner();
  s.buffer = buf || padBuffer(c, kit, base[pad] ? pad : 'perc');
  s.playbackRate.value = Math.pow(2, (o.tune || 0) / 12);
  g.gain.value = vel * vel * (buf ? 0.7 : GAIN[pad]) * Math.pow(10, (o.vol || 0) / 20);
  pn.pan.value = o.pan ?? ({ hat: 0.12, open: 0.2, rim: -0.3, perc: -0.25, shaker: 0.3, bell: 0.2 }[pad] || 0);
  s.connect(g); g.connect(pn); pn.connect(out);
  const D = s.buffer.duration, a = (o.a || 0) * D;
  s.start(t, a, Math.max(0.01, (o.b ?? 1) * D - a));
  return { s, g, out: pn };
}
export const padName = (p) => PADS.find((q) => q[0] === p)?.[1] || p;
