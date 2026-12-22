// Oreille du studio : analyse de la voix (profil) et de la prod (tonalité, tempo).
import { FFT, hann, clamp, median, quantile, mean, hz2midi, resample, chain, biquad, lufs, response, db, peak } from './core.js';
import { trackPitch, voicedRuns } from './pitch.js';
import { SCALES, forceToTune } from './tune.js';

export const NOTES_FR = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
export const NOTES_EN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (m) => NOTES_FR[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
export const keyFr = (k) => `${NOTES_FR[k.root]} ${k.mode === 'major' ? 'majeur' : 'mineur'}`;
export const keyEn = (k) => `${NOTES_EN[k.root]}${k.mode === 'major' ? ' major' : 'm'}`;

// ---------- Spectre moyen par tiers d'octave ----------
export const BANDS = [80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000];
export function bandSpectrum(x, sr, keep = null) {
  const N = 4096;
  const hop = N / 2;
  const fft = FFT.get(N);
  const w = hann(N);
  const P = new Float64Array(N / 2);
  let cnt = 0;
  for (let s = 0; s + N <= x.length; s += hop) {
    if (keep && !keep((s + N / 2) / sr)) continue;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[s + i] * w[i];
    fft.transform(re, im);
    for (let k = 0; k < N / 2; k++) P[k] += re[k] * re[k] + im[k] * im[k];
    cnt++;
  }
  const bw = sr / N;
  return BANDS.map((f) => {
    const a = f / 1.1225, b = f * 1.1225;
    let s = 0;
    for (let k = Math.max(1, Math.floor(a / bw)); k <= Math.min(N / 2 - 1, Math.ceil(b / bw)); k++) {
      const ov = Math.min(b, (k + 0.5) * bw) - Math.max(a, (k - 0.5) * bw);
      if (ov > 0) s += (P[k] * ov) / bw;
    }
    return 10 * Math.log10(s / Math.max(1, cnt) / (N * N) + 1e-14);
  });
}

// Spectre moyen de la parole (Byrne et al., 1994), éclairci comme une voix rap mixée.
const SPEECH = [43.5, 54.4, 57.7, 56.8, 60.2, 60.3, 59.0, 62.1, 62.1, 60.5, 56.8, 53.7, 53.0, 52.0, 48.7, 48.1, 46.8, 45.6, 44.5, 44.3, 43.7, 43.4, 41.3, 40.7];
const POLISH = [0, 0, 0, -1, -2, -3, -3.5, -3.5, -3, -2, -1, 0, 0.5, 1.5, 3, 4, 5, 5.5, 6, 6, 6.5, 7, 7, 6];
export const TARGET = SPEECH.map((v, i) => v + POLISH[i]);

/** Accorde un égaliseur simple (5 gestes) pour amener la voix vers la cible. */
export function fitEq(spec, noiseSpec, f0med, sr) {
  const from = BANDS.findIndex((f) => f >= Math.max(110, f0med * 1.25));
  const mid = BANDS.map((f, i) => (f >= 300 && f <= 3200 ? i : -1)).filter((i) => i >= 0);
  const off = mean(mid.map((i) => TARGET[i] - spec[i]));
  let diff = spec.map((v, i) => (i < from ? 0 : TARGET[i] - off - v));
  diff = diff.map((v, i) => (i <= from ? v : 0.25 * diff[i - 1] + 0.5 * v + 0.25 * (diff[i + 1] ?? v)));
  // On ne remonte pas les aigus d'un micro noyé dans le souffle.
  if (noiseSpec) diff = diff.map((v, i) => Math.min(v, Math.max(0, spec[i] - noiseSpec[i] - 6)));

  const take = (f0, f1, q, sign, max, scale = 0.8) => {
    let bi = -1, bv = 0;
    BANDS.forEach((f, i) => { if (f >= f0 && f <= f1 && i >= from) { const v = sign ? diff[i] * sign : Math.abs(diff[i]); if (v > bv) { bv = v; bi = i; } } });
    if (bi < 0 || bv < 0.8) return { f: Math.round(Math.sqrt(f0 * f1)), g: 0, q };
    const g = clamp(diff[bi] * scale, -max, max);
    const c = biquad('peak', sr, BANDS[bi], q, g);
    diff = diff.map((v, i) => v - response(c, sr, BANDS[i]));
    return { f: BANDS[bi], g: Math.round(g * 10) / 10, q };
  };
  const mud = take(160, 450, 1.1, -1, 6);
  const box = take(500, 1300, 1.6, -1, 4, 0.7);
  const presence = take(2000, 5500, 0.9, 0, 4.5, 0.65);
  const hi = BANDS.map((f, i) => (f >= 8000 && f <= 13000 ? diff[i] : null)).filter((v) => v !== null);
  const air = { f: 9000, g: Math.round(clamp(mean(hi) * 0.6, -4, 4.5) * 10) / 10 };
  return { mud, box, presence, air };
}

// ---------- Profil vocal à partir des exercices ----------
/** ex : { silence, parle, tenue, sirene, repete:{x,targets}, rap, chante } en Float32Array au même sr. */
export function voiceProfile(ex, sr) {
  const cat = (...a) => { const n = a.reduce((s, v) => s + (v ? v.length : 0), 0); const o = new Float32Array(n); let p = 0; for (const v of a) if (v) { o.set(v, p); p += v.length; } return o; };
  const noiseCut = ex.silence ? ex.silence.subarray(Math.round(sr * 0.3), Math.max(Math.round(sr * 0.5), ex.silence.length - Math.round(sr * 0.2))) : null;
  let noiseDb = null;
  if (noiseCut) {
    const t = trackPitch(noiseCut, sr);
    noiseDb = quantile(t.level, 0.6);
  }
  const an = {};
  for (const k of ['parle', 'tenue', 'sirene', 'repete', 'rap', 'chante']) {
    const x = k === 'repete' ? ex.repete?.x : ex[k];
    if (x) an[k] = trackPitch(x, sr, { noiseDb });
  }
  const pitches = (t) => (t ? [...t.f0].filter((f) => f > 0).map(hz2midi) : []);

  // Tessiture : les extrêmes de la sirène, la zone de confort dans ce qui est chanté librement.
  const all = [...pitches(an.sirene), ...pitches(an.chante), ...pitches(an.tenue), ...pitches(an.rap)];
  const comf = [...pitches(an.tenue), ...pitches(an.chante), ...pitches(an.repete)];
  const low = quantile(all, 0.02), high = quantile(all, 0.985);
  const center = comf.length ? median(comf) : median(all);
  const spoken = median(pitches(an.parle));

  // Stabilité sur la note tenue.
  let wobble = 30, driftC = 0;
  if (an.tenue) {
    const runs = voicedRuns(an.tenue.f0).sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
    if (runs.length) {
      const [a, b] = runs[0];
      const p = [...an.tenue.f0.subarray(a, b)].map(hz2midi).slice(20, -20);
      if (p.length > 60) {
        const m = median(p);
        wobble = median(p.map((v) => Math.abs(v - m))) * 148;
        driftC = (median(p.slice(-40)) - median(p.slice(0, 40))) * 100;
      }
    }
  }
  // Justesse sur les notes à répéter (octave libre).
  let accuracy = null, bias = 0;
  const perNote = [];
  if (an.repete && ex.repete.targets) {
    for (const tg of ex.repete.targets) {
      const a = Math.round(tg.t0 / an.repete.hop), b = Math.round(tg.t1 / an.repete.hop);
      const p = [...an.repete.f0.subarray(a, b)].filter((f) => f > 0).map(hz2midi);
      if (p.length < 25) { perNote.push(null); continue; }
      let d = median(p.slice(Math.floor(p.length * 0.25))) - tg.midi;
      d -= 12 * Math.round(d / 12);
      perNote.push(Math.round(d * 100));
    }
    const ok = perNote.filter((v) => v !== null);
    if (ok.length) { accuracy = mean(ok.map(Math.abs)); bias = median(ok); }
  }

  // Timbre, sifflantes, dynamique : sur la voix « utile » uniquement.
  const voice = cat(ex.rap, ex.chante, ex.parle);
  const vt = trackPitch(voice, sr, { noiseDb });
  const isV = (t) => vt.f0[Math.round(t / vt.hop)] > 0;
  const isS = (t) => { const i = Math.round(t / vt.hop); return !vt.f0[i] && vt.level[i] > vt.gate; };
  const spec = bandSpectrum(voice, sr, isV);
  const noiseSpec = noiseCut && noiseCut.length > 8192 ? bandSpectrum(noiseCut, sr) : null;
  const f0med = 440 * Math.pow(2, (median(pitches(an.rap ?? an.parle ?? an.chante)) - 69) / 12) || 130;
  const eq = fitEq(spec, noiseSpec, f0med, sr);

  const sib = bandSpectrum(voice, sr, isS);
  let si = BANDS.indexOf(5000);
  for (let i = BANDS.indexOf(4000); i <= BANDS.indexOf(10000); i++) if (sib[i] > sib[si]) si = i;
  const presenceLevel = mean([12, 13, 14, 15, 16].map((i) => spec[i]));
  const sibilance = sib[si] - presenceLevel;

  const act = [...vt.level].filter((l) => l > vt.gate);
  const phrase = [];
  const step = Math.round(0.4 / vt.hop);
  for (let i = 0; i + step < vt.level.length; i += step) { const s = [...vt.level.subarray(i, i + step)].filter((l) => l > vt.gate); if (s.length > step * 0.4) phrase.push(10 * Math.log10(mean(s.map((l) => Math.pow(10, l / 10))))); }
  const dynamics = phrase.length ? quantile(phrase, 0.9) - quantile(phrase, 0.1) : 8;
  const level = act.length ? 10 * Math.log10(mean(act.map((l) => Math.pow(10, l / 10)))) : -30;
  const noise = noiseDb ?? vt.floor;

  return {
    sr, low, high, center, spoken, f0med,
    wobble: Math.round(wobble), drift: Math.round(driftC),
    accuracy: accuracy === null ? null : Math.round(accuracy), bias: Math.round(bias), perNote,
    noise: Math.round(noise), snr: Math.round(level - noise), level: Math.round(level),
    dynamics: Math.round(dynamics * 10) / 10, sibFreq: BANDS[si], sibilance: Math.round(sibilance * 10) / 10,
    spec, noiseSpec, eq, bestKeys: bestKeys(center, low, high),
  };
}

// Les mélodies rap tournent autour de la tierce/quarte au-dessus de la tonique :
// on place la tonique pour que cette zone tombe pile dans le confort.
export function bestKeys(center, low, high) {
  const out = [];
  for (let root = 0; root < 12; root++) {
    let best = -99;
    for (let t = root; t < 90; t += 12) {
      const miss = Math.max(0, low + 1 - (t - 2)) + Math.max(0, t + 12 - (high - 1));
      best = Math.max(best, -Math.abs(t + 4 - center) - 0.8 * miss);
    }
    out.push({ root, mode: 'minor', score: Math.round(best * 100) / 100 });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------- Réglages de départ, déduits du profil ----------
export function deriveSettings(p) {
  const err = p.accuracy ?? 45;
  // Plus on est à côté ou instable, plus la correction doit être franche.
  const force = Math.round(clamp(42 + (err - 15) * 0.55 + (p.wobble - 15) * 0.35, 45, 88));
  return {
    force,
    formant: 1,
    tone: 0,
    space: 0.38,
    width: 0.45,
    harmony: 0,
    level: 0,
    nudge: 0,
    denoise: clamp((48 - p.snr) / 30, 0, 1),
    hpf: Math.round(clamp(p.f0med * 0.68, 70, 160)),
    eq: p.eq,
    deess: { f: p.sibFreq, amount: Math.round(clamp(3 + (p.sibilance + 4) * 0.7, 2, 8) * 10) / 10 },
    comp: { ratio: p.dynamics > 10 ? 4 : 3, gr: Math.round(clamp(3 + p.dynamics * 0.3, 4, 8) * 10) / 10 },
    ride: clamp(p.dynamics / 14, 0.3, 0.9),
  };
}

// ---------- Contrôle immédiat d'une prise ----------
export function checkTake(x, sr, noiseDb = null) {
  const t = trackPitch(x, sr, { noiseDb });
  const pk = db(peak(x));
  let clip = 0;
  for (let i = 1; i < x.length; i++) if (Math.abs(x[i]) > 0.985 && Math.abs(x[i - 1]) > 0.985) clip++;
  let voiced = 0;
  for (const f of t.f0) if (f) voiced++;
  const act = [...t.level].filter((l) => l > t.gate);
  return { peak: Math.round(pk * 10) / 10, clip, voiced: voiced * t.hop, active: act.length * t.hop, level: act.length ? Math.round(mean(act)) : -90 };
}

// ---------- Prod : tonalité ----------
const KP = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};
const corr = (a, b) => {
  const ma = mean(a), mb = mean(b);
  let s = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { const u = a[i] - ma, v = b[i] - mb; s += u * v; x += u * u; y += v * v; }
  return s / Math.sqrt(x * y + 1e-12);
};

/** Chroma au fil du temps, corrigée de l'accordage de la prod. */
export function chromagram(mono, sr) {
  const target = 11025;
  const x = resample(mono, sr / target);
  const N = 4096, hop = 2048;
  const fft = FFT.get(N);
  const w = hann(N);
  const peaks = [];
  for (let s = 0; s + N <= x.length; s += hop) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[s + i] * w[i];
    fft.transform(re, im);
    const mag = new Float64Array(N / 2);
    for (let k = 0; k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
    const fr = [];
    const kmax = Math.floor((2200 / target) * N);
    // Seuil local : on garde les pics harmoniques, pas le bruit des percussions.
    for (let k = Math.ceil((38 / target) * N); k < kmax; k++) {
      if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) {
        let loc = 0, c = 0;
        for (let j = Math.max(1, k - 12); j <= Math.min(N / 2 - 1, k + 12); j++) { loc += mag[j]; c++; }
        if (mag[k] < 2 * (loc / c)) continue;
        const a = Math.log(mag[k - 1] + 1e-9), b = Math.log(mag[k] + 1e-9), d = Math.log(mag[k + 1] + 1e-9);
        const o = (0.5 * (a - d)) / (a - 2 * b + d);
        fr.push([((k + o) * target) / N, Math.sqrt(mag[k])]);
      }
    }
    peaks.push(fr);
  }
  // Accordage global (certaines prods ne sont pas à 440 Hz).
  let cx = 0, cy = 0;
  for (const fr of peaks) for (const [f, m] of fr) { if (f < 110) continue; const p = hz2midi(f); const a = 2 * Math.PI * (p - Math.round(p)); cx += m * Math.cos(a); cy += m * Math.sin(a); }
  const tuning = (Math.atan2(cy, cx) / (2 * Math.PI)) * 100;
  const chroma = peaks.map((fr) => {
    const c = new Float32Array(12);
    for (const [f, m] of fr) {
      const p = hz2midi(f) - tuning / 100;
      const q = Math.round(p);
      const w2 = Math.exp(-0.5 * Math.pow((p - q) / 0.22, 2)) * (f < 90 ? 0.8 : f > 1200 ? 0.5 : 1);
      c[((q % 12) + 12) % 12] += m * w2;
    }
    return c;
  });
  const bass = new Float32Array(12);
  for (const fr of peaks) { let b = null; for (const q of fr) if (q[0] < 180 && (!b || q[1] > b[1])) b = q; if (b) bass[((Math.round(hz2midi(b[0]) - tuning / 100) % 12) + 12) % 12] += b[1]; }
  return { hop: hop / target, tuning, frames: chroma, bass };
}

export class Chroma {
  constructor(data) {
    this.hop = data.hop;
    // Moyenne glissante (~0,75 s) normalisée : quelles notes joue la prod à cet instant ?
    this.frames = data.frames.map((_, i) => {
      const c = new Float32Array(12);
      for (let j = Math.max(0, i - 2); j <= Math.min(data.frames.length - 1, i + 2); j++) for (let k = 0; k < 12; k++) c[k] += data.frames[j][k];
      const m = Math.max(...c, 1e-6);
      return c.map((v) => v / m);
    });
  }
  at(t) { return this.frames.length ? this.frames[clamp(Math.round(t / this.hop), 0, this.frames.length - 1)] : null; }
}

export function detectKey(cg) {
  const tot = new Float32Array(12);
  for (const f of cg.frames) { const s = f.reduce((a, b) => a + b, 1e-9); for (let k = 0; k < 12; k++) tot[k] += f[k] / Math.sqrt(s); }
  const bs = cg.bass.reduce((a, b) => a + b, 1e-9);
  const res = [];
  for (const mode of ['minor', 'major']) {
    for (let r = 0; r < 12; r++) {
      const prof = KP[mode].map((_, i) => KP[mode][(i - r + 12) % 12]);
      const inScale = SCALES[mode].reduce((s, d) => s + tot[(d + r) % 12], 0) / tot.reduce((a, b) => a + b, 1e-9);
      // En rap la basse tombe surtout sur la tonique, et le mineur domine.
      res.push({ root: r, mode, score: corr(Array.from(tot), prof) + 1.2 * inScale + 0.35 * (cg.bass[r] / bs) + (mode === 'minor' ? 0.16 : 0) });
    }
  }
  res.sort((a, b) => b.score - a.score);
  const best = res[0];
  const same = (k) => SCALES[k.mode].map((d) => (d + k.root) % 12).sort((a, b) => a - b).join();
  const rival = res.find((k) => same(k) !== same(best));
  const key = { root: best.root, mode: best.mode, tuning: Math.round(cg.tuning) };
  // Septième haussée (gamme mineure harmonique) quand la prod la joue vraiment.
  if (key.mode === 'minor' && tot[(key.root + 11) % 12] > 1.5 * tot[(key.root + 10) % 12]) key.mode = 'harmonic';
  return { key, sure: clamp((best.score - rival.score) / 0.12, 0, 1), alternatives: res.slice(1, 4).map(({ root, mode }) => ({ root, mode, tuning: key.tuning })) };
}

// ---------- Prod : tempo ----------
export function detectTempo(mono, sr) {
  const target = 11025;
  const x = resample(mono, sr / target);
  const N = 512, hop = 110;
  const fft = FFT.get(N);
  const w = hann(N);
  const rate = target / hop;
  const nf = Math.floor((x.length - N) / hop);
  if (nf < rate * 4) return { bpm: 0, beat0: 0 };
  const on = new Float64Array(nf);
  let prev = new Float64Array(N / 2);
  for (let i = 0; i < nf; i++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let j = 0; j < N; j++) re[j] = x[i * hop + j] * w[j];
    fft.transform(re, im);
    const cur = new Float64Array(N / 2);
    let s = 0;
    for (let k = 1; k < N / 2; k++) { cur[k] = Math.log1p(30 * Math.hypot(re[k], im[k])); const d = cur[k] - prev[k]; if (d > 0) s += k < 8 ? d * 3 : d; }
    on[i] = s;
    prev = cur;
  }
  // Centrage local.
  const W = Math.round(rate * 0.4);
  const env = new Float64Array(nf);
  let acc = 0;
  for (let i = 0; i < Math.min(W, nf); i++) acc += on[i];
  for (let i = 0; i < nf; i++) {
    if (i + W < nf) acc += on[i + W];
    if (i - W - 1 >= 0) acc -= on[i - W - 1];
    env[i] = Math.max(0, on[i] - acc / (2 * W + 1));
  }
  const score = (bpm) => {
    const T = (60 / bpm) * rate;
    let best = 0, bp = 0;
    for (let ph = 0; ph < 24; ph++) {
      let s = 0, c = 0;
      for (let t = (ph / 24) * T; t < nf - 1; t += T) { const i = Math.floor(t); const f = t - i; s += env[i] * (1 - f) + env[i + 1] * f; c++; }
      s /= c;
      if (s > best) { best = s; bp = ((ph / 24) * T) / rate; }
    }
    return [best, bp];
  };
  const ac = (lag) => { const l0 = Math.floor(lag), fr = lag - l0; let s = 0; for (let i = 0; i + l0 + 1 < nf; i++) s += env[i] * (env[i + l0] * (1 - fr) + env[i + l0 + 1] * fr); return s / (nf - l0); };
  let m1 = 0;
  for (const v of env) m1 += v / nf;
  const z = (lag) => (lag < nf * 0.8 ? Math.max(0, ac(lag) - m1 * m1) : 0);
  let best = { v: -1, bpm: 0 };
  for (let bpm = 62; bpm <= 190; bpm += 0.5) {
    const T = (60 / bpm) * rate;
    const near = (k) => Math.max(z(k * T - 1), z(k * T), z(k * T + 1));
    const v = (0.7 * near(1) + 0.7 * near(2) + 1.2 * near(4) + 1.4 * near(8)) * Math.exp(-0.5 * Math.pow(Math.log2(bpm / 125) / 0.7, 2));
    if (v > best.v) best = { v, bpm };
  }
  let fine = { v: -1 };
  for (let d = -0.8; d <= 0.8; d += 0.02) { const [v, p] = score(best.bpm + d); if (v > fine.v) fine = { v, bpm: best.bpm + d, p }; }
  const r = Math.abs(fine.bpm - Math.round(fine.bpm)) < 0.13 ? Math.round(fine.bpm) : Math.round(fine.bpm * 10) / 10;
  return { bpm: r, beat0: fine.p + N / 2 / target };
}

