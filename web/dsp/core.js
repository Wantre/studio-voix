// Briques de base : FFT, filtres, rééchantillonnage, niveaux, WAV.
// Aucun accès au DOM : ces modules tournent aussi bien dans le worker que dans Node (tests).

export const db = (x) => 20 * Math.log10(Math.max(1e-9, x));
export const undb = (d) => Math.pow(10, d / 20);
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const hz2midi = (f) => 69 + 12 * Math.log2(f / 440);
export const midi2hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function median(arr) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function quantile(arr, q) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  const p = (s.length - 1) * q;
  const i = Math.floor(p);
  return i + 1 < s.length ? lerp(s[i], s[i + 1], p - i) : s[i];
}
export const mean = (a) => { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : 0; };

// Générateur pseudo-aléatoire reproductible (prods et doublages identiques à chaque rendu).
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- FFT complexe radix-2 ----------
const fftCache = new Map();
export class FFT {
  static get(n) {
    if (!fftCache.has(n)) fftCache.set(n, new FFT(n));
    return fftCache.get(n);
  }
  constructor(n) {
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r >>> 0;
    }
  }
  transform(re, im, inverse = false) {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    const sgn = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const wr = cos[t];
          const wi = sgn * sin[t];
          const a = i + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

export function hann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/**
 * Convolution stéréo par blocs (réverbe). L'entrée étant réelle, x * (irL + j·irR) donne
 * la gauche dans la partie réelle et la droite dans la partie imaginaire : une seule FFT pour deux canaux.
 */
export function convolveStereo(x, irL, irR) {
  const B = 32768, N = B * 2;
  const L = irL.length;
  const parts = Math.ceil(L / B);
  const fft = FFT.get(N);
  const H = [];
  for (let p = 0; p < parts; p++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    re.set(irL.subarray(p * B, Math.min(L, (p + 1) * B)));
    im.set(irR.subarray(p * B, Math.min(L, (p + 1) * B)));
    fft.transform(re, im);
    H.push([re, im]);
  }
  const n = x.length;
  const oL = new Float32Array(n), oR = new Float32Array(n);
  const X = [];
  const yr = new Float64Array(N), yi = new Float64Array(N);
  for (let s = 0, blk = 0; s < n; s += B, blk++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    re.set(x.subarray(s, Math.min(n, s + B)));
    fft.transform(re, im);
    X.unshift([re, im]);
    if (X.length > parts) X.pop();
    yr.fill(0); yi.fill(0);
    for (let p = 0; p < X.length; p++) {
      const [ar, ai] = X[p], [hr, hi] = H[p];
      for (let k = 0; k < N; k++) { yr[k] += ar[k] * hr[k] - ai[k] * hi[k]; yi[k] += ar[k] * hi[k] + ai[k] * hr[k]; }
    }
    fft.transform(yr, yi, true);
    const m = Math.min(N, n - s);
    for (let i = 0; i < m; i++) { oL[s + i] += yr[i]; oR[s + i] += yi[i]; }
  }
  return [oL, oR];
}

// ---------- Biquads (formules RBJ) ----------
export function biquad(type, sr, f, q = 0.7071, gain = 0) {
  f = clamp(f, sr * 1e-5, sr * 0.49);
  const A = Math.pow(10, gain / 40);
  const w = (2 * Math.PI * f) / sr;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const al = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'lp': b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
    case 'hp': b0 = b2 = (1 + c) / 2; b1 = -(1 + c); a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
    case 'bp': b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
    case 'peak': b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; break;
    case 'ls': {
      const r = 2 * Math.sqrt(A) * al;
      b0 = A * (A + 1 - (A - 1) * c + r); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - r);
      a0 = A + 1 + (A - 1) * c + r; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - r; break;
    }
    case 'hs': {
      const r = 2 * Math.sqrt(A) * al;
      b0 = A * (A + 1 + (A - 1) * c + r); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - r);
      a0 = A + 1 - (A - 1) * c + r; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - r; break;
    }
    default: throw new Error('filtre inconnu ' + type);
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
export function filt(x, coef, out = new Float32Array(x.length)) {
  const [b0, b1, b2, a1, a2] = coef;
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + z1;
    z1 = b1 * v - a1 * y + z2;
    z2 = b2 * v - a2 * y;
    out[i] = y;
  }
  return out;
}
export const chain = (x, ...coefs) => {
  let y = Float32Array.from(x);
  for (const c of coefs) y = filt(y, c, y);
  return y;
};
export function response(coef, sr, f) {
  const [b0, b1, b2, a1, a2] = coef;
  const w = (2 * Math.PI * f) / sr;
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2);
  const dr = 1 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

