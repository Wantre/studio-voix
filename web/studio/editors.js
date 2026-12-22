// Éditeur du clip choisi : piano roll, boîte à rythmes, ou voix (respirations, justesse).
import * as A from '../audio.js';
import { NOTES_FR, noteName } from '../dsp/analyze.js';
import { store, T, findClip, begin, commit, edit, emit, clamp, clone, uid, spb, midiClip, newTrack } from './model.js';
import { E, position, seek, scaleOf, noteOn, padOn, voiceBuf, bufferFor } from './engine.js';
import { KITS, PADS, INST, padName } from './instruments.js';
import * as G from './generate.js';
import { addAsset, channels, mono, decodeFile } from './files.js';
import { wave, view as tv, select } from './timeline.js';
import { W, teinte, bille, encre, pierre, onMonde } from './mondes.js';
import { $, $$, esc, fit, FONT, icon, menu, slider, knob, toast, busy, guard, num, dialog } from './ui.js';

const el = $('#editor');
let cur = null, frameFn = null;
export const frame = () => frameFn?.();
const pos = (cv, e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function drag(cv, e, move, end) { cv.setPointerCapture(e.pointerId); const mv = (m) => move(...pos(cv, m), m), up = () => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); end?.(); }; cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); }
/** Position dans le motif (en temps), ou null hors du clip. */
const inPat = (c, L) => { const b = position(); return b < c.start || b > c.start + c.len ? null : (b - c.start + (c.shift || 0)) % L; };

export function show(force = false) {
  const [c, t] = findClip(store.clip);
  const id = c ? c.id + c.type + (c.src || '') : 'x';
  if (!force && id === cur) return void redraw?.();
  cur = id;
  frameFn = redraw = null;
  if (!c) {
    const tr = T(store.track);
    el.innerHTML = `<div class="empty"><p><b>${tr ? esc(tr.name) : 'Aucun clip choisi'}</b></p><p>${tr && tr.kind !== 'audio' ? 'Double-clique sur la piste pour créer un clip, ou :' : 'Clique sur un clip pour l’ouvrir ici.'}</p>${tr?.kind === 'inst' ? '<button class="btn main" id="mk">Créer une mélodie</button>' : tr?.kind === 'drum' ? '<button class="btn main" id="mk">Créer une batterie</button>' : ''}</div>`;
    const b = $('#mk', el);
    if (b) b.onclick = () => { const s = Math.floor(position() / store.p.sig) * store.p.sig, n = tr.kind === 'drum' ? { id: uid('c'), type: 'drum', name: 'Batterie', start: s, len: 16, ...G.groove('trap') } : midiClip(s, 16, G.melody(store.p.key, [0, 5, 2, 6])); edit('Nouveau clip', () => tr.clips.push(n)); select([n.id], n); };
    return;
  }
  ({ midi: piano, drum: drums, audio })[c.type](c, t);
}
let redraw = null;
onMonde(() => redraw?.());
const live = () => findClip(store.clip)[0];

