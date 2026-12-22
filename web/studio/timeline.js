// L'arrangement : pistes à gauche, clips sur le grand écran bleu.
import { store, T, findClip, begin, commit, edit, emit, on, clamp, clone, uid, spb, endBeat, notesIn, hitsIn, midiClip, drumClip, splitAt, duplicate, remove, AUTO, autoAt, COLORS } from './model.js';
import { E, position, seek, bufferFor, voiceBuf } from './engine.js';
import { W, teinte, bille, encre, pierre, onMonde } from './mondes.js';
import { $, $$, esc, fill, fit, FONT, icon, menu, num, ask, fmtVal, toast } from './ui.js';

export const view = { ppb: 26, snap: 1, follow: true, grid: true };
export const HEAD = 46, TH = 76, LANE = 58;
const box = $('#tl'), size = $('#tlsize'), cv = $('#tlcv'), heads = $('#heads');
let hooks = {}; // open(clip), record(track), files(list, beat, track)
export const setHooks = (h) => { hooks = h; };
export const th = (t) => TH + (t.lane ? LANE : 0);
const tops = () => { let y = HEAD; return store.p.tracks.map((t) => { const r = y; y += th(t); return r; }); };
const X = (b) => b * view.ppb - box.scrollLeft;
const B = (x) => (x + box.scrollLeft) / view.ppb;
export const snap = (b, s = view.snap) => (s ? Math.round(b / s) * s : b);
let dirty = true;
export const redraw = () => { dirty = true; };

// ---------- Formes d'onde ----------
const peaks = new WeakMap();
export function peakOf(buf) {
  if (!peaks.has(buf)) {
    const st = 128, n = Math.ceil(buf.length / st), o = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) { let m = o[i]; for (let j = i * st, e = Math.min(d.length, j + st); j < e; j += 2) { const v = d[j] < 0 ? -d[j] : d[j]; if (v > m) m = v; } o[i] = m; } }
    peaks.set(buf, { o, st });
  }
  return peaks.get(buf);
}
/** Dessine un son entre deux instants (s) dans un rectangle. */
export function wave(g, buf, s0, s1, x, y, w, h, x0 = x, x1 = x + w) {
  const { o, st } = peakOf(buf), k = ((s1 - s0) * buf.sampleRate) / st / w, mid = y + h / 2;
  g.beginPath();
  for (let px = Math.max(x, Math.floor(x0)); px < Math.min(x + w, x1); px++) { const a = (s0 * buf.sampleRate) / st + (px - x) * k, i0 = Math.floor(a), i1 = Math.max(i0 + 1, Math.floor(a + k)); let m = 0; for (let i = Math.max(0, i0); i < i1 && i < o.length; i++) if (o[i] > m) m = o[i]; const v = Math.max(0.6, Math.pow(Math.min(1, m), 0.75) * h * 0.48); g.rect(px, mid - v, 1, 2 * v); }
  g.fill();
}

