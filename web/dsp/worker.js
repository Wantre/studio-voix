// Tout le calcul lourd vit ici, pour que la page reste fluide.
import { resample, median, hz2midi } from './core.js';
import { voiceProfile, deriveSettings, checkTake, analyzeBeat, Chroma, fitBeat } from './analyze.js';
import { scaleSet } from './tune.js';
import { prepareTake, tuneTake, renderMix, renderRaw } from './mix.js';
import { makeBeat } from './beats.js';
import { findLatency } from './latency.js';
import { cleanVoice, findBreaths, humToNotes, beatboxToHits, stretch, transpose, slices } from './clean.js';
import { trackPitch } from './pitch.js';
import { chooseNotes, tunedCurve, pitchMarks, psola, forceToTune, harmonyShift } from './tune.js';

let beat = null; // { L, R, sr, bpm, key, chroma }
let source = null; // prod importée d'origine, avant transposition
let noise = null;
const takes = new Map(); // id → { x, start, role, prep, tuned: Map }

const setBeat = (L, R, sr, over = {}) => {
  const a = analyzeBeat(L, R, sr);
  beat = { L, R, sr, bpm: over.bpm ?? a.bpm, chroma: new Chroma(a.chroma) };
  for (const t of takes.values()) t.tuned.clear();
  return { key: over.key ?? a.key, sure: a.sure, alternatives: a.alternatives, bpm: beat.bpm, beat0: a.beat0, lufs: a.lufs, dur: a.dur };
};

function tuned(t, key, s) {
  const id = JSON.stringify([key, s.force, s.formant, s.width > 0.02, s.harmony > 0.02, t.start]);
  if (!t.tuned.has(id)) {
    if (t.tuned.size > 5) t.tuned.delete(t.tuned.keys().next().value);
    t.tuned.set(id, tuneTake(t.prep, key, beat?.chroma, s, t.start));
  }
  return t.tuned.get(id);
}

function pick(ids) { return ids.map((i) => takes.get(i)).filter(Boolean); }
function crop(range, sr) {
  if (!beat) return { b: null, t0: range ? range[0] : 0, n: range ? Math.round((range[1] - range[0]) * sr) : null };
  if (!range) return { b: beat, t0: 0, n: null };
  const a = Math.max(0, Math.round(range[0] * sr)), e = Math.min(beat.L.length, Math.round(range[1] * sr));
  return { b: { L: beat.L.subarray(a, e), R: beat.R.subarray(a, e) }, t0: a / sr, n: Math.max(1, e - a) };
}
const down = (a, k) => { const o = new Float32Array(Math.ceil(a.length / k)); for (let i = 0; i < o.length; i++) o[i] = a[i * k]; return o; };

