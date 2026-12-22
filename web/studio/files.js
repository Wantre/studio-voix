// Projets, sons, import et export. Tout est rangé dans le dossier « prises » de ce PC.
import * as A from '../audio.js';
import { encodeWav } from '../dsp/core.js';
import { store, uid, spb, on, openProject, newProject, newTrack, audioClip, midiClip, edit, clone, endBeat, notesIn, hitsIn } from './model.js';
import { bounce, voiceBuf } from './engine.js';
import { toast, fail, busy } from './ui.js';

const D = A.store;
const off = new OfflineAudioContext(2, 1, 48000);
export let prefs = { latency: null, micId: null, micLabel: '', outId: '', monitor: false, count: true, last: null, kbd: false };
export let profil = null; // { profile, settings, lyrics } venant de l'assistant voix
export const savePrefs = () => D.putJson('studio.json', prefs).catch(fail);
export async function loadPrefs() {
  const [p, e] = await Promise.all([D.getJson('studio.json').catch(() => null), D.getJson('etat.json').catch(() => null)]);
  if (p) Object.assign(prefs, p); else if (e) Object.assign(prefs, { latency: e.latency, micId: e.micId, micLabel: e.micLabel, outId: e.outId });
  if (prefs.latency == null && e?.latency != null) prefs.latency = e.latency;
  profil = e;
}
export const latency = () => prefs.latency ?? A.guessLatency();

// ---------- Projets ----------
export const index = async () => (await D.getJson('projets.json')) || [];
let timer = 0, state = 'ok';
const paint = () => { const s = document.querySelector('#saved'); if (s) s.textContent = { ok: 'Enregistré', wait: 'Enregistrement…', bad: 'Non enregistré' }[state]; };
let chain = Promise.resolve();
export function saveNow() {
  clearTimeout(timer);
  const p = store.p;
  if (!p) return chain;
  const body = JSON.stringify(p), info = { id: p.id, name: p.name, updated: p.updated, bpm: p.bpm, key: p.key, tracks: p.tracks.length, dur: endBeat(p) * (60 / p.bpm), colors: p.tracks.slice(0, 8).map((t) => t.color) };
  chain = chain.then(async () => {
    try {
      await D.put(`proj-${info.id}.json`, body);
      const list = (await index()).filter((q) => q.id !== info.id);
      await D.putJson('projets.json', [info, ...list]);
      if (prefs.last !== info.id) { prefs.last = info.id; await savePrefs(); }
      state = timer ? 'wait' : 'ok';
    } catch (e) { state = 'bad'; fail(e); }
    paint();
  });
  timer = 0;
  return chain;
}
on((w) => { if (w === 'edit') { state = 'wait'; paint(); clearTimeout(timer); timer = setTimeout(saveNow, 700); } });
addEventListener('beforeunload', (e) => { if (timer) { saveNow(); e.preventDefault(); } });

export async function load(id, file = `proj-${id}.json`) {
  if (timer) await saveNow();
  const p = await D.getJson(file);
  if (!p) throw new Error('projet introuvable');
  busy('load', 'J’ouvre le morceau…');
  try {
    const miss = [];
    await Promise.all(Object.keys(p.assets).map(async (a) => { if (!store.assets.has(a)) { const b = await fetchAsset(a); if (b) store.assets.set(a, b); else miss.push(p.assets[a].name); } }));
    voiceBuf.clear();
    openProject(p);
    if (miss.length) toast(`${miss.length} son(s) introuvable(s) : ${miss.join(', ')}`, { bad: true });
  } finally { busy('load'); }
  prefs.last = p.id;
  savePrefs();
}
async function fetchAsset(id) { const r = await D.raw(`${id}.wav`); return r ? off.decodeAudioData(await r.arrayBuffer()).catch(() => null) : null; }
export function create(name, o = {}) {
  if (timer) saveNow();
  voiceBuf.clear();
  const k = profil?.profile?.bestKeys?.[0];
  openProject(newProject(name, { key: k ? { root: k.root, mode: k.mode } : { root: 9, mode: 'minor' }, ...o }));
  return saveNow();
}
export async function copyProject() { const p = clone(store.p); p.id = uid('p'); p.name += ' (copie)'; p.created = p.updated = Date.now(); await saveNow(); openProject(p); await saveNow(); }
export async function dropProject(id) {
  // Va dans une corbeille : on peut revenir en arrière.
  const list = await index(), q = list.find((x) => x.id === id);
  await D.putJson('projets.json', list.filter((x) => x.id !== id));
  return async () => { await D.putJson('projets.json', [q, ...(await index())]); };
}
export const versions = async () => ((await D.getJson(`versions-${store.p.id}.json`)) || []);
export async function saveVersion(name) {
  const t = Date.now(), f = `ver-${store.p.id}-${t}.json`;
  await D.put(f, JSON.stringify(store.p));
  await D.putJson(`versions-${store.p.id}.json`, [{ f, name, t }, ...(await versions())]);
}