// ---------- Dessin ----------
function draw() {
  const [g, w, h] = fit(cv), p = store.p, ts = tops(), top = box.scrollTop, bar = p.sig;
  g.fillStyle = W.well; g.fillRect(0, 0, w, h);
  g.font = `500 13px ${FONT}`; g.textBaseline = 'middle';
  const b0 = B(0), b1 = B(w);
  // Quadrillage
  const small = view.ppb >= 44 ? 0.25 : view.ppb >= 13 ? 1 : bar;
  const every = Math.max(1, Math.pow(2, Math.ceil(Math.log2(46 / (view.ppb * bar)))));
  p.tracks.forEach((t, i) => { const y = ts[i] - top; if (y > h || y + th(t) < HEAD) return; g.fillStyle = store.track === t.id ? W.row[2] : W.row[i % 2]; g.fillRect(0, y, w, TH - 1); if (t.lane) { g.fillStyle = W.well; g.fillRect(0, y + TH, w, LANE - 1); } });
  for (let b = Math.floor(b0 / small) * small; b <= b1; b += small) { const m = Math.abs(b / bar - Math.round(b / bar)) < 1e-6; if (m && every > 1 && Math.round(b / bar) % every && view.ppb * bar < 12) continue; g.fillStyle = m ? '#ffffff26' : '#ffffff10'; g.fillRect(Math.round(X(b)), HEAD, 1, h); }
  // Clips
  g.save();
  g.beginPath(); g.rect(0, HEAD, w, h - HEAD); g.clip();
  p.tracks.forEach((t, i) => { const y = ts[i] - top; if (y > h || y + th(t) < HEAD) return; for (const c of t.clips) clip(g, t, c, y, w); if (t.lane) lane(g, t, y + TH, w); });
  if (rec) { const i = p.tracks.findIndex((t) => t.id === rec.track); if (i >= 0) { const y = ts[i] - top + 2, x = X(rec.b0), L = Math.max(2, X(position()) - x); g.fillStyle = W.rec; g.beginPath(); g.roundRect(x, y, L, TH - 5, 4); g.fill(); g.fillStyle = '#fff'; const n = rec.lv.length; for (let q = 0; q < L; q++) { const v = rec.lv[Math.floor((q / L) * n)] || 0; g.fillRect(x + q, y + 34 - v * 30, 1, 1 + v * 60); } } }
  if (marq) { g.fillStyle = '#ffffff22'; g.strokeStyle = '#fff9'; g.fillRect(marq.x, marq.y, marq.w, marq.h); g.strokeRect(marq.x + 0.5, marq.y + 0.5, marq.w, marq.h); }
  g.restore();
  // Règle
  g.fillStyle = W.well; g.fillRect(0, 0, w, HEAD); g.fillStyle = '#ffffff0d'; g.fillRect(0, 0, w, HEAD);
  if (p.loop.b > p.loop.a) { const a = X(p.loop.a), z = X(p.loop.b); g.fillStyle = p.loop.on ? teinte(COLORS[0]) : W.wink2 + '66'; g.fillRect(a, 0, z - a, 5); if (p.loop.on) { g.fillStyle = '#ffffff0c'; g.fillRect(a, HEAD, z - a, h); } }
  g.fillStyle = W.wink2;
  for (let m = Math.max(0, Math.floor(b0 / bar)); m * bar <= b1; m++) { if (m % every) continue; const x = Math.round(X(m * bar)); g.fillStyle = '#ffffff40'; g.fillRect(x, HEAD - 14, 1, 14); g.fillStyle = W.wink2; g.fillText(m + 1, x + 5, HEAD - 9); }
  const ms = [...p.markers].sort((a, b) => a.t - b.t);
  ms.forEach((m, i) => { const x = X(m.t), nx = ms[i + 1] ? X(ms[i + 1].t) : 1e9; if (x > w || nx < 0) return; g.save(); g.beginPath(); g.rect(x, 6, Math.max(10, nx - x - 3), 20); g.clip(); bille(g, x + 5, 16, 5, teinte(COLORS[0])); g.fillStyle = W.wink; g.font = `600 13px ${FONT}`; g.fillText(m.name, x + 15, 16); g.restore(); });
  // Tête de lecture
  const px = X(position());
  if (px >= -2 && px <= w) { g.fillStyle = E.rec ? W.rec : W.wink; g.fillRect(px - 0.5, HEAD - 10, 2, h); bille(g, px + 0.5, HEAD - 12, 8, E.rec ? W.rec : teinte(COLORS[0])); }
  if (!p.tracks.length) { g.fillStyle = W.wink2; g.font = `500 17px ${FONT}`; g.textAlign = 'center'; g.fillText('Dépose un son ici, ou ajoute une piste à gauche', w / 2, Math.min(h / 2, 220)); g.textAlign = 'left'; }
}
const dim = new Map();
const mixc = (hex, k) => { const id = W.id + hex + k; if (!dim.has(id)) { const n = parseInt(hex.slice(1), 16), f = (s) => Math.round(((n >> s) & 255) * k + parseInt(W.well.slice(1 + (16 - s) / 4, 3 + (16 - s) / 4), 16) * (1 - k)); dim.set(id, `rgb(${f(16)},${f(8)},${f(0)})`); } return dim.get(id); };
function clip(g, t, c, y0, W) {
  const x = X(c.start), w = c.len * view.ppb, y = y0 + 2, h = TH - 5;
  if (x > W || x + w < 0) return;
  const off = c.mute || t.mute, sel = store.sel.has(c.id), tc = teinte(t.color), col = off ? '#77736d' : tc, ink = encre(col);
  g.save();
  g.beginPath(); g.roundRect(x + 0.5, y, Math.max(3, w - 1.5), h, 4); g.clip();
  g.fillStyle = pierre(g, col, y, h); g.fillRect(x, y, w, h);
  if (off) { g.fillStyle = mixc(col, 0.4) + ''; g.globalAlpha = 0.6; g.fillRect(x, y, w, h); g.globalAlpha = 1; }
  g.fillStyle = ink; g.font = `600 12.500px ${FONT}`;
  const tag = c.type === 'audio' && c.takes?.length > 1 ? `  prise ${c.takes.indexOf(c.src) + 1}/${c.takes.length}` : '';
  g.fillText(c.name + tag, Math.max(x, 0) + 6, y + 9.5);
  const by = y + 20, bh = h - 22;
  g.fillStyle = ink; g.globalAlpha = 0.74;
  if (c.type === 'audio') {
    const b = bufferFor(c, t), k = spb();
    if (b) {
      const s0 = c.off, s1 = c.off + c.len * k;
      if (c.rev) { g.save(); g.translate(2 * x + w, 0); g.scale(-1, 1); wave(g, b, s0, s1, x, by, w, bh); g.restore(); } else wave(g, b, s0, s1, x, by, w, bh, 0, W);
      // Respirations coupées, visibles d'un coup d'œil.
      const v = voiceBuf.get(t.id + c.src);
      g.globalAlpha = 1;
      if (v?.breaths && !c.rev) { g.fillStyle = '#00000055'; g.fillRect(x, by + bh - 6, w, 6); g.fillStyle = '#ff5a43'; for (const [a, z] of v.breaths) if (z > s0 && a < s1) g.fillRect(x + ((Math.max(a, s0) - s0) / k) * view.ppb, by + bh - 4, Math.max(2, ((Math.min(z, s1) - Math.max(a, s0)) / k) * view.ppb), 4); }
      g.strokeStyle = ink + '99'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, by + bh); g.lineTo(x + (c.fi / k) * view.ppb, by); g.moveTo(x + w - (c.fo / k) * view.ppb, by); g.lineTo(x + w, by + bh); g.stroke();
    } else { g.fillStyle = '#fff'; g.fillText('son introuvable', x + 6, by + bh / 2); }
  } else if (c.type === 'midi') {
    const ns = notesIn(c, Math.max(c.start, B(0) - 8), Math.min(c.start + c.len, B(W))); let lo = 127, hi = 0;
    for (const n of c.notes) { lo = Math.min(lo, n.n); hi = Math.max(hi, n.n); }
    const r = Math.max(10, hi - lo + 1), nh = Math.max(2, bh / r);
    for (const n of ns) g.fillRect(X(n.t), by + bh - ((n.n - (lo + hi) / 2 + r / 2) / r) * bh - nh / 2, Math.max(2, n.d * view.ppb - 1), nh);
    reps(g, c, c.clen, x, by, bh);
  } else {
    const pads = Object.keys(c.rows).filter((q) => Object.keys(c.rows[q]).length), r = Math.max(4, pads.length), nh = bh / r;
    for (const q of hitsIn(c, Math.max(c.start, B(0) - 1), Math.min(c.start + c.len, B(W)))) { g.globalAlpha = 0.35 + 0.5 * q.v; g.fillRect(X(q.t), by + pads.indexOf(q.pad) * nh + 1, Math.max(2, view.ppb * 0.14), Math.max(2, nh - 2)); }
    g.globalAlpha = 1;
    reps(g, c, c.steps / 4, x, by, bh);
  }
  g.restore();
  if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.roundRect(x + 1, y + 0.5, Math.max(3, w - 2.5), h - 1, 4); g.stroke(); }
}
const reps = (g, c, L, x, y, h) => { g.globalAlpha = 1; g.fillStyle = '#00000040'; for (let q = L - ((c.shift || 0) % L); q < c.len - 0.01; q += L) g.fillRect(x + q * view.ppb, y - 2, 1, h + 4); };
const laneY = (d, v, y) => y + LANE - 9 - ((v - d[1]) / (d[2] - d[1])) * (LANE - 18);
function lane(g, t, y, W) {
  const d = AUTO[t.lane], pts = t.auto[t.lane] || [], base = { vol: t.vol, pan: t.pan, rev: t.rev, dly: t.dly, filt: t.filt }[t.lane];
  g.strokeStyle = teinte(t.color); g.lineWidth = 2; g.beginPath();
  if (!pts.length) { g.setLineDash([4, 5]); const v = laneY(d, base, y); g.moveTo(0, v); g.lineTo(W, v); g.stroke(); g.setLineDash([]); g.fillStyle = W.wink2; g.fillText('Clique pour poser des points', 10, y + LANE / 2); return; }
  g.moveTo(-1, laneY(d, autoAt(pts, B(-1)), y));
  for (const q of pts) g.lineTo(X(q.t), laneY(d, q.v, y));
  g.lineTo(Math.max(W, X(pts[pts.length - 1].t)), laneY(d, pts[pts.length - 1].v, y));
  g.stroke();
  for (const q of pts) bille(g, X(q.t), laneY(d, q.v, y), 6, teinte(t.color));
}

