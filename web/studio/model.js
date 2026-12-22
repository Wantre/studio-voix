// Le projet : pistes, clips, notes. Toute modification passe par edit() pour être annulable et enregistrée.
export const uid = (p = 'x') => p + Math.random().toString(36).slice(2, 9);
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const clone = (o) => JSON.parse(JSON.stringify(o));

export const COLORS = ['#ffc94a', '#ff7d5c', '#f06aa8', '#b58bff', '#6fa8ff', '#4fd0d6', '#63d08a', '#c3d64f'];
export const store = { p: null, sel: new Set(), track: null, clip: null, assets: new Map() }; // assets : id → AudioBuffer

const subs = new Set();
export const on = (f) => { subs.add(f); return () => subs.delete(f); };
export const emit = (what) => { for (const f of subs) f(what); };

export function newProject(name = 'Nouveau morceau', o = {}) {
  return { v: 1, id: uid('p'), name, bpm: 140, sig: 4, key: { root: 9, mode: 'minor' }, loop: { on: false, a: 0, b: 16 }, markers: [], tracks: [], lyrics: '',
    fx: { revSize: 0.45, revTone: 0.5, dlyDiv: 0.75, dlyFb: 0.35 }, master: { vol: 0, fx: [], lufs: -10 }, assets: {}, created: Date.now(), updated: Date.now(), ...o };
}
let nCol = 0;
export function newTrack(kind, name, o = {}) {
  return { id: uid('t'), kind, name, color: COLORS[nCol++ % COLORS.length], vol: 0, pan: 0, mute: false, solo: false, rev: 0, dly: 0, filt: 0, fx: [], clips: [], auto: {}, lane: null,
    ...(kind === 'audio' ? { voice: { clean: { on: false, breath: 0.9, sens: 0.4, noise: 0.5, gate: 0.6 }, tune: { on: false, force: 70, formant: 1, width: 0, harmony: 0 } } } : {}),
    ...(kind === 'inst' ? { inst: 'piano', ip: {} } : {}), ...(kind === 'drum' ? { kit: 'trap', pads: {} } : {}), ...o };
}
export const midiClip = (start, len, notes = [], o = {}) => ({ id: uid('c'), type: 'midi', name: 'Mélodie', start, len, clen: len, notes, ...o });
export const drumClip = (start, len, rows = {}, o = {}) => ({ id: uid('c'), type: 'drum', name: 'Batterie', start, len, steps: 16, swing: 0, rows, ...o });
export const audioClip = (start, len, src, o = {}) => ({ id: uid('c'), type: 'audio', name: 'Audio', start, len, src, off: 0, gain: 0, fi: 0.005, fo: 0.01, rev: false, edits: [], takes: [src], ...o });

export const T = (id) => store.p.tracks.find((t) => t.id === id);
export const findClip = (id) => { for (const t of store.p.tracks) { const c = t.clips.find((q) => q.id === id); if (c) return [c, t]; } return [null, null]; };
export const spb = () => 60 / store.p.bpm;
export const endBeat = (p = store.p) => Math.max(4, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.len)));

// ---------- Annuler / rétablir ----------
let undo = [], redo = [], pending = null;
export const history = { undo: () => undo, redo: () => redo };
export function begin(label) { pending ??= { label, snap: JSON.stringify(store.p) }; }
export function commit(what = 'edit') {
  if (!pending) return;
  if (pending.snap !== JSON.stringify(store.p)) { undo.push(pending); if (undo.length > 120) undo.shift(); redo = []; store.p.updated = Date.now(); }
  pending = null;
  emit(what);
}
export function edit(label, f) { begin(label); f(store.p); commit(); }
function swap(from, to) {
  const s = from.pop();
  if (!s) return null;
  to.push({ label: s.label, snap: JSON.stringify(store.p) });
  store.p = JSON.parse(s.snap);
  if (!T(store.track)) store.track = store.p.tracks[0]?.id ?? null;
  store.sel = new Set([...store.sel].filter((id) => findClip(id)[0]));
  if (store.clip && !findClip(store.clip)[0]) store.clip = null;
  emit('edit');
  return s.label;
}
export const doUndo = () => swap(undo, redo);
export const doRedo = () => swap(redo, undo);
export function openProject(p) {
  store.p = { ...newProject(), ...p };
  undo = []; redo = []; pending = null;
  store.sel.clear();
  store.clip = null;
  store.track = p.tracks[0]?.id ?? null;
  emit('open');
}

