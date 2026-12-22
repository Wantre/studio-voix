// Suivi de hauteur : YIN symétrique à deux étages + Viterbi (évite les sauts d'octave).
import { biquad, chain, clamp, quantile } from './core.js';

function decimate(x, k) {
  if (k <= 1) return Float32Array.from(x);
  const fc = 0.42 / k;
  const y = chain(x, biquad('lp', 1, fc, 0.5412), biquad('lp', 1, fc, 1.3066));
  const out = new Float32Array(Math.floor(x.length / k));
  for (let i = 0; i < out.length; i++) out[i] = y[i * k];
  return out;
}

// d(tau) centré sur c : compare deux fenêtres décalées de tau, symétriques autour de c.
function diff(x, c, W, tau) {
  const a = Math.round(c - (W + tau) / 2);
  if (a < 0 || a + W + tau >= x.length) return -1;
  let d = 0;
  let e = 1e-9;
  for (let j = a, k = a + tau, end = a + W; j < end; j++, k++) {
    const u = x[j];
    const v = x[k];
    const w = u - v;
    d += w * w;
    e += u * u + v * v;
  }
  return d / e;
}

/**
 * @returns {{hop:number, sr:number, f0:Float32Array, conf:Float32Array, level:Float32Array, floor:number}}
 * f0 = 0 quand la trame n'est pas voisée ; hop en secondes ; level en dB.
 */
export function trackPitch(x, sr, opt = {}) {
  const { fmin = 65, fmax = 950, hop = 0.005, noiseDb = null } = opt;
  const kc = Math.max(1, Math.round(sr / 8000));
  const kf = Math.max(1, Math.round(sr / 24000));
  const hp = chain(x, biquad('hp', sr, 55));
  const xc = decimate(hp, kc);
  const xf = decimate(hp, kf);
  const sc = sr / kc;
  const sf = sr / kf;
  const n = Math.max(1, Math.floor(x.length / sr / hop));

  const level = new Float32Array(n);
  const hw = Math.round(sr * 0.0125);
  for (let i = 0; i < n; i++) {
    const c = Math.round(i * hop * sr);
    let s = 0, m = 0;
    for (let j = Math.max(0, c - hw); j < Math.min(x.length, c + hw); j++) { s += hp[j] * hp[j]; m++; }
    level[i] = 10 * Math.log10(s / Math.max(1, m) + 1e-12);
  }
  // Seuil d'activité : au-dessus du bruit de fond, et pas trop loin sous les passages forts.
  const loud = quantile(level, 0.95);
  const floor = noiseDb ?? quantile(level, 0.08);
  const gate = Math.max(Math.min(floor + 7, loud - 12), loud - 42, -75);

  const Wc = Math.round(sc * 0.022);
  const tmin = Math.max(2, Math.floor(sc / fmax));
  const tmax = Math.ceil(sc / fmin);
  const nd = new Float64Array(tmax + 2);
  const frames = new Array(n);
  for (let i = 0; i < n; i++) {
    const cands = [];
    if (level[i] > gate) {
      const c = i * hop * sc;
      for (let t = tmin - 1; t <= tmax + 1; t++) {
        const v = diff(xc, c, Wc, t);
        nd[t] = v < 0 ? 1 : v;
      }
      for (let t = tmin; t <= tmax; t++) {
        if (nd[t] < 0.45 && nd[t] <= nd[t - 1] && nd[t] < nd[t + 1]) cands.push({ t, v: nd[t] });
      }
      cands.sort((a, b) => a.v + 0.03 * Math.log2(a.t) - (b.v + 0.03 * Math.log2(b.t)));
      cands.length = Math.min(cands.length, 6);
      // Affinage à 24 kHz : précision de l'ordre du cent.
      const r = sf / sc;
      const Wf = Math.round(sf * 0.022);
      const cf = i * hop * sf;
      for (const q of cands) {
        const t0 = Math.round(q.t * r);
        const span = Math.ceil(r) + 1;
        let best = 2, bt = t0;
        const vals = {};
        for (let t = t0 - span - 1; t <= t0 + span + 1; t++) {
          const v = t > 1 ? diff(xf, cf, Wf, t) : -1;
          vals[t] = v < 0 ? 1 : v;
          if (Math.abs(t - t0) <= span && vals[t] < best) { best = vals[t]; bt = t; }
        }
        const a = vals[bt - 1], b = vals[bt], d = vals[bt + 1];
        const den = a - 2 * b + d;
        const off = den > 1e-12 ? clamp((0.5 * (a - d)) / den, -0.5, 0.5) : 0;
        q.f = sf / (bt + off);
        q.v = Math.max(0, b);
      }
    }
    frames[i] = cands.filter((q) => q.f >= fmin && q.f <= fmax);
  }

  // Viterbi : état 0 = non voisé, puis un état par candidat.
  const UV = 0.24;
  const SW = 0.18;
  let prev = [0];
  let pf = [0];
  const back = new Array(n);
  for (let i = 0; i < n; i++) {
    const cs = frames[i];
    const cost = new Array(cs.length + 1);
    const bp = new Array(cs.length + 1);
    const fs = [0, ...cs.map((q) => Math.log2(q.f))];
    for (let s = 0; s <= cs.length; s++) {
      const local = s === 0 ? UV : cs[s - 1].v + 0.012 * Math.log2(1000 / cs[s - 1].f);
      let b = Infinity, bi = 0;
      for (let p = 0; p < prev.length; p++) {
        const tr = (p === 0) !== (s === 0) ? SW : s === 0 ? 0 : Math.min(1.4, 5 * Math.abs(fs[s] - pf[p]));
        if (prev[p] + tr < b) { b = prev[p] + tr; bi = p; }
      }
      cost[s] = b + local;
      bp[s] = bi;
    }
    const m = Math.min(...cost);
    prev = cost.map((v) => v - m);
    pf = fs;
    back[i] = bp;
  }
  const f0 = new Float32Array(n);
  const conf = new Float32Array(n);
  let s = prev.indexOf(Math.min(...prev));
  for (let i = n - 1; i >= 0; i--) {
    if (s > 0) { f0[i] = frames[i][s - 1].f; conf[i] = 1 - frames[i][s - 1].v; }
    s = back[i][s];
  }
  // Les îlots voisés de moins de 30 ms sont du bruit ou des consonnes.
  const minLen = Math.round(0.03 / hop);
  for (const [a, b] of voicedRuns(f0)) if (b - a < minLen) f0.fill(0, a, b);
  return { hop, sr, f0, conf, level, floor, gate };
}

