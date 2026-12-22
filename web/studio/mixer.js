// Voix, effets, instruments, console et master.
import * as A from '../audio.js';
import { store, T, begin, commit, edit, emit, on, clamp, clone, uid } from './model.js';
import { E, voiceBuf, rejoin, bounce, preview } from './engine.js';
import { FX, newFx, VOCAL, MASTER, mk } from './fx.js';
import { INST, PARAMS, KITS } from './instruments.js';
import { profil, mono, buffer } from './files.js';
import { level, meter } from './timeline.js';
import { W, teinte, bille, onMonde } from './mondes.js';
import { $, $$, esc, fit, FONT, icon, menu, slider, knob, toast, busy, guard, num, fill, fail } from './ui.js';

// ---------- Calcul des voix (nettoyage + autotune) ----------
let run = 0, timer = 0;
const wanted = (t, src) => (t.kind === 'audio' && (t.voice.clean.on || t.voice.tune.on) ? JSON.stringify([t.voice.clean.on ? t.voice.clean : 0, t.voice.tune.on ? [t.voice.tune, store.p.key, t.edits?.[src] || 0] : 0]) : null);
export function refreshVoice(wait = 260) { clearTimeout(timer); timer = setTimeout(() => compute().catch(fail), wait); }
export let voiceBusy = false;
async function compute() {
  const me = ++run, todo = [], p = store.p;
  let drop = false;
  for (const t of p.tracks) for (const src of new Set(t.clips.filter((c) => c.type === 'audio').map((c) => c.src))) {
    const k = wanted(t, src), h = voiceBuf.get(t.id + src);
    if (!k) { if (h) { voiceBuf.delete(t.id + src); drop = true; } } else if (h?.key !== k && store.assets.has(src)) todo.push([t, src, k]);
  }
  if (drop) { rejoin(); emit('voice'); }
  if (!todo.length) { voiceBusy = false; busy('voix'); return; }
  voiceBusy = true;
  todo.sort((a, b) => (b[0].id === store.track) - (a[0].id === store.track));
  for (const [t, src, k] of todo) {
    busy('voix', t.voice.tune.on ? 'J’accorde ta voix…' : 'Je nettoie ta voix…');
    const b = store.assets.get(src), v = clone(t.voice);
    const r = await A.dsp('voice', { id: src, x: mono(b), sr: b.sampleRate, clean: v.clean, tune: v.tune, key: p.key, edits: t.edits?.[src] || [] });
    if (me !== run) return;
    voiceBuf.set(t.id + src, { key: k, buf: buffer(r.R ? [r.L, r.R] : [r.L], b.sampleRate), curve: r.curve, breaths: r.breaths });
    rejoin();
    emit('voice');
  }
  voiceBusy = false;
  busy('voix');
}
export const voiceReady = async () => { clearTimeout(timer); await compute(); while (voiceBusy) await new Promise((r) => setTimeout(r, 60)); };
on((w) => { if (w === 'edit' || w === 'open') refreshVoice(w === 'open' ? 0 : 260); });

/** Réglage calculé sur la vraie voix par l'assistant. */
export function mine() {
  const s = profil?.settings;
  if (!s) return null;
  const e = s.eq, c = s.comp;
  return ['Ma voix', 'Calculé sur tes exercices', { voice: { clean: { on: true, breath: 0.9, sens: 0.4, noise: clamp(s.denoise ?? 0.5, 0.3, 1), gate: 0.6 }, tune: { on: true, force: s.force, formant: s.formant, width: s.width, harmony: s.harmony } },
    fx: [['eq', { f1: s.hpf, f3: e.mud.f, g3: clamp((e.mud.g + e.box.g) * 0.8, -9, 0), f4: e.presence.f, g4: e.presence.g, f5: e.air.f, g5: e.air.g }], ['comp', { thr: -25, ratio: c.ratio, att: 0.005, rel: 0.11, gain: 2 }], ['deess', { f: s.deess.f, amt: clamp(s.deess.amount / 14, 0.2, 0.9) }], ['sat', { drive: 4, mix: 0.3 }]], rev: s.space * 0.55, dly: s.space * 0.3 }];
}
export const presets = () => ({ ...(mine() ? { mavoix: mine() } : {}), ...VOCAL });
export function usePreset(t, id) {
  const p = presets()[id][2];
  edit(`Style ${presets()[id][0]}`, () => { t.voice = clone(p.voice); t.fx = mk(p.fx); t.rev = p.rev; t.dly = p.dly; t.preset = id; });
}

