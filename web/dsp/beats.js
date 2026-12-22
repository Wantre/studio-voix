// Prods intégrées, fabriquées sur place dans la tonalité qui va à la voix.
import { rng, midi2hz, undb, biquad, chain, convolveStereo, lufs, clamp } from './core.js';
import { SCALES } from './tune.js';
import { makeIr, limiter } from './mix.js';

export const STYLES = {
  melo: { nom: 'Trap mélo', desc: 'Guitare, grosse basse. Pour chanter-rapper.', bpm: 140 },
  drill: { nom: 'Drill', desc: 'Piano sombre, basse qui glisse. Pour rapper serré.', bpm: 142 },
  boom: { nom: 'Boom bap', desc: 'Clavier chaud, batterie classique. Pour poser des textes.', bpm: 90 },
  cloud: { nom: 'Planant', desc: 'Nappes et cloches. Pour les mélodies à l’autotune.', bpm: 128 },
};

// ---------- Sons ----------
// Ajoute a·sin(w·i + p)·d^i, par récurrence (bien plus rapide que Math.sin).
function sine(o, w, p, a, d = 1) {
  let re = a * Math.cos(p), im = a * Math.sin(p);
  const c = Math.cos(w) * d, s = Math.sin(w) * d;
  for (let i = 0; i < o.length; i++) { o[i] += im; const t = re * c - im * s; im = re * s + im * c; re = t; }
}
export function kick(sr) {
  const n = Math.round(sr * 0.32), o = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / sr; ph += (2 * Math.PI * (47 + 190 * Math.exp(-t / 0.016))) / sr; o[i] = Math.tanh(1.7 * Math.sin(ph)) * Math.exp(-t / 0.11) + 0.25 * Math.exp(-t / 0.0015) * Math.sin(2 * Math.PI * 2600 * t); }
  return o;
}
export function bass808(sr, f, dur, glideTo = 0) {
  const n = Math.round(sr * (dur + 0.05)), o = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const g = glideTo ? Math.pow(glideTo / f, clamp((t - dur * 0.55) / (dur * 0.25), 0, 1)) : 1;
    ph += (2 * Math.PI * f * g * (1 + 1.2 * Math.exp(-t / 0.014))) / sr;
    const a = Math.min(1, t / 0.003) * Math.exp(-t / 0.95) * Math.min(1, Math.max(0, (dur + 0.05 - t) / 0.05));
    o[i] = a * (0.8 * Math.tanh(2.1 * Math.sin(ph)) + 0.12 * Math.sin(2 * ph));
  }
  return o;
}
export function noiseHit(sr, dur, tau, filters, seed) {
  const r = rng(seed), n = Math.round(sr * dur);
  let o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = r() * 2 - 1;
  o = chain(o, ...filters);
  for (let i = 0; i < n; i++) o[i] *= Math.exp(-i / sr / tau) * Math.min(1, i / 30);
  return o;
}
export function snare(sr, soft) {
  const a = noiseHit(sr, 0.28, soft ? 0.075 : 0.06, [biquad('hp', sr, 1200), biquad('peak', sr, 3200, 0.8, 5), biquad('lp', sr, soft ? 8000 : 12000)], 4);
  for (let i = 0; i < a.length; i++) { const t = i / sr; a[i] = a[i] * 0.75 + 0.6 * Math.sin(2 * Math.PI * (soft ? 185 : 205) * t * (1 + 0.25 * Math.exp(-t / 0.01))) * Math.exp(-t / 0.055); }
  return a;
}
export function clap(sr) {
  const b = noiseHit(sr, 0.3, 0.07, [biquad('bp', sr, 1500, 0.7), biquad('hp', sr, 700)], 8);
  const o = new Float32Array(b.length + Math.round(sr * 0.03));
  [0, 0.009, 0.019].forEach((d, k) => { const s = Math.round(d * sr); for (let i = 0; i < b.length; i++) { const t = i / sr; if (k < 2 && t > 0.009) break; o[s + i] += b[i] * 2.6; } });
  return o;
}
export function hat(sr, tau, seed = 2) {
  const n = Math.round(sr * tau * 6), o = new Float32Array(n), fs = [205.3, 304.4, 369.6, 522.7, 540, 800], r = rng(seed);
  for (let i = 0; i < n; i++) { let s = 0; for (const f of fs) s += Math.sin(2 * Math.PI * f * 1.6 * (i / sr)) > 0 ? 1 : -1; o[i] = s / 6 + 0.5 * (r() * 2 - 1); }
  const y = chain(o, biquad('hp', sr, 7200), biquad('hp', sr, 7200), biquad('lp', sr, 15000));
  for (let i = 0; i < n; i++) y[i] *= Math.exp(-i / sr / tau);
  return y;
}
export function rim(sr) { const n = Math.round(sr * 0.09), o = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr; o[i] = (Math.sin(2 * Math.PI * 1720 * t) + 0.7 * Math.sin(2 * Math.PI * 820 * t)) * Math.exp(-t / 0.012); } return o; }

