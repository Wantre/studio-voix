// Chaîne de mix voix + prod.
import { FFT, hann, clamp, undb, db, median, quantile, biquad, filt, chain, convolveStereo, rng, loudnessBlocks, gatedLoudness, lufs } from './core.js';
import { trackPitch } from './pitch.js';
import { chooseNotes, tunedCurve, pitchMarks, psola, forceToTune, harmonyShift } from './tune.js';

// ---------- Débruitage doux (soustraction spectrale lissée) ----------
export function denoise(x, noise, sr, amount) {
  if (!noise || amount <= 0.05 || noise.length < 4096) return Float32Array.from(x);
  const N = 2048, hop = 512;
  const fft = FFT.get(N);
  const w = hann(N).map(Math.sqrt);
  const np = new Float64Array(N / 2 + 1);
  let c = 0;
  for (let s = 0; s + N <= noise.length; s += hop, c++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = noise[s + i] * w[i];
    fft.transform(re, im);
    for (let k = 0; k <= N / 2; k++) np[k] += re[k] * re[k] + im[k] * im[k];
  }
  for (let k = 0; k <= N / 2; k++) np[k] /= c;
  const floor = undb(-6 - 12 * amount);
  const beta = 1 + 1.5 * amount;
  const out = new Float32Array(x.length + N);
  let gp = new Float64Array(N / 2 + 1).fill(1);
  for (let s = -N + hop; s < x.length; s += hop) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (x[s + i] || 0) * w[i];
    fft.transform(re, im);
    const g = new Float64Array(N / 2 + 1);
    for (let k = 0; k <= N / 2; k++) {
      const P = re[k] * re[k] + im[k] * im[k] + 1e-20;
      const v = Math.max(floor, Math.sqrt(Math.max(0, 1 - (beta * np[k]) / P)));
      g[k] = v > gp[k] ? 0.3 * gp[k] + 0.7 * v : 0.75 * gp[k] + 0.25 * v;
    }
    gp = g;
    for (let k = 0; k <= N / 2; k++) {
      const q = (g[Math.max(0, k - 1)] + 2 * g[k] + g[Math.min(N / 2, k + 1)]) / 4;
      re[k] *= q; im[k] *= q;
      if (k && k < N / 2) { re[N - k] *= q; im[N - k] *= q; }
    }
    fft.transform(re, im, true);
    for (let i = 0; i < N; i++) if (s + i >= 0) out[s + i] += re[i] * w[i] * (hop / N) * 2;
  }
  return out.subarray(0, x.length);
}

// ---------- Dynamique ----------
function envelope(x, sr, att, rel) {
  const a = Math.exp(-1 / (sr * att)), r = Math.exp(-1 / (sr * rel));
  const o = new Float32Array(x.length);
  let e = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); e = v > e ? a * e + (1 - a) * v : r * e + (1 - r) * v; o[i] = e; }
  return o;
}
const sampleQ = (env, q, min = 1e-4) => { const s = []; for (let i = 0; i < env.length; i += 97) if (env[i] > min) s.push(env[i]); return s.length ? quantile(s, q) : 1; };

/** gr : réduction visée sur les passages forts ; le seuil se place tout seul. */
export function compress(x, sr, { ratio, gr, att, rel, knee = 6 }) {
  const env = envelope(x, sr, att, rel);
  const loud = db(sampleQ(env, 0.9, 0.003));
  const thr = loud - gr / (1 - 1 / ratio);
  const out = new Float32Array(x.length);
  // Le gain bouge lentement : on le calcule tous les 8 échantillons et on relie les points.
  const gainAt = (i) => {
    const o = db(env[Math.min(i, x.length - 1)]) - thr;
    if (o > knee / 2) return undb(o * (1 / ratio - 1));
    if (o > -knee / 2) return undb(((1 / ratio - 1) * (o + knee / 2) ** 2) / (2 * knee));
    return 1;
  };
  let g0 = gainAt(0);
  for (let i = 0; i < x.length; i += 8) {
    const g1 = gainAt(i + 8), d = (g1 - g0) / 8, e = Math.min(x.length, i + 8);
    for (let j = i; j < e; j++) out[j] = x[j] * (g0 + d * (j - i));
    g0 = g1;
  }
  return out;
}

