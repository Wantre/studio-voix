// L'écran bleu : la voix y est dessinée en direct, puis corrigée note par note.
import { livePitch } from './dsp/pitch.js';
import { noteName } from './dsp/analyze.js';
import { W as M } from './studio/mondes.js';

// Les couleurs suivent le monde choisi dans le studio.
const C = { get bg() { return M.well; }, grid: '#ffffff18', key: '#ffffff30', get text() { return M.wink; }, get dim() { return M.wink2; }, get raw() { return M.wink2; }, get tuned() { return M.pal[0]; }, get rec() { return M.rec; } };
const FONT = 'Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif';
const midi = (f) => 69 + 12 * Math.log2(f / 440);

export class Lcd {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.mode = 'live';
    this.hist = []; // [{ t, m }]
    this.level = 0; this.hold = 0;
    this.center = 57;
    this.title = ''; this.sub = '';
    this.scale = null; this.target = null; this.data = null; this.progress = null;
    this.ring = new Float32Array(4096);
    this.time = () => 0;
    new ResizeObserver(() => this.fit()).observe(canvas);
    this.fit();
    const loop = () => { this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  fit() {
    const r = this.c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.c.width = Math.max(1, Math.round(r.width * d)); this.c.height = Math.max(1, Math.round(r.height * d));
    this.g.setTransform(d, 0, 0, d, 0, 0);
  }
  /** Paquet venant du micro. */
  feed(d, sr) {
    let p = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
    this.level = Math.max(p, this.level * 0.82);
    this.hold = Math.max(p, this.hold * 0.985);
    this.ring.copyWithin(0, d.length);
    this.ring.set(d, this.ring.length - d.length);
    const now = performance.now() / 1000;
    if (this.last && now - this.last < 0.03) return;
    this.last = now;
    const f = p > 0.004 ? livePitch(this.ring, sr) : 0;
    this.pitch = f ? midi(f) : 0;
    this.hist.push({ t: now, m: this.pitch });
    while (this.hist.length && now - this.hist[0].t > 9) this.hist.shift();
  }
  live(o = {}) { this.mode = 'live'; this.data = null; Object.assign(this, { target: null, progress: null, title: '', sub: '', recording: false }, o); }
  /** data : { hop, raw, tuned, notes, start } ; time() donne la position de lecture. */
  review(data, o = {}) { this.mode = 'review'; Object.assign(this, { target: null, progress: null, title: '', sub: '', recording: false }, o); this.data = data; }

  draw() {
    const { g, w, h } = this;
    if (!w) return;
    g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
    const top = 40, bot = h - 14, left = 54, right = w - (this.mode === 'live' ? 40 : 14);
    let lo, hi;
    if (this.mode === 'review' && this.data) [lo, hi] = this.data.range;
    else {
      const ms = this.hist.filter((q) => q.m).map((q) => q.m);
      if (this.target) ms.push(this.target);
      if (ms.length > 5 || this.target) { const s = ms.slice().sort((a, b) => a - b); const c = (s[Math.floor(s.length * 0.05)] + s[Math.floor(s.length * 0.95)]) / 2; this.center += (c - this.center) * 0.04; }
      const span = Math.max(9, ...ms.map((m) => Math.abs(m - this.center) + 2));
      this.span = this.span ? this.span + (Math.min(span, 22) - this.span) * 0.05 : 9;
      lo = this.center - this.span; hi = this.center + this.span;
    }
    const y = (m) => bot - ((m - lo) / (hi - lo)) * (bot - top);
    const row = (bot - top) / (hi - lo);

    // Lignes de notes ; celles de la tonalité sont plus claires.
    g.font = `500 12px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'right';
    const every = row > 14 ? 1 : row > 7 ? 2 : 3;
    for (let m = Math.ceil(lo); m <= hi; m++) {
      const pc = ((m % 12) + 12) % 12, on = !this.scale || this.scale.has(pc);
      g.fillStyle = on ? C.key : C.grid;
      g.globalAlpha = on ? 1 : 0.5;
      g.fillRect(left, Math.round(y(m)), right - left, 1);
      g.globalAlpha = 1;
      if (on && (this.scale ? row > 8 || pc === [...this.scale][0] : m % every === 0)) { g.fillStyle = C.dim; g.fillText(noteName(m), left - 8, y(m)); }
    }
    if (this.mode === 'live') this.drawLive(y, row, left, right, top, bot);
    else if (this.data) this.drawReview(y, row, left, right, top, bot);

    // Bandeau de texte
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.font = `600 19px ${FONT}`; g.fillStyle = this.recording ? C.rec : C.text;
    g.fillText((this.recording ? '● ' : '') + this.title, 16, 26);
    g.font = `400 15px ${FONT}`; g.fillStyle = C.text; g.textAlign = 'right';
    if (w > 620 || !this.title || this.mode === 'live') g.fillText(this.sub, w - 16, 26);
    if (this.progress !== null) { g.fillStyle = C.grid; g.fillRect(0, h - 5, w, 5); g.fillStyle = this.recording ? C.rec : C.tuned; g.fillRect(0, h - 5, w * Math.min(1, this.progress), 5); }
  }

  drawLive(y, row, left, right, top, bot) {
    const { g } = this;
    if (this.target) {
      g.fillStyle = C.tuned; g.globalAlpha = 0.28;
      g.fillRect(left, y(this.target) - Math.max(7, row / 2), right - left, Math.max(14, row));
      g.globalAlpha = 1;
    }
    const now = performance.now() / 1000, px = (right - left) / 8;
    g.lineWidth = 3; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = C.raw;
    g.beginPath();
    let on = false, last = 0;
    for (const q of this.hist) {
      const X = right - (now - q.t) * px;
      if (X < left || !q.m || Math.abs(q.m - last) > 5) on = false;
      if (q.m && X >= left) { on ? g.lineTo(X, y(q.m)) : g.moveTo(X, y(q.m)); on = true; last = q.m; }
    }
    g.stroke();
    if (this.pitch && this.hist.length && now - this.hist[this.hist.length - 1].t < 0.2) {
      g.fillStyle = C.tuned; g.beginPath(); g.arc(right, y(this.pitch), 5, 0, 7); g.fill();
    }
    // Niveau : zone utile entre -18 et -6 dB.
    const X = right + 16, H = bot - top, d = (v) => Math.max(0, Math.min(1, (20 * Math.log10(v + 1e-6) + 48) / 48));
    g.fillStyle = C.grid; g.fillRect(X, top, 10, H);
    const l = d(this.level);
    g.fillStyle = this.level > 0.9 ? C.rec : this.level > 0.12 ? C.tuned : C.raw;
    g.fillRect(X, bot - H * l, 10, H * l);
    g.fillStyle = C.text; g.fillRect(X - 2, bot - H * d(this.hold), 14, 2);
    g.strokeStyle = C.dim; g.lineWidth = 1; g.strokeRect(X - 2.5, bot - H * d(0.5), 15, H * (d(0.5) - d(0.126)));
    this.level *= 0.985;
  }

  drawReview(y, row, left, right, top, bot) {
    const { g, data } = this;
    const t = this.time();
    const W = 7, x0 = Math.max(data.start, Math.min(t - W * 0.35, data.start + data.raw.length * data.hop - W));
    const px = (right - left) / W;
    const X = (s) => left + (s - x0) * px;
    const i0 = Math.max(0, Math.floor((x0 - data.start) / data.hop)), i1 = Math.min(data.raw.length, Math.ceil((x0 + W - data.start) / data.hop));
    g.save(); g.beginPath(); g.rect(left, top, right - left, bot - top); g.clip();
    // Blocs : les notes choisies par l'autotune.
    let a = -1;
    for (let i = i0; i <= i1; i++) {
      const n = i < i1 ? data.notes[i] : 0;
      if (a >= 0 && n !== data.notes[a]) { g.fillStyle = C.tuned; g.globalAlpha = 0.2; g.fillRect(X(data.start + a * data.hop), y(data.notes[a]) - Math.max(6, row * 0.5), (i - a) * data.hop * px, Math.max(12, row)); g.globalAlpha = 1; a = -1; }
      if (n && a < 0) a = i;
    }
    const line = (arr, col, lw) => {
      g.strokeStyle = col; g.lineWidth = lw; g.lineJoin = 'round'; g.beginPath();
      let on = false;
      for (let i = i0; i < i1; i++) { if (!arr[i]) { on = false; continue; } const m = midi(arr[i]); const xx = X(data.start + i * data.hop); on ? g.lineTo(xx, y(m)) : g.moveTo(xx, y(m)); on = true; }
      g.stroke();
    };
    line(data.raw, C.raw, 2);
    line(data.tuned, C.tuned, 3);
    g.fillStyle = C.text; g.fillRect(X(t), top, 2, bot - top);
    g.restore();
  }
}

export function reviewRange(raw, tuned) {
  const m = [];
  for (const a of [raw, tuned]) for (let i = 0; i < a.length; i += 3) if (a[i]) m.push(midi(a[i]));
  if (!m.length) return [48, 66];
  m.sort((a, b) => a - b);
  const lo = m[Math.floor(m.length * 0.02)] - 2, hi = m[Math.floor(m.length * 0.98)] + 2;
  const pad = Math.max(0, 14 - (hi - lo)) / 2;
  return [lo - pad, hi + pad];
}
