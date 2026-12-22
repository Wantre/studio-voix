// État partagé par toutes les étapes, sauvegarde sur le disque et reprise après rechargement.
import { W } from './studio/mondes.js';
import * as A from './audio.js';
import { dsp, store, Player } from './audio.js';
import { Lcd } from './lcd.js';
import { scaleSet } from './dsp/tune.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const fr = (n, d = 0) => Number(n).toFixed(d).replace('.', ',');
export const mmss = (t) => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;
export const main = $('#main');
export const lcd = new Lcd($('#lcd'));

export const S = { step: 'micro', latency: null, micId: null, micLabel: '', outId: '', exMeta: {}, profile: null, settings: null, prod: null, takes: [], lyrics: '', duels: false };
export const buf = { ex: {}, beat: null }; // sons gardés en mémoire
export const refreshPlay = () => { for (const b of $$('[data-play]')) b.textContent = (b.dataset.play === 'prod' ? prodPlayer : player).playing ? 'Pause' : 'Écouter'; };
export const player = new Player(refreshPlay);
export const prodPlayer = new Player(refreshPlay);

let saveT = 0;
export const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.putJson('etat.json', S).catch((e) => note(e.message)), 250); };
export const note = (t) => { lcd.sub = t; $('#live').textContent = t; };
export const lat = () => S.latency ?? A.guessLatency();
export const active = () => S.takes.filter((t) => t.on);
export const lead = () => active().filter((t) => t.role === 'main').sort((a, b) => b.dur - a.dur)[0] || active()[0];

export function fail(e) {
  console.error(e);
  const box = document.createElement('p');
  box.className = 'wide bad';
  box.setAttribute('role', 'alert');
  box.textContent = `Ça a bloqué : ${String(e.message || e).split('\n')[0]}. Recharge la page, tes prises sont enregistrées.`;
  main.prepend(box);
}
export const guard = (f) => async (...a) => { try { await f(...a); } catch (e) { fail(e); } };

export async function openMic(id) {
  const m = await A.openMic(id);
  S.micId = m.id;
  S.micLabel = m.label;
  save();
}
export async function needMic() {
  await A.ensureCtx();
  if (A.micOpen()) return;
  const list = (await A.devices()).mics;
  await openMic((list.find((d) => d.id === S.micId) || list.find((d) => d.label === S.micLabel))?.id);
}

// ---------- Prod ----------
export function useBeat(L, R, info, meta) {
  buf.beat = { L, R, ab: A.toBuffer(L, R) };
  S.prod = { ...meta, key: info.key, bpm: info.bpm, sure: info.sure, dur: info.dur };
  prodPlayer.load([buf.beat.ab]);
  mix.key = '';
}
export async function decode(ab) {
  const b = await A.ctx.decodeAudioData(ab);
  return { L: b.getChannelData(0).slice(), R: b.getChannelData(b.numberOfChannels > 1 ? 1 : 0).slice() };
}

export function drawWave(cv, L, o = {}) {
  const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (!w) return;
  if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
  const g = cv.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  const top = o.marks ? 22 : 4;
  g.fillStyle = W.well;
  g.fillRect(0, 0, w, h);
  if (cv._src !== L || cv._pk.length !== w) {
    const st = L.length / w;
    cv._pk = new Float32Array(w);
    cv._src = L;
    for (let i = 0; i < w; i++) { let m = 0; for (let j = Math.floor(i * st); j < (i + 1) * st; j += 9) m = Math.max(m, Math.abs(L[j] || 0)); cv._pk[i] = m; }
  }
  const dur = L.length / A.ctx.sampleRate, mid = top + (h - top) / 2;
  for (const t of o.takes || []) {
    if (!t.on) continue;
    g.globalAlpha = 0.34;
    g.fillStyle = t.role === 'back' ? W.pal[3] : W.pal[0];
    g.fillRect((Math.max(0, t.start) / dur) * w, top, (t.dur / dur) * w, h - top);
    g.globalAlpha = 1;
  }
  g.fillStyle = W.wink2;
  for (let i = 0; i < w; i++) { const a = cv._pk[i] * (h - top) * 0.46; g.fillRect(i, mid - a, 1, 2 * a + 1); }
  g.font = '500 13px Bahnschrift, sans-serif';
  g.textBaseline = 'top';
  for (const m of o.marks || []) { const x = (m.t / dur) * w; g.fillStyle = '#ffffff40'; g.fillRect(x, 0, 1, h); g.fillStyle = W.wink; g.fillText(m.nom, x + 5, 5); }
  if (o.start !== undefined) { g.fillStyle = W.rec; g.fillRect((o.start / dur) * w - 1, 0, 3, h); }
  if (o.pos !== undefined) { g.fillStyle = '#fff'; g.fillRect((o.pos / dur) * w, 0, 2, h); }
}

// ---------- Mix ----------
export const mix = { key: '', data: null };
/** Mix de la partie chantée (rapide, pour écouter) ou du morceau entier (pour exporter). */
export async function buildMix(full = false) {
  const a = active();
  const range = full ? null : [Math.max(0, Math.min(...a.map((t) => t.start)) - 1), Math.min(S.prod.dur, Math.max(...a.map((t) => t.start + t.dur)) + 2)];
  const args = { ids: a.map((t) => t.id), key: S.prod.key, s: S.settings, sr: A.ctx.sampleRate, range, raw: !full };
  if (full) return dsp('render', args);
  const k = JSON.stringify([args, a.map((t) => [t.start, t.role]), S.prod.name, S.prod.shift]);
  if (k !== mix.key || !mix.data) {
    mix.data = await dsp('render', args);
    mix.key = k;
  }
  return mix.data;
}

// ---------- Reprise après rechargement ----------
let restored = false;
export async function restoreAudio() {
  if (restored) return;
  restored = true;
  const sr = A.ctx.sampleRate;
  if (S.profile && !buf.ex.silence) {
    buf.ex.silence = await store.getWav('exo-silence.wav');
    if (buf.ex.silence) await dsp('setNoise', { x: buf.ex.silence });
  }
  if (S.prod && !buf.beat) {
    note('Je recharge ta prod…');
    const old = S.prod;
    if (old.type === 'maison') {
      const r = await dsp('makeBeat', { style: old.style, key: { root: old.key.root, mode: old.key.mode }, sr });
      useBeat(r.L, r.R, r.info, { ...old, marks: r.marks });
    } else {
      const f = await store.raw('prod.bin');
      if (!f) { S.prod = null; return; }
      const d = await decode(await f.arrayBuffer());
      let { info } = await dsp('loadBeat', { ...d, sr });
      if (old.shift) { const r = await dsp('shiftBeat', { semis: old.shift }); d.L = r.L; d.R = r.R; info = r.info; }
      useBeat(d.L, d.R, info, old);
      S.prod.key = old.key;
    }
  }
  const keep = [];
  for (const t of S.takes) {
    const x = await store.getWav(`${t.id}.wav`);
    if (!x) continue;
    await dsp('addTake', { id: t.id, x, sr, start: t.start, role: t.role, denoise: S.settings.denoise, noiseDb: S.profile.noise });
    keep.push(t);
  }
  S.takes = keep;
}
export const keyScale = () => (S.prod ? scaleSet(S.prod.key) : null);