// ---------- Sons ----------
export function buffer(chs, sr) { const b = new AudioBuffer({ numberOfChannels: chs.length, length: Math.max(1, chs[0].length), sampleRate: sr }); chs.forEach((c, i) => b.copyToChannel(c, i)); return b; }
/** Ajoute un son au projet et l'écrit sur le disque. À appeler à l'intérieur d'un edit() ou juste avant. */
export async function addAsset(name, chs, sr) {
  const id = uid('son-');
  store.assets.set(id, buffer(chs, sr));
  await D.putWav(`${id}.wav`, chs, sr);
  store.p.assets[id] = { name, dur: chs[0].length / sr, ch: chs.length };
  return id;
}
export const channels = (b) => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
export const mono = (b) => { const c = channels(b); return c.length === 1 ? c[0].slice() : c[0].map((v, i) => (v + c[1][i]) / 2); };
export async function decodeFile(f) {
  try { return await off.decodeAudioData(await f.arrayBuffer()); } catch { throw new Error(`${f.name} n’est pas un son que le navigateur sait lire`); }
}
/** Importe des fichiers : sons, MIDI ou projets. */
export async function importFiles(files, at = 0, trackId = null) {
  for (const f of files) {
    if (/\.studio$/i.test(f.name)) { await importProject(f); continue; }
    if (/\.midi?$/i.test(f.name)) { importMidi(new Uint8Array(await f.arrayBuffer()), at, f.name.replace(/\.\w+$/, '')); continue; }
    busy('imp', `J’importe ${f.name}…`);
    try {
      const b = await decodeFile(f), name = f.name.replace(/\.\w+$/, '');
      const chs = channels(b).slice(0, 2), first = !store.p.tracks.some((t) => t.clips.length);
      let info = null;
      if (b.duration > 8) info = await A.dsp('analyze', { L: chs[0], R: chs[1] || chs[0], sr: b.sampleRate }).catch(() => null);
      const src = await addAsset(name, chs, b.sampleRate);
      const old = store.p.bpm;
      edit('Importer', (p) => {
        // Premier son du morceau : le projet prend son tempo et sa tonalité.
        if (first && info) { p.bpm = Math.round(info.bpm * 100) / 100; p.key = { root: info.key.root, mode: info.key.mode }; }
        let t = p.tracks.find((q) => q.id === trackId && q.kind === 'audio');
        if (!t) { t = newTrack('audio', name.slice(0, 40)); p.tracks.push(t); }
        const start = first && info ? 0 : at;
        t.clips.push(audioClip(start, b.duration / (60 / p.bpm), src, { name, ...(info ? { bpm: info.bpm } : {}) }));
        if (first && info && info.beat0 > 0.02) { t.clips[0].off = info.beat0; t.clips[0].len -= info.beat0 / (60 / p.bpm); }
        store.track = t.id;
      });
      toast(info ? `${name} : ${Math.round(info.bpm)} BPM${first && old !== store.p.bpm ? ', le morceau suit son tempo et sa tonalité' : ''}` : `${name} importé`);
    } finally { busy('imp'); }
  }
}

