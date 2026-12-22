// Enregistrement : micro (avec prises en boucle), clavier MIDI, réglages audio.
import * as A from '../audio.js';
import { store, T, edit, newTrack, audioClip, midiClip, spb, uid, clone, emit } from './model.js';
import { E, play, stop, position, click, start, noteOn, padOn, monitor } from './engine.js';
import { PADS } from './instruments.js';
import { addAsset, prefs, savePrefs, latency, profil } from './files.js';
import { showRec, select } from './timeline.js';
import { presets, usePreset } from './mixer.js';
import { $, esc, dialog, toast, guard, busy, num } from './ui.js';

export function voiceTrack(name = 'Voix') {
  const id = profil?.settings ? 'mavoix' : 'melo', t = newTrack('audio', name);
  edit('Piste de voix', (p) => { p.tracks.push(t); store.track = t.id; });
  usePreset(t, id);
  return t;
}
export async function needMic() {
  await A.ensureCtx();
  if (A.micOpen()) return;
  let m;
  try {
    const l = (await A.devices()).mics;
    m = await A.openMic((l.find((d) => d.id === prefs.micId) || l.find((d) => d.label === prefs.micLabel))?.id);
  } catch (e) {
    throw new Error(e.name === 'NotAllowedError' ? 'le navigateur bloque le micro : clique sur le cadenas dans la barre d’adresse et autorise-le' : e.name === 'NotFoundError' ? 'aucun micro branché' : 'le micro ne répond pas, une autre application l’utilise peut-être');
  }
  if (m.id !== prefs.micId) { prefs.micId = m.id; prefs.micLabel = m.label; savePrefs(); }
}

let S = null; // session en cours
export const recording = () => !!S;
/** On part toujours d'un début de mesure, pour que le décompte tombe sur le rythme. */
const barStart = () => Math.floor(E.pos / store.p.sig + 0.02) * store.p.sig;
/** o.track : piste visée ; o.then(clip, piste) : suite automatique (fredonner, beatbox). */
export const record = guard(async (o = {}) => {
  if (S) return finish();
  let t = o.track || T(store.track);
  if (t && t.kind !== 'audio' && !o.name) return recordNotes(t);
  await start();
  await needMic();
  if (!t || t.kind !== 'audio') t = o.name ? null : store.p.tracks.find((q) => q.kind === 'audio' && q.voice.clean.on) || voiceTrack();
  if (o.name) { t = newTrack('audio', o.name); edit(o.name, (p) => { p.tracks.push(t); store.track = t.id; }); }
  t = T(t.id);
  if (store.track !== t.id) { store.track = t.id; emit('sel'); }
  if (E.playing) stop();
  const p = store.p, L = p.loop, loop = L.on && L.b > L.a && !o.name, b0 = loop ? L.a : barStart(), k = spb(), pre = prefs.count ? p.sig * k : 0;
  E.noLoop = !loop;
  E.rec = { track: t.id };
  if (prefs.monitor) monitor(t.id);
  const wasM = E.metro;
  if (o.name) E.metro = true;
  await play(b0, pre + 0.12);
  const t0 = E.passes[0].t0, lat = latency(), cap = A.capture(t0 + lat), lv = [];
  for (let i = 0; i < (pre ? p.sig : 0); i++) click(t0 - (p.sig - i) * k, i === 0);
  let acc = 0, n = 0, pk = 0;
  const off = A.onChunk(({ d }) => { let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); pk = Math.max(pk, m); acc = Math.max(acc, m); if (++n % 3 === 0) { if (A.ctx.currentTime > t0 + lat) lv.push(acc); acc = 0; } });
  S = { kind: 'audio', t: t.id, b0, t0, lat, cap, off, loop, then: o.then, wasM, pk: () => pk };
  showRec({ track: t.id, b0, lv });
  document.body.classList.add('recording');
  emit('play');
});
async function finish() {
  const s = S;
  if (!s || s.ending) return;
  s.ending = true;
  if (s.kind === 'notes') return finishNotes(s);
  const at = A.ctx.currentTime, early = at < s.t0 + 0.15;
  stop();
  const x = await s.cap.stop(at + s.lat);
  s.off(); monitor(null);
  E.rec = null; E.noLoop = false; E.metro = s.wasM; S = null;
  showRec(null);
  document.body.classList.remove('recording');
  emit('play');
  if (early || x.length < 0.2 * A.ctx.sampleRate) return toast('Prise annulée, trop courte');
  if (s.pk() < 0.003) toast('Le micro n’a presque rien capté : vérifie qu’il est bien choisi dans Outils, Micro et casque', { bad: true });
  const sr = A.ctx.sampleRate, k = spb(), t = T(s.t);
  if (!t) return;
  busy('rec', 'Je range la prise…');
  try {
    const n = store.p.recs = (store.p.recs || 0) + 1, parts = [];
    if (s.loop) { const L = Math.round((store.p.loop.b - store.p.loop.a) * k * sr); for (let i = 0; i < x.length; i += L) if (x.length - i > L * 0.35 || !parts.length) parts.push(x.slice(i, i + L)); } else parts.push(x);
    const ids = [];
    for (let i = 0; i < parts.length; i++) ids.push(await addAsset(`Prise ${n}${parts.length > 1 ? '.' + (i + 1) : ''}`, [parts[i]], sr));
    const last = parts.length - 1, c = audioClip(s.b0, parts[last].length / sr / k, ids[last], { name: `Prise ${n}`, takes: ids });
    edit('Enregistrer', () => {
      // La nouvelle prise passe devant : les anciennes sont rognées, jamais effacées du disque.
      carve(t, c.start, c.start + c.len);
      t.clips.push(c);
    });
    E.pos = s.b0;
    select([c.id], c);
    if (s.pk() > 0.985) toast('La prise sature : baisse le gain du micro et recommence', { bad: true });
    else if (parts.length > 1) toast(`${parts.length} prises : choisis la meilleure dans l’éditeur`);
    else toast('Prise enregistrée', { action: 'Refaire', run: () => { edit('Refaire', () => { const q = T(s.t); q.clips = q.clips.filter((z) => z.id !== c.id); }); record({ track: T(s.t) }); } });
    await s.then?.(c, t);
  } finally { busy('rec'); }
}
export const endRecord = guard(finish);
export function carve(t, a, b) {
  const k = spb();
  for (const c of [...t.clips]) {
    const z = c.start + c.len;
    if (z <= a + 0.02 || c.start >= b - 0.02) continue;
    if (c.start < a && z > b) { const r = clone(c); r.id = uid('c'); r.start = b; r.len = z - b; r.off = c.off + (b - c.start) * k; t.clips.push(r); c.len = a - c.start; } else if (c.start < a) c.len = a - c.start; else if (z > b) { c.off += (b - c.start) * k; c.len = z - b; c.start = b; } else t.clips.splice(t.clips.indexOf(c), 1);
  }
}