export function voicedRuns(f0) {
  const runs = [];
  let a = -1;
  for (let i = 0; i <= f0.length; i++) {
    const v = i < f0.length && f0[i] > 0;
    if (v && a < 0) a = i;
    if (!v && a >= 0) { runs.push([a, i]); a = -1; }
  }
  return runs;
}

// Version légère pour l'affichage en direct (une trame).
export function livePitch(buf, sr, fmin = 70, fmax = 800) {
  const k = Math.max(1, Math.round(sr / 12000));
  const x = decimate(buf, k);
  const s = sr / k;
  let e = 0;
  for (const v of x) e += v * v;
  if (Math.sqrt(e / x.length) < 0.003) return 0;
  const W = Math.round(s * 0.025);
  const c = x.length / 2;
  const t0 = Math.floor(s / fmax), t1 = Math.ceil(s / fmin);
  let best = 1, bt = 0;
  const v = new Float64Array(t1 + 2);
  for (let t = t0 - 1; t <= t1 + 1; t++) { const d = diff(x, c, W, t); v[t] = d < 0 ? 1 : d; }
  for (let t = t0; t <= t1; t++) {
    if (v[t] <= v[t - 1] && v[t] < v[t + 1]) {
      const cost = v[t] + 0.03 * Math.log2(t / t0);
      if (cost < best) { best = cost; bt = t; }
    }
  }
  if (!bt || v[bt] > 0.2) return 0;
  const den = v[bt - 1] - 2 * v[bt] + v[bt + 1];
  return s / (bt + (den > 1e-12 ? clamp((0.5 * (v[bt - 1] - v[bt + 1])) / den, -0.5, 0.5) : 0));
}
