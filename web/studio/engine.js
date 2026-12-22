// Moteur audio : pistes → effets → mixeur → master. Le même graphe joue en direct et exporte.
import * as A from '../audio.js';
import { store, spb, notesIn, hitsIn, autoAt, endBeat, on, emit, clamp } from './model.js';
import { FX, irBuffer } from './fx.js';
import { playNote, playPad } from './instruments.js';
import { SCALES } from '../dsp/tune.js';

const undb = (d) => (d <= -59.5 ? 0 : Math.pow(10, d / 20));
export const scaleOf = (p = store.p) => SCALES[p.key.mode].map((d) => (d + p.key.root) % 12);
const loaded = new WeakSet();
export async function prepare(c) { if (!loaded.has(c)) { await c.audioWorklet.addModule('studio/worklets.js'); loaded.add(c); } }
const filtSet = (v) => (v < 0 ? ['lowpass', 20000 * Math.pow(0.006, -v)] : ['highpass', 20 * Math.pow(400, v)]);

/** Tranche de console d'une piste. */
function strip(c, t, env, outs) {
  const G = (v = 1) => { const g = c.createGain(); g.gain.value = v; return g; };
  const s = { in: G(), fx: new Map(), lp: c.createBiquadFilter(), hp: c.createBiquadFilter(), pan: c.createStereoPanner(), vol: G(), mute: G(), rev: G(0), dly: G(0), an: null, sig: '' };
  s.lp.type = 'lowpass'; s.hp.type = 'highpass'; s.lp.frequency.value = 20000; s.hp.frequency.value = 10;
  let n = s.in;
  for (const f of t.fx) if (f.on && FX[f.type]) { const e = FX[f.type].make(c, f.p, env); s.fx.set(f.id, e); n.connect(e.in); n = e.out; }
  n.connect(s.lp); s.lp.connect(s.hp); s.hp.connect(s.vol); s.vol.connect(s.pan); s.pan.connect(s.mute); s.mute.connect(outs.mix);
  s.mute.connect(s.rev); s.mute.connect(s.dly); s.rev.connect(outs.rev); s.dly.connect(outs.dly);
  if (!(c instanceof OfflineAudioContext)) { s.an = c.createAnalyser(); s.an.fftSize = 1024; s.mute.connect(s.an); }
  return s;
}
const killStrip = (s) => { for (const e of s.fx.values()) e.kill?.(); s.in.disconnect(); s.mute.disconnect(); s.rev.disconnect(); s.dly.disconnect(); };