// ---------- Clavier musical (ordinateur ou MIDI) ----------
const KEYS = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];
export const kb = { on: false, oct: 60, held: new Map() };
async function recordNotes(t) {
  await start();
  if (E.playing) stop();
  const p = store.p, b0 = Math.floor(E.pos / p.sig) * p.sig, k = spb(), pre = prefs.count ? p.sig * k : 0;
  E.rec = { track: t.id }; E.noLoop = true; E.metro0 = E.metro; E.metro = true;
  if (!kb.on) setKb(true);
  await play(b0, pre + 0.12);
  for (let i = 0; i < (pre ? p.sig : 0); i++) click(E.passes[0].t0 - (p.sig - i) * k, i === 0);
  S = { kind: 'notes', t: t.id, b0, notes: [], open: new Map() };
  showRec({ track: t.id, b0, lv: [] });
  document.body.classList.add('recording');
  emit('play');
}
function finishNotes(s) {
  const end = position();
  stop();
  for (const n of s.open.values()) n.d = Math.max(0.1, end - n.b);
  E.rec = null; E.noLoop = false; E.metro = E.metro0; S = null;
  showRec(null); document.body.classList.remove('recording'); emit('play');
  if (!s.notes.length) return toast('Aucune note jouée : utilise les touches Q à M ou un clavier MIDI');
  const t = T(s.t), sig = store.p.sig, len = Math.max(sig, Math.ceil((Math.max(...s.notes.map((n) => n.b)) + 0.01 - s.b0) / sig) * sig), q = (b) => Math.max(0, Math.round((b - s.b0) * 4) / 4);
  const c = t.kind === 'drum' ? { id: uid('c'), type: 'drum', name: 'Joué', start: s.b0, len, steps: len * 4, swing: 0, rows: s.notes.reduce((r, n) => { const st = q(n.b) * 4; if (st < len * 4) (r[PADS[((n.n % 12) + 12) % 12][0]] ??= {})[st] = n.v; return r; }, {}) } : midiClip(s.b0, len, s.notes.map((n) => ({ t: q(n.b), d: Math.max(0.12, n.d || 0.25), n: n.n, v: n.v })).filter((n) => n.t < len), { name: 'Joué' });
  edit('Jouer', () => t.clips.push(c));
  E.pos = s.b0;
  select([c.id], c);
}
export async function down(n, v = 0.85) {
  const t = T(store.track);
  if (!t || t.kind === 'audio' || kb.held.has(n)) return;
  kb.held.set(n, null);
  if (S?.kind === 'notes' && t.id === S.t) { const o = { b: Math.max(S.b0, position()), n, v }; S.notes.push(o); S.open.set(n, o); }
  if (t.kind === 'drum') { await padOn(t, PADS[((n % 12) + 12) % 12][0], v); return; }
  const h = await noteOn(t, n, v);
  if (kb.held.has(n)) kb.held.set(n, h); else h.off(A.ctx.currentTime);
}
export function up(n) {
  const h = kb.held.get(n);
  kb.held.delete(n); h?.off(A.ctx.currentTime);
  if (S?.kind === 'notes') { const o = S.open.get(n); if (o) { o.d = position() - o.b; S.open.delete(n); } }
}
export function keyDown(e) { const i = KEYS.indexOf(e.code); if (!kb.on || i < 0 || e.ctrlKey || e.metaKey || e.altKey) return false; if (!e.repeat) down(kb.oct + i); return true; }
export function keyUp(e) { const i = KEYS.indexOf(e.code); if (i >= 0) up(kb.oct + i); }
let midi = null;
export function setKb(v) {
  kb.on = v; prefs.kbd = v;
  if (v && !midi && navigator.requestMIDIAccess) navigator.requestMIDIAccess().then((m) => { midi = m; const h = () => { for (const i of m.inputs.values()) i.onmidimessage = (e) => { const [s, n, q] = e.data, c = s >> 4; if (c === 9 && q) down(n, q / 127); else if (c === 8 || c === 9) up(n); }; }; h(); m.onstatechange = h; if (m.inputs.size) toast(`${[...m.inputs.values()][0].name} connecté`); }).catch(() => {});
  if (!v) for (const n of [...kb.held.keys()]) up(n);
  emit('play');
}