export function guitar(sr, f, dur, seed) {
  // Corde pincée (Karplus-Strong).
  const n = Math.round(sr * dur), D = sr / f - 0.5, L = Math.floor(D), fr = D - L, r = rng(seed);
  const o = new Float32Array(n + L + 2);
  let ex = new Float32Array(L + 2);
  for (let i = 0; i < ex.length; i++) ex[i] = r() * 2 - 1;
  ex = chain(ex, biquad('lp', sr, Math.min(6500, f * 14), 0.6));
  const g = Math.pow(0.001, 1 / (f * Math.max(1.2, 3.8 - f / 300)));
  for (let i = 0; i < o.length; i++) {
    const a = i - L < 0 ? 0 : o[i - L], b = i - L - 1 < 0 ? 0 : o[i - L - 1], c = i - L - 2 < 0 ? 0 : o[i - L - 2];
    const d0 = a * (1 - fr) + b * fr, d1 = b * (1 - fr) + c * fr;
    o[i] = (i < ex.length ? ex[i] : 0) + g * 0.5 * (d0 + d1);
  }
  const y = chain(o.subarray(0, n), biquad('hp', sr, 90), biquad('peak', sr, 220, 1, 2), biquad('lp', sr, 6000));
  const rel = Math.round(sr * 0.06);
  for (let i = 0; i < rel; i++) y[n - 1 - i] *= i / rel;
  return y;
}
export function piano(sr, f, dur, vel = 1) {
  const n = Math.round(sr * dur), o = new Float32Array(n);
  for (let k = 1; k <= 9; k++) {
    const fk = f * k * Math.sqrt(1 + 0.0004 * k * k);
    if (fk > 7000) break;
    const a = Math.pow(k, -1.45 - 0.5 * (1 - vel)), tau = (1.9 / (1 + 0.45 * k)) * Math.pow(220 / f, 0.35);
    for (const d of [-0.35, 0.4]) sine(o, (2 * Math.PI * (fk + d)) / sr, 0, 0.5 * a, Math.exp(-1 / sr / tau));
  }
  const at = sr * 0.004, rel = sr * 0.08;
  for (let i = 0; i < n; i++) o[i] *= Math.min(1, i / at) * Math.min(1, (n - i) / rel);
  return o;
}
export function rhodes(sr, f, dur) {
  const n = Math.round(sr * dur), o = new Float32Array(n), w = (2 * Math.PI * f) / sr;
  for (let i = 0; i < n; i++) { const t = i / sr; o[i] = (Math.sin(w * i + 1.1 * Math.exp(-t / 0.5) * Math.sin(w * i)) + 0.12 * Math.exp(-t / 0.05) * Math.sin(w * 14 * i)) * Math.exp(-t / 1.3) * Math.min(1, t / 0.004) * Math.min(1, (n - i) / (sr * 0.08)); }
  return o;
}
export function bell(sr, f, dur) {
  const n = Math.round(sr * dur), o = new Float32Array(n), w = (2 * Math.PI * f) / sr;
  for (let i = 0; i < n; i++) { const t = i / sr; o[i] = (Math.sin(w * i + 0.9 * Math.exp(-t / 0.18) * Math.sin(3.0 * w * i)) + 0.25 * Math.sin(2 * w * i) * Math.exp(-t / 0.3)) * Math.exp(-t / 0.75) * Math.min(1, t / 0.003) * Math.min(1, (n - i) / (sr * 0.05)); }
  return o;
}
export function pad(sr, f, dur, seed) {
  const n = Math.round(sr * dur), o = new Float32Array(n), r = rng(seed);
  for (const det of [-7, -3, 3.5, 8]) {
    const ff = f * Math.pow(2, det / 1200);
    for (let k = 1; k <= 14; k++) { const fk = ff * k; if (fk > 4000) break; const a = 1 / k / (1 + Math.pow(fk / 1300, 2)), w = (2 * Math.PI * fk) / sr; sine(o, w, r() * 6.28, a); }
  }
  const at = Math.min(0.35, dur / 3) * sr, rel = Math.min(0.5, dur / 3) * sr;
  for (let i = 0; i < n; i++) o[i] *= 0.3 * Math.min(1, i / at) * Math.min(1, (n - i) / rel);
  return o;
}