export function graph(c, p, only = null) {
  const g = { c, strips: new Map(), mfx: new Map(), env: { bpm: p.bpm, scale: scaleOf(p) }, sig: '' };
  g.mix = c.createGain(); g.rev = c.createGain(); g.dly = c.createGain(); g.out = c.createGain();
  g.conv = c.createConvolver(); g.conv.normalize = false;
  const pre = c.createDelay(0.1), hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 260; pre.delayTime.value = 0.012;
  g.rev.connect(hp); hp.connect(pre); pre.connect(g.conv); g.conv.connect(g.mix);
  g.echo = FX.delay.make(c, { div: p.fx.dlyDiv, fb: p.fx.dlyFb, tone: 3800, mix: 1 }, g.env);
  g.dly.connect(g.echo.in); g.echo.out.connect(g.mix);
  let n = g.mix;
  for (const f of p.master.fx) if (f.on && FX[f.type]) { const e = FX[f.type].make(c, f.p, g.env); g.mfx.set(f.id, e); n.connect(e.in); n = e.out; }
  n.connect(g.out);
  g.lim = FX.limit.make(c, { gain: 0, ceil: -1, rel: 0.09 });
  g.out.connect(g.lim.in);
  for (const t of p.tracks) if (!only || only.has(t.id)) g.strips.set(t.id, strip(c, t, g.env, g));
  wire(g, p);
  apply(g, p, true);
  return g;
}
/** Branche les pompes (sidechain) une fois toutes les pistes en place. */
function wire(g, p) { for (const t of p.tracks) for (const f of t.fx) { const e = g.strips.get(t.id)?.fx.get(f.id); if (e?.side && f.from && g.strips.has(f.from) && f.from !== t.id) g.strips.get(f.from).hp.connect(e.side, 0, 1); } }
function apply(g, p, now = false) {
  const c = g.c, set = (a, v) => (now ? (a.value = v) : a.setTargetAtTime(v, c.currentTime, 0.015));
  const solo = p.tracks.some((t) => t.solo);
  for (const t of p.tracks) {
    const s = g.strips.get(t.id);
    if (!s) continue;
    const au = (k) => t.auto[k]?.length;
    if (!au('vol')) set(s.vol.gain, undb(t.vol));
    if (!au('pan')) set(s.pan.pan, t.pan);
    if (!au('rev')) set(s.rev.gain, t.rev);
    if (!au('dly')) set(s.dly.gain, t.dly);
    if (!au('filt')) { const [k, f] = filtSet(t.filt); set(s.lp.frequency, k === 'lowpass' ? f : 20000); set(s.hp.frequency, k === 'highpass' && t.filt > 0.01 ? f : 10); }
    set(s.mute.gain, t.mute || (solo && !t.solo) ? 0 : 1);
    for (const f of t.fx) { const e = s.fx.get(f.id); if (e) for (const k in f.p) if (e.last?.[k] !== f.p[k]) { if (e.last) e.set(k, f.p[k]); (e.last ??= {})[k] = f.p[k]; } }
  }
  for (const f of p.master.fx) { const e = g.mfx.get(f.id); if (e) for (const k in f.p) if (e.last?.[k] !== f.p[k]) { if (e.last) e.set(k, f.p[k]); (e.last ??= {})[k] = f.p[k]; } }
  set(g.out.gain, undb(p.master.vol));
  const rs = p.fx.revSize + '|' + p.fx.revTone;
  if (g.rs !== rs) { g.rs = rs; g.conv.buffer = irBuffer(c, 0.6 + p.fx.revSize * 4.2, p.fx.revTone); }
  g.echo.set('div', p.fx.dlyDiv); g.echo.set('fb', p.fx.dlyFb);
}
/** Automations : de a à b (en temps), une droite par petit pas. */
function automate(g, p, a, b, at) {
  for (const t of p.tracks) {
    const s = g.strips.get(t.id);
    if (!s) continue;
    for (const k in t.auto) {
      const pts = t.auto[k];
      if (!pts?.length) continue;
      const put = (x, first) => {
        const v = autoAt(pts, x), w = at(x), r = (prm, q) => (first ? prm.setValueAtTime(q, w) : prm.linearRampToValueAtTime(q, w));
        if (k === 'vol') r(s.vol.gain, undb(v)); if (k === 'pan') r(s.pan.pan, v); if (k === 'rev') r(s.rev.gain, v); if (k === 'dly') r(s.dly.gain, v);
        if (k === 'filt') { const [q, f] = filtSet(v); r(s.lp.frequency, q === 'lowpass' ? f : 20000); r(s.hp.frequency, q === 'highpass' && v > 0.01 ? f : 10); }
      };
      put(a, true);
      for (let x = a + 0.125; x < b; x += 0.125) put(x);
      put(b);
    }
  }
}
/** Son à jouer pour un clip : version traitée si la piste a un nettoyage ou un autotune prêt. */
export const bufferFor = (c, t) => (E.bypass !== t.id && voiceBuf.get(t.id + c.src)?.buf) || store.assets.get(c.src);
export const voiceBuf = new Map(); // piste+source → { key, buf, curve, breaths }