// ---------- Archive (zip sans compression) ----------
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
export function zip(list) {
  const parts = [], dir = [], te = new TextEncoder();
  let pos = 0;
  for (const [name, data] of list) {
    const b = data instanceof Uint8Array ? data : new Uint8Array(data), n = te.encode(name), h = new DataView(new ArrayBuffer(30));
    const c = crc(b);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true); h.setUint32(14, c, true); h.setUint32(18, b.length, true); h.setUint32(22, b.length, true); h.setUint16(26, n.length, true);
    const d = new DataView(new ArrayBuffer(46));
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 0x21, true); d.setUint32(16, c, true); d.setUint32(20, b.length, true); d.setUint32(24, b.length, true); d.setUint16(28, n.length, true); d.setUint32(42, pos, true);
    parts.push(h, n, b); dir.push(d, n);
    pos += 30 + n.length + b.length;
  }
  const size = dir.reduce((s, q) => s + q.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, list.length, true); e.setUint16(10, list.length, true); e.setUint32(12, size, true); e.setUint32(16, pos, true);
  return new Blob([...parts, ...dir, e], { type: 'application/zip' });
}
export function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map(), td = new TextDecoder();
  for (let p = 0; p + 30 < b.length && v.getUint32(p, true) === 0x04034b50;) { const s = v.getUint32(p + 18, true), n = v.getUint16(p + 26, true), x = v.getUint16(p + 28, true); if (v.getUint16(p + 8, true)) throw new Error('archive compressée non prise en charge'); out.set(td.decode(b.subarray(p + 30, p + 30 + n)), b.slice(p + 30 + n + x, p + 30 + n + x + s)); p += 30 + n + x + s; }
  return out;
}
export const safe = (s) => (s || 'morceau').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w -]+/g, '').trim() || 'morceau';
export async function exportProject() {
  busy('exp', 'Je prépare le fichier…');
  try {
    await saveNow();
    const list = [['projet.json', new TextEncoder().encode(JSON.stringify(store.p))]];
    for (const a of usedAssets(store.p)) { const r = await D.raw(`${a}.wav`); if (r) list.push([`${a}.wav`, await r.arrayBuffer()]); }
    A.download(zip(list), `${safe(store.p.name)}.studio`);
  } finally { busy('exp'); }
}
export const usedAssets = (p) => { const s = JSON.stringify(p.tracks); return Object.keys(p.assets).filter((a) => s.includes(a)); };
async function importProject(f) {
  const z = unzip(new Uint8Array(await f.arrayBuffer()));
  if (!z.has('projet.json')) throw new Error('ce fichier ne contient pas de projet');
  let txt = new TextDecoder().decode(z.get('projet.json'));
  const old = JSON.parse(txt);
  // Nouveaux noms : un projet importé n'écrase jamais un son existant.
  for (const a of Object.keys(old.assets)) if (z.has(a + '.wav')) { const n = uid('son-'); await D.put(n + '.wav', z.get(a + '.wav')); txt = txt.replaceAll(a, n); }
  const p = JSON.parse(txt);
  p.id = uid('p'); p.updated = Date.now();
  await D.put(`proj-${p.id}.json`, JSON.stringify(p));
  await load(p.id);
  await saveNow();
  toast(`${p.name} importé`);
}