// ---------- Enregistrement en cours ----------
let rec = null, marq = null;
export const showRec = (r) => { rec = r; redraw(); };

// ---------- Souris ----------
const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function hitTest(x, y) {
  const ts = tops(), yy = y + box.scrollTop;
  if (y < HEAD) return { zone: 'rule', beat: B(x) };
  const i = store.p.tracks.findIndex((t, q) => yy >= ts[q] && yy < ts[q] + th(t));
  if (i < 0) return { zone: 'vide', beat: B(x) };
  const t = store.p.tracks[i], ly = yy - ts[i];
  if (ly >= TH) return { zone: 'lane', t, beat: B(x), y: ts[i] + TH - box.scrollTop };
  for (const c of [...t.clips].reverse()) {
    const a = X(c.start), z = X(c.start + c.len);
    if (x < a - 3 || x > z + 3) continue;
    const e = Math.min(9, (z - a) / 4);
    let part = 'corps';
    if (c.type === 'audio' && ly > 20 && ly < 38) { const k = view.ppb / spb(); if (Math.abs(x - (a + c.fi * k)) < 9 && x - a < (z - a) / 2) part = 'fi'; else if (Math.abs(x - (z - c.fo * k)) < 9) part = 'fo'; }
    if (part === 'corps') part = x < a + e ? 'gauche' : x > z - e ? 'droite' : 'corps';
    return { zone: 'clip', t, c, part, beat: B(x), i };
  }
  return { zone: 'piste', t, beat: B(x), i };
}
const CUR = { gauche: 'ew-resize', droite: 'ew-resize', fi: 'col-resize', fo: 'col-resize', corps: 'grab' };
cv.addEventListener('pointermove', (e) => { if (e.buttons) return; const q = hitTest(...at(e)); cv.style.cursor = q.zone === 'clip' ? CUR[q.part] : q.zone === 'rule' ? 'pointer' : q.zone === 'lane' ? 'crosshair' : 'default'; });
function drag(e, move, end) {
  cv.setPointerCapture(e.pointerId);
  const [x0, y0] = at(e);
  let moved = false;
  const mv = (m) => { const [x, y] = at(m); if (!moved && Math.hypot(x - x0, y - y0) < 4) return; moved = true; if (x > cv.clientWidth - 24) box.scrollLeft += 14; else if (x < 24) box.scrollLeft -= 14; move(x, y, m, x0, y0); redraw(); };
  const up = () => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); end?.(moved); redraw(); };
  cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
}
export const select = (ids, clip = null) => { store.sel = new Set(ids); if (clip) { store.clip = clip.id; store.track = findClip(clip.id)[1].id; } emit('sel'); };