function deess(x, sr, { f, amount }) {
  const hp = filt(x, biquad('hp', sr, f * 0.75, 0.7));
  const full = envelope(x, sr, 0.002, 0.06);
  const hi = envelope(hp, sr, 0.0008, 0.04);
  // Une sifflante, c'est quand l'aigu domine tout le reste.
  const ref = sampleQ(hi, 0.7, 5e-4);
  const out = new Float32Array(x.length);
  let g = 1;
  const c = Math.exp(-1 / (sr * 0.0015));
  for (let i = 0; i < x.length; i++) {
    const dom = hi[i] / (full[i] + 1e-6);
    let want = 1;
    if (dom > 0.4 && hi[i] > ref) want = undb(-Math.min(amount, db(hi[i] / ref) * 0.9 + 2));
    g = c * g + (1 - c) * want;
    out[i] = x[i] - (1 - g) * hp[i];
  }
  return out;
}

/** Remet toutes les phrases au même niveau et calme les silences, comme un ingé son au fader. */
function ride(x, sr, amount) {
  const hop = Math.round(sr * 0.01);
  const n = Math.ceil(x.length / hop);
  const p = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; const e = Math.min(x.length, (i + 1) * hop); for (let j = i * hop; j < e; j++) s += x[j] * x[j]; p[i] = s / hop; }
  const lv = p.map((v) => 10 * Math.log10(v + 1e-12));
  const loud = quantile(lv, 0.92);
  const gate = Math.max(loud - 34, quantile(lv, 0.05) + 4);
  const g = new Float64Array(n);
  const W = 22;
  const loc = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - W); j < Math.min(n, i + W); j++) if (lv[j] > gate) { s += p[j]; c++; } loc[i] = c > 6 ? 10 * Math.log10(s / c) : NaN; }
  const ref = median([...loc].filter((v) => !Number.isNaN(v)));
  let hold = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const near = lv[i] > gate || lv[Math.min(n - 1, i + 2)] > gate;
    hold = near ? 18 : hold - 1;
    if (!Number.isNaN(loc[i])) last = clamp((ref - loc[i]) * amount, -7, 7);
    g[i] = hold > 0 ? last : last - 16;
  }
  const sm = new Float64Array(n);
  let v = g[0] || 0;
  for (let i = 0; i < n; i++) { v += (g[i] - v) * (g[i] > v ? 0.45 : 0.1); sm[i] = v; }
  const out = new Float32Array(x.length);
  const lin = sm.map(undb);
  for (let i = 0; i < x.length; i++) { const u = i / hop; const a = Math.min(n - 1, Math.floor(u)), b = Math.min(n - 1, a + 1); out[i] = x[i] * (lin[a] + (lin[b] - lin[a]) * (u - a)); }
  return out;
}

// Chaleur : un peu de saturation dans le médium seulement (pas de repliement dans l'aigu).
function warm(x, sr, amt = 0.22) {
  const mid = chain(x, biquad('hp', sr, 180), biquad('lp', sr, 3800));
  const ref = sampleQ(envelope(mid, sr, 0.001, 0.05), 0.9);
  const k = 1.4 / Math.max(ref, 1e-4);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { const d = mid[i] * k; out[i] = x[i] + (amt * (Math.tanh(d + 0.15) - Math.tanh(0.15) - d * 0.75)) / k; }
  return out;
}

// ---------- Traitement d'une prise ----------
/** Étape lente (une fois par prise) : nettoyage + hauteur + repères de période. */
export function prepareTake(x, sr, noise, amount) {
  const clean = denoise(x, noise, sr, amount);
  const track = trackPitch(clean, sr);
  return { x, sr, clean, track, segs: pitchMarks(clean, track) };
}
const cloneSegs = (s) => s.map((g) => ({ ...g, marks: g.marks.slice() }));

