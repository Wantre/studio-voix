// Micro, enregistrement calé sur la prod, lecture et comparaison instantanée.
import { chirps } from './dsp/latency.js';
import { encodeWav, decodeWav, resample } from './dsp/core.js';

// ---------- Appels au worker ----------
const worker = new Worker('./dsp/worker.js', { type: 'module' });
let seq = 0;
const wait = new Map();
worker.onmessage = (e) => { const p = wait.get(e.data.id); wait.delete(e.data.id); e.data.ok ? p.res(e.data.r) : p.rej(new Error(e.data.error)); };
worker.onerror = (e) => { for (const p of wait.values()) p.rej(new Error(e.message || 'calcul interrompu')); wait.clear(); };
export const dsp = (fn, args) => new Promise((res, rej) => { const id = ++seq; wait.set(id, { res, rej }); worker.postMessage({ id, fn, args }); });

// ---------- Micro ----------
export let ctx = null;
let stream = null, srcNode = null, rec = null;
const listeners = new Set();
export const onChunk = (f) => { listeners.add(f); return () => listeners.delete(f); };

export async function ensureCtx() {
  if (!ctx) {
    // 48 kHz suffit pour la voix ; une carte réglée à 96 ou 192 kHz ferait tout calculer pour rien.
    // Firefox refuse un micro d'une autre fréquence que le contexte : on lui laisse la sienne.
    ctx = new AudioContext({ latencyHint: 'interactive', ...(navigator.userAgent.includes('Firefox') ? {} : { sampleRate: 48000 }) });
    await ctx.audioWorklet.addModule('./recorder-worklet.js');
  }
  if (ctx.state !== 'running') await ctx.resume();
  return ctx;
}

// Un vrai micro passe avant les micros virtuels et les kits mains libres Bluetooth.
const VIRTUAL = /virtual|voicemeeter|cable|sonar|broadcast|vaio|ivcam|iriun|webcam|stereo mix|mixage|droidcam|obs/i;
const WIRELESS = /bluetooth|hands-?free|mains libres|airpods|buds|headset|casque/i;
export const isWireless = (l) => WIRELESS.test(l);
const rank = (l) => (VIRTUAL.test(l) ? 2 : 0) + (WIRELESS.test(l) ? 1 : 0);

export async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  const uniq = (kind) => all.filter((d) => d.kind === kind && d.deviceId && !['default', 'communications'].includes(d.deviceId)).map((d) => ({ id: d.deviceId, label: d.label || 'Sans nom' }));
  const def = all.find((d) => d.kind === 'audiooutput' && d.deviceId === 'default');
  return { mics: uniq('audioinput').sort((a, b) => rank(a.label) - rank(b.label)), outs: uniq('audiooutput'), defaultOut: def ? def.label : '' };
}

export async function openMic(id) {
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
  if (id) audio.deviceId = { exact: id };
  const next = await navigator.mediaDevices.getUserMedia({ audio });
  closeMic();
  stream = next;
  await ensureCtx();
  srcNode = ctx.createMediaStreamSource(stream);
  rec = new AudioWorkletNode(ctx, 'recorder', { numberOfInputs: 1, numberOfOutputs: 0 });
  rec.port.onmessage = (e) => { for (const f of listeners) f(e.data); };
  srcNode.connect(rec);
  if (mon) srcNode.connect(mon);
  const t = stream.getAudioTracks()[0];
  return { label: t.label, id: t.getSettings().deviceId };
}
export function closeMic() {
  srcNode?.disconnect();
  if (rec) {
    // Sans ça, l'ancien enregistreur continue d'envoyer du silence par-dessus le nouveau micro.
    rec.port.onmessage = null;
    rec.port.postMessage('stop');
  }
  stream?.getTracks().forEach((t) => t.stop());
  srcNode = rec = stream = null;
}
let mon = null;
/** Renvoie le micro dans une piste du studio (pour s'entendre), ou nulle part. */
export function monitorTo(node) { if (mon && srcNode) try { srcNode.disconnect(mon); } catch { /* déjà débranché */ } mon = node; if (mon && srcNode) srcNode.connect(mon); }
export const micOpen = () => !!stream && stream.getAudioTracks()[0].readyState === 'live';
export const setOutput = (id) => (ctx?.setSinkId ? ctx.setSinkId(id || '') : Promise.resolve());

