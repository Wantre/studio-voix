// Nettoyage de voix (respirations, bruit de fond, silences) et outils créatifs :
// fredonner → mélodie, beatbox → batterie, étirement sans changer la hauteur.
import { biquad, chain, clamp, quantile, undb, resample } from './core.js';
import { trackPitch } from './pitch.js';
import { chooseNotes } from './tune.js';
import { denoise } from './mix.js';

/** Bruit de fond pris dans les moments les plus calmes de la prise : plus besoin d'enregistrer un silence. */
export function autoNoise(x, sr) {
  const B = 4096, n = Math.floor(x.length / B), e = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * B; j < (i + 1) * B; j++) s += x[j] * x[j]; if (s / B > 1e-12) e.push([s, i]); }
  if (e.length < 4) return null;
  e.sort((a, b) => a[0] - b[0]);
  const loud = e[Math.floor(e.length * 0.9)][0];
  const keep = e.slice(0, Math.max(2, Math.min(Math.ceil(sr / B), Math.ceil(n * 0.08)))).filter((q) => q[0] < loud * 0.02);
  if (!keep.length) return null;
  const o = new Float32Array(Math.max(2, keep.length) * B);
  for (let k = 0; k < Math.max(2, keep.length); k++) { const i = keep[k % keep.length][1] * B; o.set(x.subarray(i, i + B), k * B); }
  return o;
}

/**
 * Respirations : passages sans note, nettement sous la voix, assez longs, et qui ne sont pas des « s » ou « ch ».
 * sens 0..1 : plus haut = attrape aussi les respirations fortes.
 */
export function findBreaths(x, sr, sens = 0.4, track = trackPitch(x, sr)) {
  const { f0, level, hop, floor } = track;
  const n = f0.length;
  const act = [...level].filter((l, i) => f0[i]);
  if (act.length < 20) return [];
  const loud = quantile(act, 0.75);
  const thr = loud - 25 + sens * 13;
  // Part d'aigu : une sifflante est presque tout entière au-dessus de 4,5 kHz.
  const hi = chain(x, biquad('hp', sr, 4500), biquad('hp', sr, 4500));
  const wide = chain(x, biquad('hp', sr, 450));
  const hw = Math.round(sr * 0.012);
  const pow = (y, i) => { const c = Math.round(i * hop * sr); let s = 0; for (let j = Math.max(0, c - hw); j < Math.min(y.length, c + hw); j++) s += y[j] * y[j]; return s; };
  const mark = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (f0[i] || level[i] > thr || level[i] < floor + 3) continue;
    const r = pow(hi, i) / (pow(wide, i) + 1e-12);
    if (r > 0.72 && level[i] > loud - 24) continue;
    mark[i] = 1;
  }
  // Bouche les petits trous, puis ne garde que les passages d'au moins 150 ms.
  let last = -99;
  for (let i = 0; i < n; i++) if (mark[i]) { if (i - last > 1 && i - last <= 8) { let ok = true; for (let k = last + 1; k < i; k++) if (f0[k] || level[k] > thr + 3) ok = false; if (ok) mark.fill(1, last, i); } last = i; }
  const out = [];
  for (let i = 0, a = -1; i <= n; i++) { if (i < n && mark[i]) { if (a < 0) a = i; } else if (a >= 0) { if ((i - a) * hop >= 0.15) out.push([a * hop, i * hop]); a = -1; } }
  return out;
}

/** opt : { breath 0..1, sens 0..1, noise 0..1, gate 0..1 } */
export function cleanVoice(x, sr, opt) {
  const noise = opt.noise > 0.02 ? autoNoise(x, sr) : null;
  const y = noise ? denoise(x, noise, sr, opt.noise * 1.45) : Float32Array.from(x);
  const track = trackPitch(x, sr);
  const br = opt.breath > 0.02 ? findBreaths(x, sr, opt.sens ?? 0.4, track) : [];
  const n = track.f0.length, g = new Float32Array(n + 1);
  const act = [...track.level].filter((l, i) => track.f0[i]);
  const loud = act.length ? quantile(act, 0.75) : -20;
  const gate = Math.max(track.floor + 6, loud - 38);
  let hold = 0;
  for (let i = 0; i < n; i++) {
    const on = track.f0[i] || track.level[i] > gate || track.level[Math.min(n - 1, i + 4)] > gate;
    hold = on ? 24 : hold - 1;
    g[i] = hold > 0 ? 0 : -36 * (opt.gate || 0);
  }
  const cut = -10 - 50 * opt.breath;
  for (const [a, b] of br) for (let i = Math.round(a / track.hop); i < Math.round(b / track.hop); i++) g[i] = Math.min(g[i], cut);
  g[n] = g[n - 1];
  // Pentes courtes en gain : descend vite, remonte avant l'attaque du mot.
  const lin = g.map(undb), sm = lin.slice();
  for (let i = 1; i <= n; i++) sm[i] = Math.min(lin[i], sm[i - 1] + 0.34);
  for (let i = n - 1; i >= 0; i--) sm[i] = Math.max(sm[i], sm[i + 1] - 0.34, 0);
  for (let i = 0; i < y.length; i++) { const u = i / sr / track.hop, k = Math.min(n - 1, Math.floor(u)); y[i] *= sm[k] + (sm[k + 1] - sm[k]) * (u - k); }
  return { y, breaths: br };
}