export function tuneTake(prep, key, chroma, s, start = 0, opt = {}) {
  const { clean, track, segs } = prep;
  const chosen = chooseNotes(track, key, { chroma, offset: start });
  const t = forceToTune(s.force);
  const target = tunedCurve(track, chosen, key, t);
  const formant = s.formant || 1;
  const run = (o, p) => psola(clean, track, cloneSegs(segs), tunedCurve(track, chosen, key, t, o), p);
  const res = { main: psola(clean, track, cloneSegs(segs), target, { formant }), target, notes: chosen.notes };
  if (opt.mainOnly) return res;
  if (s.width > 0.02) {
    res.dl = run({ cents: -9, wobble: 5, seed: 11 }, { formant: formant * 0.985, voicedOnly: true });
    res.dr = run({ cents: 8, wobble: 5, seed: 29 }, { formant: formant * 1.015, voicedOnly: true });
  }
  if (s.harmony > 0.02) {
    res.hr = run({ shift: harmonyShift(key, 2), wobble: 4, seed: 5 }, { formant: formant * 1.02, voicedOnly: true });
    res.hl = run({ shift: harmonyShift(key, -3), wobble: 4, seed: 7 }, { formant: formant * 0.98, voicedOnly: true });
  }
  return res;
}

export function voiceChain(x, sr, s) {
  const tone = s.tone || 0;
  let y = chain(x, biquad('hp', sr, s.hpf, 0.5412), biquad('hp', sr, s.hpf, 1.3066),
    biquad('peak', sr, s.eq.mud.f, s.eq.mud.q, s.eq.mud.g), biquad('peak', sr, s.eq.box.f, s.eq.box.q, s.eq.box.g));
  y = ride(y, sr, s.ride);
  y = compress(y, sr, { ratio: s.comp.ratio + 1, gr: s.comp.gr * 0.55, att: 0.0015, rel: 0.06 });
  y = compress(y, sr, { ratio: 2.5, gr: s.comp.gr * 0.6, att: 0.012, rel: 0.16 });
  y = chain(y, biquad('ls', sr, 220, 0.7, -tone * 1.5),
    biquad('peak', sr, s.eq.presence.f, s.eq.presence.q, s.eq.presence.g + tone * 2.5), biquad('hs', sr, s.eq.air.f, 0.7, s.eq.air.g + tone * 3.5));
  y = deess(y, sr, s.deess);
  return warm(y, sr);
}

export function makeIr(sr, decay, seed = 5) {
  const n = Math.round(sr * Math.min(4, decay * 1.25));
  const pre = Math.round(sr * 0.022);
  const mk = (sd) => {
    const r = rng(sd);
    const ir = new Float32Array(n + pre);
    const lo = new Float32Array(n), mi = new Float32Array(n), hi = new Float32Array(n);
    for (let i = 0; i < n; i++) { lo[i] = r() * 2 - 1; mi[i] = r() * 2 - 1; hi[i] = r() * 2 - 1; }
    const a = filt(lo, biquad('lp', sr, 500)), b = chain(mi, biquad('hp', sr, 500), biquad('lp', sr, 4000)), c = filt(hi, biquad('hp', sr, 4000));
    let e = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const v = (1.3 * a[i] * Math.exp((-6.9 * t) / (decay * 1.05)) + b[i] * Math.exp((-6.9 * t) / decay) + 0.7 * c[i] * Math.exp((-6.9 * t) / (decay * 0.5))) * Math.min(1, t / 0.008);
      ir[pre + i] = v; e += v * v;
    }
    for (let k = 0; k < 7; k++) { const p = pre * 0.35 + Math.round(sr * (0.004 + 0.034 * r())); ir[Math.round(p)] += (r() < 0.5 ? -1 : 1) * Math.sqrt(e) * 0.12 * (1 - k / 9); }
    const g = 1 / Math.sqrt(e);
    return ir.map((v) => v * g);
  };
  return [mk(seed), mk(seed + 101)];
}

function pingPong(x, sr, ms, fb = 0.32) {
  const d = Math.max(64, Math.round((sr * ms) / 1000));
  const src = chain(x, biquad('hp', sr, 420), biquad('lp', sr, 4200));
  const L = new Float32Array(x.length), R = new Float32Array(x.length);
  for (let i = d; i < x.length; i++) {
    L[i] = src[i - d] + (i >= d ? R[i - d] * fb : 0);
    R[i] = L[i - d] * 0.85;
  }
  return [L, R];
}

