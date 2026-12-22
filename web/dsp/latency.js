// Mesure du retard casque + micro : on joue des « bips » montants et on cherche où ils reviennent.
import { FFT } from './core.js';

const TIMES = [0, 0.37, 0.81, 1.13, 1.64, 1.97];
const LEN = 0.045;

export function chirps(sr) {
  const n = Math.round(sr * 2.2), o = new Float32Array(n), m = Math.round(sr * LEN);
  for (const t of TIMES) {
    const a = Math.round(t * sr);
    for (let i = 0; i < m; i++) { const u = i / sr; o[a + i] += 0.6 * Math.sin(2 * Math.PI * (900 * u + ((5200 - 900) / (2 * LEN)) * u * u)) * Math.sin((Math.PI * i) / m); }
  }
  return o;
}

/** rec : enregistrement démarré à l'instant exact où les bips partent. Retard en secondes. */
export function findLatency(rec, sr, max = 0.9) {
  const ref = chirps(sr);
  const N = 1 << Math.ceil(Math.log2(rec.length + ref.length));
  const fft = FFT.get(N);
  const ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
  ar.set(rec); br.set(ref);
  fft.transform(ar, ai); fft.transform(br, bi);
  for (let k = 0; k < N; k++) {
    // Blanchiment partiel : la réponse du casque et de la pièce gêne moins.
    const re = ar[k] * br[k] + ai[k] * bi[k], im = ai[k] * br[k] - ar[k] * bi[k];
    const w = 1 / Math.sqrt(Math.hypot(re, im) + 1e-9);
    ar[k] = re * w; ai[k] = im * w;
  }
  fft.transform(ar, ai, true);
  const M = Math.min(N, Math.round(max * sr));
  let best = 0, bi2 = 0;
  for (let i = 0; i < M; i++) { const v = Math.abs(ar[i]); if (v > best) { best = v; bi2 = i; } }
  let side = 0;
  const guard = Math.round(sr * 0.012);
  for (let i = 0; i < M; i++) if (Math.abs(i - bi2) > guard) side = Math.max(side, Math.abs(ar[i]));
  return { latency: bi2 / sr, confidence: best / (side + 1e-12) };
}