// ---------- Interpolation sinc fenêtrée ----------
const TAPS = 16;
const PH = 512;
let sincTable = null;
function table() {
  if (sincTable) return sincTable;
  sincTable = new Float32Array((PH + 1) * TAPS);
  for (let p = 0; p <= PH; p++) {
    const fr = p / PH;
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const d = k - TAPS / 2 + 1 - fr;
      const s = Math.abs(d) < 1e-9 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
      const w = 0.5 + 0.5 * Math.cos((2 * Math.PI * d) / (TAPS + 1));
      sum += sincTable[p * TAPS + k] = s * w;
    }
    for (let k = 0; k < TAPS; k++) sincTable[p * TAPS + k] /= sum;
  }
  return sincTable;
}
export function sincAt(x, pos) {
  const tb = table();
  const i = Math.floor(pos);
  const o = Math.round((pos - i) * PH) * TAPS;
  let s = 0;
  const b = i - TAPS / 2 + 1;
  if (b >= 0 && b + TAPS <= x.length) {
    for (let k = 0; k < TAPS; k++) s += x[b + k] * tb[o + k];
  } else {
    for (let k = 0; k < TAPS; k++) { const j = b + k; if (j >= 0 && j < x.length) s += x[j] * tb[o + k]; }
  }
  return s;
}

// ratio = échantillons d'entrée lus par échantillon de sortie.
export function resample(x, ratio) {
  if (Math.abs(ratio - 1) < 1e-9) return Float32Array.from(x);
  const n = Math.max(1, Math.floor(x.length / ratio));
  const out = new Float32Array(n);
  let src = x;
  if (ratio > 1.001) {
    // Anti-repliement avant de lire plus vite.
    const fc = 0.46 / ratio;
    src = chain(x, biquad('lp', 1, fc, 0.5098), biquad('lp', 1, fc, 0.6013), biquad('lp', 1, fc, 0.9), biquad('lp', 1, fc, 2.5629));
  }
  for (let i = 0; i < n; i++) out[i] = sincAt(src, i * ratio);
  return out;
}

export const rms = (x, a = 0, b = x.length) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};
export const peak = (x) => { let m = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; } return m; };

// ---------- Sonie ITU BS.1770 (LUFS intégrés, avec portes) ----------
function kWeight(x, sr) {
  const pre = (() => {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / sr);
    const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    return [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  })();
  const rlb = (() => {
    const f0 = 38.13547087602444, Q = 0.5003270373238773;
    const K = Math.tan((Math.PI * f0) / sr);
    const a0 = 1 + K / Q + K * K;
    return [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  })();
  return chain(x, pre, rlb);
}
// Renvoie la puissance pondérée K par blocs de 400 ms (pas de 100 ms).
export function loudnessBlocks(chs, sr) {
  const hop = Math.round(sr * 0.1);
  const ks = chs.map((c) => kWeight(c, sr));
  const nh = Math.floor(chs[0].length / hop);
  const h = new Float64Array(nh);
  for (const k of ks) for (let i = 0; i < nh; i++) { let s = 0; for (let j = i * hop; j < (i + 1) * hop; j++) s += k[j] * k[j]; h[i] += s / hop; }
  const out = [];
  for (let i = 0; i + 4 <= nh; i++) out.push((h[i] + h[i + 1] + h[i + 2] + h[i + 3]) / 4);
  return out;
}
export function gatedLoudness(blocks) {
  const l = (p) => -0.691 + 10 * Math.log10(Math.max(1e-12, p));
  let g = blocks.filter((p) => l(p) > -70);
  if (!g.length) return -70;
  const thr = l(mean(g)) - 10;
  g = g.filter((p) => l(p) > thr);
  return l(mean(g));
}
export const lufs = (chs, sr) => gatedLoudness(loudnessBlocks(chs, sr));

// ---------- WAV ----------
export function encodeWav(chs, sr, bits = 24) {
  const n = chs[0].length;
  const nc = chs.length;
  const bytes = bits / 8;
  const buf = new ArrayBuffer(44 + n * nc * bytes);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * nc * bytes, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * nc * bytes, true); v.setUint16(32, nc * bytes, true); v.setUint16(34, bits, true);
  str(36, 'data'); v.setUint32(40, n * nc * bytes, true);
  let o = 44;
  const max = bits === 24 ? 8388607 : 32767;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const s = Math.round(clamp(chs[c][i], -1, 1) * max);
      if (bits === 24) { v.setUint8(o, s & 255); v.setUint8(o + 1, (s >> 8) & 255); v.setUint8(o + 2, (s >> 16) & 255); o += 3; }
      else { v.setInt16(o, s, true); o += 2; }
    }
  }
  return buf;
}
export function decodeWav(ab) {
  const v = new DataView(ab);
  let o = 12, fmt = null;
  while (o + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    const size = v.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { f: v.getUint16(o + 8, true), nc: v.getUint16(o + 10, true), sr: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true) };
    if (id === 'data') {
      const bytes = fmt.bits / 8;
      const n = Math.floor(Math.min(size, v.byteLength - o - 8) / (bytes * fmt.nc));
      const chs = Array.from({ length: fmt.nc }, () => new Float32Array(n));
      let p = o + 8;
      for (let i = 0; i < n; i++) for (let c = 0; c < fmt.nc; c++, p += bytes) {
        chs[c][i] = fmt.bits === 16 ? v.getInt16(p, true) / 32768
          : fmt.bits === 24 ? ((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608)
          : v.getFloat32(p, true);
      }
      return { sr: fmt.sr, chs };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('WAV illisible');
}