/** Bus voix stéréo d'une prise (dry + doubles + harmonies + ambiance). */
function voiceBus(tk, sr, s, bpm, len, ir) {
  const back = tk.role === 'back';
  const L = new Float32Array(len), R = new Float32Array(len), dry = new Float32Array(len);
  const at = Math.round((tk.start + (s.nudge || 0) / 1000) * sr);
  const put = (src, dst, delay, g) => { const o = at + Math.round(delay * sr); for (let i = Math.max(0, -o); i < src.length && i + o < len; i++) dst[i + o] += src[i] * g; };
  const main = voiceChain(tk.tuned.main, sr, s);
  put(main, dry, 0, 1);
  const cg = back ? 0.32 : 1;
  for (let i = 0; i < len; i++) { L[i] += dry[i] * cg; R[i] += dry[i] * cg; }
  const side = (x, delay, pan, gdb) => {
    if (!x) return;
    const y = chain(voiceChain(x, sr, { ...s, ride: s.ride, deess: { ...s.deess, amount: s.deess.amount + 3 } }), biquad('hp', sr, 260), biquad('lp', sr, 9000));
    const g = undb(gdb);
    const a = Math.cos(((pan + 1) * Math.PI) / 4) * 1.414, b = Math.sin(((pan + 1) * Math.PI) / 4) * 1.414;
    put(y, L, delay, g * a); put(y, R, delay, g * b);
  };
  const w = back ? Math.max(0.7, s.width) : s.width;
  side(tk.tuned.dl, 0.013, -0.85, -24 + w * 15);
  side(tk.tuned.dr, 0.021, 0.85, -24 + w * 15);
  side(tk.tuned.hl, 0.009, -0.6, -27 + s.harmony * 17);
  side(tk.tuned.hr, 0.016, 0.6, -27 + s.harmony * 17);
  const sp = back ? Math.min(1, s.space + 0.2) : s.space;
  if (sp > 0.01) {
    const send = chain(dry, biquad('hp', sr, 300), biquad('lp', sr, 7500));
    const env = envelope(dry, sr, 0.01, 0.25);
    const ref = sampleQ(env, 0.8, 0.002);
    const duck = (i) => 1 - 0.45 * Math.min(1, env[Math.min(len - 1, i)] / ref);
    const [rl, rr] = convolveStereo(send, ir[0], ir[1]);
    const rg = undb(-25 + sp * 17);
    const [dl, dr] = pingPong(dry, sr, bpm ? 30000 / bpm * (bpm < 100 ? 1 : 1.5) : 320);
    const dg = undb(-29 + sp * 17);
    for (let i = 0; i < len; i++) { const k = duck(i); L[i] += (rl[i] * rg + dl[i] * dg) * k; R[i] += (rr[i] * rg + dr[i] * dg) * k; }
  }
  return { L, R, dry };
}

export function limiter(L, R, sr, ceilDb = -1) {
  const n = L.length;
  const la = Math.round(sr * 0.004);
  const c = undb(ceilDb);
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (i > 1 && i + 2 < n) {
      // Estimation des crêtes entre échantillons.
      const ml = (9 * (L[i] + L[i + 1]) - (L[i - 1] + L[i + 2])) / 16, mr = (9 * (R[i] + R[i + 1]) - (R[i - 1] + R[i + 2])) / 16;
      p = Math.max(p, Math.abs(ml), Math.abs(mr));
    }
    need[i] = p > c ? c / p : 1;
  }
  // Minimum glissant (file monotone), relâchement, puis moyenne : jamais de dépassement.
  const mn = new Float32Array(n);
  const q = new Int32Array(n);
  let h = 0, t = 0;
  for (let i = 0; i < n + la; i++) {
    if (i < n) { while (t > h && need[q[t - 1]] >= need[i]) t--; q[t++] = i; }
    const k = i - la;
    if (k >= 0) { while (q[h] < k) h++; mn[k] = need[q[h]]; }
  }
  const rel = Math.exp(-1 / (sr * 0.09));
  let g = 1;
  for (let i = 0; i < n; i++) { g = mn[i] < g ? mn[i] : 1 - (1 - g) * rel; g = Math.min(g, mn[i]); mn[i] = g; }
  let acc = 0;
  const oL = new Float32Array(n), oR = new Float32Array(n);
  let maxGr = 0;
  for (let i = 0; i < n; i++) {
    acc += mn[i];
    if (i >= la) acc -= mn[i - la];
    const gg = acc / Math.min(i + 1, la);
    maxGr = Math.max(maxGr, -db(gg));
    oL[i] = clamp(L[i] * gg, -c, c); oR[i] = clamp(R[i] * gg, -c, c);
  }
  return { L: oL, R: oR, maxGr };
}