/** Fredonner → notes. Renvoie [{ t, d, n, v }] en secondes. */
export function humToNotes(x, sr, key) {
  const t = trackPitch(x, sr);
  const { notes } = chooseNotes(t, key, { stick: 14 });
  const out = [], top = quantile(t.level, 0.97);
  for (let i = 0, a = -1; i <= notes.length; i++) {
    const v = i < notes.length ? notes[i] : 0;
    // Une syllabe répétée sur la même note se voit au creux de volume.
    const dip = a >= 0 && v && i - a > 16 && t.level[i] > t.level[i - 5] + 7;
    if (a >= 0 && (v !== notes[a] || dip)) {
      const d = (i - a) * t.hop;
      if (d > 0.07) out.push({ t: a * t.hop, d, n: notes[a], v: clamp(1 + (Math.max(...t.level.subarray(a, i)) - top) / 30, 0.35, 1) });
      a = -1;
    }
    if (v && a < 0) a = i;
  }
  return out;
}

/** Beatbox → coups. Renvoie [{ t, pad:'kick'|'snare'|'hat', v }]. */
export function beatboxToHits(x, sr) {
  const lo = chain(x, biquad('lp', sr, 180), biquad('lp', sr, 180)), hi = chain(x, biquad('hp', sr, 5000), biquad('hp', sr, 5000));
  const h = Math.round(sr * 0.005), n = Math.floor(x.length / h);
  const env = (y) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = i * h; j < (i + 1) * h; j++) s += y[j] * y[j]; o[i] = Math.sqrt(s / h); } return o; };
  const E = env(x), L = env(lo), H = env(hi);
  const top = quantile(E, 0.98), out = [];
  let last = -99;
  for (let i = 3; i < n - 14; i++) {
    const before = Math.max(E[i - 3], E[i - 2]) + top * 0.02;
    if (E[i] > top * 0.14 && E[i] > before * 2 && i - last > 14) {
      let e = 0, l = 0, hh = 0, pk = 0;
      for (let k = i; k < i + 12; k++) { e += E[k] ** 2; l += L[k] ** 2; hh += H[k] ** 2; pk = Math.max(pk, E[k]); }
      out.push({ t: (i * h) / sr, l: l / e, h: hh / e, v: clamp(pk / top, 0.3, 1) });
      last = i;
    }
  }
  return out.map((q) => ({ t: q.t, v: q.v, pad: q.l > 0.42 ? 'kick' : q.h > 0.5 ? 'hat' : 'snare' }));
}

/** WSOLA : change la durée sans changer la hauteur. k > 1 = plus long. */
export function stretch(chs, sr, k) {
  if (Math.abs(k - 1) < 1e-4) return chs.map((c) => c.slice());
  const W = Math.round(sr * 0.046) & ~1, H = W >> 1, S = Math.round(sr * 0.011);
  const n = Math.floor(chs[0].length * k), mono = new Float32Array(chs[0].length);
  for (const c of chs) for (let i = 0; i < mono.length; i++) mono[i] += c[i];
  const win = Float32Array.from({ length: W }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / W));
  const out = chs.map(() => new Float32Array(n + W));
  let prev = 0;
  for (let o = 0; o < n; o += H) {
    const ideal = Math.round(o / k);
    let best = ideal;
    if (o) {
      const ref = prev + H; // la suite naturelle du grain précédent
      let bv = -Infinity;
      const seek = (from, to, step, sub) => {
        for (let p = from; p <= to; p += step) {
          if (p < 0 || p + W >= mono.length || ref + W >= mono.length) continue;
          let c = 0, e = 1e-9;
          for (let i = 0; i < W; i += sub) { c += mono[p + i] * mono[ref + i]; e += mono[p + i] ** 2; }
          const s = c / Math.sqrt(e);
          if (s > bv) { bv = s; best = p; }
        }
      };
      seek(ideal - S, ideal + S, 4, 8);
      bv = -Infinity;
      seek(best - 4, best + 4, 1, 3);
    }
    for (let c = 0; c < chs.length; c++) for (let i = 0; i < W; i++) { const q = best + i; if (q >= 0 && q < mono.length) out[c][o + i] += chs[c][q] * (o ? win[i] : i < H ? 1 : win[i]); }
    prev = best;
  }
  return out.map((c) => c.subarray(0, n).slice());
}
export function transpose(chs, sr, semis) {
  const r = Math.pow(2, semis / 12);
  return stretch(chs, sr, r).map((c) => resample(c, r));
}

/** Attaques d'un son, pour le découper en pads façon MPC. */
export function slices(x, sr, max = 16) {
  const h = Math.round(sr * 0.006), n = Math.floor(x.length / h), hp = chain(x, biquad('hp', sr, 120));
  const E = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * h; j < (i + 1) * h; j++) s += hp[j] * hp[j]; E[i] = Math.log(s / h + 1e-7); }
  const c = [];
  for (let i = 4; i < n; i++) { const d = E[i] - (E[i - 2] + E[i - 3] + E[i - 4]) / 3; if (d > 0.7) c.push([d, i]); }
  c.sort((a, b) => b[0] - a[0]);
  const pick = [0];
  for (const [, i] of c) { if (pick.length >= max) break; if (pick.every((p) => Math.abs(p - i) > 14)) pick.push(i); }
  return pick.sort((a, b) => a - b).map((i) => Math.max(0, i * h - Math.round(sr * 0.003)) / sr);
}