/** Capture à partir d'un instant précis de l'horloge audio. */
export function capture(startTime) {
  const f0 = Math.round(startTime * ctx.sampleRate);
  const parts = [];
  let end = Infinity, done = null;
  const off = onChunk(({ f, d }) => {
    if (f + d.length > f0 && f < end) parts.push([f, d]);
    if (f + d.length >= end && done) finish();
  });
  const finish = () => {
    off();
    const last = parts.length ? parts[parts.length - 1][0] + 1024 : f0;
    const n = Math.max(0, Math.min(end, last) - f0);
    const x = new Float32Array(n);
    for (const [f, d] of parts) for (let i = Math.max(0, f0 - f); i < d.length && f + i - f0 < n; i++) x[f + i - f0] = d[i];
    const r = done;
    done = null;
    r?.(x);
  };
  return {
    stop(at = ctx.currentTime) {
      end = Math.round(at * ctx.sampleRate);
      return new Promise((r) => { done = r; setTimeout(() => done && finish(), Math.max(0, (at - ctx.currentTime) * 1000) + 400); });
    },
    cancel: off,
  };
}

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
export { sleep };

export async function measureLatency() {
  await ensureCtx();
  const sr = ctx.sampleRate;
  const c = chirps(sr);
  const b = ctx.createBuffer(1, c.length, sr);
  b.copyToChannel(c, 0);
  const s = ctx.createBufferSource();
  s.buffer = b;
  s.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.25;
  const cap = capture(t0);
  s.start(t0);
  await sleep(0.25 + c.length / sr + 1);
  const x = await cap.stop();
  return dsp('latency', { rec: x, sr });
}
export const guessLatency = () => (ctx ? (ctx.outputLatency || 0.02) + (ctx.baseLatency || 0.01) + 0.012 : 0.05);

/** Note guide douce, facile à imiter. */
export function tone(midi, at, dur, gain = 0.22) {
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.04);
  g.gain.setValueAtTime(gain, at + dur - 0.12);
  g.gain.linearRampToValueAtTime(0, at + dur);
  g.connect(ctx.destination);
  for (const [k, a] of [[1, 1], [2, 0.45], [3, 0.22], [4, 0.1]]) { const o = ctx.createOscillator(); const h = ctx.createGain(); h.gain.value = a; o.frequency.value = f * k; o.connect(h).connect(g); o.start(at); o.stop(at + dur + 0.02); }
}

export function toBuffer(L, R = L, sr = ctx.sampleRate) {
  const b = ctx.createBuffer(2, L.length, sr);
  b.copyToChannel(L, 0);
  b.copyToChannel(R, 1);
  return b;
}

