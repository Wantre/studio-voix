// L'autotune : choix intelligent des notes puis resynthèse PSOLA (garde le timbre de la voix).
import { clamp, hz2midi, midi2hz, sincAt, rng } from './core.js';
import { voicedRuns } from './pitch.js';

export const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
export const scaleSet = (key) => new Set(SCALES[key.mode].map((d) => (d + key.root) % 12));

/**
 * Choisit la note visée à chaque instant. Contrairement à un « note la plus proche »,
 * un Viterbi évite que la voix hésite entre deux notes quand on chante à côté,
 * et la prod elle-même (chroma) départage les notes ambiguës.
 */
export function chooseNotes(track, key, opt = {}) {
  const { stick = 9, chroma = null, offset = 0, chromaWeight = 0.35 } = opt;
  const { f0, hop } = track;
  const n = f0.length;
  const p = new Float32Array(n);
  let lo = 200, hi = 0;
  for (let i = 0; i < n; i++) if (f0[i] > 0) { p[i] = hz2midi(f0[i]) - (key.tuning || 0) / 100; lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
  const notes = new Float32Array(n);
  if (hi === 0) return { p, notes };
  const set = scaleSet(key);
  const states = [];
  for (let m = Math.floor(lo) - 2; m <= Math.ceil(hi) + 2; m++) if (set.has(((m % 12) + 12) % 12)) states.push(m);
  const S = states.length;
  let cost = new Float64Array(S);
  const bp = new Uint8Array(n * S);
  let gap = 0;
  for (let i = 0; i < n; i++) {
    if (!f0[i]) {
      gap++;
      for (let s = 0; s < S; s++) bp[i * S + s] = s;
      continue;
    }
    // Une note se change plus facilement après une respiration ou une consonne.
    const change = gap * hop > 0.06 ? stick * 0.25 : gap ? stick * 0.6 : stick;
    gap = 0;
    // Pendant une glissade rapide, la hauteur instantanée compte moins.
    const a = i > 2 && f0[i - 3] ? p[i - 3] : p[i];
    const b = i + 3 < n && f0[i + 3] ? p[i + 3] : p[i];
    const w = 1 / (1 + 1.2 * Math.abs(b - a));
    let mi = 0;
    for (let s = 1; s < S; s++) if (cost[s] < cost[mi]) mi = s;
    const base = cost[mi];
    const next = new Float64Array(S);
    const ch = chroma ? chroma.at(i * hop + offset) : null;
    for (let s = 0; s < S; s++) {
      const d = Math.min(Math.abs(p[i] - states[s]), 3.5);
      const em = w * (d + (ch ? chromaWeight * (1 - ch[((states[s] % 12) + 12) % 12]) : 0));
      if (cost[s] <= base + change) { next[s] = cost[s] - base + em; bp[i * S + s] = s; }
      else { next[s] = change + em; bp[i * S + s] = mi; }
    }
    cost = next;
  }
  let s = 0;
  for (let k = 1; k < S; k++) if (cost[k] < cost[s]) s = k;
  for (let i = n - 1; i >= 0; i--) { if (f0[i]) notes[i] = states[s]; s = bp[i * S + s]; }
  return { p, notes };
}

// Lissage gaussien à l'intérieur d'une plage, sans déborder.
function smoothRun(x, a, b, sigma, out) {
  const r = Math.ceil(sigma * 2.5);
  if (r < 1) { for (let i = a; i < b; i++) out[i] = x[i]; return; }
  const g = Array.from({ length: r + 1 }, (_, k) => Math.exp((-0.5 * k * k) / (sigma * sigma)));
  for (let i = a; i < b; i++) {
    let s = 0, w = 0;
    for (let j = Math.max(a, i - r); j <= Math.min(b - 1, i + r); j++) { const gg = g[Math.abs(i - j)]; s += x[j] * gg; w += gg; }
    out[i] = s / w;
  }
}

// Une seule molette « force » (0-100) → les trois gestes réels de l'autotune.
export function forceToTune(force) {
  const f = clamp(force, 0, 100) / 100;
  return {
    correct: clamp(0.55 + 0.6 * f, 0, 1), // recentrage sur la note
    flatten: clamp((f - 0.25) / 0.7, 0, 1), // suppression des ondulations naturelles
    glideMs: Math.max(0, 95 * Math.pow(1 - f, 1.4)), // vitesse de passage d'une note à l'autre
  };
}

/** Courbe de hauteur corrigée (en Hz, 0 si non voisé). shift : fonction note → note (harmonies). */
export function tunedCurve(track, chosen, key, tune, opt = {}) {
  const { f0, hop } = track;
  const { p, notes } = chosen;
  const { cents = 0, wobble = 0, seed = 3, shift = null } = opt;
  const n = f0.length;
  const out = new Float32Array(n);
  const ns = new Float32Array(n); // notes visées, transitions adoucies
  const base = shift ? new Float32Array(n) : ns; // idem, après harmonisation
  const dev = new Float32Array(n);
  const drift = new Float32Array(n);
  const rand = rng(seed);
  const shifted = shift ? notes.map((m) => (m ? shift(m) : 0)) : null;
  const sigma = tune.glideMs / 1000 / hop / 2;
  for (const [a, b] of voicedRuns(f0)) {
    smoothRun(notes, a, b, sigma, ns);
    if (shift) smoothRun(shifted, a, b, sigma, base);
    for (let i = a; i < b; i++) dev[i] = clamp(p[i] - ns[i], -4, 4);
    smoothRun(dev, a, b, 0.05 / hop, drift);
    const ph = rand() * 6.28;
    const rate = 3 + rand() * 2;
    for (let i = a; i < b; i++) {
      const d = (1 - tune.correct) * drift[i] + (1 - tune.flatten) * (dev[i] - drift[i]);
      const w = cents + wobble * Math.sin(ph + 6.28 * rate * i * hop);
      out[i] = midi2hz(base[i] + d + (w + (key.tuning || 0)) / 100);
    }
  }
  return out;
}

// ---------- Repères de période (un par vibration des cordes vocales) ----------
export function pitchMarks(x, track) {
  const { f0, hop, sr } = track;
  const segs = [];
  const at = (t) => {
    const u = t / sr / hop;
    const i = clamp(Math.floor(u), 0, f0.length - 1);
    const j = Math.min(i + 1, f0.length - 1);
    const a = f0[i], b = f0[j];
    if (a && b) return a + (b - a) * (u - i);
    return a || b;
  };
  for (const [a, b] of voicedRuns(f0)) {
    const s0 = Math.max(0, Math.round((a - 0.5) * hop * sr));
    const s1 = Math.min(x.length - 1, Math.round((b - 0.5) * hop * sr));
    // Ancre : le pic le plus net du passage.
    let anc = s0, best = 0;
    for (let i = s0; i <= s1; i++) { const v = Math.abs(x[i]); if (v > best) { best = v; anc = i; } }
    const walk = (dir) => {
      const list = [];
      let m = anc;
      for (;;) {
        const f = at(m);
        if (!f) break;
        const T = sr / f;
        const g = m + dir * T;
        if (g < s0 - T * 0.25 || g > s1 + T * 0.25) break;
        const R = Math.max(2, Math.round(T * 0.14));
        const H = Math.round(T * 0.5);
        const st = Math.max(1, Math.floor(H / 90));
        const mi = Math.round(m), gi = Math.round(g);
        const sc = new Float64Array(2 * R + 1);
        let bk = R, bv = -Infinity;
        for (let k = -R; k <= R; k++) {
          let c = 0, e1 = 1e-9, e2 = 1e-9;
          for (let j = -H; j <= H; j += st) {
            const u = x[mi + j] || 0, v = x[gi + k + j] || 0;
            c += u * v; e1 += u * u; e2 += v * v;
          }
          const r = c / Math.sqrt(e1 * e2) - 0.08 * Math.pow(k / R, 2);
          sc[k + R] = r;
          if (r > bv) { bv = r; bk = k + R; }
        }
        let fr = 0;
        if (bk > 0 && bk < 2 * R) {
          const den = sc[bk - 1] - 2 * sc[bk] + sc[bk + 1];
          if (den < -1e-12) fr = clamp((0.5 * (sc[bk - 1] - sc[bk + 1])) / den, -0.5, 0.5);
        }
        m = gi + (bk - R) + fr + (m - mi); // garde la fraction pour ne pas créer de gigue
        list.push(m);
      }
      return list;
    };
    const marks = [...walk(-1).reverse(), anc, ...walk(1)];
    if (marks.length >= 3) segs.push({ marks, a: s0, b: s1 });
  }
  return segs;
}

/**
 * Resynthèse PSOLA. target : f0 voulue par trame (Hz). formant > 1 = voix plus claire, < 1 = plus grave.
 * voicedOnly : ne garde que les parties chantées (doublages et harmonies plus propres).
 */
export function psola(x, track, segs, target, opt = {}) {
  const { formant = 1, voicedOnly = false } = opt;
  const { hop, sr, f0 } = track;
  const n = x.length;
  const out = new Float32Array(n);
  const ws = new Float32Array(n);
  const fill = Math.round(sr * 0.004);

  const grain = (am, sm, hl, hr, r, gain = 1) => {
    // am : centre dans la source, sm : centre à l'arrivée, hl/hr : demi-longueurs source
    const L = hl / r, R = hr / r;
    const i0 = Math.max(0, Math.ceil(sm - L)), i1 = Math.min(n - 1, Math.floor(sm + R));
    const direct = r === 1 && Math.abs(am - sm - Math.round(am - sm)) < 1e-4;
    const d = Math.round(am - sm);
    for (let i = i0; i <= i1; i++) {
      const u = i - sm;
      const w = 0.5 + 0.5 * Math.cos(Math.PI * (u < 0 ? u / L : u / R));
      let v;
      if (direct) { const j = i + d; v = j >= 0 && j < n ? x[j] : 0; } else v = sincAt(x, am + u * r);
      out[i] += v * w * gain;
      ws[i] += w;
    }
  };
  const tgt = (t) => {
    const u = t / sr / hop;
    const i = clamp(Math.floor(u), 0, target.length - 1);
    const j = Math.min(i + 1, target.length - 1);
    const a = target[i], b = target[j];
    if (a && b) return Math.abs(Math.log2(a / b)) > 0.03 ? (u - i < 0.5 ? a : b) : a + (b - a) * (u - i);
    return a || b;
  };

  let cursor = 0; // dernier repère posé
  const plain = (from, to) => {
    // Zones sans hauteur (consonnes, souffle) : recopiées telles quelles.
    const cnt = Math.max(1, Math.round((to - from) / fill));
    const st = (to - from) / cnt;
    for (let k = 0; k < cnt; k++) {
      const m = Math.round(from + k * st);
      const pm = k ? Math.round(from + (k - 1) * st) : m - st;
      const nm = k + 1 < cnt ? Math.round(from + (k + 1) * st) : to;
      if (voicedOnly) { for (let i = Math.max(0, Math.round(pm)); i < Math.min(n, nm); i++) ws[i] = Math.max(ws[i], 1); } else grain(m, m, m - pm, nm - m, 1);
    }
  };
  for (const seg of segs) {
    const M = seg.marks;
    if (M[0] <= cursor) { while (M.length && M[0] <= cursor + 8) M.shift(); if (M.length < 3) continue; }
    plain(cursor, M[0]);
    let ts = M[0];
    let k = 0;
    const last = M[M.length - 1];
    let lastPlaced = ts;
    while (ts <= last + 0.5) {
      while (k + 1 < M.length && Math.abs(M[k + 1] - ts) <= Math.abs(M[k] - ts)) k++;
      const f = tgt(ts) || at0(f0, ts, sr, hop);
      const T = sr / f;
      const hl = k ? M[k] - M[k - 1] : M[1] - M[0];
      const hr = k + 1 < M.length ? M[k + 1] - M[k] : M[k] - M[k - 1];
      grain(M[k], ts, hl, hr, formant);
      lastPlaced = ts;
      ts += T;
    }
    cursor = Math.round(Math.max(lastPlaced + 1, last));
  }
  plain(cursor, n);
  for (let i = 0; i < n; i++) out[i] /= Math.max(ws[i], 0.55);
  return out;
}
function at0(f0, t, sr, hop) {
  const i = clamp(Math.round(t / sr / hop), 0, f0.length - 1);
  for (let d = 0; d < 40; d++) { if (f0[i - d]) return f0[i - d]; if (f0[i + d]) return f0[i + d]; }
  return 150;
}

// Harmonie dans la gamme : +2 degrés = tierce, +4 = quinte, -7 = octave dessous.
export function harmonyShift(key, degrees) {
  const list = [];
  const set = scaleSet(key);
  for (let m = 12; m < 110; m++) if (set.has(m % 12)) list.push(m);
  return (note) => {
    let i = 0;
    for (let k = 1; k < list.length; k++) if (Math.abs(list[k] - note) < Math.abs(list[i] - note)) i = k;
    return list[clamp(i + degrees, 0, list.length - 1)];
  };
}