// ---------- MIDI ----------
const PADNOTE = { kick: 36, rim: 37, snare: 38, clap: 39, hat: 42, tom: 45, open: 46, crash: 49, bell: 56, perc: 63, shaker: 70, fx: 55 };
export function exportMidi() {
  const p = store.p, vlq = (n) => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; }, u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const chunk = (id, d) => [...[...id].map((c) => c.charCodeAt(0)), ...u32(d.length), ...d];
  const us = Math.round(60e6 / p.bpm), end = endBeat(p), tr = [[0, 0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, p.sig, 2, 24, 8, 0, 0xff, 0x2f, 0]];
  let ch = 0;
  for (const t of p.tracks.filter((q) => q.kind !== 'audio')) {
    const c = t.kind === 'drum' ? 9 : (ch = ch === 8 ? 10 : ch % 16) , ev = [];
    if (t.kind !== 'drum') ch++;
    for (const cl of t.clips) for (const n of cl.type === 'midi' ? notesIn(cl, 0, end) : hitsIn(cl, 0, end).map((h) => ({ t: h.t, d: 0.2, n: PADNOTE[h.pad], v: h.v }))) { ev.push([Math.round(n.t * 480), 1, 0x90 | c, n.n, Math.max(1, Math.round(n.v * 127))], [Math.round((n.t + n.d) * 480), 0, 0x80 | c, n.n, 0]); }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const nm = new TextEncoder().encode(t.name), d = [0, 0xff, 3, ...vlq(nm.length), ...nm];
    let last = 0;
    for (const [at, , ...b] of ev) { d.push(...vlq(at - last), ...b); last = at; }
    d.push(0, 0xff, 0x2f, 0);
    tr.push(d);
  }
  if (tr.length < 2) throw new Error('aucune piste d’instrument ou de batterie à exporter');
  A.download(new Blob([new Uint8Array([...chunk('MThd', [0, 1, 0, tr.length, 1, 0xe0]), ...tr.flatMap((d) => chunk('MTrk', d))])], { type: 'audio/midi' }), `${safe(p.name)}.mid`);
}
export function parseMidi(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0) !== 0x4d546864) throw new Error('fichier MIDI illisible');
  const div = v.getUint16(12), out = [];
  let p = 14, bpm = null;
  while (p + 8 <= b.length) {
    const len = v.getUint32(p + 4), end = p + 8 + len;
    if (v.getUint32(p) !== 0x4d54726b) { p = end; continue; }
    p += 8;
    const vl = () => { let n = 0, c; do { c = b[p++]; n = (n << 7) | (c & 127); } while (c & 128); return n; };
    let t = 0, st = 0, name = '';
    const open = new Map(), notes = [], drums = [];
    while (p < end) {
      t += vl();
      if (b[p] & 128) st = b[p++];
      if (st === 0xff) { const ty = b[p++], l = vl(); if (ty === 0x51 && !bpm) bpm = 60e6 / ((b[p] << 16) | (b[p + 1] << 8) | b[p + 2]); if (ty === 3) name = new TextDecoder().decode(b.subarray(p, p + l)); p += l; continue; }
      if (st === 0xf0 || st === 0xf7) { p += vl(); continue; }
      const k = st >> 4, a = b[p++], q = k === 12 || k === 13 ? 0 : b[p++], id = (st & 15) * 128 + a;
      if (k === 9 && q) open.set(id, [t, q]); else if (k === 8 || (k === 9 && !q)) { const o = open.get(id); if (o) { ((st & 15) === 9 ? drums : notes).push({ t: o[0] / div, d: Math.max(0.05, (t - o[0]) / div), n: a, v: o[1] / 127 }); open.delete(id); } }
    }
    if (notes.length) out.push({ name, notes });
    if (drums.length) out.push({ name: name || 'Batterie', drums });
    p = end;
  }
  return { bpm, tracks: out };
}
function importMidi(b, at, fname) {
  const m = parseMidi(b);
  if (!m.tracks.length) throw new Error('aucune note dans ce fichier MIDI');
  const inv = Object.fromEntries(Object.entries({ ...PADNOTE }).map(([k, n]) => [n, k]));
  Object.assign(inv, { 35: 'kick', 40: 'snare', 44: 'hat', 41: 'tom', 43: 'tom', 47: 'tom', 48: 'tom', 50: 'tom', 51: 'bell', 57: 'crash', 62: 'perc', 64: 'perc', 54: 'shaker', 69: 'shaker' });
  edit('Importer un MIDI', (p) => {
    if (m.bpm && !p.tracks.some((t) => t.clips.length)) p.bpm = Math.round(m.bpm * 100) / 100;
    for (const t of m.tracks) {
      const list = t.notes || t.drums, len = Math.max(4, Math.ceil(Math.max(...list.map((n) => n.t + n.d)) / 4) * 4), name = (t.name || fname).slice(0, 40);
      if (t.notes) p.tracks.push(newTrack('inst', name, { clips: [midiClip(at, len, t.notes, { name })] }));
      else { const rows = {}; for (const n of t.drums) (rows[inv[n.n] || 'perc'] ??= {})[Math.round(n.t * 4)] = n.v; p.tracks.push(newTrack('drum', name, { clips: [{ id: uid('c'), type: 'drum', name, start: at, len, steps: len * 4, swing: 0, rows }] })); }
    }
  });
  toast(`${m.tracks.length} piste(s) MIDI importée(s)`);
}

// ---------- Export audio ----------
export async function exportMix({ format, target, range }) {
  busy('exp', 'Je fabrique le morceau…');
  try {
    const r = await bounce({ target, ...(range ? { a: range[0], b: range[1] } : {}) }), n = safe(store.p.name);
    await saveAudio(r, format, n);
    return r;
  } finally { busy('exp'); }
}
async function saveAudio(r, format, n) {
  if (format === 'mp3') {
    const q = await fetch('/mp3', { method: 'POST', body: encodeWav([r.L, r.R], r.sr, 24) });
    if (!q.ok) throw new Error(q.status === 501 ? 'MP3 indisponible : ffmpeg n’est pas installé, choisis WAV' : 'la conversion MP3 a échoué, choisis WAV');
    return A.download(await q.blob(), `${n}.mp3`);
  }
  A.download(new Blob([encodeWav([r.L, r.R], r.sr, format === 'wav16' ? 16 : 24)], { type: 'audio/wav' }), `${n}.wav`);
}
export async function exportStems() {
  const p = store.p, list = [], b = endBeat() + 4;
  try {
    let i = 0;
    for (const t of p.tracks) { if (!t.clips.length) continue; busy('exp', `Piste ${++i} : ${t.name}…`); const r = await bounce({ only: new Set([t.id]), master: false, b }); list.push([`${String(i).padStart(2, '0')} ${safe(t.name)}.wav`, encodeWav([r.L, r.R], r.sr, 24)]); }
    if (!list.length) throw new Error('aucune piste à exporter');
    A.download(zip(list), `${safe(p.name)} - pistes ${Math.round(p.bpm)} BPM.zip`);
  } finally { busy('exp'); }
}
export { spb };