function playClip(g, p, t, c, from, until, at, live) {
  const b = bufferFor(c, t), s = g.strips.get(t.id);
  if (!b || !s || c.mute) return;
  const k = 60 / p.bpm, w = at(from), d = (Math.min(until, c.start + c.len) - from) * k, into = (from - c.start) * k;
  if (d <= 0.002) return;
  const n = g.c.createBufferSource(), v = g.c.createGain(), lvl = undb(c.gain), full = c.len * k;
  let off = c.off + into;
  if (c.rev) { n.buffer = reversed(g.c, b, c.src + t.id + b.length); off = b.duration - (c.off + full) + into; } else n.buffer = b;
  if (off < 0) { n.start(w - off, 0, Math.max(0.001, d + off)); } else if (off < b.duration) n.start(w, off, d); else return;
  // Fondus du clip
  const fi = Math.max(0.002, c.fi), fo = Math.max(0.002, c.fo), lv = (x) => lvl * clamp(Math.min(x / fi, (full - x) / fo), 0, 1);
  v.gain.setValueAtTime(into ? 0 : lv(0), w);
  if (into) v.gain.linearRampToValueAtTime(lv(into + 0.004), w + 0.004);
  if (into < fi) v.gain.linearRampToValueAtTime(lv(Math.min(fi, d + into)), w + Math.min(fi, d + into) - into);
  if (into + d > full - fo) { v.gain.setValueAtTime(lv(Math.max(into + 0.004, full - fo)), w + Math.max(0.004, full - fo - into)); v.gain.linearRampToValueAtTime(lv(into + d), w + d); }
  n.connect(v); v.connect(s.in);
  if (live) { live.add(n); n.onended = () => { live.delete(n); v.disconnect(); }; }
}
const revs = new Map();
function reversed(c, b, k) { if (!revs.has(k)) { const r = c.createBuffer(b.numberOfChannels, b.length, b.sampleRate); for (let i = 0; i < b.numberOfChannels; i++) r.copyToChannel(b.getChannelData(i).slice().reverse(), i); if (revs.size > 12) revs.delete(revs.keys().next().value); revs.set(k, r); } return revs.get(k); }

/** Programme tout ce qui se passe entre deux temps. fresh : reprise au milieu d'un clip. */
function schedule(g, p, a, b, until, at, fresh, live) {
  const k = 60 / p.bpm;
  for (const t of p.tracks) {
    const s = g.strips.get(t.id);
    if (!s) continue;
    for (const c of t.clips) {
      if (c.mute || c.start >= b || c.start + c.len <= a) continue;
      if (c.type === 'audio') { if (c.start >= a - 1e-9) playClip(g, p, t, c, c.start, until, at, live); else if (fresh) playClip(g, p, t, c, a, until, at, live); }
      else if (c.type === 'midi') {
        const list = notesIn(c, a, b).sort((x, y) => x.t - y.t);
        for (const n of list) {
          // Notes qui se chevauchent = glissé (808, lead).
          const pr = t.lastNote, from = pr && n.t < pr.end - 0.01 && n.t > pr.t ? pr.n : null;
          const h = playNote(g.c, s.in, t.inst, t.ip, n.n, n.v, at(n.t), n.d * k * 0.98, { from, buffer: store.assets.get(t.sample) });
          Object.defineProperty(t, 'lastNote', { value: { ...n, end: n.t + n.d }, configurable: true, enumerable: false, writable: true });
          if (live) { live.add(h); setTimeout(() => live.delete(h), (at(n.t) - g.c.currentTime + n.d * k + 3) * 1000); }
        }
      } else for (const h of hitsIn(c, a, b)) hit(g, t, h.pad, h.v, at(h.t), live);
    }
  }
}
const chokes = new WeakMap();
function hit(g, t, pad, v, w, live) {
  const s = g.strips.get(t.id), o = t.pads[pad] || {};
  const n = playPad(g.c, s.in, t.kit, pad, v, w, o, o.src ? store.assets.get(o.src) : null);
  // Le charley fermé étouffe l'ouvert.
  if (pad === 'open') chokes.set(s, n);
  if (pad === 'hat') { const q = chokes.get(s); if (q) q.g.gain.setTargetAtTime(0, w, 0.008); }
  live?.add(n.s); n.s.onended = () => { live?.delete(n.s); n.out.disconnect(); };
}