// ---------- Piano roll ----------
const pr = { ppb: 0, sx: 0, top: 84, snap: 0.25, len: 0.5, lock: true, chord: false, sel: new Set() };
function piano(c, t) {
  pr.sel.clear(); pr.ppb = 0; pr.sx = 0;
  const mid = c.notes.length ? Math.max(...c.notes.map((n) => n.n)) + 5 : 79;
  pr.top = clamp(mid, 24, 115);
  el.innerHTML = `<div class="bar"><b class="tt">${esc(c.name)}</b>
    <label class="ck"><input type="checkbox" id="lock" ${pr.lock ? 'checked' : ''}> Rester dans la gamme</label><label class="ck"><input type="checkbox" id="acc" ${pr.chord ? 'checked' : ''}> Poser des accords</label>
    <label class="in">Grille <select id="sn"><option value="1">1/4</option><option value="0.5">1/8</option><option value="0.25">1/16</option><option value="0.125">1/32</option><option value="0.3333333">Triolet</option><option value="0">Libre</option></select></label>
    <label class="in">Motif <select id="ln">${[4, 8, 16, 32].map((n) => `<option value="${n}">${n / 4} mes.</option>`).join('')}</select></label>
    <button class="btn sm" id="gen" data-menu>${icon('dice')} Écrire pour moi</button><button class="btn sm" id="fix" data-menu>Outils</button><span class="hint">Clic : ajouter. Clic droit : effacer. Glisse le bord : durée. Bas : force.</span></div><canvas class="roll" tabindex="0" aria-label="Notes"></canvas>`;
  const cv = $('canvas', el), KW = 62, VH = 52, RH = 15;
  if (![4, 8, 16, 32].includes(c.clen)) $('#ln', el).insertAdjacentHTML('beforeend', `<option value="${c.clen}">${num(c.clen / 4, 1)} mes.</option>`);
  $('#sn', el).value = String(pr.snap); $('#ln', el).value = String(c.clen);
  $('#lock', el).onchange = (e) => { pr.lock = e.target.checked; }; $('#acc', el).onchange = (e) => { pr.chord = e.target.checked; }; $('#sn', el).onchange = (e) => { pr.snap = Number(e.target.value); redraw(); };
  $('#ln', el).onchange = (e) => { const k = live(), n = Number(e.target.value); edit('Longueur du motif', () => { if (n > k.clen) { const base = k.notes.slice(); for (let q = k.clen; q < n; q += k.clen) k.notes.push(...base.filter((o) => o.t + q < n).map((o) => ({ ...o, t: o.t + q }))); } else k.notes = k.notes.filter((o) => o.t < n); if (k.len === k.clen || k.len < n) k.len = Math.max(k.len, n); k.clen = n; }); pr.ppb = 0; };
  const X = (b) => KW + b * pr.ppb - pr.sx, Bt = (x) => (x - KW + pr.sx) / pr.ppb, Y = (n) => (pr.top - n) * RH, Nn = (y) => pr.top - Math.floor(y / RH), sn = (b) => (pr.snap ? Math.floor(b / pr.snap + 1e-6) * pr.snap : b);
  const inScale = (n) => scaleOf().includes(((n % 12) + 12) % 12), near = (n) => { if (!pr.lock || inScale(n)) return n; return inScale(n - 1) ? n - 1 : n + 1; };
  redraw = () => {
    const k = live(); if (!k || k.type !== 'midi') return;
    const [g, w, h] = fit(cv), H = h - VH;
    if (!w) return;
    if (!pr.ppb) pr.ppb = Math.max(18, (w - KW - 4) / k.clen);
    pr.sx = clamp(pr.sx, 0, Math.max(0, k.clen * pr.ppb - (w - KW)));
    g.fillStyle = W.well; g.fillRect(0, 0, w, h); g.textBaseline = 'middle';
    for (let n = pr.top; Y(n) < H; n--) { const s = inScale(n); g.fillStyle = s ? W.row[2] : W.row[0]; g.fillRect(KW, Y(n), w, RH - 1); if ((((n % 12) + 12) % 12) === store.p.key.root) { g.fillStyle = teinte('#ffc94a') + '2e'; g.fillRect(KW, Y(n), w, RH - 1); } }
    for (let b = 0; b <= k.clen; b += pr.snap && pr.snap * pr.ppb > 6 ? pr.snap : 1) { g.fillStyle = b % 4 === 0 ? '#ffffff4a' : Math.abs(b - Math.round(b)) < 1e-4 ? '#ffffff22' : '#ffffff0d'; g.fillRect(Math.round(X(b)), 0, 1, h); }
    const col = teinte(t.color);
    g.fillStyle = W.row[1]; g.fillRect(KW, H, w, VH);
    for (const n of k.notes) {
      const x = X(n.t), L = Math.max(4, n.d * pr.ppb - 1), y = Y(n.n), s = pr.sel.has(n);
      if (y > -RH && y < H) { g.globalAlpha = 0.45 + 0.55 * n.v; g.fillStyle = s ? '#fff' : pierre(g, col, y + 1, RH - 3); g.beginPath(); g.roundRect(x, y + 1, L, RH - 3, 3); g.fill(); g.globalAlpha = 1; if (L > 30) { g.fillStyle = s ? '#111' : encre(col); g.font = `600 11px ${FONT}`; g.fillText(noteName(n.n), x + 5, y + RH / 2); } }
      g.fillStyle = s ? '#fff' : col; g.fillRect(x + 1, h - 3 - n.v * (VH - 14), 2, n.v * (VH - 14)); bille(g, x + 2, h - 5 - n.v * (VH - 14), 5, s ? '#ffffff' : col);
    }
    g.fillStyle = '#d9d4ca'; g.fillRect(0, 0, KW - 2, H);
    for (let n = pr.top; Y(n) < H; n--) { const q = ((n % 12) + 12) % 12, bl = [1, 3, 6, 8, 10].includes(q); g.fillStyle = bl ? '#1b1a19' : '#efebe2'; g.fillRect(0, Y(n), bl ? KW - 24 : KW - 2, RH - 1); if (!bl) { g.fillStyle = '#4a443c'; g.font = `500 11.500px ${FONT}`; g.fillText(noteName(n), KW - 38, Y(n) + RH / 2); } }
    g.fillStyle = W.row[1]; g.fillRect(0, H, KW, VH); g.fillStyle = W.wink2; g.font = `500 12.500px ${FONT}`; g.fillText('Force', 8, H + VH / 2);
    const pp = inPat(k, k.clen); if (pp !== null) { g.fillStyle = '#fff'; g.fillRect(X(pp), 0, 2, h); }
    if (mq) { g.strokeStyle = '#fff'; g.strokeRect(mq[0], mq[1], mq[2] - mq[0], mq[3] - mq[1]); }
  };
  let mq = null;
  frameFn = () => { if (E.playing) redraw(); };
  new ResizeObserver(() => redraw?.()).observe(cv);
  const hit = (x, y) => { const k = live(); return [...k.notes].reverse().find((n) => { const a = X(n.t), z = Math.max(a + 5, X(n.t + n.d)); return x >= a - 1 && x <= z + 2 && y >= Y(n.n) && y < Y(n.n) + RH; }); };
  const hear = guard(async (n) => { const h = await noteOn(T(t.id), n, 0.8); setTimeout(() => h.off(A.ctx.currentTime), 260); });
  cv.onpointermove = (e) => { if (e.buttons) return; const [x, y] = pos(cv, e), n = hit(x, y); cv.style.cursor = x < KW ? 'pointer' : n ? (x > X(n.t + n.d) - 7 ? 'ew-resize' : 'grab') : y > cv.clientHeight - VH ? 'ns-resize' : 'crosshair'; };
  cv.oncontextmenu = (e) => e.preventDefault();
  cv.onpointerdown = (e) => {
    const [x, y] = pos(cv, e), k = live(), H = cv.clientHeight - VH;
    cv.focus({ preventScroll: true });
    if (x < KW) { if (y < H) hear(Nn(y)); return; }
    if (y > H) {
      begin('Force des notes');
      const set = (px, py) => { const v = clamp(1 - (py - H - 6) / (VH - 10), 0.1, 1); for (const n of k.notes) if (Math.abs(X(n.t) - px) < 6) (pr.sel.has(n) ? [...pr.sel] : [n]).forEach((q) => { q.v = v; }); redraw(); };
      set(x, y);
      return drag(cv, e, set, () => commit());
    }
    let n = hit(x, y);
    if (e.button === 2) { begin('Effacer'); const rm = (px, py) => { const q = hit(px, py); if (q) { k.notes.splice(k.notes.indexOf(q), 1); pr.sel.delete(q); redraw(); } }; rm(x, y); return drag(cv, e, rm, () => commit()); }
    if (!n && (e.shiftKey || e.ctrlKey)) { mq = [x, y, x, y]; return drag(cv, e, (px, py) => { mq[2] = px; mq[3] = py; redraw(); }, () => { const [a, b, c2, d] = mq; mq = null; pr.sel = new Set(k.notes.filter((q) => X(q.t + q.d) > Math.min(a, c2) && X(q.t) < Math.max(a, c2) && Y(q.n) + RH > Math.min(b, d) && Y(q.n) < Math.max(b, d))); redraw(); }); }
    begin(n ? 'Déplacer la note' : 'Ajouter une note');
    if (!n) {
      const m = near(Nn(y)), at = clamp(sn(Bt(x)), 0, k.clen - 0.05), add = [];
      const sc = pr.chord ? [0, 2, 4] : [0];
      let q = m; const up = (z, s) => { for (; s > 0;) { z++; if (inScale(z)) s--; } return z; };
      for (const s of sc) { q = s ? up(m, s) : m; add.push({ t: at, d: Math.min(pr.len, k.clen - at), n: q, v: 0.82 }); }
      k.notes.push(...add); n = add[0]; pr.sel = new Set(add); add.forEach((o) => hear(o.n)); redraw();
      return drag(cv, e, (px) => { const d = Math.max(pr.snap || 0.06, sn(Bt(px)) + (pr.snap || 0) - at); for (const o of add) o.d = Math.min(d, k.clen - at); pr.len = n.d; redraw(); }, () => commit());
    }
    if (!pr.sel.has(n)) pr.sel = new Set([n]);
    const list = [...pr.sel].map((o) => ({ o, t: o.t, d: o.d, n: o.n })), edge = x > X(n.t + n.d) - 7, b0 = Bt(x), n0 = Nn(y);
    let last = n.n;
    hear(n.n);
    drag(cv, e, (px, py) => {
      const db = Bt(px) - b0, dt = pr.snap ? Math.round(db / pr.snap) * pr.snap : db, dn = Nn(py) - n0;
      if (edge) { for (const q of list) q.o.d = clamp(q.d + dt, pr.snap || 0.05, k.clen - q.t); pr.len = n.d; } else { const lo = Math.max(dt, -Math.min(...list.map((q) => q.t))); for (const q of list) { q.o.t = Math.min(k.clen - 0.05, q.t + lo); q.o.n = clamp(near(q.n + dn), 12, 120); } if (n.n !== last) { last = n.n; hear(last); } }
      redraw();
    }, () => commit());
  };
  cv.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey) { const [x] = pos(cv, e), b = Bt(x); pr.ppb = clamp(pr.ppb * Math.exp(-e.deltaY * 0.002), (cv.clientWidth - KW - 4) / live().clen, 400); pr.sx = b * pr.ppb - x + KW; } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) pr.sx += e.deltaX || e.deltaY; else pr.top = clamp(pr.top - Math.sign(e.deltaY) * 3, 24, 120); redraw(); }, { passive: false });
  cv.onkeydown = (e) => {
    const k = live(), S = pr.sel.size ? [...pr.sel] : [];
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.length) { edit('Effacer', () => { k.notes = k.notes.filter((n) => !pr.sel.has(n)); }); pr.sel.clear(); }
    else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { pr.sel = new Set(k.notes); redraw(); }
    else if (e.key.startsWith('Arrow') && S.length) { const d = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key], o = e.shiftKey ? 12 : 1; edit('Déplacer', () => { for (const n of S) { n.t = clamp(n.t + d[0] * (pr.snap || 0.25), 0, k.clen - 0.05); let m = n.n + d[1] * o; while (pr.lock && o === 1 && d[1] && !inScale(m)) m += d[1]; n.n = clamp(m, 12, 120); } }); if (d[1]) hear(S[0].n); }
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  const put = (label, notes) => { const k = live(); edit(label, () => { k.notes = notes.filter((n) => n.t < k.clen); }); pr.sel.clear(); pr.top = clamp(Math.max(...k.notes.map((n) => n.n)) + 5, 24, 115); redraw(); };
  const prog = () => G.PROGS[Math.floor(Math.random() * G.PROGS.length)][1], K = () => store.p.key;
  $('#gen', el).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(), n = Math.max(1, live().clen / 4); menu([{ head: 'Mélodie' }, { t: 'Simple', run: () => put('Mélodie', G.melody(K(), prog(), { dens: 0.2, bars: n })) }, { t: 'Vivante', run: () => put('Mélodie', G.melody(K(), prog(), { dens: 0.9, bars: n })) }, { head: 'Accords' }, ...[['tenu', 'Tenus'], ['arpege', 'Arpège'], ['pulse', 'Trois coups'], ['soul', 'Soul'], ['contre', 'À contretemps']].map(([s, nm]) => ({ t: nm, run: () => put('Accords', G.chords(K(), prog(), s, n)) })), { head: 'Suite d’accords précise' }, ...G.PROGS.slice(0, 6).map(([nm, q]) => ({ t: nm, run: () => put(nm, G.chords(K(), q, 'tenu', n)) })), { head: 'Basse' }, { t: '808 posée', run: () => put('Basse', G.bass(K(), prog(), undefined, { bars: n })) }, { t: '808 qui glisse', run: () => put('Basse', G.bass(K(), prog(), [[0, 1.5, 2.75], [0, 0.75, 2.5]], { slide: true, bars: n })) }], r.left, r.bottom + 4); };
  $('#fix', el).onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect(), k = live(), S = pr.sel.size ? [...pr.sel] : k.notes, f = (l, fn) => ({ t: l, off: !S.length, run: () => { edit(l, () => S.forEach(fn)); redraw(); } }), q = pr.snap || 0.25;
    menu([{ head: pr.sel.size ? `${pr.sel.size} note(s) choisie(s)` : 'Toutes les notes' }, f('Caler sur la grille', (n) => { n.t = Math.min(k.clen - 0.05, Math.round(n.t / q) * q); }), f('Humaniser', (n) => { n.t = clamp(n.t + (Math.random() - 0.5) * 0.05, 0, k.clen - 0.05); n.v = clamp(n.v + (Math.random() - 0.5) * 0.22, 0.2, 1); }), f('Remettre dans la gamme', (n) => { while (!inScale(n.n)) n.n--; }), f('Octave au-dessus', (n) => { n.n = Math.min(120, n.n + 12); }), f('Octave en dessous', (n) => { n.n = Math.max(12, n.n - 12); }), f('Lier les notes', (n) => { const nx = k.notes.filter((o) => o.t > n.t + 0.01).sort((a, b) => a.t - b.t)[0]; n.d = (nx ? nx.t : k.clen) - n.t; }), f('Raccourcir de moitié', (n) => { n.d = Math.max(0.06, n.d / 2); }),
      { t: 'Strum (guitare)', off: !S.length, run: () => { edit('Strum', () => { const by = {}; S.forEach((n) => (by[n.t.toFixed(2)] ??= []).push(n)); Object.values(by).forEach((l) => l.sort((a, b) => a.n - b.n).forEach((n, i) => { n.t = Math.min(k.clen - 0.05, n.t + i * 0.035); })); }); redraw(); } }, { t: 'Jouer à l’envers', off: !S.length, run: () => { edit('Envers', () => S.forEach((n) => { n.t = Math.max(0, k.clen - n.t - n.d); })); redraw(); } }, '-', { t: 'Tout effacer', off: !k.notes.length, run: () => { edit('Tout effacer', () => { k.notes = []; }); pr.sel.clear(); redraw(); } }], r.left, r.bottom + 4);
  };
  redraw();
}