// ---------- Onglet Voix ----------
const vx = $('#voice'), fxp = $('#fx'), mx = $('#mix');
let sigV = '', sigF = '', sigM = '';
export function voicePanel(force) {
  const t = T(store.track), s = JSON.stringify([t?.id, t?.voice?.clean.on, t?.voice?.tune.on, t?.preset, t?.name, store.p.key]);
  if (!force && s === sigV && vx.childElementCount) return;
  sigV = s;
  if (!t || t.kind !== 'audio') { fill(vx, '<div class="empty"><p><b>Choisis une piste de voix</b></p><p>L’anti-respiration et l’autotune s’appliquent aux pistes enregistrées au micro ou importées.</p></div>'); return; }
  const c = t.voice.clean, u = t.voice.tune, id = t.id;
  fill(vx, `<div class="vx">
    <section class="card"><button class="sw" data-a="clean" data-k="vclean" role="switch" aria-checked="${c.on}"><i></i><span><b>Anti-respiration</b><small>Enlève les souffles avant tes phrases et le bruit de fond</small></span></button><div class="sls" id="cs" ${c.on ? '' : 'inert'}></div></section>
    <section class="card"><button class="sw" data-a="tune" data-k="vtune" role="switch" aria-checked="${u.on}"><i></i><span><b>Autotune</b><small>Ta voix suit la gamme du morceau</small></span></button><div class="sls" id="us" ${u.on ? '' : 'inert'}></div></section>
    <section class="card pr"><h3>Style de voix</h3><div class="chips">${Object.entries(presets()).map(([k, q]) => `<button data-p="${k}" data-k="p${k}" aria-pressed="${t.preset === k}"><b>${q[0]}</b><small>${q[1]}</small></button>`).join('')}</div><button class="btn sm" id="ab">Maintenir pour entendre sans correction</button></section></div>`);
  const S = (h, o, k, nom, aide, min, max, def, fmt) => slider($(h, vx), { nom, aide, min, max, def, fmt, get: () => T(id).voice[o][k], set: (v) => { T(id).voice[o][k] = v; } }, o);
  S('#cs', 'clean', 'breath', 'Respirations', 'Combien les souffles sont baissés', 0, 1, 0.9); S('#cs', 'clean', 'sens', 'Sensibilité', 'Monte si des souffles passent, baisse si des mots sont mangés', 0, 1, 0.4); S('#cs', 'clean', 'noise', 'Bruit de fond', 'Ventilateur, souffle du micro', 0, 1, 0.5); S('#cs', 'clean', 'gate', 'Silences', 'Vide les pauses entre les phrases', 0, 1, 0.6);
  S('#us', 'tune', 'force', 'Force', 'À gauche naturel, à droite robot', 0, 100, 70, (v) => Math.round(v) + ' %'); S('#us', 'tune', 'width', 'Doublage', 'Deux voix de plus sur les côtés', 0, 1, 0); S('#us', 'tune', 'harmony', 'Chœurs', 'Harmonies dans la gamme', 0, 1, 0); S('#us', 'tune', 'formant', 'Timbre', 'Plus grave ou plus aigu, sans changer la note', 0.75, 1.3, 1, (v) => (Math.abs(v - 1) < 0.01 ? 'normal' : num(v, 2)));
  const ab = $('#ab', vx), hold = (v) => { E.bypass = v; ab.classList.toggle('on', v); rejoin(true); };
  ab.onpointerdown = (e) => { ab.setPointerCapture(e.pointerId); hold(id); };
  ab.onpointerup = ab.onpointercancel = () => hold(null);
}
vx.addEventListener('click', (e) => {
  const b = e.target.closest('button'), t = T(store.track);
  if (!b || !t) return;
  if (b.dataset.a) edit(b.dataset.a === 'clean' ? 'Anti-respiration' : 'Autotune', () => { const o = t.voice[b.dataset.a]; o.on = !o.on; });
  if (b.dataset.p) usePreset(t, b.dataset.p);
});