// Sonie mesurée uniquement là où la voix est active.
function activeLoudness(chs, mask, sr) {
  const b = loudnessBlocks(chs, sr);
  const sel = b.filter((_, i) => mask[i]);
  return gatedLoudness(sel.length > 4 ? sel : b);
}

/**
 * takes : [{ tuned, start, role }], beat : {L,R} à la même fréquence.
 * Renvoie le mix, la voix seule et l'écart de niveau appliqué.
 */
export function renderMix({ takes, beat, s, bpm, sr, len = null, targetLufs = -10.5 }) {
  let n = len ?? (beat ? beat.L.length : 0);
  if (!len) for (const t of takes) n = Math.max(n, Math.round(t.start * sr) + t.tuned.main.length + Math.round(sr * 1.5));
  const ir = makeIr(sr, 1.1 + s.space * 1.4);
  const vL = new Float32Array(n), vR = new Float32Array(n), dry = new Float32Array(n);
  // Les prises « principale » se calent toutes au même niveau.
  for (const t of takes) {
    const b = voiceBus(t, sr, s, bpm, n, ir);
    const l = gatedLoudness(loudnessBlocks([b.dry, b.dry], sr));
    const g = l > -60 ? undb(-18 - l - (t.role === 'back' ? 3 : 0)) : 0;
    for (let i = 0; i < n; i++) { vL[i] += b.L[i] * g; vR[i] += b.R[i] * g; dry[i] += b.dry[i] * g; }
  }
  const mL = new Float32Array(n), mR = new Float32Array(n);
  let gv = 1;
  if (beat) {
    const db0 = loudnessBlocks([dry, dry], sr);
    const mask = db0.map((p) => 10 * Math.log10(p + 1e-12) > -35);
    const bl = activeLoudness([beat.L.subarray(0, n), beat.R.subarray(0, n)], mask, sr);
    const vl = activeLoudness([vL, vR], mask, sr);
    gv = undb(bl - vl + 0.5 + (s.level || 0));
    // Creuse légèrement la prod sous la voix, là où se trouvent les mots.
    const env = envelope(dry, sr, 0.008, 0.18);
    const ref = sampleQ(env, 0.75, 0.002);
    const cut = biquad('bp', sr, 1900, 0.45);
    const len2 = Math.min(n, beat.L.length);
    const pL = filt(beat.L.subarray(0, len2), cut), pR = filt(beat.R.subarray(0, len2), cut);
    for (let i = 0; i < len2; i++) { const d = 0.27 * Math.min(1, env[i] / ref); mL[i] = beat.L[i] - d * pL[i]; mR[i] = beat.R[i] - d * pR[i]; }
  }
  for (let i = 0; i < n; i++) { vL[i] *= gv; vR[i] *= gv; mL[i] += vL[i]; mR[i] += vR[i]; }
  const l = lufs([mL, mR], sr);
  const g = undb(targetLufs - l);
  for (let i = 0; i < n; i++) { mL[i] *= g; mR[i] *= g; vL[i] *= g; vR[i] *= g; }
  const lim = limiter(mL, mR, sr);
  const v = limiter(vL, vR, sr);
  return { L: lim.L, R: lim.R, vL: v.L, vR: v.R, maxGr: lim.maxGr, lufs: lufs([lim.L, lim.R], sr) };
}

/** Voix brute posée sur la prod au même volume global : pour entendre la différence honnêtement. */
export function renderRaw({ takes, beat, sr, n, targetLufs = -10.5 }) {
  const L = new Float32Array(n), R = new Float32Array(n), v = new Float32Array(n);
  for (const t of takes) { const o = Math.round(t.start * sr); for (let i = Math.max(0, -o); i < t.x.length && i + o < n; i++) v[i + o] += t.x[i]; }
  const vl = lufs([v, v], sr);
  const bl = beat ? lufs([beat.L.subarray(0, n), beat.R.subarray(0, n)], sr) : -18;
  const g = vl > -65 ? undb(bl - vl) : 0;
  for (let i = 0; i < n; i++) { const b = v[i] * g; L[i] = b + (beat && i < beat.L.length ? beat.L[i] : 0); R[i] = b + (beat && i < beat.R.length ? beat.R[i] : 0); }
  const k = undb(targetLufs - lufs([L, R], sr));
  for (let i = 0; i < n; i++) { L[i] *= k; R[i] *= k; }
  return limiter(L, R, sr);
}