export function analyzeBeat(L, R, sr) {
  const mono = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) mono[i] = 0.5 * (L[i] + R[i]);
  const cg = chromagram(mono, sr);
  return { ...detectKey(cg), ...detectTempo(mono, sr), lufs: Math.round(lufs([L, R], sr) * 10) / 10, dur: L.length / sr, chroma: cg };
}

/** De combien de demi-tons bouger la prod pour qu'elle tombe dans la zone de confort. */
export function fitBeat(key, prof) {
  const rank = bestKeys(prof.center, prof.low, prof.high);
  const minorRoot = key.mode === 'major' ? (key.root + 9) % 12 : key.root;
  const score = (r) => rank.find((k) => k.root === ((r % 12) + 12) % 12).score;
  let best = { shift: 0, s: score(minorRoot) };
  for (const d of [-1, 1, -2, 2]) { const s = score(minorRoot + d) - 0.8 * Math.abs(d); if (s > best.s + 0.7) best = { shift: d, s }; }
  const gap = rank[0].score - score(minorRoot);
  return { shift: best.shift, fit: gap < 2 ? 'top' : gap < 4 ? 'ok' : 'loin' };
}

// ---------- Fiche à recopier dans FL Studio ----------
export function flSheet(s, key, bpm, prof) {
  const f = s.force;
  const t = forceToTune(f);
  const tone = s.tone || 0;
  const retune = Math.round(f >= 98 ? 0 : 70 * Math.pow(1 - f / 100, 1.35));
  const type = prof && prof.center < 50 ? 'Low Male' : prof && prof.center > 66 ? 'Soprano' : 'Alto/Tenor';
  const hz = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')} kHz` : `${v} Hz`);
  const g = (v) => `${v > 0 ? '+' : ''}${(Math.round(v * 10) / 10).toString().replace('.', ',')} dB`;
  const beatMs = bpm ? 60000 / bpm : 420;
  const en = `${NOTES_EN[key.root]} ${key.mode === 'major' ? 'Major' : key.mode === 'harmonic' ? 'Minor (harmonic : active la 7e haussée, coupe la 7e normale)' : 'Minor'}`;
  return [
    { titre: '1. Auto-Tune Pro', note: 'Toujours en premier sur la piste voix.', lignes: [
      ['Input Type', type], ['Key / Scale', en], ['Retune Speed', String(retune)],
      ['Humanize', String(Math.round((1 - t.flatten) * 35))], ['Flex-Tune', String(f < 60 ? Math.round((60 - f) * 0.7) : 0)],
      ['Natural Vibrato', '0'], ['Formant', s.formant === 1 ? 'activé' : `activé, Throat ${Math.round(100 / s.formant)}`],
      ...(Math.abs(key.tuning || 0) > 6 ? [['Detune (accordage de la prod)', `${key.tuning > 0 ? '+' : ''}${key.tuning} cents`]] : []),
    ] },
    { titre: '2. Fruity Parametric EQ 2', note: 'Nettoie avant de compresser.', lignes: [
      ['Coupe-bas (High pass, pente raide)', hz(s.hpf)],
      ...(s.eq.mud.g ? [['Boue', `${hz(s.eq.mud.f)}, ${g(s.eq.mud.g)}, largeur moyenne`]] : []),
      ...(s.eq.box.g ? [['Son de boîte', `${hz(s.eq.box.f)}, ${g(s.eq.box.g)}, largeur étroite`]] : []),
    ] },
    { titre: '3. Fruity Compressor', note: `Baisse le Threshold jusqu’à lire environ ${Math.round(s.comp.gr)} dB de réduction sur les mots forts.`, lignes: [
      ['Ratio', `${s.comp.ratio}:1`], ['Attack', '5 ms'], ['Release', '90 ms'], ['Type', 'Medium'],
    ] },
    { titre: '4. Dé-esseur (Maximus, bande High)', note: 'Seulement si les « s » piquent.', lignes: [
      ['Fréquence', `à partir de ${hz(Math.round(s.deess.f * 0.75 / 100) * 100)}`], ['Réduction max', `${String(Math.round(s.deess.amount)).replace('.', ',')} dB`],
    ] },
    { titre: '5. Fruity Parametric EQ 2 (couleur)', note: 'Un deuxième, après la compression.', lignes: [
      ['Présence', `${hz(s.eq.presence.f)}, ${g(s.eq.presence.g + tone * 2.5)}, large`], ['Air (High shelf)', `${hz(s.eq.air.f)}, ${g(s.eq.air.g + tone * 3.5)}`],
    ] },
    { titre: '6. Envois (pistes séparées)', note: 'Garde la voix sèche au centre, dose avec les envois.', lignes: [
      ['Fruity Reeverb 2', `Decay ${(1.1 + s.space * 1.4).toFixed(1).replace('.', ',')} s, Low cut 300 Hz, High cut 8 kHz, envoi ${Math.round(8 + s.space * 26)} %`],
      ['Fruity Delay 3', `${Math.round(beatMs / 2)} ms (1/8), Feedback 30 %, envoi ${Math.round(4 + s.space * 18)} %`],
      ['Doubles', s.width < 0.1 ? 'aucun' : `2 prises en plus, une à gauche, une à droite, ${Math.round(-22 + s.width * 12)} dB sous la voix`],
    ] },
  ];
}