// ---------- Onglet Son : instrument et effets ----------
export const pickInst = (x, y, t) => { const c = {}; for (const [k, d] of Object.entries(INST)) (c[d.cat] ??= []).push([k, d]); menu(Object.entries(c).flatMap(([n, l]) => [{ head: n }, ...l.map(([k, d]) => ({ t: d.nom, on: t.inst === k, run: () => { edit('Instrument', () => { t.inst = k; t.ip = {}; }); if (k !== 'sampler') preview(k); } }))]), x, y); };
export const addFx = (x, y, get) => { const c = {}; for (const [k, d] of Object.entries(FX)) if (!(get() === store.p.master && (k === 'tune' || k === 'duck'))) (c[d.cat] ??= []).push([k, d]); menu(Object.entries(c).flatMap(([n, l]) => [{ head: n }, ...l.map(([k, d]) => ({ t: `${d.nom} : ${d.desc[0].toLowerCase()}${d.desc.slice(1)}`, run: () => edit(d.nom, () => { const f = newFx(k); if (k === 'duck') f.from = store.p.tracks.find((q) => q.kind === 'drum')?.id || ''; get().fx.push(f); }) }))]), x, y); };
export function fxPanel(force) {
  const m = store.track === 'master', o = m ? store.p.master : T(store.track);
  const s = JSON.stringify([store.track, o?.name, o?.inst, o?.kit, o?.sample, o?.fx?.map((f) => [f.id, f.on, f.from]), store.p.tracks.length]);
  if (!force && s === sigF && fxp.childElementCount) return;
  sigF = s;
  if (!o) { fill(fxp, '<div class="empty"><p>Choisis une piste pour voir ses effets.</p></div>'); return; }
  const get = m ? () => store.p.master : () => T(o.id), I = o.kind === 'inst' ? INST[o.inst] : null;
  fill(fxp, `<div class="rack" data-scroll="rack">${I ? `<section class="unit ins" style="--c:${teinte(o.color)}"><header><button class="btn sm" id="pi" data-menu data-k="pi">${esc(I.nom)} ▾</button><button class="ic" id="hear" aria-label="Écouter l’instrument">${icon('play')}</button></header>${o.inst === 'sampler' ? `<p class="soft">${esc(store.p.assets[o.sample]?.name || 'Aucun son : dépose un fichier sur la piste')}</p>` : ''}<div class="knobs"></div></section>` : ''}
    ${o.kind === 'drum' ? `<section class="unit ins" style="--c:${teinte(o.color)}"><header><b>${KITS[o.kit].nom}</b></header><div class="col">${Object.entries(KITS).map(([k, q]) => `<button class="btn sm" data-kit="${k}" data-k="kit${k}" aria-pressed="${o.kit === k}">${q.nom}</button>`).join('')}</div></section>` : ''}
    ${o.fx.map((f, i) => `<section class="unit${f.on ? '' : ' off'}" data-f="${f.id}"><header><button class="led" data-a="on" data-k="on${f.id}" role="switch" aria-checked="${f.on}" aria-label="${esc(FX[f.type].nom)}"></button><b>${FX[f.type].nom}</b><button class="ic" data-a="mv" data-k="mv${f.id}" ${i ? '' : 'disabled'} aria-label="Déplacer avant" title="Déplacer avant">◂</button><button class="ic" data-a="rm" data-k="rm${f.id}" aria-label="Enlever ${esc(FX[f.type].nom)}">${icon('close')}</button></header>${f.type === 'eq' ? '<canvas class="eq" tabindex="0" aria-label="Courbe de l’égaliseur"></canvas>' : FX[f.type].side ? `<label class="in">Déclenché par <select data-a="from">${store.p.tracks.filter((t) => t.id !== o.id).map((t) => `<option value="${t.id}" ${f.from === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}<div class="knobs"></div></section>`).join('')}
    <section class="unit add"><button class="btn" id="af" data-menu data-k="af">${icon('plus')} Ajouter un effet</button>${m ? '' : '<div class="knobs" id="snd"></div>'}</section></div>`);
  if (I) {
    const kn = $('.ins .knobs', fxp), keys = Object.keys(I.p).filter((k) => PARAMS[k] && !(k === 'gain' && I.kind === 'sample'));
    for (const k of keys) { const [nom, min, max, step, log] = PARAMS[k]; knob(kn, { nom, min, max, step: step || 0, log: !!log, def: I.p[k], unit: k === 'cut' ? 'Hz' : ['a', 'd', 'r', 'glide'].includes(k) ? 's' : '', get: () => T(o.id).ip[k] ?? I.p[k], set: (v) => { T(o.id).ip[k] = v; } }, 'i'); }
    $('#pi', fxp).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); pickInst(r.left, r.bottom + 4, T(o.id)); };
    $('#hear', fxp).onclick = guard(async () => { const { noteOn } = await import('./engine.js'); [60, 63, 67].forEach((n, i) => setTimeout(async () => { const h = await noteOn(T(o.id), n - (I.cat === 'Basses' ? 24 : 0)); setTimeout(() => h.off(A.ctx.currentTime), 320); }, i * 150)); });
  }
  for (const f of o.fx) {
    const u = $(`[data-f="${f.id}"]`, fxp), F = () => get().fx.find((q) => q.id === f.id);
    for (const [k, d] of Object.entries(FX[f.type].p)) if (f.type !== 'eq') knob($('.knobs', u), { ...d, get: () => F()?.p[k] ?? d.def, set: (v) => { F().p[k] = v; } }, f.id);
    if (f.type === 'eq') eqView($('canvas', u), F);
  }
  if (!m) for (const [k, nom] of [['rev', 'Réverbe'], ['dly', 'Écho'], ['filt', 'Filtre'], ['pan', 'Panoramique']]) knob($('#snd', fxp), { nom, min: k === 'pan' || k === 'filt' ? -1 : 0, max: 1, def: 0, get: () => get()[k], set: (v) => { get()[k] = v; } }, 'snd');
  $('#af', fxp).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); addFx(r.left, r.bottom + 4, get); };
  fxp.onclick = (e) => {
    const b = e.target.closest('[data-a]'), id = e.target.closest('[data-f]')?.dataset.f, k = e.target.closest('[data-kit]');
    if (k) { edit('Kit', () => { get().kit = k.dataset.kit; }); return preview(k.dataset.kit, 'kit'); }
    if (!b || !id) return;
    const l = get().fx, i = l.findIndex((q) => q.id === id);
    if (b.dataset.a === 'on') edit('Effet', () => { l[i].on = !l[i].on; }); if (b.dataset.a === 'rm') edit('Enlever un effet', () => l.splice(i, 1)); if (b.dataset.a === 'mv' && i) edit('Ordre des effets', () => l.splice(i - 1, 0, l.splice(i, 1)[0]));
  };
  fxp.onchange = (e) => { if (e.target.dataset.a === 'from') { const id = e.target.closest('[data-f]').dataset.f; edit('Pompe', () => { get().fx.find((q) => q.id === id).from = e.target.value; }); } };
}
const BANDS = [['f1', null], ['f2', 'g2'], ['f3', 'g3'], ['f4', 'g4'], ['f5', 'g5'], ['f6', null]];
let probe = null;
function eqView(cv, F) {
  probe ??= new OfflineAudioContext(1, 1, 48000);
  const fr = Float32Array.from({ length: 200 }, (_, i) => 20 * Math.pow(1000, i / 199)), mg = new Float32Array(200), ph = new Float32Array(200), P = FX.eq.p;
  let hot = -1;
  const X = (f, w) => (Math.log10(f / 20) / 3) * w, Y = (g, h) => h / 2 - (g / 18) * (h / 2 - 6);
  const draw = () => {
    const f = F(); if (!f) return;
    const [g, w, h] = fit(cv), p = f.p, sum = new Float32Array(200);
    g.fillStyle = W.well; g.fillRect(0, 0, w, h); g.font = `500 11px ${FONT}`; g.textBaseline = 'alphabetic';
    for (const q of [100, 1000, 10000]) { g.fillStyle = '#ffffff1c'; g.fillRect(X(q, w), 0, 1, h); g.fillStyle = W.wink2; g.fillText(q >= 1000 ? q / 1000 + 'k' : q, X(q, w) + 4, h - 5); }
    g.fillStyle = '#ffffff1c'; g.fillRect(0, h / 2, w, 1);
    ['highpass', 'lowshelf', 'peaking', 'peaking', 'highshelf', 'lowpass'].forEach((ty, i) => { const b = new BiquadFilterNode(probe, { type: ty, frequency: p[BANDS[i][0]], Q: [0.707, 0.7, 1, 0.9, 0.7, 0.707][i], gain: BANDS[i][1] ? p[BANDS[i][1]] : 0 }); b.getFrequencyResponse(fr, mg, ph); for (let k = 0; k < 200; k++) sum[k] += 20 * Math.log10(mg[k] + 1e-6); });
    g.beginPath(); for (let k = 0; k < 200; k++) g.lineTo((k / 199) * w, Y(clamp(sum[k], -30, 20), h)); g.strokeStyle = W.pal[0]; g.lineWidth = 2; g.stroke(); g.lineTo(w, h); g.lineTo(0, h); g.fillStyle = W.pal[0] + '24'; g.fill();
    BANDS.forEach(([a, b], i) => { bille(g, X(p[a], w), Y(b ? p[b] : 0, h), hot === i ? 10 : 8, hot === i ? '#ffffff' : W.pal[0]); });
    if (hot >= 0) { const [a, b] = BANDS[hot]; g.fillStyle = '#fff'; g.fillText(`${P[a].nom}  ${Math.round(p[a])} Hz${b ? `  ${num(p[b])} dB` : ''}`, 8, 14); }
  };
  const near = (x, y) => { const p = F().p, w = cv.clientWidth, h = cv.clientHeight; let bi = -1, bd = 26; BANDS.forEach(([a, b], i) => { const d = Math.hypot(X(p[a], w) - x, Y(b ? p[b] : 0, h) - y); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const xy = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const put = (i, x, y) => { const p = F().p, [a, b] = BANDS[i]; p[a] = clamp(20 * Math.pow(10, (clamp(x, 0, cv.clientWidth) / cv.clientWidth) * 3), P[a].min, P[a].max); if (b) p[b] = clamp(((cv.clientHeight / 2 - y) / (cv.clientHeight / 2 - 6)) * 18, -15, 15); draw(); emit('param'); };
  cv.onpointermove = (e) => { if (e.buttons) return; const n = near(...xy(e)); if (n !== hot) { hot = n; draw(); } };
  cv.onpointerdown = (e) => { const i = near(...xy(e)); if (i < 0) return; hot = i; cv.setPointerCapture(e.pointerId); begin('Égaliseur'); cv.onpointermove = (m) => put(i, ...xy(m)); cv.onpointerup = () => { cv.onpointerup = null; commit(); eqView(cv, F); }; };
  cv.ondblclick = (e) => { const i = near(...xy(e)); if (i >= 0) edit('Égaliseur', () => { for (const k of BANDS[i]) if (k) F().p[k] = P[k].def; }); draw(); };
  cv.onkeydown = (e) => { if (e.key === 'Tab') return; const s = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]; if (/^[1-6]$/.test(e.key)) { hot = Number(e.key) - 1; draw(); } else if (s && hot >= 0) edit('Égaliseur', () => { const [a, b] = BANDS[hot], p = F().p; p[a] = clamp(p[a] * Math.pow(1.06, s[0]), P[a].min, P[a].max); if (b) p[b] = clamp(p[b] + s[1] * 0.5, -15, 15); }); else return; draw(); e.preventDefault(); e.stopPropagation(); };
  requestAnimationFrame(draw);
}

// ---------- Mixeur ----------
export function mixPanel(force) {
  const p = store.p, s = JSON.stringify([p.tracks.map((t) => [t.id, t.name, t.mute, t.solo, t.vol, t.fx.map((f) => [f.type, f.on])]), p.master, store.track, p.fx]);
  if (!force && s === sigM && mx.childElementCount) return;
  sigM = s;
  const fd = (v, k, n) => `<div class="fd"><input type="range" min="-60" max="6" step="0.5" value="${v}" data-a="vol" data-k="${k}" aria-label="Volume ${esc(n)}"><canvas data-mm="${k}"></canvas></div><output>${v <= -59.5 ? 'muet' : num(v) + ' dB'}</output>`;
  fill(mx, `<div class="desk" data-scroll="desk">${p.tracks.map((t) => `<section class="ch${store.track === t.id ? ' on' : ''}" data-t="${t.id}" style="--c:${teinte(t.color)}"><button class="nm" data-a="sel" data-k="s${t.id}">${esc(t.name)}</button><div class="knobs"></div>${fd(t.vol, 'f' + t.id, t.name)}<div class="row"><button class="tg mu" data-a="mute" data-k="xm${t.id}" aria-pressed="${t.mute}" aria-label="Muet">M</button><button class="tg so" data-a="solo" data-k="xs${t.id}" aria-pressed="${t.solo}" aria-label="Solo">S</button></div><button class="fxl" data-a="fx" data-k="xf${t.id}">${t.fx.length ? `${t.fx.length} effet${t.fx.length > 1 ? 's' : ''}` : 'Effets'}</button></section>`).join('')}
    <section class="ch bus"><b class="nm">Réverbe et écho</b><div class="knobs" id="bus"></div></section>
    <section class="ch ma${store.track === 'master' ? ' on' : ''}" data-t="master" style="--c:var(--rec)"><button class="nm" data-a="sel" data-k="sma">Master</button>${fd(p.master.vol, 'fma', 'général')}<button class="fxl" data-a="fx" data-k="xfma">${p.master.fx.length} effet(s)</button></section>
    <section class="mst"><h3>Finition</h3><div class="col">${Object.entries(MASTER).map(([k, q]) => `<button class="btn sm" data-ms="${k}" data-k="ms${k}" aria-pressed="${p.master.preset === k}">${q[0]}</button>`).join('')}</div><button class="btn main" id="auto">Mixer pour moi</button><canvas id="spec" aria-hidden="true"></canvas></section></div>`);
  for (const t of p.tracks) { const h = $(`[data-t="${t.id}"] .knobs`, mx); for (const [k, nom, a] of [['pan', 'Pan', -1], ['rev', 'Réverbe', 0], ['dly', 'Écho', 0]]) knob(h, { nom, min: a, max: 1, def: 0, get: () => T(t.id)[k], set: (v) => { T(t.id)[k] = v; } }, 'x' + t.id); }
  const B = (k, nom, min, max, def, o = {}) => knob($('#bus', mx), { nom, min, max, def, ...o, get: () => store.p.fx[k], set: (v) => { store.p.fx[k] = v; } }, 'bus');
  B('revSize', 'Taille', 0, 1, 0.45); B('revTone', 'Clarté', 0, 1, 0.5); B('dlyDiv', 'Écho', 0.25, 2, 0.75, { step: 0.25, fmt: (v) => ({ 0.25: '1/16', 0.5: '1/8', 0.75: '1/8.', 1: '1/4', 1.5: '1/4.', 2: '1/2' })[v] || num(v, 2) }); B('dlyFb', 'Répét.', 0, 0.85, 0.35);
  $('#auto', mx).onclick = guard(autoMix);
}
mx.addEventListener('input', (e) => { if (e.target.dataset.a !== 'vol') return; const id = e.target.closest('[data-t]').dataset.t, v = Number(e.target.value); begin('Volume'); (id === 'master' ? store.p.master : T(id)).vol = v; e.target.closest('.fd').nextElementSibling.textContent = v <= -59.5 ? 'muet' : num(v) + ' dB'; emit('param'); });
mx.addEventListener('change', () => commit());
mx.addEventListener('dblclick', (e) => { if (e.target.dataset.a === 'vol') { const id = e.target.closest('[data-t]').dataset.t; edit('Volume', () => { (id === 'master' ? store.p.master : T(id)).vol = 0; }); } });
let showTab = () => {};
export const onTab = (f) => { showTab = f; };
mx.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a],[data-ms]'), id = e.target.closest('[data-t]')?.dataset.t;
  if (!b) return;
  if (b.dataset.ms) { const q = MASTER[b.dataset.ms]; return edit('Finition ' + q[0], (p) => { p.master.fx = mk(q[1]); p.master.lufs = q[2]; p.master.preset = b.dataset.ms; }); }
  const a = b.dataset.a;
  if (a === 'vol') return;
  if (a === 'mute' || a === 'solo') return edit(a === 'mute' ? 'Muet' : 'Solo', () => { T(id)[a] = !T(id)[a]; });
  store.track = id; emit('sel');
  if (a === 'fx') showTab('fx');
});
const isVoice = (t) => t.kind === 'audio' && (t.voice.clean.on || t.voice.tune.on || /voix|refrain|couplet|lead|ad-?lib|double|tierce|quinte|octave/i.test(t.name));
/** Mesure chaque piste et pose les niveaux, la place pour la voix et la finition. */
export async function autoMix() {
  const ts = store.p.tracks.filter((t) => t.clips.length && !t.mute);
  if (!ts.length) throw new Error('il n’y a encore rien à mixer');
  busy('mix', 'J’écoute chaque piste…');
  try {
    await voiceReady();
    const res = [];
    for (const t of ts) { const c = [...t.clips].sort((a, b) => b.len - a.len)[0], r = await bounce({ only: new Set([t.id]), master: false, a: c.start, b: c.start + Math.min(c.len, 48) }); res.push([t, r.lufs]); }
    const voices = res.filter(([t]) => isVoice(t)), lead = voices.sort((a, b) => b[1] - a[1])[0]?.[0];
    const goal = (t) => (t === lead ? -15.5 : isVoice(t) ? -22 : t.kind === 'audio' ? (lead ? -17.5 : -15) : t.kind === 'drum' ? -16.5 : INST[t.inst]?.cat === 'Basses' ? -18 : lead ? -24 : -21);
    edit('Mixer pour moi', (p) => {
      for (const [t, l] of res) if (l > -65 && !t.auto.vol?.length) t.vol = clamp(Math.round((t.vol + goal(t) - l) * 2) / 2, -40, 6);
      // La musique s'écarte un peu dès que la voix parle.
      if (lead) for (const [t] of res) if (!isVoice(t) && t.kind !== 'drum' && INST[t.inst]?.cat !== 'Basses' && !t.fx.some((f) => f.type === 'duck' && f.from === lead.id)) t.fx.push({ ...newFx('duck', { amt: 0.3, rel: 0.25 }), from: lead.id });
      if (!p.master.fx.length) { p.master.fx = mk(MASTER.rap[1]); p.master.lufs = MASTER.rap[2]; p.master.preset = 'rap'; }
    });
    toast(`Mix posé sur ${res.length} piste(s)${lead ? `, ${lead.name} devant` : ''}. Ctrl+Z pour revenir.`);
  } finally { busy('mix'); }
}
const sp = new Float32Array(2048);
export function frame() {
  if (mx.offsetParent) {
    for (const c of $$('canvas[data-mm]', mx)) { const id = c.dataset.mm.slice(1); meter(c, level(E.playing ? (id === 'ma' ? E.an : E.g?.strips.get(id)?.an) : null, 'x' + id)); }
    const c = $('#spec', mx);
    if (c && E.an) { const [g, w, h] = fit(c); E.an.getFloatFrequencyData(sp); g.fillStyle = W.well; g.fillRect(0, 0, w, h); g.fillStyle = W.pal[0]; for (let x = 0; x < w; x += 3) { const f = 30 * Math.pow(600, x / w), i = Math.min(2047, Math.round((f / A.ctx.sampleRate) * 4096)), v = clamp((sp[i] + 95 + 4 * Math.log2(f / 100)) / 85, 0, 1); g.fillRect(x, h - v * h, 2, v * h); } }
  }
}
onMonde(() => { if (!store.p) return; sigV = sigF = sigM = ''; panels(); });
export function panels() { if (vx.offsetParent) voicePanel(); if (fxp.offsetParent) fxPanel(); if (mx.offsetParent) mixPanel(); }
export { uid };