// ---------- Transport en direct ----------
export const E = { g: null, playing: false, pos: 0, passes: [], live: new Set(), metro: false, rec: null, count: 0, clip: false };
let timer = null, nb = 0, fresh = true, lastSig = '', lastClips = '';
const at = (pass) => (x) => pass.t0 + (x - pass.b0) * spb();
export function position() {
  if (!E.playing) return E.pos;
  const now = E.g.c.currentTime;
  let q = E.passes[0];
  for (const s of E.passes) if (s.t0 <= now) q = s;
  return Math.max(q.b0, q.b0 + (now - q.t0) / spb());
}
export async function start() {
  await A.ensureCtx();
  await prepare(A.ctx);
  sync(true);
}
const structure = (p) => JSON.stringify([p.tracks.map((t) => [t.id, t.fx.map((f) => [f.id, f.on, f.from])]), p.master.fx.map((f) => [f.id, f.on]), p.bpm, p.key]);
const content = (p) => JSON.stringify([p.bpm, p.tracks.map((t) => [t.id, t.inst, t.kit, t.clips])]);
/** Aligne le moteur sur le projet : reconstruit seulement si la structure change. */
export function sync(force = false) {
  if (!A.ctx || !loaded.has(A.ctx)) return;
  const p = store.p, s = structure(p), ct = content(p);
  if (force || s !== lastSig || !E.g) {
    const was = E.playing, b = position();
    if (was) halt();
    if (E.g) { for (const q of E.g.strips.values()) killStrip(q); for (const e of E.g.mfx.values()) e.kill?.(); E.g.mix.disconnect(); E.g.lim.out.disconnect(); }
    E.g = graph(A.ctx, p);
    E.an = A.ctx.createAnalyser(); E.an.fftSize = 4096; E.an.smoothingTimeConstant = 0.75;
    E.g.lim.out.connect(E.an); E.g.lim.out.connect(A.ctx.destination);
    lastSig = s;
    monitor(E.mon);
    if (was) go(b);
  } else {
    apply(E.g, p);
    if (ct !== lastClips && E.playing && !E.rec) go(position());
  }
  lastClips = ct;
}
let monFx = null;
export function monitor(id) {
  E.mon = id;
  monFx?.out.disconnect(); monFx = null;
  const s = id && E.g?.strips.get(id), t = id && store.p.tracks.find((q) => q.id === id);
  if (s && t.voice?.tune.on) { monFx = FX.tune.make(A.ctx, { force: t.voice.tune.force / 100, mix: 1 }, E.g.env); monFx.out.connect(s.in); }
  A.monitorTo(monFx?.in || s?.in || null);
}
function silence() { for (const n of E.live) try { n.stop(); } catch { /* fini */ } E.live.clear(); }
function halt() { clearInterval(timer); silence(); for (const s of E.g.strips.values()) for (const q of [s.vol.gain, s.pan.pan, s.rev.gain, s.dly.gain, s.lp.frequency, s.hp.frequency]) q.cancelScheduledValues(0); }
function go(from, delay = 0.06) {
  if (E.playing) halt();
  E.playing = true;
  E.passes = [{ b0: from, t0: A.ctx.currentTime + delay }];
  nb = from; fresh = true;
  tick();
  timer = setInterval(tick, 25);
}
function tick() {
  const p = store.p, c = A.ctx, k = spb();
  for (let guard = 0; guard < 40; guard++) {
    const ps = E.passes[E.passes.length - 1], w = at(ps), hz = ps.b0 + (c.currentTime + 0.22 - ps.t0) / k;
    if (nb >= hz) break;
    const lp = p.loop.on && p.loop.b > p.loop.a && ps.b0 < p.loop.b && !E.noLoop, stopAt = lp ? p.loop.b : Infinity, b = Math.min(Math.max(hz, nb + 0.05), stopAt);
    schedule(E.g, p, nb, b, stopAt, w, fresh, E.live);
    automate(E.g, p, nb, b, w);
    if (E.metro || E.rec) for (let x = Math.ceil(nb - 1e-6); x < b; x++) if (E.metro) click(w(x), ((x % p.sig) + p.sig) % p.sig === 0);
    fresh = false;
    nb = b;
    if (nb >= stopAt - 1e-9) { E.passes.push({ b0: p.loop.a, t0: w(p.loop.b) }); if (E.passes.length > 6) E.passes.shift(); nb = p.loop.a; fresh = true; emit('loop'); }
  }
  if (!E.rec && !(p.loop.on) && position() > endBeat(p) + p.sig) { stop(); E.pos = 0; emit('play'); }
}
export function click(w, strong) {
  const c = A.ctx, o = c.createOscillator(), g = c.createGain();
  o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(0.25, w); g.gain.exponentialRampToValueAtTime(0.001, w + 0.05);
  o.connect(g); g.connect(c.destination); o.start(w); o.stop(w + 0.06);
}
export async function play(from = E.pos, delay) { if (!E.g) await start(); await A.ensureCtx(); go(from, delay); emit('play'); }
export function stop() { if (!E.playing) return; const b = position(); halt(); E.playing = false; E.pos = b; apply(E.g, store.p); emit('play'); }
/** Reprend au même endroit avec les sons à jour. */
export const rejoin = () => { if (E.playing && !E.rec) go(position()); };
export function seek(b) { b = Math.max(0, b); if (E.playing) go(b); E.pos = b; emit('play'); }