// ---------- Boîte à rythmes ----------
const dr = { roll: 1, pad: 'kick' };
function drums(c, t) {
  el.innerHTML = `<div class="bar"><b class="tt">${esc(c.name)}</b>
    <label class="in">Kit <select id="kit">${Object.entries(KITS).map(([k, q]) => `<option value="${k}" ${t.kit === k ? 'selected' : ''}>${q.nom}</option>`).join('')}</select></label><button class="btn sm" id="grv" data-menu>Rythmes</button><button class="btn sm" id="vary">${icon('dice')} Varier</button>
    <label class="in">Pas <select id="st">${[16, 32, 64].map((n) => `<option ${c.steps === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <span class="seg" role="group" aria-label="Roulement">${[1, 2, 3, 4, 6].map((n) => `<button data-r="${n}" aria-pressed="${dr.roll === n}">×${n}</button>`).join('')}</span><span id="sw" class="mini"></span><button class="btn sm" id="clr">Vider</button></div>
    <div class="split"><canvas class="roll" aria-label="Pas de la batterie"></canvas><aside id="pad" class="padset"></aside></div>`;
  const cv = $('canvas', el), KW = 128;
  slider($('#sw', el), { nom: 'Swing', min: 0, max: 1, def: 0, get: () => live()?.swing || 0, set: (v) => { live().swing = v; } });
  const cell = () => { const k = live(), [, w, h] = [0, cv.clientWidth, cv.clientHeight]; return { cw: (w - KW) / k.steps, rh: h / PADS.length }; };
  redraw = () => {
    const k = live(); if (!k || k.type !== 'drum') return;
    const [g, w, h] = fit(cv), { cw, rh } = cell(), tr = T(t.id);
    if (h < 40 || cw < 2) return;
    g.fillStyle = W.well; g.fillRect(0, 0, w, h); g.textBaseline = 'middle';
    const pp = inPat(k, k.steps / 4), at = pp === null || !E.playing ? -1 : Math.floor(pp * 4);
    PADS.forEach(([p, nm], r) => {
      const y = r * rh;
      if (dr.pad === p) { g.fillStyle = W.row[2]; g.fillRect(0, y, w, rh); bille(g, 9, y + rh / 2, 4, teinte(t.color)); }
      g.fillStyle = dr.pad === p ? '#fff' : W.wink2; g.font = `500 13px ${FONT}`; g.fillText(tr.pads[p]?.name || nm, 20, y + rh / 2, KW - 26);
      const gr = Math.min(rh * 0.36, cw * 0.42), mid = y + rh / 2;
      g.fillStyle = '#00000059'; g.beginPath(); g.roundRect(KW, mid - gr - 1, w - KW - 8, gr * 2 + 2, gr + 1); g.fill(); g.fillStyle = '#ffffff12'; g.beginPath(); g.roundRect(KW, mid + gr - 1, w - KW - 8, 2, 1); g.fill();
      for (let s = 0; s < k.steps; s++) {
        const q = k.rows[p]?.[s], x = KW + s * cw;
        g.fillStyle = s === at ? '#ffffff5c' : s % 4 ? '#ffffff1f' : '#ffffff47'; g.beginPath(); g.arc(x + cw / 2, mid, s % 4 ? 1.6 : 2.4, 0, 7); g.fill();
        if (q === undefined) continue;
        const [v, n = 1] = Array.isArray(q) ? q : [q];
        const c2 = s === at ? '#ffffff' : teinte(t.color);
        if (n === 1) bille(g, x + cw / 2, mid, gr * (0.55 + 0.45 * v), c2); else for (let i = 0; i < n; i++) bille(g, x + ((i + 0.5) * cw) / n, mid, Math.min(gr * 0.8, (cw / n) * 0.52), c2);
      }
    });
    for (let s = 16; s < k.steps; s += 16) { g.fillStyle = '#ffffff38'; g.fillRect(KW + s * cw - 0.5, 0, 1, h); }
  };
  frameFn = () => { if (E.playing) redraw(); };
  new ResizeObserver(() => redraw?.()).observe(cv);
  const hear = guard((p) => padOn(T(t.id), p));
  cv.oncontextmenu = (e) => e.preventDefault();
  cv.onpointerdown = (e) => {
    const [x, y] = pos(cv, e), k = live(), { cw, rh } = cell(), p = PADS[clamp(Math.floor(y / rh), 0, PADS.length - 1)][0];
    if (dr.pad !== p) { dr.pad = p; padset(); redraw(); }
    if (x < KW) return hear(p);
    const s0 = Math.floor((x - KW) / cw), was = k.rows[p]?.[s0], del = e.button === 2 || (was !== undefined && !e.shiftKey && (Array.isArray(was) ? was[1] : 1) === dr.roll);
    begin(del ? 'Effacer un coup' : 'Poser un coup');
    if (e.shiftKey && was !== undefined) { const v0 = Array.isArray(was) ? was[0] : was; return drag(cv, e, (px, py) => { const v = clamp(v0 + (y - py) / 80, 0.15, 1); k.rows[p][s0] = Array.isArray(was) ? [v, was[1]] : v; redraw(); }, () => commit()); }
    const put = (px) => { const s = Math.floor((px - KW) / cw); if (s < 0 || s >= k.steps) return; if (del) delete k.rows[p]?.[s]; else (k.rows[p] ??= {})[s] = dr.roll > 1 ? [0.8, dr.roll] : 0.9; redraw(); };
    put(x); if (!del && !E.playing) hear(p);
    drag(cv, e, put, () => commit());
  };
  $$('[data-r]', el).forEach((b) => { b.onclick = () => { dr.roll = Number(b.dataset.r); $$('[data-r]', el).forEach((q) => q.setAttribute('aria-pressed', q === b)); }; });
  $('#kit', el).onchange = (e) => { edit('Kit', () => { T(t.id).kit = e.target.value; }); hear('kick'); };
  $('#st', el).onchange = (e) => { const k = live(), n = Number(e.target.value); edit('Longueur', () => { for (const r of Object.values(k.rows)) { if (n > k.steps) for (const [s, v] of Object.entries(r)) for (let q = k.steps; q < n; q += k.steps) r[Number(s) + q] = clone(v); else for (const s of Object.keys(r)) if (Number(s) >= n) delete r[s]; } k.steps = n; }); redraw(); };
  $('#grv', el).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(Object.entries(G.GROOVES).map(([id, q]) => ({ t: q[0], run: () => { const k = live(); edit('Rythme', () => { Object.assign(k, G.groove(id), { name: q[0] }); }); show(true); } })), r.left, r.bottom + 4); };
  $('#vary', el).onclick = () => { const k = live(); edit('Varier', () => { k.rows = G.vary(k.rows, k.steps); }); redraw(); };
  $('#clr', el).onclick = () => { const k = live(); edit('Vider', () => { k.rows = {}; }); redraw(); };
  function padset() {
    const a = $('#pad', el), tr = () => T(t.id), o = () => (tr().pads[dr.pad] ??= {}), rd = () => tr().pads[dr.pad] || {};
    a.innerHTML = `<h3>${esc(rd().name || padName(dr.pad))}</h3><div class="knobs"></div><div class="row"><label class="btn sm">Mon son<input type="file" accept="audio/*" hidden></label>${rd().src ? '<button class="btn sm" id="ps">Son du kit</button>' : ''}</div>`;
    const kn = $('.knobs', a), D = (nom, k, min, max, def, unit, step) => knob(kn, { nom, min, max, def, unit, step, get: () => rd()[k] ?? def, set: (v) => { o()[k] = v; } }, dr.pad);
    D('Volume', 'vol', -24, 12, 0, 'dB'); D('Hauteur', 'tune', -24, 24, 0, 'dt', 1); D('Placement', 'pan', -1, 1, 0); D('Début', 'a', 0, 0.9, 0);
    $('input', a).onchange = guard(async (e) => { const f = e.target.files[0]; if (!f) return; const b = await decodeFile(f), n = f.name.replace(/\.\w+$/, ''), src = await addAsset(n, channels(b).slice(0, 2), b.sampleRate); edit('Son du pad', () => Object.assign(o(), { src, name: n.slice(0, 18) })); padset(); redraw(); padOn(tr(), dr.pad); });
    const ps = $('#ps', a); if (ps) ps.onclick = () => { edit('Son du kit', () => { delete o().src; delete o().name; }); padset(); redraw(); };
  }
  padset(); redraw();
}

// ---------- Voix et sons ----------
const au = { mode: 'son' };
function audio(c, t) {
  const v = () => voiceBuf.get(t.id + live()?.src), nm = store.p.assets[c.src]?.name || c.name;
  el.innerHTML = `<div class="bar"><b class="tt">${esc(c.name)}</b><span class="seg" role="group" aria-label="Affichage"><button data-m="son" aria-pressed="${au.mode === 'son'}">Son</button><button data-m="note" aria-pressed="${au.mode === 'note'}">Justesse</button></span>
    ${c.takes?.length > 1 ? `<label class="in">Prise <select id="tk">${c.takes.map((s, i) => `<option value="${s}" ${s === c.src ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>` : ''}
    <button class="btn sm" id="tool" data-menu>Transformer</button><button class="btn sm" id="layer" data-menu>Ajouter des voix</button><button class="btn sm" id="coach">Coach</button><span id="gn" class="mini"></span><span class="hint" id="ah"></span></div><canvas class="roll" aria-label="${esc(nm)}"></canvas>`;
  const cv = $('canvas', el);
  slider($('#gn', el), { nom: 'Gain', min: -24, max: 18, def: 0, unit: 'dB', get: () => live()?.gain ?? 0, set: (q) => { live().gain = q; } });
  let nt = [0, 0];
  redraw = () => {
    const k = live(); if (!k || k.type !== 'audio') return;
    const [g, w, h] = fit(cv), tr = T(t.id), raw = store.assets.get(k.src), b = bufferFor(k, tr), d = k.len * spb(), s0 = k.off, s1 = k.off + d, X = (s) => ((s - s0) / d) * w, V = v();
    g.fillStyle = W.well; g.fillRect(0, 0, w, h); g.textBaseline = 'middle'; g.font = `500 13px ${FONT}`;
    if (!raw) return;
    for (let q = Math.ceil(k.start); q < k.start + k.len; q++) { g.fillStyle = q % store.p.sig ? '#ffffff10' : '#ffffff2c'; g.fillRect(((q - k.start) / k.len) * w, 0, 1, h); }
    const hint = $('#ah', el);
    if (au.mode === 'note' && V?.curve) {
      const C = V.curve, ns = C.notes.filter(Boolean); let lo = Math.min(...ns) - 3, hi = Math.max(...ns) + 3; if (hi - lo < 14) { const m = (hi + lo) / 2; lo = m - 7; hi = m + 7; } nt = [lo, hi];
      const Y = (n) => h - ((n - lo) / (hi - lo)) * h, sc = scaleOf(), rh = h / (hi - lo);
      for (let n = Math.ceil(lo); n <= hi; n++) { const q = ((n % 12) + 12) % 12; if (sc.includes(q)) { g.fillStyle = q === store.p.key.root ? teinte('#ffc94a') + '2e' : '#ffffff0c'; g.fillRect(0, Y(n) - rh / 2, w, rh - 1); g.fillStyle = W.wink2; g.fillText(noteName(n), 6, Y(n)); } }
      for (const q of runs(C)) { if (q.b < s0 || q.a > s1) continue; const own = (tr.edits?.[k.src] || []).some((e) => e.a <= q.a + 0.03 && e.b >= q.b - 0.03); g.fillStyle = own ? W.rec + '80' : '#ffffff24'; g.beginPath(); g.roundRect(X(q.a), Y(q.n) - rh * 0.42, Math.max(4, X(q.b) - X(q.a)), rh * 0.84, 4); g.fill(); }
      const line = (arr, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); let on = false; for (let i = Math.max(0, Math.floor(s0 / C.hop)); i < arr.length && i * C.hop < s1; i++) { if (!arr[i]) { on = false; continue; } const y = Y(69 + 12 * Math.log2(arr[i] / 440)), x = X(i * C.hop); on ? g.lineTo(x, y) : g.moveTo(x, y); on = true; } g.stroke(); };
      line(C.raw, W.wink2, 1.5); line(C.tuned, teinte(t.color), 2.6);
      hint.textContent = 'Ligne fine : ta voix. Ligne épaisse : corrigée. Glisse une note pour la changer, double-clic pour l’annuler.';
    } else {
      if (V?.breaths && !k.rev) for (const [a, z] of V.breaths) { g.fillStyle = W.rec + '55'; g.fillRect(X(a), 0, X(z) - X(a), h); }
      g.fillStyle = W.wink2 + '88'; if (k.rev) { g.save(); g.translate(w, 0); g.scale(-1, 1); } wave(g, raw, s0, s1, 0, 6, w, h - 12);
      if (b !== raw) { g.fillStyle = teinte(t.color); wave(g, b, s0, s1, 0, 6, w, h - 12); }
      if (k.rev) g.restore();
      hint.textContent = au.mode === 'note' ? 'Active l’autotune dans l’onglet Voix pour voir la justesse.' : V?.breaths?.length ? `${V.breaths.length} respiration(s) enlevée(s), en rouge.` : tr.voice.clean.on ? '' : 'L’anti-respiration est dans l’onglet Voix.';
    }
    const p = position(); if (p >= k.start && p <= k.start + k.len) { g.fillStyle = '#fff'; g.fillRect(((p - k.start) / k.len) * w, 0, 2, h); }
  };
  frameFn = () => { if (E.playing) redraw(); };
  new ResizeObserver(() => redraw?.()).observe(cv);
  const note = (x, y) => { const k = live(), C = v()?.curve; if (au.mode !== 'note' || !C) return null; const s = k.off + (x / cv.clientWidth) * k.len * spb(), n = nt[0] + (1 - y / cv.clientHeight) * (nt[1] - nt[0]); return runs(C).find((q) => s >= q.a && s <= q.b && Math.abs(q.n - n) < 1); };
  cv.onpointermove = (e) => { if (!e.buttons) cv.style.cursor = note(...pos(cv, e)) ? 'ns-resize' : 'pointer'; };
  cv.onpointerdown = (e) => {
    const [x, y] = pos(cv, e), q = note(x, y), k = live();
    if (!q) return seek(k.start + (x / cv.clientWidth) * k.len);
    begin('Changer une note');
    const tr = T(t.id), list = ((tr.edits ??= {})[k.src] ??= []), sc = scaleOf(), o = q.n;
    let ed = null;
    drag(cv, e, (px, py) => { let n = Math.round(o + ((y - py) / cv.clientHeight) * (nt[1] - nt[0])); while (!sc.includes(((n % 12) + 12) % 12)) n--; if (!ed) { if (n === o) return; for (let i = list.length - 1; i >= 0; i--) if (list[i].a < q.b && list[i].b > q.a) list.splice(i, 1); ed = { a: q.a, b: q.b, n }; list.push(ed); } ed.n = n; const C = v().curve; C.notes.fill(n, Math.round(q.a / C.hop), Math.round(q.b / C.hop)); redraw(); }, () => commit());
  };
  cv.ondblclick = (e) => { const q = note(...pos(cv, e)), k = live(), tr = T(t.id); if (q && tr.edits?.[k.src]) edit('Note d’origine', () => { tr.edits[k.src] = tr.edits[k.src].filter((o) => o.b <= q.a + 0.01 || o.a >= q.b - 0.01); }); };
  $$('[data-m]', el).forEach((b) => { b.onclick = () => { au.mode = b.dataset.m; $$('[data-m]', el).forEach((q) => q.setAttribute('aria-pressed', q === b)); redraw(); }; });
  const tk = $('#tk', el); if (tk) tk.onchange = () => edit('Choisir une prise', () => { live().src = tk.value; });
  $('#tool', el).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(transforms(live(), T(t.id)), r.left, r.bottom + 4); };
  $('#layer', el).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(layers(live(), T(t.id)), r.left, r.bottom + 4); };
  $('#coach', el).onclick = guard(() => coach(live(), T(t.id)));
  redraw();
}
const runs = (C) => { const o = []; for (let i = 0, a = -1; i <= C.notes.length; i++) { const n = C.notes[i] || 0; if (a >= 0 && n !== C.notes[a]) { if ((i - a) * C.hop > 0.04) o.push({ a: a * C.hop, b: i * C.hop, n: C.notes[a] }); a = -1; } if (n && a < 0) a = i; } return o; };