cv.addEventListener('pointerdown', (e) => {
  if (e.button === 1 || !store.p) return;
  const [x, y] = at(e), q = hitTest(x, y), s = e.shiftKey && q.zone !== 'vide' && q.zone !== 'piste' ? 0 : view.snap;
  box.focus({ preventScroll: true });
  if (e.button === 2) return;
  if (q.zone === 'rule') {
    const m = store.p.markers.find((k) => Math.abs(X(k.t) + 8 - x) < 14 && y < 26);
    if (m) { begin('Déplacer le repère'); return drag(e, (px) => { m.t = Math.max(0, snap(B(px), s || 0)); }, (mv) => { commit(); if (!mv) seek(m.t); }); }
    const a = snap(q.beat, s || 1);
    begin('Boucle');
    return drag(e, (px) => { const b = snap(B(px), s || 1); Object.assign(store.p.loop, { a: Math.max(0, Math.min(a, b)), b: Math.max(a, b, 0.25), on: true }); }, (mv) => { commit(); if (!mv) seek(snap(q.beat, Math.min(s || 0, 1))); });
  }
  if (q.zone === 'lane') {
    const k = q.t.lane, d = AUTO[k], pts = (q.t.auto[k] ??= []), val = (py) => clamp(d[1] + ((q.y + LANE - 9 - py) / (LANE - 18)) * (d[2] - d[1]), d[1], d[2]);
    begin('Automation');
    let pt = pts.find((o) => Math.hypot(X(o.t) - x, laneY(d, o.v, q.y) - y) < 10);
    if (pt && (e.altKey || e.detail === 2)) { pts.splice(pts.indexOf(pt), 1); return commit(); }
    if (!pt) { pt = { t: Math.max(0, q.beat), v: val(y) }; pts.push(pt); pts.sort((a, b) => a.t - b.t); }
    return drag(e, (px, py) => { pt.t = Math.max(0, s && !e.shiftKey ? snap(B(px), Math.min(s, 0.25)) : B(px)); pt.v = val(py); pts.sort((a, b) => a.t - b.t); emit('param'); }, () => commit());
  }
  if (q.zone === 'clip') {
    const { c, t, part } = q;
    if (e.ctrlKey || e.metaKey) { const n = new Set(store.sel); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return select(n, c); }
    if (!store.sel.has(c.id)) select([c.id], c); else { store.clip = c.id; store.track = t.id; emit('sel'); }
    if (part === 'corps') {
      begin(e.altKey ? 'Copier' : 'Déplacer');
      let ids = store.sel;
      if (e.altKey) { ids = new Set(); for (const id of store.sel) { const [k, tt] = findClip(id), n = clone(k); n.id = uid('c'); tt.clips.push(n); ids.add(n.id); } }
      const list = [...ids].map((id) => findClip(id)).map(([k, tt]) => ({ k, tt, s: k.start })), min = Math.min(...list.map((o) => o.s));
      const main = list.find((o) => o.k.id === c.id) || list[0], b0 = q.beat;
      cv.style.cursor = 'grabbing';
      return drag(e, (px, py) => {
        let d = B(px) - b0; d = Math.max(-min, snap(main.s + d, s) - main.s);
        for (const o of list) o.k.start = o.s + d;
        const h = hitTest(20, py), to = h.t;
        if (list.length === 1 && to && to.kind === t.kind) { const cur = findClip(main.k.id)[1]; if (cur !== to) { cur.clips.splice(cur.clips.indexOf(main.k), 1); to.clips.push(main.k); store.track = to.id; } }
      }, (mv) => { if (e.altKey && !mv) for (const o of list) o.tt.clips.splice(o.tt.clips.indexOf(o.k), 1); else if (e.altKey) store.sel = ids; commit(); if (mv) emit('sel'); });
    }
    begin(part === 'fi' || part === 'fo' ? 'Fondu' : 'Rogner');
    const o = clone(c), k = spb(), max = c.type === 'audio' ? (store.assets.get(c.src)?.duration ?? 1e6) : 1e6;
    return drag(e, (px) => {
      // On suit le bord, pas la souris : l'écart de prise en main ne décale rien.
      const b = snap((part === 'droite' ? o.start + o.len : o.start) + B(px) - q.beat, s);
      if (part === 'fi') c.fi = clamp((B(px) - o.start) * k, 0, o.len * k - c.fo); else if (part === 'fo') c.fo = clamp((o.start + o.len - B(px)) * k, 0, o.len * k - c.fi);
      else if (part === 'droite') { c.len = clamp(b - o.start, 0.0625, 4000); if (c.type === 'audio') { if (c.rev) { const d = (c.len - o.len) * k; c.off = Math.max(0, o.off - d); c.len = o.len + (o.off - c.off) / k; } else c.len = Math.min(c.len, (max - c.off) / k); } }
      else { let d = clamp(b - o.start, -o.start, o.len - 0.0625); if (c.type === 'audio') { if (c.rev) d = Math.max(d, -(max - o.off - o.len * k) / k); else { d = Math.max(d, -o.off / k); c.off = o.off + d * k; } } else { const L = c.type === 'midi' ? c.clen : c.steps / 4; c.shift = ((((o.shift || 0) + d) % L) + L) % L; } c.start = o.start + d; c.len = o.len - d; }
    }, () => commit());
  }
  // Fond : place la tête de lecture, ou sélectionne au lasso.
  if (q.t && store.track !== q.t.id) { store.track = q.t.id; emit('sel'); }
  drag(e, (px, py, m, x0, y0) => { marq = { x: Math.min(px, x0), y: Math.min(py, y0), w: Math.abs(px - x0), h: Math.abs(py - y0) }; }, (mv) => {
    if (!mv) { seek(Math.max(0, snap(q.beat, Math.min(view.snap, 1)))); if (store.sel.size) { store.sel.clear(); emit('sel'); } return; }
    const ts = tops(), m = marq, ids = [];
    marq = null;
    store.p.tracks.forEach((t, i) => { const y1 = ts[i] - box.scrollTop; if (y1 + TH < m.y || y1 > m.y + m.h) return; for (const c of t.clips) if (X(c.start + c.len) > m.x && X(c.start) < m.x + m.w) ids.push(c.id); });
    select(ids);
  });
});
cv.addEventListener('dblclick', async (e) => {
  const q = hitTest(...at(e));
  if (q.zone === 'rule') { const n = await ask('Nouveau repère', 'Nom', ['Intro', 'Couplet', 'Refrain', 'Pont', 'Sortie'][store.p.markers.length % 5]); if (n) edit('Repère', (p) => p.markers.push({ t: snap(q.beat, 1), name: n })); }
  else if (q.zone === 'clip') { store.clip = q.c.id; hooks.open(q.c, q.t); }
  else if (q.zone === 'piste' && q.t.kind !== 'audio') { const s = Math.floor(q.beat / store.p.sig) * store.p.sig, c = q.t.kind === 'drum' ? drumClip(s, 4 * store.p.sig) : midiClip(s, 4 * store.p.sig); edit('Nouveau clip', () => q.t.clips.push(c)); select([c.id], c); hooks.open(c, q.t); }
});
cv.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const [x, y] = at(e), q = hitTest(x, y);
  if (q.zone === 'rule') { const m = store.p.markers.find((k) => Math.abs(X(k.t) + 8 - x) < 30 && y < 26); return menu([m && { t: 'Renommer le repère', run: async () => { const n = await ask('Renommer', 'Nom', m.name); if (n) edit('Repère', () => { m.name = n; }); } }, m && { t: 'Supprimer le repère', run: () => edit('Repère', (p) => { p.markers = p.markers.filter((k) => k !== m); }) }, { t: 'Boucler cette partie', off: !store.p.markers.length, run: () => { const ms = [...store.p.markers].sort((a, b) => a.t - b.t), i = ms.findLastIndex((k) => k.t <= q.beat), a = ms[Math.max(0, i)].t, b = ms[Math.max(0, i) + 1]?.t ?? endBeat(); edit('Boucle', (p) => { p.loop = { on: true, a, b }; }); } }], e.clientX, e.clientY); }
  if (q.zone === 'clip') { if (!store.sel.has(q.c.id)) select([q.c.id], q.c); hooks.clipMenu(q, e.clientX, e.clientY); } else if (q.t) { store.track = q.t.id; emit('sel'); hooks.trackMenu(q.t, e.clientX, e.clientY); }
});
box.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.altKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0022), at(e)[0]); }, { passive: false });
export function zoom(k, x = cv.clientWidth / 2) { const b = B(x); view.ppb = clamp(view.ppb * k, 1.2, 420); resize(); box.scrollLeft = b * view.ppb - x; redraw(); }
export function zoomAll() { const e = Math.max(16, endBeat()); view.ppb = clamp((cv.clientWidth - 30) / e, 1.2, 420); resize(); box.scrollLeft = 0; redraw(); }
box.addEventListener('scroll', () => { heads.scrollTop = box.scrollTop; redraw(); });
heads.addEventListener('wheel', (e) => { box.scrollTop += e.deltaY; }, { passive: true });
// Dépôt de fichiers
for (const n of [box, heads]) {
  n.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('over'); });
  n.addEventListener('dragleave', () => box.classList.remove('over'));
  n.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('over'); const q = hitTest(...at(e)), b = Math.max(0, snap(q.beat, 1)); if (e.dataTransfer.files.length) hooks.files([...e.dataTransfer.files], b, q.t?.id); else { const d = e.dataTransfer.getData('text/plain'); if (d) hooks.drop(d, b, q.t); } });
}
export const cut = () => { const b = position(), ids = store.sel.size ? store.sel : new Set(T(store.track)?.clips.map((c) => c.id)); if (![...ids].some((id) => { const c = findClip(id)[0]; return b > c.start && b < c.start + c.len; })) return toast('Place la tête de lecture sur un clip pour le couper'); splitAt(ids, b); };
let clipb = [];
export const copy = () => { clipb = [...store.sel].map((id) => findClip(id)).map(([c, t]) => ({ c: clone(c), t: t.id, k: t.kind })); if (clipb.length) toast(`${clipb.length} clip(s) copié(s)`); };
export function paste() {
  if (!clipb.length) return;
  const m = Math.min(...clipb.map((q) => q.c.start)), at0 = snap(position(), Math.min(view.snap || 0.25, 1)), ids = [];
  edit('Coller', (p) => { for (const q of clipb) { const t = p.tracks.find((o) => o.id === q.t) || p.tracks.find((o) => o.kind === q.k); if (!t || (q.c.type === 'audio' && !store.assets.has(q.c.src))) continue; const n = clone(q.c); n.id = uid('c'); n.start = at0 + q.c.start - m; t.clips.push(n); ids.push(n.id); } });
  select(ids);
}
export { duplicate, remove };