/** Jeu en direct (clavier, pads, aperçu). */
export async function noteOn(tr, n, v = 0.85) { if (!E.g) await start(); const s = E.g.strips.get(tr.id); return playNote(A.ctx, s ? s.in : A.ctx.destination, tr.inst, tr.ip, n, v, A.ctx.currentTime + 0.005, null, { buffer: store.assets.get(tr.sample) }); }
export async function padOn(tr, pad, v = 0.9) { if (!E.g) await start(); if (E.g.strips.has(tr.id)) hit(E.g, tr, pad, v, A.ctx.currentTime + 0.003, null); }
export async function preview(id, kind, notes = [60, 63, 67]) {
  if (!E.g) await start();
  const t = A.ctx.currentTime + 0.03;
  if (kind === 'kit') ['kick', 'hat', 'snare', 'hat', 'kick', 'kick', 'snare', 'open'].forEach((p, i) => playPad(A.ctx, E.g.lim.in, id, p, 0.85, t + i * 0.14));
  else notes.forEach((n, i) => playNote(A.ctx, E.g.lim.in, id, {}, n, 0.8, t + i * 0.16, 0.5));
}

// ---------- Export ----------
/** Rend le morceau (ou une piste) hors-ligne, plus vite que le temps réel. */
export async function bounce({ a = 0, b = endBeat() + 2, only = null, master = true, target = null } = {}) {
  const p = store.p, sr = 48000, k = spb(), c = new OfflineAudioContext(2, Math.ceil((b - a) * k * sr) + 256, sr);
  await prepare(c);
  const q = only ? { ...p, tracks: p.tracks.map((t) => ({ ...t, solo: false, mute: false })) } : p;
  const g = graph(c, master ? q : { ...q, master: { vol: 0, fx: [] } }, only);
  g.lim.out.connect(c.destination);
  const w = (x) => (x - a) * k;
  for (const t of p.tracks) delete t.lastNote;
  // Notes posées au fur et à mesure : tout poser d'un coup rend le calcul très lent.
  const step = 4, put = (x) => { const z = Math.min(b, x + step); schedule(g, q, x, z, b, w, x === a, null); automate(g, q, x, z, w); };
  put(a);
  for (let x = a + step; x < b; x += step) c.suspend(Math.max(0.01, w(x) - 0.1)).then(() => { put(x); c.resume(); });
  let r = await c.startRendering();
  const { lufs } = await import('../dsp/core.js');
  let L = r.getChannelData(0), R = r.getChannelData(1), l = lufs([L, R], sr);
  if (target !== null && l > -60) {
    const { limiter } = await import('../dsp/mix.js'), gn = undb(clamp(target - l, -24, 18));
    const m = limiter(L.map((v) => v * gn), R.map((v) => v * gn), sr);
    L = m.L; R = m.R; l = lufs([L, R], sr);
  }
  return { L, R, sr, lufs: l };
}
on((w) => { if (w === 'edit' || w === 'open' || w === 'param') sync(w === 'open'); });