// ---------- Écriture ----------
// Mélodies : [pas de double-croche sur 4 mesures, degré de la gamme, durée, vélocité]
export const LICKS = {
  melo: [[0, 7, 3, 1], [3, 6, 3, 0.8], [6, 4, 4, 0.9], [10, 2, 6, 0.8], [16, 5, 3, 1], [19, 4, 3, 0.8], [22, 2, 4, 0.85], [28, 4, 4, 0.8], [32, 6, 3, 1], [35, 4, 3, 0.8], [38, 2, 4, 0.9], [42, 4, 6, 0.8], [48, 3, 3, 0.95], [51, 2, 3, 0.8], [54, 1, 6, 0.9], [60, 4, 4, 0.7]],
  drill: [[0, 7, 2, 1], [3, 7, 2, 0.8], [6, 9, 2, 0.95], [10, 8, 4, 0.8], [16, 7, 2, 1], [19, 4, 2, 0.8], [22, 5, 6, 0.9], [32, 7, 2, 1], [35, 7, 2, 0.8], [38, 9, 2, 0.95], [42, 11, 4, 0.85], [48, 9, 3, 1], [52, 8, 3, 0.8], [56, 6, 6, 0.9]],
  boom: [[2, 7, 2, 0.8], [4, 9, 4, 0.9], [10, 8, 2, 0.7], [12, 7, 4, 0.8], [36, 9, 2, 0.8], [38, 11, 4, 0.9], [44, 9, 4, 0.75], [54, 7, 2, 0.7], [56, 6, 6, 0.8]],
  cloud: [[0, 9, 6, 1], [6, 8, 6, 0.8], [12, 7, 4, 0.8], [16, 8, 6, 0.95], [22, 6, 10, 0.8], [32, 7, 6, 1], [38, 9, 6, 0.85], [44, 11, 4, 0.8], [48, 9, 8, 0.9], [58, 7, 6, 0.7]],
};
export const PROG = { melo: [0, 5, 2, 6], drill: [0, 0, 5, 4], boom: [0, 3, 6, 2], cloud: [5, 6, 0, 0] };