// ---------- En-têtes de pistes ----------
const KIND = { audio: 'mic', inst: 'keys', drum: 'drum' };
export function headsHtml() {
  const p = store.p;
  if (!p) return;
  fill(heads, `<div style="height:${HEAD}px" class="hh"><button class="btn main sm" id="addt" data-menu>${icon('plus')} Ajouter une piste</button></div>` + p.tracks.map((t) => `<section class="th${store.track === t.id ? ' on' : ''}" data-t="${t.id}" style="height:${th(t)}px;--c:${teinte(t.color)};--ci:${encre(teinte(t.color))}" draggable="true">
    <div class="r1"><i class="grip" title="Glisse pour changer l’ordre">${icon(KIND[t.kind])}</i><button class="nm" data-a="name" data-k="n${t.id}" title="Double-clic pour renommer">${esc(t.name)}</button><button class="ic" data-a="menu" data-menu data-k="m${t.id}" aria-label="Menu de ${esc(t.name)}">${icon('more')}</button></div>
    <div class="r2"><button class="tg mu" data-a="mute" data-k="mu${t.id}" aria-pressed="${t.mute}" title="Couper la piste">M</button><button class="tg so" data-a="solo" data-k="so${t.id}" aria-pressed="${t.solo}" title="Écouter seule">S</button>${t.kind === 'audio' ? `<button class="tg rc" data-a="rec" data-k="rc${t.id}" aria-label="Enregistrer sur ${esc(t.name)}" title="Enregistrer ici">${icon('mic')}</button><button class="tg br" data-a="clean" data-k="cl${t.id}" aria-pressed="${t.voice.clean.on}" title="Enlever respirations et bruit de fond" aria-label="Anti-respiration">${icon('wind')}</button>` : ''}<input type="range" min="-40" max="6" step="0.5" value="${t.vol}" data-a="vol" data-k="v${t.id}" aria-label="Volume de ${esc(t.name)}"><canvas class="mt" data-mt="${t.id}"></canvas></div>
    ${t.lane ? `<div class="r3"><button class="link" data-a="lane" data-menu data-k="l${t.id}">${AUTO[t.lane][0]} ▾</button><button class="link" data-a="lanex" data-k="lx${t.id}">Fermer</button></div>` : ''}</section>`).join('') + '<div style="height:120px"></div>');
  heads.scrollTop = box.scrollTop;
}
heads.addEventListener('click', (e) => {
  const s = e.target.closest('.th'), a = e.target.closest('[data-a]')?.dataset.a;
  if (e.target.closest('#addt')) { const r = e.target.closest('#addt').getBoundingClientRect(); return hooks.addMenu(r.left, r.bottom + 4); }
  if (!s) return;
  const t = T(s.dataset.t);
  if (store.track !== t.id && a !== 'vol') { store.track = t.id; emit('sel'); }
  if (a === 'mute') edit('Muet', () => { t.mute = !t.mute; }); if (a === 'solo') edit('Solo', () => { t.solo = !t.solo; });
  if (a === 'clean') { edit('Anti-respiration', () => { t.voice.clean.on = !t.voice.clean.on; }); toast(t.voice.clean.on ? 'Anti-respiration activé' : 'Anti-respiration coupé'); }
  if (a === 'rec') hooks.record(t); if (a === 'menu') { const r = e.target.closest('button').getBoundingClientRect(); hooks.trackMenu(t, r.left, r.bottom + 4); }
  if (a === 'lane') { const r = e.target.closest('button').getBoundingClientRect(); menu(Object.entries(AUTO).map(([k, d]) => ({ t: d[0], on: t.lane === k, run: () => edit('Automation', () => { t.lane = k; }) })), r.left, r.bottom + 4); }
  if (a === 'lanex') edit('Automation', () => { t.lane = null; });
});
export const rename = async (t) => { const n = await ask('Renommer la piste', 'Nom', t.name); if (n) edit('Renommer', () => { t.name = n; }); };
heads.addEventListener('dblclick', (e) => { const s = e.target.closest('.th'); if (e.target.closest('.nm')) rename(T(s.dataset.t)); if (e.target.dataset.a === 'vol') edit('Volume', () => { T(s.dataset.t).vol = 0; }); });
heads.addEventListener('contextmenu', (e) => { const s = e.target.closest('.th'); if (s) { e.preventDefault(); hooks.trackMenu(T(s.dataset.t), e.clientX, e.clientY); } });
heads.addEventListener('input', (e) => { if (e.target.dataset.a !== 'vol') return; begin('Volume'); T(e.target.closest('.th').dataset.t).vol = Number(e.target.value) <= -40 ? -60 : Number(e.target.value); emit('param'); });
heads.addEventListener('change', () => commit());
let dt = null;
heads.addEventListener('dragstart', (e) => { const s = e.target.closest?.('.th'); if (!s || !document.elementFromPoint(e.clientX, e.clientY)?.closest('.grip')) return e.preventDefault(); dt = s.dataset.t; e.dataTransfer.setData('text/x-piste', dt); });
heads.addEventListener('drop', (e) => { const s = e.target.closest?.('.th'); if (!dt || !s || s.dataset.t === dt) { dt = null; return; } const id = dt; dt = null; edit('Ordre des pistes', (p) => { const i = p.tracks.findIndex((t) => t.id === id), [t] = p.tracks.splice(i, 1); p.tracks.splice(p.tracks.findIndex((q) => q.id === s.dataset.t) + (i <= p.tracks.findIndex((q) => q.id === s.dataset.t) ? 1 : 0), 0, t); }); });

