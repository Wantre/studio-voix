// Effets qui n'existent pas dans le navigateur, écrits à la main échantillon par échantillon.
const P = (name, defaultValue, minValue, maxValue) => ({ name, defaultValue, minValue, maxValue, automationRate: 'k-rate' });
const undb = (d) => Math.pow(10, d / 20);
const env = (v, e, a, r) => (v > e ? a * e + (1 - a) * v : r * e + (1 - r) * v);
const co = (s) => Math.exp(-1 / (sampleRate * Math.max(1e-4, s)));

class Gate extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [P('thr', -45, -80, 0), P('rel', 0.15, 0.01, 1), P('floor', -40, -80, 0)]; }
  constructor() { super(); this.e = 0; this.g = 0; this.h = 0; }
  process([x], [y], p) {
    if (!x.length) return true;
    const t = undb(p.thr[0]), f = undb(p.floor[0]), r = co(p.rel[0]), a = co(0.001);
    for (let i = 0; i < x[0].length; i++) {
      let v = 0;
      for (const c of x) v = Math.max(v, Math.abs(c[i]));
      this.e = env(v, this.e, co(0.0005), co(0.03));
      if (this.e > t) this.h = sampleRate * 0.04; else this.h--;
      const w = this.h > 0 ? 1 : f;
      this.g = w > this.g ? a * this.g + (1 - a) * w : r * this.g + (1 - r) * w;
      for (let c = 0; c < y.length; c++) y[c][i] = (x[c] || x[0])[i] * this.g;
    }
    return true;
  }
}
class Crush extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [P('bits', 8, 2, 16), P('rate', 0.3, 0.01, 1), P('mix', 1, 0, 1)]; }
  constructor() { super(); this.p = 1; this.h = [0, 0]; }
  process([x], [y], p) {
    if (!x.length) return true;
    const q = Math.pow(2, p.bits[0] - 1), m = p.mix[0];
    for (let i = 0; i < x[0].length; i++) {
      this.p += p.rate[0];
      const n = this.p >= 1;
      if (n) this.p -= 1;
      for (let c = 0; c < y.length; c++) { const v = (x[c] || x[0])[i]; if (n) this.h[c] = Math.round(v * q) / q; y[c][i] = v + (this.h[c] - v) * m; }
    }
    return true;
  }
}
// L'entrée 1 (la grosse caisse) fait baisser l'entrée 0.
class Duck extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [P('amt', 0.7, 0, 1), P('rel', 0.18, 0.03, 0.8)]; }
  constructor() { super(); this.e = 0; this.g = 1; }
  process([x, k], [y], p) {
    const r = co(p.rel[0] / 2.5), a = co(0.002);
    for (let i = 0; i < y[0].length; i++) {
      let v = 0;
      for (const c of k) v = Math.max(v, Math.abs(c[i]));
      this.e = env(v, this.e, a, r);
      const g = 1 - p.amt[0] * Math.min(1, this.e * 2.4);
      for (let c = 0; c < y.length; c++) y[c][i] = x.length ? (x[c] || x[0])[i] * g : 0;
    }
    return true;
  }
}
class Limit extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [P('gain', 0, -12, 24), P('ceil', -1, -12, 0), P('rel', 0.09, 0.01, 0.6)]; }
  constructor() { super(); this.n = 256; this.b = [new Float32Array(256), new Float32Array(256)]; this.w = new Float32Array(256).fill(1); this.m = new Float32Array(256).fill(1); this.i = 0; this.g = 1; this.s = 256; this.t = 0; }
  process([x], [y], p) {
    const G = undb(p.gain[0]), C = undb(p.ceil[0]), r = co(p.rel[0]), N = this.n;
    let low = 1;
    for (let i = 0; i < y[0].length; i++) {
      const k = this.i;
      let v = 0;
      const o = [this.b[0][k], this.b[1][k]];
      for (let c = 0; c < 2; c++) { const s = x.length ? (x[c] || x[0])[i] * G : 0; this.b[c][k] = s; v = Math.max(v, Math.abs(s)); }
      this.w[k] = v > C ? C / v : 1;
      let mn = 1;
      for (let j = 0; j < N; j++) if (this.w[j] < mn) mn = this.w[j];
      this.g = mn < this.g ? mn : Math.min(mn, 1 - (1 - this.g) * r);
      this.s += this.g - this.m[k];
      this.m[k] = this.g;
      this.i = (k + 1) % N;
      const g = this.s / N;
      low = Math.min(low, g);
      for (let c = 0; c < y.length; c++) y[c][i] = Math.max(-C, Math.min(C, o[c] * g));
    }
    if (++this.t % 12 === 0) this.port.postMessage(-20 * Math.log10(low));
    return true;
  }
}
/**
 * Autotune en direct : on lit la mémoire plus ou moins vite, et on saute d'une période entière
 * quand on s'éloigne trop. Retard très court, fait pour un casque branché par câble.
 */