export function makeBeat(style, key, sr, opt = {}) {
  const st = STYLES[style];
  const bpm = opt.bpm || st.bpm;
  const s16 = 60 / bpm / 4;
  const swing = style === 'boom' ? 0.16 : 0;
  const R = rng(77 + style.length);
  const scale = SCALES[key.mode];
  // Tonique grave de référence : la mélodie reste entre 200 et 700 Hz, sous la voix de tête.
  const tonic = 48 + ((key.root + 12 - 48 % 12) % 12) - (key.root > 7 ? 12 : 0);
  const deg = (d, oct = 0) => tonic + scale[((d % 7) + 7) % 7] + 12 * (Math.floor(d / 7) + oct);

  // Structure : intro, refrain, couplet, refrain, sortie.
  const sections = [['Intro', 4], ['Refrain', 8], ['Couplet', 16], ['Refrain', 8], ['Sortie', 2]];
  const bars = sections.reduce((a, b) => a + b[1], 0);
  const n = Math.round((bars * 16 * s16 + 2.5) * sr);
  const mk = () => [new Float32Array(n), new Float32Array(n)];
  const drums = mk(), low = mk(), mel = mk(), send = mk();
  const add = (bus, smp, t, g, pan = 0, wet = 0) => {
    const o = Math.round(t * sr), a = g * Math.cos(((pan + 1) * Math.PI) / 4) * 1.414, b = g * Math.sin(((pan + 1) * Math.PI) / 4) * 1.414;
    for (let i = 0; i < smp.length && o + i < n; i++) { bus[0][o + i] += smp[i] * a; bus[1][o + i] += smp[i] * b; if (wet) { send[0][o + i] += smp[i] * a * wet; send[1][o + i] += smp[i] * b * wet; } }
  };
  const cache = new Map();
  const snd = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
  const K = kick(sr), S = snare(sr, style === 'boom'), C = clap(sr), H = hat(sr, 0.022), O = hat(sr, 0.12, 9), RM = rim(sr);
  const kickT = [];
  const marks = [];

  let bar0 = 0;
  for (const [name, count] of sections) {
    marks.push({ nom: name, t: bar0 * 16 * s16 });
    const intro = name === 'Intro', out = name === 'Sortie', hook = name === 'Refrain', verse = name === 'Couplet';
    for (let b = 0; b < count; b++) {
      const bar = bar0 + b, T = bar * 16 * s16;
      const at = (s) => T + s * s16 + (s % 2 && swing ? swing * s16 * 2 : 0);
      const human = () => (R() - 0.5) * 0.006;
      const chord = PROG[style][bar % 4];
      const seventh = style === 'boom' || style === 'cloud';
      const tones = [0, 2, 4, ...(seventh ? [6] : [])].map((d) => { let m = deg(chord + d); while (m > 66) m -= 12; while (m < 54) m += 12; return m; }).sort((x, y) => x - y);
      const barLen = 16 * s16;

      // Harmonie
      if (style === 'melo') {
        const order = [0, 1, 2, 1, 0, 2, 1, 2];
        order.forEach((k, i) => add(mel, snd(`g${tones[k % tones.length]}`, () => guitar(sr, midi2hz(tones[k % tones.length]), 1.5, tones[k % tones.length])), at(i * 2) + human(), 0.3 * (i % 2 ? 0.75 : 1), -0.3, 0.3));
      } else if (style === 'drill') {
        for (const [s, l] of [[0, 6], [6, 6], [12, 4]]) for (const m of tones) add(mel, snd(`p${m}-${l}`, () => piano(sr, midi2hz(m), l * s16 + 0.5, 0.5)), at(s) + human(), 0.13, -0.2, 0.35);
      } else if (style === 'boom') {
        for (const [s, l, g] of [[0, 7, 1], [7, 3, 0.6], [10, 6, 0.8]]) for (const m of tones) add(mel, snd(`r${m}-${l}`, () => rhodes(sr, midi2hz(m), l * s16 + 0.25)), at(s) + human(), 0.15 * g, -0.15, 0.2);
      } else {
        for (const m of tones) { add(mel, snd(`a${m}`, () => pad(sr, midi2hz(m), barLen + 0.4, m)), T, 0.13, m % 2 ? -0.4 : 0.4, 0.35); }
      }
      // Mélodie : pleine à l'intro et au refrain, allégée sous le couplet pour laisser parler la voix.
      for (const [s, d, l, v] of LICKS[style]) {
        if (Math.floor(s / 16) !== bar % 4) continue;
        if (verse && (bar - bar0) % 4 < 2 && style !== 'boom') continue;
        const m = deg(d) + (style === 'melo' ? 0 : style === 'boom' ? 0 : 12 * (deg(d) < 62 ? 1 : 0));
        const g = (verse ? 0.55 : 1) * v;
        const len = l * s16 + 0.6;
        const [smp, vol] = style === 'melo' ? [snd(`G${m}`, () => guitar(sr, midi2hz(m), 1.8, m + 7)), 0.42]
          : style === 'drill' ? [snd(`P${m}-${l}`, () => piano(sr, midi2hz(m), len, 0.9)), 0.3]
          : style === 'boom' ? [snd(`R${m}-${l}`, () => rhodes(sr, midi2hz(m), len)), 0.2] : [snd(`B${m}`, () => bell(sr, midi2hz(m), 1.8)), 0.24];
        add(mel, smp, at(s % 16) + human(), vol * g, 0.25, 0.45);
      }
      if (hook && (style === 'melo' || style === 'cloud')) {
        const m = deg(chord + 4, 1);
        add(mel, snd(`top${m}`, () => bell(sr, midi2hz(m), 1.6)), at(b % 2 ? 6 : 0), 0.08, 0.5, 0.6);
      }
      if (intro && b < 2) continue;
      if (out && b > 0) continue;

      // Basse : fondamentale de l'accord entre 41 et 80 Hz.
      let root = deg(chord);
      while (root > 39) root -= 12;
      while (root < 28) root += 12;
      const bf = midi2hz(root);
      const bass = (s, l, g = 1, gl = 0) => add(low, snd(`8${root}-${l}-${gl}`, () => bass808(sr, bf, l * s16, gl ? bf * Math.pow(2, gl / 12) : 0)), at(s), 0.62 * g);
      const kk = (s, g = 1) => { add(drums, K, at(s), 0.72 * g); kickT.push(at(s)); };
      const drop = !intro;
      if (style === 'melo' && drop) {
        const pat = b % 2 ? [0, 10] : [0, 7, 10];
        pat.forEach((s, i) => { kk(s); bass(s, (pat[i + 1] ?? 16) - s); });
        add(drums, C, at(8), 0.5, 0, 0.12); add(drums, S, at(8), 0.3);
        for (let s = 0; s < 16; s += 2) add(drums, H, at(s) + human() * 0.3, 0.3 * (s % 4 ? 0.7 : 1), 0.12);
        if (b % 2) for (let k = 0; k < 6; k++) add(drums, H, at(12) + (k * 4 * s16) / 6, 0.16 + 0.03 * k, 0.12);
        if (b % 4 === 1) add(drums, O, at(14), 0.16, 0.2);
      } else if (style === 'drill' && drop) {
        const pat = b % 2 ? [[0, 3], [3, 7, 0], [10, 6, 7]] : [[0, 6], [6, 5, 5], [11, 5]];
        pat.forEach(([s, l, gl]) => { kk(s, 0.9); bass(s, l, 0.95, gl || 0); });
        add(drums, C, at(b % 2 ? 12 : 8), 0.45, 0, 0.12); add(drums, S, at(b % 2 ? 12 : 8), 0.35);
        for (const s of [0, 3, 6, 8, 11, 14]) add(drums, H, at(s) + human() * 0.3, 0.26, 0.15);
        for (let k = 0; k < 3; k++) add(drums, H, at(b % 2 ? 4 : 12) + (k * 2 * s16) / 3, 0.2, -0.15);
        for (const s of [5, 13]) add(drums, RM, at(s), 0.1, -0.35, 0.3);
      } else if (style === 'boom' && drop) {
        for (const s of b % 2 ? [0, 7, 10] : [0, 2, 10]) kk(s, s === 0 ? 1 : 0.8);
        add(drums, S, at(4), 0.62, 0, 0.08); add(drums, S, at(12), 0.62, 0, 0.08);
        if (b % 4 === 3) add(drums, S, at(15), 0.2);
        for (let s = 0; s < 16; s += 2) add(drums, H, at(s) + human(), 0.24 * (s % 4 ? 1 : 0.7), 0.2);
        for (const [s, l] of [[0, 5], [6, 3], [10, 5]]) bass(s, l, 0.7);
      } else if (style === 'cloud' && drop) {
        const pat = b % 2 ? [0, 6, 11] : [0, 10];
        pat.forEach((s, i) => { kk(s, 0.85); bass(s, (pat[i + 1] ?? 16) - s, 0.9); });
        add(drums, C, at(8), 0.42, 0, 0.35);
        for (let s = 0; s < 16; s++) if (s % 2 === 0 || R() < 0.22) add(drums, H, at(s), 0.2 * (s % 4 ? 0.7 : 1), 0.18);
      } else if (intro) {
        for (let s = 0; s < 16; s += 4) add(drums, H, at(s), 0.16, 0.1);
        if (b === count - 1) for (let k = 0; k < 4; k++) add(drums, S, at(12 + k), 0.12 + 0.08 * k);
      }
    }
    bar0 += count;
  }

  // Les mélodies s'effacent un instant à chaque kick : la prod respire.
  const duck = new Float32Array(n).fill(1);
  for (const t of kickT) { const o = Math.round(t * sr), m = Math.round(sr * 0.16); for (let i = 0; i < m && o + i < n; i++) duck[o + i] = Math.min(duck[o + i], 0.62 + 0.38 * (i / m)); }
  const ir = makeIr(sr, 1.7, 41);
  const L = new Float32Array(n), Rr = new Float32Array(n);
  const sendMono = send[0].map((v, i) => 0.5 * (v + send[1][i]));
  const wets = convolveStereo(chain(sendMono, biquad('hp', sr, 260), biquad('lp', sr, 6500)), ir[0], ir[1]);
  [L, Rr].forEach((out, c) => {
    const wet = wets[c];
    const m = chain(mel[c], biquad('hp', sr, 130));
    for (let i = 0; i < n; i++) out[i] = drums[c][i] + low[c][i] + (m[i] + 0.42 * wet[i]) * duck[i];
  });
  if (style === 'boom') { const r = rng(9); let v = 0; for (let i = 0; i < n; i++) { v = 0.6 * v + 0.4 * (r() * 2 - 1); const p = r() < 0.00012 ? (r() - 0.5) * 0.12 : 0; L[i] += v * 0.0035 + p; Rr[i] += v * 0.0035 + p * 0.6; } }
  const g = undb(-11 - lufs([L, Rr], sr));
  for (let i = 0; i < n; i++) { L[i] *= g; Rr[i] *= g; }
  const y = limiter(L, Rr, sr);
  return { L: y.L, R: y.R, bpm, key: { ...key, tuning: 0 }, marks, style };
}