// ---------- Lecteur : plusieurs versions en parallèle, on bascule sans coupure ----------
export class Player {
  constructor(onEnd) { this.onEnd = onEnd; this.nodes = []; this.playing = false; this.pos = 0; this.sel = 0; }
  load(buffers, keepPos = false) {
    const was = this.playing;
    const p = keepPos ? this.time() : 0;
    this.stop();
    this.buffers = buffers;
    this.pos = Math.min(p, this.duration() - 0.05);
    if (was && keepPos) this.play();
  }
  duration() { return this.buffers?.length ? this.buffers[0].duration : 0; }
  play(from = this.pos, loop = null) {
    this.halt();
    if (!this.buffers) return;
    if (from >= this.duration() - 0.03) from = 0;
    const at = ctx.currentTime + 0.04;
    this.t0 = at - from;
    this.nodes = this.buffers.map((b, i) => {
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = b;
      if (loop) { s.loop = true; s.loopStart = loop[0]; s.loopEnd = loop[1]; }
      g.gain.value = i === this.sel ? 1 : 0;
      s.connect(g).connect(ctx.destination);
      s.start(at, from);
      return { s, g };
    });
    this.loop = loop;
    this.playing = true;
    const me = this.nodes;
    this.nodes[0].s.onended = () => { if (this.nodes === me) { this.playing = false; this.pos = 0; this.nodes = []; this.onEnd?.(); } };
  }
  select(i) { this.sel = i; this.nodes.forEach((n, k) => n.g.gain.setTargetAtTime(k === i ? 1 : 0, ctx.currentTime, 0.008)); }
  time() {
    if (!this.playing) return this.pos;
    let t = Math.max(0, ctx.currentTime - this.t0);
    if (this.loop) { const [a, b] = this.loop; if (t > b) t = a + ((t - a) % (b - a)); }
    return Math.min(t, this.duration());
  }
  halt() { for (const n of this.nodes) { n.s.onended = null; try { n.s.stop(); } catch { /* déjà arrêté */ } n.g.disconnect(); } this.nodes = []; }
  stop() { this.pos = this.time(); this.playing = false; this.halt(); }
  seek(t) { this.pos = Math.max(0, Math.min(t, this.duration() - 0.05)); if (this.playing) this.play(this.pos); }
}

// ---------- Rangement sur le disque ----------
/** En ligne, il n'y a pas de serveur : tout est rangé dans le navigateur du visiteur, rien n'est envoyé. */
export const enLigne = !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
let base = null;
const idb = async (mode, f) => {
  base ??= new Promise((res, rej) => { const r = indexedDB.open('studio-voix', 1); r.onupgradeneeded = () => r.result.createObjectStore('prises'); r.onsuccess = () => { navigator.storage?.persist?.(); res(r.result); }; r.onerror = () => { base = null; rej(new Error('ce navigateur refuse le stockage (navigation privée ?)')); }; });
  const d = await base;
  return new Promise((res, rej) => { const t = d.transaction('prises', mode), q = f(t.objectStore('prises')); t.oncomplete = () => res(q.result); t.onabort = t.onerror = () => rej(new Error(t.error?.name === 'QuotaExceededError' ? 'plus de place dans le navigateur' : 'enregistrement impossible')); });
};
export const store = {
  /** Contenu brut d'un fichier, ou null s'il n'existe pas. */
  async raw(name) {
    if (enLigne) return (await idb('readonly', (s) => s.get(name))) ?? null;
    const r = await fetch('/prises/' + name);
    return r.ok ? r.blob() : null;
  },
  async put(name, body) {
    if (enLigne) return void (await idb('readwrite', (s) => s.put(new Blob([body]), name)));
    const r = await fetch('/prises/' + name, { method: 'PUT', body });
    if (!r.ok) throw new Error('Enregistrement impossible : ' + name);
  },
  putWav(name, chs, sr) { return this.put(name, encodeWav(chs, sr, 24)); },
  putJson(name, o) { return this.put(name, JSON.stringify(o, null, 1)); },
  async getWav(name) {
    const r = await this.raw(name);
    if (!r) return null;
    const w = decodeWav(await r.arrayBuffer());
    // Un autre casque peut changer la fréquence de travail : on se recale dessus.
    return w.sr === ctx.sampleRate ? w.chs[0] : resample(w.chs[0], w.sr / ctx.sampleRate);
  },
  async getJson(name) { const r = await this.raw(name); return r ? JSON.parse(await r.text()) : null; },
  del: (name) => (enLigne ? idb('readwrite', (s) => s.delete(name)) : fetch('/prises/' + name, { method: 'DELETE' })),
};
export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