/** Tempo : les clips audio gardent leur durée réelle, les notes suivent. */
export function setBpm(bpm) {
  bpm = clamp(Math.round(bpm * 100) / 100, 40, 240);
  edit('Tempo', (p) => { const k = bpm / p.bpm; for (const t of p.tracks) for (const c of t.clips) if (c.type === 'audio') c.len *= k; p.bpm = bpm; });
}

// ---------- Opérations sur les clips ----------
export function splitAt(ids, beat) {
  edit('Couper', (p) => {
    for (const t of p.tracks) for (const c of [...t.clips]) {
      if (!ids.has(c.id) || beat <= c.start + 0.01 || beat >= c.start + c.len - 0.01) continue;
      const d = beat - c.start, r = clone(c);
      r.id = uid('c'); r.start = beat; r.len = c.len - d; c.len = d;
      if (c.type === 'audio') { const s = d * spb(); if (c.rev) c.off += r.len * spb(); else r.off = c.off + s; c.fo = 0.004; r.fi = 0.004; }
      else r.shift = ((c.shift || 0) + d) % (c.type === 'midi' ? c.clen : c.steps / 4);
      t.clips.push(r);
    }
  });
}
export function duplicate(ids) {
  const list = [...ids].map((id) => findClip(id)).filter((q) => q[0]);
  if (!list.length) return;
  const a = Math.min(...list.map(([c]) => c.start)), b = Math.max(...list.map(([c]) => c.start + c.len));
  const out = new Set();
  edit('Dupliquer', () => { for (const [c, t] of list) { const n = clone(c); n.id = uid('c'); n.start += b - a; t.clips.push(n); out.add(n.id); } });
  store.sel = out;
  emit('sel');
}
export const remove = (ids) => edit('Supprimer', (p) => { for (const t of p.tracks) t.clips = t.clips.filter((c) => !ids.has(c.id)); store.sel.clear(); if (store.clip && !findClip(store.clip)[0]) store.clip = null; });

/** Notes d'un clip, répétitions comprises, en temps du morceau : [{ t, d, n, v }] entre a et b. */
export function notesIn(c, a, b) {
  const out = [], L = c.clen, sh = c.shift || 0;
  for (let k = Math.floor((a - c.start + sh) / L) - 1; k * L < b - c.start + sh; k++) for (const n of c.notes) {
    const t = c.start - sh + k * L + n.t;
    if (n.t < L && t >= a - 1e-9 && t < b - 1e-9 && t >= c.start - 1e-9 && t < c.start + c.len - 1e-6) out.push({ t, d: Math.min(n.d, c.start + c.len - t, L - n.t + 1e-6), n: n.n, v: n.v });
  }
  return out;
}
export function hitsIn(c, a, b) {
  const out = [], L = c.steps / 4, sh = c.shift || 0;
  for (let k = Math.floor((a - c.start + sh) / L) - 1; k * L < b - c.start + sh; k++) for (const [pad, row] of Object.entries(c.rows)) for (const [s, q] of Object.entries(row)) {
    const st = Number(s);
    if (st >= c.steps) continue;
    const base = c.start - sh + k * L + st / 4 + (st % 2 ? (c.swing || 0) * 0.125 : 0);
    const [v, r = 1] = Array.isArray(q) ? q : [q];
    for (let i = 0; i < r; i++) { const t = base + (i * 0.25) / r; if (t >= a - 1e-9 && t < b - 1e-9 && t >= c.start - 1e-9 && t < c.start + c.len - 1e-6) out.push({ t, pad, v: v * (r > 1 ? 0.65 + (0.35 * (i + 1)) / r : 1) }); }
  }
  return out;
}
export const autoAt = (pts, t) => {
  if (!pts?.length) return null;
  if (t <= pts[0].t) return pts[0].v;
  for (let i = 1; i < pts.length; i++) if (t < pts[i].t) { const a = pts[i - 1], b = pts[i]; return a.v + ((b.v - a.v) * (t - a.t)) / Math.max(1e-6, b.t - a.t); }
  return pts[pts.length - 1].v;
};
export const AUTO = { vol: ['Volume', -40, 6, 'dB'], pan: ['Panoramique', -1, 1, ''], rev: ['Réverbe', 0, 1, ''], dly: ['Écho', 0, 1, ''], filt: ['Filtre', -1, 1, ''] };