// ---------- Boucle d'affichage ----------
export function resize() { const p = store.p; size.style.width = (endBeat(p) + 64) * view.ppb + 'px'; size.style.height = HEAD + p.tracks.reduce((s, t) => s + th(t), 0) + 120 + 'px'; redraw(); }
const lvls = new Map(), tmp = new Float32Array(1024);
export function level(an, key) { let v = 0; if (an) { an.getFloatTimeDomainData(tmp); for (let i = 0; i < an.fftSize && i < 1024; i++) v = Math.max(v, Math.abs(tmp[i])); } const o = Math.max(v, (lvls.get(key) || 0) * 0.88); lvls.set(key, o); return o; }
export function meter(c, v) { const [g, w, h] = fit(c), d = clamp((20 * Math.log10(v + 1e-6) + 48) / 50, 0, 1), up = h > w; g.clearRect(0, 0, w, h); g.fillStyle = W.well; g.fillRect(0, 0, w, h); g.fillStyle = v > 0.98 ? W.rec : v > 0.6 ? W.pal[1] : W.pal[0]; if (up) g.fillRect(0, h * (1 - d), w, h * d); else g.fillRect(0, 0, w * d, h); }
export function frame() {
  if (!store.p) return;
  if (E.playing) {
    dirty = true;
    const x = X(position()), w = cv.clientWidth;
    if (view.follow && !cv.matches(':active') && (x > w * 0.86 || x < -4)) box.scrollLeft = Math.max(0, position() * view.ppb - w * 0.12);
    if (E.g) for (const c of $$('canvas[data-mt]')) meter(c, level(E.g.strips.get(c.dataset.mt)?.an, c.dataset.mt));
  } else if (lvls.size) { for (const c of $$('canvas[data-mt]')) meter(c, level(null, c.dataset.mt)); if ([...lvls.values()].every((v) => v < 0.001)) lvls.clear(); }
  if (dirty) { dirty = false; draw(); }
}
onMonde(() => { headsHtml(); redraw(); });
new ResizeObserver(() => { cv.style.width = box.clientWidth + 'px'; cv.style.height = box.clientHeight + 'px'; redraw(); }).observe(box);
on((w) => { if (w === 'param' || w === 'play') return redraw(); if (w !== 'loop') { headsHtml(); resize(); } });
export { COLORS, num, fmtVal };