const api = {
  latency: ({ rec, sr }) => findLatency(rec, sr),
  check: ({ x, sr, noiseDb }) => checkTake(x, sr, noiseDb),
  comfort({ x, sr }) {
    const p = prepareTake(x, sr, null, 0).track.f0.filter((f) => f > 0);
    return p.length > 40 ? median(p.map(hz2midi)) : null;
  },
  setNoise: ({ x }) => { noise = x; },
  profile({ ex, sr }) { const p = voiceProfile(ex, sr); return { profile: p, settings: deriveSettings(p) }; },
  makeBeat({ style, key, sr, bpm }) {
    const b = makeBeat(style, key, sr, { bpm });
    source = null;
    const info = setBeat(b.L, b.R, sr, { key: b.key, bpm: b.bpm });
    return { L: b.L.slice(), R: b.R.slice(), info, marks: b.marks };
  },
  loadBeat({ L, R, sr }) {
    source = { L, R, sr };
    return { info: setBeat(L, R, sr) };
  },
  // Transposition « vinyle » : zéro artefact, le tempo bouge avec la hauteur, comme le font les beatmakers.
  shiftBeat({ semis }) {
    const k = Math.pow(2, semis / 12);
    const L = resample(source.L, k), R = resample(source.R, k);
    const info = setBeat(L, R, source.sr);
    return { L: L.slice(), R: R.slice(), info };
  },
  fit: ({ key, profile }) => fitBeat(key, profile),
  addTake({ id, x, sr, start, role, denoise, noiseDb }) {
    const prep = prepareTake(x, sr, noise, denoise);
    takes.set(id, { x, start, role, prep, tuned: new Map() });
    return { check: checkTake(x, sr, noiseDb) };
  },
  updateTake({ id, start, role }) { const t = takes.get(id); if (!t) return; if (role) t.role = role; if (start !== undefined && start !== t.start) { t.start = start; t.tuned.clear(); } },
  removeTake: ({ id }) => { takes.delete(id); },
  /** Courbes pour l'écran + justesse de la prise dans la tonalité. */
  curves({ id, key, s }) {
    const t = takes.get(id);
    const { track } = t.prep;
    const r = tuned(t, key, s);
    const set = [...scaleSet(key)];
    const dev = [];
    for (const f of track.f0) if (f) { const m = hz2midi(f) - (key.tuning || 0) / 100; dev.push(Math.min(...set.map((d) => Math.abs((((m - d) % 12) + 18) % 12 - 6))) * 100); }
    const k = 2;
    return { hop: track.hop * k, raw: down(track.f0, k), tuned: down(r.target, k), notes: down(r.notes, k), off: dev.length ? median(dev) : 0, voiced: dev.length * track.hop };
  },
  /** Passage le plus chanté d'une prise : le meilleur extrait pour comparer. */
  best({ id, secs }) {
    const t = takes.get(id);
    const { f0, hop, level, gate } = t.prep.track;
    const w = Math.min(f0.length, Math.round(secs / hop));
    let sum = 0, bs = -1, bi = 0;
    const v = (i) => (f0[i] ? 1 : level[i] > gate ? 0.3 : 0);
    for (let i = 0; i < f0.length; i++) { sum += v(i); if (i >= w) sum -= v(i - w); if (i >= w - 1 && sum > bs) { bs = sum; bi = i - w + 1; } }
    return [t.start + bi * hop, t.start + (bi + w) * hop];
  },
  render({ ids, key, s, sr, range = null, raw = false }) {
    const c = crop(range, sr);
    const list = pick(ids);
    const m = renderMix({ takes: list.map((t) => ({ tuned: tuned(t, key, s), start: t.start - c.t0, role: t.role })), beat: c.b, s, bpm: beat?.bpm, sr, len: c.n });
    const out = { L: m.L, R: m.R, vL: m.vL, vR: m.vR, lufs: m.lufs, maxGr: m.maxGr, t0: c.t0 };
    if (raw) { const r = renderRaw({ takes: list.map((t) => ({ x: t.x, start: t.start - c.t0 })), beat: c.b, sr, n: m.L.length }); out.rL = r.L; out.rR = r.R; }
    return out;
  },
  /** Voix accordée sans aucun effet, calée au début de la prod (pour la mixer soi-même). */
  dryStem({ ids, key, s, sr }) {
    const list = pick(ids).map((t) => ({ y: tuned(t, key, s).main, o: Math.round((t.start + (s.nudge || 0) / 1000) * sr) }));
    const n = Math.max(beat ? beat.L.length : 0, ...list.map((q) => q.o + q.y.length));
    const out = new Float32Array(n);
    for (const { y, o } of list) for (let i = Math.max(0, -o); i < y.length; i++) out[o + i] += y[i];
    return [out];
  },

  // ---------- Studio multipiste ----------
  /** Nettoyage + autotune d'un enregistrement entier. Renvoie de la stéréo prête à poser. */
  voice: ({ id, x, sr, clean, tune, key, edits = [] }) => {
    const ck = JSON.stringify([id, clean]);
    let c = vc.get(ck);
    if (!c) {
      const r = clean.on ? cleanVoice(x, sr, clean) : { y: x, breaths: [] };
      c = { y: r.y, breaths: r.breaths };
      if (vc.size > 5) vc.delete(vc.keys().next().value);
      vc.set(ck, c);
    }
    if (!tune.on) return { L: c.y.slice(), R: null, breaths: c.breaths, curve: null };
    c.track ??= trackPitch(c.y, sr);
    c.segs ??= pitchMarks(c.y, c.track);
    const { track } = c, chosen = chooseNotes(track, key), t = forceToTune(tune.force);
    // Retouches à la main dans l'éditeur de justesse.
    for (const e of edits) for (let i = Math.max(0, Math.round(e.a / track.hop)); i < Math.min(track.f0.length, Math.round(e.b / track.hop)); i++) if (track.f0[i]) chosen.notes[i] = e.n;
    const segs = () => c.segs.map((g) => ({ ...g, marks: g.marks.slice() }));
    const run = (o, p) => psola(c.y, track, segs(), tunedCurve(track, chosen, key, t, o), p);
    const f = tune.formant || 1, L = run({}, { formant: f }), R = L.slice();
    const side = (y, d, gl, gr) => { const o = Math.round(d * sr); for (let i = 0; i + o < L.length; i++) { L[i + o] += y[i] * gl; R[i + o] += y[i] * gr; } };
    if (tune.width > 0.02) {
      const g = 0.75 * tune.width;
      side(run({ cents: -9, wobble: 5, seed: 11 }, { formant: f * 0.985, voicedOnly: true }), 0.013, g, g * 0.12);
      side(run({ cents: 8, wobble: 5, seed: 29 }, { formant: f * 1.015, voicedOnly: true }), 0.021, g * 0.12, g);
    }
    if (tune.harmony > 0.02) {
      const g = 0.6 * tune.harmony;
      side(run({ shift: harmonyShift(key, 2), wobble: 4, seed: 5 }, { formant: f * 1.02, voicedOnly: true }), 0.016, g * 0.4, g);
      side(run({ shift: harmonyShift(key, -3), wobble: 4, seed: 7 }, { formant: f * 0.98, voicedOnly: true }), 0.009, g, g * 0.4);
    }
    const k = 2;
    return { L, R, breaths: c.breaths, curve: { hop: track.hop * k, raw: down(track.f0, k), tuned: down(tunedCurve(track, chosen, key, t), k), notes: down(chosen.notes, k) } };
  },
  /** Une voix de plus à partir d'une prise : double, tierce, octave… */
  layer({ x, sr, key, degrees, cents, formant, force }) {
    const track = trackPitch(x, sr), chosen = chooseNotes(track, key);
    return { L: psola(x, track, pitchMarks(x, track), tunedCurve(track, chosen, key, forceToTune(force), { shift: degrees ? harmonyShift(key, degrees) : null, cents, wobble: 5, seed: 17 }), { formant }) };
  },
  breaths: ({ x, sr, sens }) => findBreaths(x, sr, sens),
  hum: ({ x, sr, key }) => humToNotes(x, sr, key),
  beatbox: ({ x, sr }) => beatboxToHits(x, sr),
  slices: ({ x, sr, max }) => slices(x, sr, max),
  stretch: ({ chs, sr, k }) => ({ chs: stretch(chs, sr, k) }),
  transpose: ({ chs, sr, semis }) => ({ chs: transpose(chs, sr, semis) }),
  analyze({ L, R, sr }) { const { key, bpm, sure, beat0, lufs, dur } = analyzeBeat(L, R, sr); return { key, bpm, sure, beat0, lufs, dur }; },
};
const vc = new Map();

self.onmessage = (e) => {
  const { id, fn, args } = e.data;
  try {
    const r = api[fn](args || {});
    const tr = [];
    const scan = (o) => { if (!o || typeof o !== 'object') return; for (const v of Object.values(o)) if (v instanceof Float32Array && v.byteLength === v.buffer.byteLength && !tr.includes(v.buffer)) tr.push(v.buffer); };
    if (['makeBeat', 'shiftBeat', 'render'].includes(fn)) scan(r);
    self.postMessage({ id, ok: true, r }, tr);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.stack || err) });
  }
};