class Tune extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [P('force', 0.8, 0, 1), P('mix', 1, 0, 1)]; }
  constructor(o) {
    super();
    this.N = 8192; this.b = new Float32Array(this.N); this.i = 0; this.lag = 600; this.r = 1; this.want = 1; this.T = 0; this.c = 0; this.x = 0; this.old = 0;
    this.set = new Set(o.processorOptions?.scale || [0, 2, 3, 5, 7, 8, 10]);
    this.port.onmessage = (e) => { this.set = new Set(e.data); };
    this.d = new Float32Array(1024);
  }
  detect() {
    const k = 4, W = 260, d = this.d, n = 900;
    for (let j = 0; j < n; j++) { const q = this.i - (n - j) * k; let s = 0; for (let m = 0; m < k; m++) s += this.b[(q + m + this.N) % this.N]; d[j] = s / k; }
    const sr = sampleRate / k, t1 = Math.floor(sr / 65), t0 = Math.floor(sr / 700), v = [];
    let best = 1, bt = 0;
    for (let t = t0; t <= t1; t++) { let a = 0, e = 1e-6; for (let j = n - W - t; j < n - t; j++) { const u = d[j], w = d[j + t]; a += (u - w) ** 2; e += u * u + w * w; } v[t] = a / e + 0.02 * Math.log2(t / t0); }
    for (let t = t0 + 1; t < t1; t++) if (v[t] < v[t - 1] && v[t] <= v[t + 1] && v[t] < best) { best = v[t]; bt = t; }
    if (!bt || best > 0.25) { this.T = 0; this.want = 1; return; }
    const q = v[bt - 1] - 2 * v[bt] + v[bt + 1], T = (bt + (q > 1e-9 ? (0.5 * (v[bt - 1] - v[bt + 1])) / q : 0)) * k;
    this.T = T;
    const m = 69 + 12 * Math.log2(sampleRate / T / 440);
    let g = 0, dist = 99;
    for (let s = Math.floor(m) - 3; s <= m + 4; s++) if (this.set.has(((s % 12) + 12) % 12)) { const e = Math.abs(s - m) - (s === this.last ? 0.25 : 0); if (e < dist) { dist = e; g = s; } }
    this.last = g;
    this.want = Math.pow(2, (g - m) / 12);
  }
  at(l) { const p = this.i - l + this.N * 2, a = Math.floor(p), f = p - a, b = this.b, N = this.N, y0 = b[(a - 1) % N], y1 = b[a % N], y2 = b[(a + 1) % N], y3 = b[(a + 2) % N]; return y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0))); }
  process([x], [y], p) {
    if (!x.length) return true;
    const sp = co(0.002 + (1 - p.force[0]) * 0.12);
    for (let i = 0; i < x[0].length; i++) {
      this.b[this.i % this.N] = x[0][i];
      this.i = (this.i + 1) % this.N;
      if (++this.c % 384 === 0) this.detect();
      this.r = sp * this.r + (1 - sp) * this.want;
      this.lag += 1 - this.r;
      this.old += 1 - this.r;
      const T = this.T || 200;
      if (this.x <= 0) {
        if (this.lag < 40) { this.old = this.lag; this.lag += T; this.x = 1; } else if (this.lag > 60 + T * 1.6) { this.old = this.lag; this.lag -= T; this.x = 1; }
      }
      let v = this.at(Math.max(4, this.lag));
      if (this.x > 0) { v = v * (1 - this.x) + this.at(Math.max(4, this.old)) * this.x; this.x -= 1 / 96; }
      const o = x[0][i] + (v - x[0][i]) * p.mix[0];
      for (const c of y) c[i] = o;
    }
    return true;
  }
}
registerProcessor('gate', Gate); registerProcessor('crush', Crush); registerProcessor('duck', Duck); registerProcessor('limit', Limit); registerProcessor('tune', Tune);