/** Remplace le son d'un clip par une version calculée. */
async function rework(label, c, t, f) {
  busy('tr', label + '…');
  try {
    const b = store.assets.get(c.src), sr = b.sampleRate, k = spb(), s = Math.floor(c.off * sr), n = Math.ceil(c.len * k * sr), chs = channels(b).map((x) => x.slice(s, s + n));
    const out = await f(chs, sr), src = await addAsset(`${c.name} (${label})`, out, sr);
    edit(label, () => { Object.assign(c, { src, takes: [src], off: 0, len: out[0].length / sr / k }); });
    show(true);
  } finally { busy('tr'); }
}
export function transforms(c, t) {
  const tp = (n) => ({ t: `${n > 0 ? '+' : '−'}${Math.abs(n)} demi-ton${Math.abs(n) > 1 ? 's' : ''}`, run: () => rework('Transposer', c, t, async (chs, sr) => (await A.dsp('transpose', { chs, sr, semis: n })).chs) });
  const st = (k, nm) => ({ t: nm, run: () => rework('Étirer', c, t, async (chs, sr) => (await A.dsp('stretch', { chs, sr, k })).chs) });
  return [{ t: 'Jouer à l’envers', on: c.rev, run: () => { edit('Envers', () => { c.rev = !c.rev; }); redraw?.(); } }, { t: 'Normaliser le volume', run: () => { const b = store.assets.get(c.src), s = Math.floor(c.off * b.sampleRate), n = Math.floor(c.len * spb() * b.sampleRate); let m = 1e-6; for (const x of channels(b)) for (let i = s; i < s + n && i < x.length; i++) m = Math.max(m, Math.abs(x[i])); edit('Normaliser', () => { c.gain = clamp(-1 - 20 * Math.log10(m), -24, 18); }); show(true); } }, '-', { head: 'Hauteur' }, tp(1), tp(2), tp(12), tp(-1), tp(-2), tp(-12), '-', { head: 'Durée, sans changer la hauteur' },
    { t: 'Caler sur le tempo du morceau', off: !c.bpm || Math.abs(c.bpm - store.p.bpm) < 0.05, run: async () => { const k = c.bpm / store.p.bpm; await rework('Étirer', c, t, async (chs, sr) => (await A.dsp('stretch', { chs, sr, k })).chs); edit('Tempo du clip', () => { c.bpm = store.p.bpm; }); } }, st(2, 'Deux fois plus lent'), st(0.5, 'Deux fois plus vite'), '-', { head: 'Convertir' }, { t: 'Fredonnement en mélodie', run: () => humFrom(c, t) }, { t: 'Beatbox en batterie', run: () => beatFrom(c, t) }, { t: 'Découper sur les pads', run: () => chop(c) }, { t: 'Mettre dans le sampler', run: () => edit('Sampler', (p) => { const n = newTrack('inst', `Sampler ${c.name}`.slice(0, 40), { inst: 'sampler', sample: c.src, ip: { start: 0 }, clips: [midiClip(c.start, 4, [{ t: 0, d: 1, n: 60, v: 0.9 }])] }); p.tracks.push(n); store.track = n.id; }) }];
}
const part = (c) => { const b = store.assets.get(c.src), sr = b.sampleRate, s = Math.floor(c.off * sr); return { x: mono(b).slice(s, s + Math.ceil(c.len * spb() * sr)), sr }; };
export async function humFrom(c, t) {
  busy('hum', 'J’écris les notes…');
  try {
    const { x, sr } = part(c), k = spb(), list = await A.dsp('hum', { x, sr, key: store.p.key });
    if (!list.length) throw new Error('aucune note reconnue, fredonne plus fort et plus près du micro');
    // Calé au seizième, à l'octave du piano si la voix est grave.
    const up = list.reduce((s, n) => s + n.n, 0) / list.length < 55 ? 12 : 0, len = Math.max(4, Math.ceil(c.len / 4) * 4);
    const notes = list.map((n) => ({ t: Math.round((n.t / k) * 4) / 4, d: Math.max(0.25, Math.round((n.d / k) * 4) / 4), n: n.n + up, v: n.v })).filter((n) => n.t < len);
    const m = midiClip(Math.max(0, c.start), len, notes, { name: 'Fredonné' });
    edit('Fredonner en mélodie', (p) => { p.tracks.push(newTrack('inst', 'Mélodie fredonnée', { inst: 'piano', vol: -4, rev: 0.2, clips: [m] })); if (t && t.name === 'Fredonne') t.mute = true; });
    select([m.id], m);
    toast(`${notes.length} notes écrites, change l’instrument dans l’onglet Effets`);
  } finally { busy('hum'); }
}
export async function beatFrom(c, t) {
  busy('hum', 'J’écris la batterie…');
  try {
    const { x, sr } = part(c), k = spb(), hs = await A.dsp('beatbox', { x, sr });
    if (!hs.length) throw new Error('aucun coup reconnu, rapproche-toi du micro');
    const steps = clamp(Math.ceil((c.len * 4) / 16) * 16, 16, 128), rows = {};
    for (const h of hs) { const s = Math.round((h.t / k) * 4); if (s < steps) (rows[h.pad] ??= {})[s] = h.v; }
    const m = { id: uid('c'), type: 'drum', name: 'Beatbox', start: Math.max(0, c.start), len: steps / 4, steps, swing: 0, rows };
    edit('Beatbox en batterie', (p) => { p.tracks.push(newTrack('drum', 'Batterie beatbox', { clips: [m] })); if (t && t.name === 'Beatbox') t.mute = true; });
    select([m.id], m);
    toast(`${hs.length} coups reconnus`);
  } finally { busy('hum'); }
}
async function chop(c) {
  const { x, sr } = part(c), cuts = await A.dsp('slices', { x, sr, max: PADS.length }), D = store.assets.get(c.src).duration, pads = {}, rows = {};
  cuts.forEach((s, i) => { const p = PADS[i][0], e = cuts[i + 1] ?? x.length / sr; pads[p] = { src: c.src, name: `Tranche ${i + 1}`, a: (c.off + s) / D, b: (c.off + e) / D }; const st = Math.round((s / spb()) * 4); if (st < 64) rows[p] = { [st]: 0.9 }; });
  const steps = clamp(Math.ceil((c.len * 4) / 16) * 16, 16, 64), m = { id: uid('c'), type: 'drum', name: 'Découpe', start: c.start, len: steps / 4, steps, swing: 0, rows };
  edit('Découper', (p) => p.tracks.push(newTrack('drum', `Découpe ${c.name}`.slice(0, 40), { pads, clips: [m] })));
  select([m.id], m);
  toast(`${cuts.length} tranches posées sur les pads`);
}
export function layers(c, t) {
  const add = (nm, o, set) => ({ t: nm, run: async () => {
    busy('lay', `${nm}…`);
    try {
      const b = store.assets.get(c.src), vb = voiceBuf.get(t.id + c.src)?.buf, x = mono(vb && !t.voice.tune.on ? vb : b), r = await A.dsp('layer', { x, sr: b.sampleRate, key: store.p.key, degrees: 0, cents: 0, formant: 1, force: t.voice.tune.on ? t.voice.tune.force : 60, ...o });
      const src = await addAsset(`${c.name} ${nm}`, [r.L], b.sampleRate);
      edit(nm, (p) => { const n = newTrack('audio', `${t.name} ${nm.toLowerCase()}`.slice(0, 40), { fx: clone(t.fx).map((f) => ({ ...f, id: uid('f') })), rev: Math.min(1, t.rev + 0.1), dly: t.dly, vol: -9, ...set }); n.voice.clean = { ...t.voice.clean }; n.clips.push({ ...clone(c), id: uid('c'), src, takes: [src], name: nm }); p.tracks.splice(p.tracks.indexOf(t) + 1, 0, n); });
      toast(`${nm} : nouvelle piste sous ${t.name}`);
    } finally { busy('lay'); }
  } });
  return [add('Double gauche', { cents: -11, formant: 0.98 }, { pan: -0.75 }), add('Double droite', { cents: 10, formant: 1.02 }, { pan: 0.75 }), '-', { head: 'Harmonies dans la gamme' }, add('Tierce au-dessus', { degrees: 2 }, { pan: 0.45 }), add('Quinte au-dessus', { degrees: 4 }, { pan: -0.45 }), add('Tierce en dessous', { degrees: -2 }, { pan: -0.4 }), add('Octave au-dessus', { degrees: 7, formant: 1.08 }, { vol: -13 }), add('Octave en dessous', { degrees: -7, formant: 0.92 }, { vol: -12 })];
}
/** Coach : où tu étais juste, où tu as glissé. */
async function coach(c, t) {
  busy('co', 'J’écoute ta prise…');
  let r;
  try { const { x, sr } = part(c); r = await A.dsp('voice', { id: 'coach' + c.id + Math.random(), x, sr, clean: { on: false }, tune: { on: true, force: 50, width: 0, harmony: 0 }, key: store.p.key }); } finally { busy('co'); }
  const C = r.curve, list = runs(C).filter((q) => q.b - q.a > 0.09).map((q) => { const d = []; for (let i = Math.round(q.a / C.hop); i < q.b / C.hop; i++) if (C.raw[i]) d.push((69 + 12 * Math.log2(C.raw[i] / 440) - q.n) * 100); d.sort((a, b) => a - b); return { ...q, c: d[d.length >> 1] || 0 }; });
  if (!list.length) throw new Error('aucune note reconnue dans ce clip');
  const T0 = list.reduce((s, q) => s + q.b - q.a, 0), ok = list.reduce((s, q) => s + (Math.abs(q.c) < 35 ? q.b - q.a : 0), 0) / T0, bias = list.reduce((s, q) => s + q.c * (q.b - q.a), 0) / T0;
  const bad = [...list].sort((a, b) => Math.abs(b.c) * (b.b - b.a) - Math.abs(a.c) * (a.b - a.a)).filter((q) => Math.abs(q.c) >= 35).slice(0, 6).sort((a, b) => a.a - b.a);
  const mes = (s) => { const b = c.start + s / spb(); return `mesure ${Math.floor(b / store.p.sig) + 1}, temps ${Math.floor(b % store.p.sig) + 1}`; };
  const d = dialog(`<p class="big">${Math.round(ok * 100)} % du temps juste</p><p>${Math.abs(bias) < 12 ? 'Tu es bien centré : ni trop haut, ni trop bas.' : bias > 0 ? `Tu chantes en moyenne ${Math.round(bias)} centièmes trop haut : relâche un peu la gorge, vise le dessous de la note.` : `Tu chantes en moyenne ${Math.round(-bias)} centièmes trop bas : garde de l’air jusqu’à la fin des phrases.`}</p>${bad.length ? `<h3>À refaire en priorité</h3><ul class="moments">${bad.map((q, i) => `<li><button class="link" data-i="${i}">${mes(q.a)}</button><span>${noteName(q.n)}, ${Math.round(Math.abs(q.c))} centièmes trop ${q.c > 0 ? 'haut' : 'bas'}</span></li>`).join('')}</ul>` : '<p>Rien de grave à refaire.</p>'}<p class="soft">Le rap parlé compte moins ici : seules les notes tenues sont jugées.</p>`, { title: 'Coach' });
  d.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { d.close(); seek(Math.max(0, c.start + bad[b.dataset.i].a / spb() - 1)); } };
}
export { tv, NOTES_FR, INST };
