// Fausse voix chantée : source glottique + formants + consonnes, avec une justesse volontairement mauvaise.
import { biquad, filt, rng, midi2hz } from '../web/dsp/core.js';

const VOY = { a: [[700, 80], [1220, 100], [2600, 140], [3300, 200]], e: [[480, 70], [1750, 100], [2500, 140], [3400, 200]], o: [[430, 70], [850, 90], [2500, 140], [3300, 200]], i: [[290, 60], [2150, 100], [2950, 150], [3500, 200]] };

/** notes : [{ midi, dur, cents, vowel, s }] ; renvoie le son et la vraie f0. */
export function chante(notes, sr, { vibrato = 25, jitter = 6, noise = 0.0008, drift = 25, seed = 1, amp = 0.25, gap = 0.09 } = {}) {
  const r = rng(seed);
  const total = notes.reduce((a, b) => a + b.dur + gap, 0.6);
  const n = Math.round(total * sr);
  const out = new Float32Array(n), f0 = new Float32Array(n);
  const segs = [];
  let t = 0.3, prev = notes[0].midi;
  for (const nt of notes) {
    const a = Math.round(t * sr), len = Math.round(nt.dur * sr);
    const src = new Float32Array(len);
    let ph = 0, jit = 0;
    const p1 = r() * 6.28;
    for (let i = 0; i < len; i++) {
      const u = i / sr;
      jit += ((r() - 0.5) * 2 - jit * 0.002) * 0.05;
      const glide = (prev - nt.midi) * Math.exp(-u / 0.035);
      const m = nt.midi + glide * 0.5 + (nt.cents + drift * Math.sin(1.7 * u + p1) + (u > 0.25 ? vibrato * Math.sin(2 * Math.PI * 5.4 * u) : 0) + jitter * jit) / 100;
      const f = midi2hz(m);
      f0[a + i] = f;
      ph += f / sr;
      const x = ph % 1;
      // Dérivée du flux glottique (Rosenberg) : fermeture brusque = attaque de chaque période.
      const g = x < 0.4 ? 0.5 * (Math.PI / 0.4) * Math.sin((Math.PI * x) / 0.4) : x < 0.56 ? -(Math.PI / 0.32) * Math.sin((Math.PI * (x - 0.4)) / 0.32) : 0;
      src[i] = g * 0.06 + (r() - 0.5) * 0.012 * (x < 0.56 ? 1 : 0.3);
    }
    const y = new Float32Array(len);
    let k = 1;
    for (const [f, bw] of VOY[nt.vowel || 'a']) { const z = filt(src, biquad('bp', sr, f, f / bw)); for (let i = 0; i < len; i++) y[i] += z[i] * k; k *= 0.62; }
    const at = sr * 0.02, rl = sr * 0.04;
    for (let i = 0; i < len; i++) out[a + i] += y[i] * Math.min(1, i / at) * Math.min(1, (len - i) / rl) * (nt.vel || 1);
    if (nt.s) {
      const m = Math.round(sr * 0.1), z = new Float32Array(m);
      for (let i = 0; i < m; i++) z[i] = (r() - 0.5) * Math.sin((Math.PI * i) / m);
      const q = filt(filt(z, biquad('hp', sr, 4500)), biquad('peak', sr, 7000, 1, 8));
      const o = a - m;
      for (let i = 0; i < m; i++) if (o + i >= 0) out[o + i] += q[i] * 0.5;
    }
    segs.push({ a: t, b: t + nt.dur, midi: nt.midi, cents: nt.cents });
    prev = nt.midi;
    t += nt.dur + gap;
  }
  let p = 0;
  for (const v of out) p = Math.max(p, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] = (out[i] / p) * amp + (r() - 0.5) * noise;
  return { x: out, f0, segs };
}