// ---------- Micro et casque ----------
export const audioSettings = guard(async () => {
  await needMic();
  const { mics, outs, defaultOut } = await A.devices();
  const opt = (l, id) => l.map((d) => `<option value="${esc(d.id)}" ${d.id === id ? 'selected' : ''}>${esc(d.label)}</option>`).join('');
  const d = dialog(`<label class="f">Micro<select id="mi">${opt(mics, prefs.micId)}</select></label><canvas class="lvl" id="lv"></canvas><p class="soft" id="lt">Parle normalement : la barre doit rester dans le vert et le jaune.</p>
    <label class="f">Casque ou enceintes<select id="ou"><option value="">Par défaut${defaultOut ? ` (${esc(defaultOut.replace(/^.*? - /, ''))})` : ''}</option>${opt(outs, prefs.outId)}</select></label>
    <label class="ck"><input type="checkbox" id="co" ${prefs.count ? 'checked' : ''}> Compter une mesure avant d’enregistrer</label><label class="ck"><input type="checkbox" id="mo" ${prefs.monitor ? 'checked' : ''}> M’entendre dans le casque, avec l’autotune en direct</label><p class="soft">Seulement avec un casque branché par câble : en Bluetooth, ta voix reviendrait trop tard.</p>
    <h3>Calage</h3><p id="la">${prefs.latency == null ? 'Pas encore mesuré : tes prises peuvent tomber un peu à côté du rythme.' : `Retard mesuré : ${Math.round(prefs.latency * 1000)} ms, corrigé tout seul.`}</p><button class="btn main" id="ca">Mesurer le retard</button><p class="soft">Pose un écouteur contre le micro, volume moyen. Ça dure deux secondes.</p>`, { title: 'Micro et casque', onClose: () => { off(); cancelAnimationFrame(raf); } });
  let lv = 0, raf = 0;
  const off = A.onChunk(({ d: x }) => { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); lv = Math.max(m, lv * 0.9); });
  const { meter } = await import('./timeline.js');
  const loop = () => { meter($('#lv', d), lv); raf = requestAnimationFrame(loop); };
  loop();
  $('#mi', d).onchange = guard(async (e) => { const m = await A.openMic(e.target.value); prefs.micId = m.id; prefs.micLabel = m.label; savePrefs(); });
  $('#ou', d).onchange = guard(async (e) => { await A.setOutput(e.target.value); prefs.outId = e.target.value; prefs.latency = null; savePrefs(); $('#la', d).textContent = 'Sortie changée : refais la mesure.'; });
  $('#co', d).onchange = (e) => { prefs.count = e.target.checked; savePrefs(); }; $('#mo', d).onchange = (e) => { prefs.monitor = e.target.checked; savePrefs(); };
  $('#ca', d).onclick = guard(async () => { const b = $('#ca', d); b.disabled = true; $('#la', d).textContent = 'J’écoute…'; try { const r = await A.measureLatency(), s = r.latency; if (!(r.confidence > 1.6)) $('#la', d).textContent = 'Pas entendu : rapproche l’écouteur du micro, monte un peu le son, puis recommence.'; else { prefs.latency = s; savePrefs(); $('#la', d).textContent = `Retard mesuré : ${Math.round(s * 1000)} ms, corrigé tout seul.`; } } finally { b.disabled = false; } });
});
export { num };
