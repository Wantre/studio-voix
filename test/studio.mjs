// Parcours du studio multipiste dans un vrai Chrome muet, avec un faux chanteur au micro.
// Usage : node test/studio.mjs <dossier de sortie> [voix.wav pour l'anti-respiration]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chante } from './voix-synthese.mjs';
import { encodeWav, decodeWav, rms, db, peak } from '../web/dsp/core.js';

const OUT = path.resolve(process.argv[2] || 'test/sorties/studio'), DATA = path.join(OUT, 'prises'), PROF = path.join(OUT, 'chrome'), DL = path.join(OUT, 'exports');
for (const d of [DATA, DL]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.rmSync(PROF, { recursive: true, force: true });
const PORT = 4872, DBG = 9334, sr = 48000, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => { const b = fs.readFileSync(f); return decodeWav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

// Voix d'essai : des phrases, et un souffle fort avant chacune.
const N = (midi, cents, vowel, dur, s) => ({ midi, cents, vowel, dur, s });
const phrase = chante([N(50, -45, 'a', 0.5), N(53, 38, 'o', 0.5), N(55, -40, 'e', 0.5)], sr, { noise: 0.0004, amp: 0.4 }).x;
const gap = Math.round(sr * 0.75), song = new Float32Array((phrase.length + gap) * 5);
for (let k = 0; k < 5; k++) {
  const o = k * (phrase.length + gap);
  let z = 0, z2 = 0;
  for (let i = 0; i < gap; i++) { const t = i / gap, w = Math.random() * 2 - 1; z += (w - z) * 0.28; z2 += (z - z2) * 0.05; song[o + i] = (Math.random() - 0.5) * 0.0008 + (t > 0.3 && t < 0.92 ? (z - z2) * 0.07 * Math.sin(((t - 0.3) / 0.62) * Math.PI) : 0); }
  song.set(phrase, o + gap);
}
fs.writeFileSync(path.join(DATA, 't-chant.wav'), Buffer.from(encodeWav([song], sr)));
const click = new Float32Array(sr * 4); for (let k = 0; k < 8; k++) for (let i = 0; i < 400; i++) click[k * sr / 2 + i] = Math.sin(i * 0.3) * Math.exp(-i / 80) * 0.8;
fs.writeFileSync(path.join(DATA, 't-tops.wav'), Buffer.from(encodeWav([click], sr)));
fs.writeFileSync(path.join(DATA, 'etat.json'), JSON.stringify({ lyrics: 'Je marche seul dans la nuit\nJ’entends la ville et son bruit\nPersonne ne connaît mon histoire\nJe garde tout dans ma mémoire', latency: 0 }));

const server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(PORT), STUDIO_DATA: DATA }, stdio: 'inherit' });
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--mute-audio', '--no-first-run', `--remote-debugging-port=${DBG}`, `--user-data-dir=${PROF}`, '--window-size=1500,940', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', 'about:blank'], { stdio: 'ignore' });
const bye = (c) => { chrome.kill(); server.kill(); setTimeout(() => process.exit(c), 300); };
let ws, id = 0;
const pend = new Map(), errors = [];
for (let i = 0; i < 60 && !ws; i++) { try { const t = (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find((q) => q.type === 'page'); if (t) ws = new WebSocket(t.webSocketDebuggerUrl); } catch { /* démarre */ } await sleep(250); }
if (ws.readyState !== 1) await new Promise((r) => { ws.onopen = r; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } if (m.method === 'Page.javascriptDialogOpening') { console.log('   fenêtre du navigateur :', m.params.type); cdp('Page.handleJavaScriptDialog', { accept: true }); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.description || a.value).join(' ')); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const n = ++id, k = setTimeout(() => rej(new Error('Chrome ne répond plus : ' + JSON.stringify(params).slice(0, 160))), 90000); pend.set(n, { res: (v) => { clearTimeout(k); res(v); }, rej: (e) => { clearTimeout(k); rej(e); } }); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const until = async (c, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(`!!(${c})`)) return; await sleep(80); } await shot('blocage'); throw new Error('Délai dépassé : ' + c + ' | ' + await js('document.querySelector("#toast").textContent') + ' | ' + errors.join('\n')); };
const click1 = (s) => js(`(() => { const e = document.querySelector(${JSON.stringify(s)}); if (!e) throw new Error('absent : ' + ${JSON.stringify(s)}); e.click(); })()`);
const shot = async (n) => fs.writeFileSync(path.join(OUT, n + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const mouse = (type, x, y, o = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...o });
const dragM = async (a, b, o = {}) => { await mouse('mouseMoved', ...a, { buttons: 0, button: 'none' }); await mouse('mousePressed', ...a, o); for (let k = 1; k <= 6; k++) { await mouse('mouseMoved', a[0] + ((b[0] - a[0]) * k) / 6, a[1] + ((b[1] - a[1]) * k) / 6, o); await sleep(16); } await mouse('mouseReleased', ...b, o); await sleep(60); };
const key = async (k, code, m = 0) => { const p = { key: k, code, modifiers: m, windowsVirtualKeyCode: { ' ': 32, Delete: 46 }[k] || k.toUpperCase().charCodeAt(0) }; await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(k.length === 1 && !m ? { text: k } : {}) }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await sleep(60); };
const ok = (c, t) => { console.log(c ? '✓' : '✗', t); if (!c) fails.push(t); }, fails = [];
const wait = async (n) => { const t = Date.now(); while (Date.now() - t < 90000) { const f = fs.readdirSync(DL).filter((q) => q.endsWith(n)); if (f.length) { await sleep(300); return path.join(DL, f[0]); } await sleep(150); } throw new Error('pas de fichier ' + n + ' : ' + await js('document.querySelector("#toast").textContent')); };

// Micro d'essai : le son joué au « micro » part pile quand on le demande.
const MIC = `(() => { const real = AudioNode.prototype.connect; let bus; AudioContext.prototype.createMediaStreamSource = function () { bus ??= this.createGain(); return bus; }; const cache = {}; let cur; window.__sing = async (n, at = 0) => { cur?.stop(); cur = null; if (!n) return; cache[n] ??= await studio.A.ctx.decodeAudioData(await (await fetch('/prises/' + n)).arrayBuffer()); bus ??= studio.A.ctx.createGain(); cur = bus.context.createBufferSource(); cur.buffer = cache[n]; real.call(cur, bus); cur.start(at || 0); return true; }; window.__load = async (n) => { cache[n] ??= await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch('/prises/' + n)).arrayBuffer()); }; })();`;

try {
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: MIC });
  await cdp('Page.navigate', { url: `http://localhost:${PORT}/` });
  await until('document.querySelector("dialog .styles button")');
  await sleep(300);
  await shot('01-accueil');

  // Morceau complet
  await click1('dialog [data-s=melo]');
  await until('studio.store.p?.tracks.length === 4');
  await sleep(500);
  await shot('02-morceau');
  ok(await js('studio.store.p.tracks.every(t => t.clips.length)'), 'quatre pistes écrites avec leurs clips');
  await js('studio.play(0)'); await sleep(1500);
  ok(await js('studio.E.playing && studio.TL.level(studio.E.an, "essai") > 0.02'), 'la lecture sort du son : ' + await js('studio.TL.level(studio.E.an, "essai").toFixed(3)'));
  const p1 = await js('document.querySelector("#clock").textContent'); await sleep(700);
  ok(p1 !== await js('document.querySelector("#clock").textContent'), 'le compteur avance');
  await js('studio.stop()');

  // Tous les instruments et toutes les batteries donnent un son, sans saturer
  const inst = await js(`(async () => { const { INST, KITS, PADS, playNote, playPad } = await import('/studio/instruments.js'); const out = []; for (const k in INST) { if (k === 'sampler') continue; const c = new OfflineAudioContext(1, 72000, 48000); playNote(c, c.destination, k, {}, INST[k].cat === 'Basses' ? 36 : 60, 0.85, 0.01, 0.9); const x = (await c.startRendering()).getChannelData(0); let m = 0, e = 0, bad = 0; for (const v of x) { m = Math.max(m, Math.abs(v)); e += v * v; if (!Number.isFinite(v)) bad++; } let t = 0; for (let i = x.length - 2000; i < x.length; i++) t = Math.max(t, Math.abs(x[i])); out.push([k, +m.toFixed(2), +(10 * Math.log10(e / 43200)).toFixed(1), bad, +t.toFixed(3)]); } for (const k in KITS) for (const [p] of PADS) { const c = new OfflineAudioContext(2, 48000, 48000); playPad(c, c.destination, k, p, 0.9, 0.01); const x = (await c.startRendering()).getChannelData(0); let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); if (!(m > 0.02 && m < 1.2)) out.push(['PAD ' + k + ' ' + p, m]); } return out; })()`);
  console.log(inst.map((q) => q.join(' ')).join(' | '));
  ok(inst.every((q) => q[1] > 0.03 && q[1] < 1.1 && !q[3]), `${inst.length} instruments et 96 sons de batterie audibles`);

  // Tous les effets
  const fx = await js(`(async () => { const { FX, fxDef } = await import('/studio/fx.js'); const out = []; for (const k in FX) { const c = new OfflineAudioContext(2, 96000, 48000); await c.audioWorklet.addModule('/studio/worklets.js'); const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = 226; g.gain.value = 0.3; o.connect(g); const e = FX[k].make(c, fxDef(k), { bpm: 120, scale: [0, 2, 4, 5, 7, 9, 11] }); g.connect(e.in); if (e.side) { const q = c.createOscillator(); q.connect(e.side, 0, 1); q.start(); } e.out.connect(c.destination); o.start(); const x = (await c.startRendering()).getChannelData(0); let m = 0, bad = 0, s = 0; for (let i = 24000; i < x.length; i++) { m = Math.max(m, Math.abs(x[i])); s += x[i] ** 2; if (!Number.isFinite(x[i])) bad++; } out.push([k, +m.toFixed(2), +(10 * Math.log10(s / 72000)).toFixed(1), bad]); if (k === 'tune') { let z = 0; for (let i = 48001; i < 96000; i++) if (x[i - 1] < 0 && x[i] >= 0) z++; out.tune = z; out.push(['hauteur', 0.5, z, 0]); } } return out; })()`);
  console.log(fx.map((q) => q.join(' ')).join(' | '));
  ok(fx.every((q) => q[1] > 0.005 && q[1] < 2.5 && !q[3]), `${fx.length - 1} effets passent le son`);

  // Voix au micro : on chante sur la prod
  await js('__load("t-chant.wav")');
  await click1('#nv');
  await until('studio.store.p.tracks.at(-1).name === "Voix"');
  await sleep(200);
  await click1('#rec');
  await until('studio.E.rec && studio.E.passes.length');
  await js('studio.A.ctx.currentTime < studio.E.passes[0].t0 && __sing("t-chant.wav", studio.E.passes[0].t0)');
  await sleep(4200);
  await shot('03-enregistrement');
  await sleep(7500);
  await click1('#rec');
  await until('studio.store.p.tracks.find(t => t.name === "Voix").clips.length === 1');
  const rc = await js('(() => { const t = studio.store.p.tracks.find(t => t.name === "Voix"), c = t.clips[0]; return { start: c.start, s: c.len * 60 / studio.store.p.bpm, clean: t.voice.clean.on, tune: t.voice.tune.on }; })()');
  ok(rc.start % 4 === 0 && rc.s > 9.5 && rc.clean && rc.tune, `prise de ${rc.s.toFixed(1)} s, anti-respiration et autotune déjà allumés (${JSON.stringify(rc)})`);
  await js('studio.MX.voiceReady()');
  // Alignement et souffles
  const raw = await js('studio.store.p.tracks.find(t => t.name === "Voix").clips[0].src');
  await until(`fetch('/prises/${raw}.wav').then(r => r.ok)`);
  const x = read(path.join(DATA, raw + '.wav')).chs[0];
  let best = 0, bl = 0; for (let l = -2400; l <= 2400; l += 8) { let s = 0; for (let i = 60000; i < 200000; i += 3) s += x[i + l] * song[i]; if (s > best) { best = s; bl = l; } }
  ok(Math.abs(bl) < 72, `prise calée à ${(bl / 48).toFixed(1)} ms près`);
  const V = await js('(async () => { const t = studio.store.p.tracks.find(t => t.name === "Voix"), v = studio.voiceBuf.get(t.id + t.clips[0].src); await studio.A.store.putWav("t-net.wav", [v.buf.getChannelData(0)], 48000); return { br: v.breaths, n: v.curve.notes.length }; })()'); V.x = read(path.join(DATA, 't-net.wav')).chs[0];
  const lvl = (y, k, a, b) => db(rms(y, k * (phrase.length + gap) + a, k * (phrase.length + gap) + b)), cut = [], kept = [];
  for (let k = 0; k < 3; k++) { cut.push(lvl(x, k, gap * 0.4, gap * 0.8) - lvl(V.x, k, gap * 0.4, gap * 0.8)); kept.push(lvl(x, k, gap + 4800, gap + phrase.length - 4800) - lvl(V.x, k, gap + 4800, gap + phrase.length - 4800)); }
  ok(cut.every((c) => c > 25), `souffles baissés de ${cut.map((c) => c.toFixed(0)).join(', ')} dB (${V.br.length} trouvés)`);
  ok(kept.every((c) => Math.abs(c) < 4), `paroles gardées, écart ${kept.map((c) => c.toFixed(1)).join(', ')} dB`);
  await click1('[data-tab=voice]'); await sleep(250); await shot('04-voix');
  await click1('[data-tab=editor]'); await sleep(200); await click1('[data-m=son]'); await sleep(200); await shot('05-son');
  await click1('[data-m=note]'); await sleep(300); await shot('06-justesse');

  // Changer une note à la main
  const nb = await js(`(() => { const c = document.querySelector('#editor canvas'), r = c.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
  let hitn = null;
  for (let xx = nb[0] + 60; xx < nb[0] + nb[2] && !hitn; xx += 16) for (let yy = nb[1] + 10; yy < nb[1] + nb[3]; yy += 8) { await mouse('mouseMoved', xx, yy, { buttons: 0, button: 'none' }); if (await js(`document.querySelector('#editor canvas').style.cursor === 'ns-resize'`)) { hitn = [xx, yy + 2]; break; } }
  ok(!!hitn, 'notes de la voix affichées');
  if (hitn) { await dragM(hitn, [hitn[0], hitn[1] - 70]); ok(await js('Object.values(studio.store.p.tracks.find(t => t.name === "Voix").edits || {}).flat().length === 1'), 'une note déplacée à la main'); await js('studio.MX.voiceReady()'); }
  await click1('#coach'); await until('document.querySelector("dialog .big")'); await sleep(200); await shot('07-coach'); await js('document.querySelector("dialog").close()');

  // Doubles et harmonies
  const nt = await js('studio.store.p.tracks.length');
  await js('(() => { const t = studio.store.p.tracks.find(t => t.name === "Voix"), m = studio.ED.layers(t.clips[0], t); return m.find(q => q.t === "Tierce au-dessus").run(); })()');
  ok(await js('studio.store.p.tracks.length') === nt + 1, 'une tierce ajoutée sur sa propre piste');

  // Piano roll à la souris
  await js('(() => { const t = studio.store.p.tracks.find(t => t.name === "Mélodie"); studio.TL.select([t.clips[0].id], t.clips[0]); studio.show("editor"); })()');
  await sleep(300); await shot('08-piano');
  const r = await js(`(() => { const q = document.querySelector('#editor canvas').getBoundingClientRect(); return [q.left, q.top, q.width, q.height]; })()`);
  const cnt = () => js('(() => { const t = studio.store.p.tracks.find(t => t.name === "Mélodie"); return t.clips[0].notes.length; })()'), n0 = await cnt();
  await dragM([r[0] + r[2] * 0.93, r[1] + 8], [r[0] + r[2] * 0.97, r[1] + 8]);
  ok(await cnt() === n0 + 1, 'note ajoutée à la souris');
  await key('z', 'KeyZ', 2); ok(await cnt() === n0, 'Ctrl+Z l’enlève'); await key('y', 'KeyY', 2); ok(await cnt() === n0 + 1, 'Ctrl+Y la remet');

  // Batterie
  await js('(() => { const t = studio.store.p.tracks[0]; studio.TL.select([t.clips[1].id], t.clips[1]); })()'); await sleep(300); await shot('09-batterie');
  const d = await js(`(() => { const q = document.querySelector('#editor canvas').getBoundingClientRect(); return [q.left, q.top, q.width, q.height]; })()`), pas = () => js('Object.keys(studio.store.p.tracks[0].clips[1].rows.tom || {}).length');
  await dragM([d[0] + 140, d[1] + d[3] * 6.5 / 12], [d[0] + 260, d[1] + d[3] * 6.5 / 12]); ok(await pas() > 1, `${await pas()} coups peints d’un geste`);

  // Arrangement : déplacer, rogner, couper, dupliquer
  const tl = await js(`(() => { const q = document.querySelector('#tlcv').getBoundingClientRect(); return [q.left, q.top]; })()`), ppb = await js('studio.TL.view.ppb'), c0 = await js('(() => { const c = studio.store.p.tracks[1].clips.at(-1); return [c.start, c.len]; })()');
  const y1 = tl[1] + 46 + 76 + 40;
  await dragM([tl[0] + (c0[0] + 4) * ppb, y1], [tl[0] + (c0[0] + 12) * ppb, y1]);
  const c1 = await js('(() => { const c = studio.store.p.tracks[1].clips.at(-1); return [c.start, c.len]; })()');
  ok(c1[0] === c0[0] + 8, `clip déplacé de ${c0[0]} à ${c1[0]}`);
  await dragM([tl[0] + (c1[0] + c1[1]) * ppb - 3, y1], [tl[0] + (c1[0] + c1[1] - 8) * ppb - 3, y1]);
  ok(await js('studio.store.p.tracks[1].clips.at(-1).len') === c1[1] - 8, 'clip rogné par le bord');
  await js(`studio.seek(${c1[0] + 4})`); const k0 = await js('studio.store.p.tracks[1].clips.length'); await key('s', 'KeyS'); ok(await js('studio.store.p.tracks[1].clips.length') === k0 + 1, 'coupé à la tête de lecture');
  await key('d', 'KeyD', 2); ok(await js('studio.store.p.tracks[1].clips.length') === k0 + 2, 'dupliqué'); for (let k = 0; k < 4; k++) await key('z', 'KeyZ', 2);
  ok(JSON.stringify(await js('(() => { const c = studio.store.p.tracks[1].clips.at(-1); return [c.start, c.len]; })()')) === JSON.stringify(c0), 'tout annulé, clip revenu à sa place');

  // Automation, effets, mixeur
  await js('studio.edit("t", p => { const t = p.tracks[2]; t.lane = "filt"; t.auto.filt = [{ t: 0, v: -0.8 }, { t: 16, v: 0 }]; }); studio.store.track = studio.store.p.tracks[2].id; studio.show("fx")'); await sleep(400); await shot('10-effets');
  await js('studio.show("mix")'); await sleep(200);
  const ta = Date.now(); await js('studio.MX.autoMix()'); console.log('   mix auto en', ((Date.now() - ta) / 1000).toFixed(1), 's');
  const vols = await js('studio.store.p.tracks.map(t => t.name + " " + t.vol).join(", ")'); await sleep(300);
  await js('studio.play(16)'); await sleep(1300); await shot('11-mixeur'); await js('studio.stop()');
  ok(await js('studio.store.p.master.fx.length > 0'), 'Mixer pour moi : ' + vols);

  // Paroles
  await click1('[data-side=lyr]'); await sleep(250);
  ok(await js('document.querySelectorAll("#bk mark").length') === 4, 'les quatre rimes sont colorées'); await js('(() => { const t = document.querySelector("#ly"); t.setSelectionRange(5, 5); t.onclick(); })()'); await sleep(100); await shot('12-paroles');
  console.log('  ', await js('document.querySelector("#cnt").textContent'), await js('document.querySelector("#rh").innerText.replace(/\\n+/g, " ")'));
  await click1('#lyr [data-m=read]'); await js('studio.play(8)'); await sleep(900); await shot('13-prompteur'); ok(await js('document.querySelector("#pt .now")?.dataset.i') === '2', 'le prompteur suit la musique'); await js('studio.stop()');
  await click1('[data-side=sounds]'); await sleep(150); await shot('14-sons');

  // Fredonner et beatbox à partir de clips
  const hm = await js('(async () => { const t = studio.store.p.tracks.find(t => t.name === "Voix"); await studio.ED.humFrom(t.clips[0], t); return studio.store.p.tracks.at(-1).clips[0].notes.map(n => n.n).join(" "); })()');
  console.log('   fredonné :', hm); ok(/^62 65 67 62 65 67 62 65 67/.test(hm), 'fredonnement écrit en notes');

  // Compteur précis de la boucle avec prises multiples
  await js('__load("t-tops.wav")');
  await js('studio.edit("b", p => { p.loop = { on: true, a: 0, b: 4 }; }); studio.R.voiceTrack("Boucle")'); await js('studio.R.record()');
  await until('studio.E.rec'); await js('__sing("t-tops.wav", studio.E.passes[0].t0)'); await sleep(7600); await js('studio.R.endRecord()');
  const tk = await js('studio.store.p.tracks.find(t => t.name === "Boucle").clips[0]?.takes.length'); ok(tk >= 2, `${tk} prises en boucle`);
  await js('studio.edit("b", p => { p.loop.on = false; })');

  // Exports
  await js('studio.MX.voiceReady()');
  const t0 = Date.now(), ex = await js('studio.F.exportMix({ format: "wav24", target: -9 }).then(r => ({ l: r.lufs, n: r.L.length / r.sr }))');
  const w = read(await wait('.wav')); ok(Math.abs(ex.l + 9) < 1.2 && peak(w.chs[0]) <= 0.92, `WAV de ${ex.n.toFixed(0)} s en ${((Date.now() - t0) / 1000).toFixed(1)} s, ${ex.l.toFixed(1)} LUFS, crête ${db(peak(w.chs[0])).toFixed(1)} dB`);
  await js('studio.F.exportMix({ format: "mp3", target: -9 }).then(() => 1)'); ok(fs.statSync(await wait('.mp3')).size > 1e6, 'MP3 écrit');
  await js('studio.F.exportMidi()'); const mid = fs.readFileSync(await wait('.mid')); ok(mid.toString('latin1', 0, 4) === 'MThd', 'MIDI écrit');
  const back = await js(`(async () => { const { parseMidi } = await import('/studio/files.js'); const m = parseMidi(new Uint8Array(${JSON.stringify([...mid])})); return [m.bpm, m.tracks.map(t => (t.notes || t.drums).length)]; })()`); ok(Math.abs(back[0] - 140) < 0.01 && back[1].length >= 4, `MIDI relu : ${back[0].toFixed(0)} BPM, notes ${back[1]}`);
  await js('studio.F.exportStems().then(() => 1)'); ok(fs.statSync(await wait('.zip')).size > 1e6, 'pistes séparées écrites');
  await js('studio.F.exportProject().then(() => 1)'); const st = await wait('.studio');

  // Vue Scène : tirer un objet change le volume et le côté ; le monde choisi est gardé.
  await js('studio.setMonde("maree"); studio.F.prefs.monde = "maree"; studio.F.savePrefs(); studio.SC.setVue("scene")'); await until('studio.mesure().ready'); await sleep(400);
  { const o = await js('(() => { const r = document.querySelector("#obs .ob").getBoundingClientRect(), t = studio.store.p.tracks[0]; return [r.left + r.width / 2, r.top + r.height / 2, t.vol, t.pan]; })()'); await dragM([o[0], o[1]], [o[0] + 60, o[1] + 40]); const n = await js('[studio.store.p.tracks[0].vol, studio.store.p.tracks[0].pan]'); ok(n[0] < o[2] - 3 && n[1] > o[3] + 0.2, `objet tiré : volume ${o[2]} → ${n[0].toFixed(1)}, côté ${n[1].toFixed(2)}`); await js('studio.play(20)'); await sleep(900); await shot('20-scene'); await js('studio.stop()'); await key('z', 'KeyZ', 2); ok(await js('studio.store.p.tracks[0].vol') === o[2], 'Ctrl+Z remet l’objet à sa place'); }
  await js('studio.SC.setVue("morceau")');
  console.log('   temps par piste :', await js('(async () => { const o = []; for (const t of studio.store.p.tracks) { const a = performance.now(); await studio.bounce({ only: new Set([t.id]), master: false }); o.push(t.name + " " + ((performance.now() - a) / 1000).toFixed(1)); } return o.join(", "); })()'));
  // Rechargement, puis import du projet exporté
  await js('studio.F.saveNow()'); const sum = 'JSON.stringify(studio.store.p.tracks.map(t => [t.name, t.clips.length, t.vol]))', s0 = await js(sum);
  await until('document.querySelector("#saved").textContent === "Enregistré"'); await sleep(900); await cdp('Page.navigate', { url: `http://localhost:${PORT}/` });
  await until('window.studio?.store.p'); await sleep(400); ok(await js(sum) === s0, 'tout revient après rechargement');
  await js('studio.MX.voiceReady()'); await sleep(200); await shot('15-reprise');
  fs.copyFileSync(st, path.join(DATA, 'projet.bin'));
  await js('(async () => { const b = await (await fetch("/prises/projet.bin")).blob(); await studio.F.importFiles([new File([b], "x.studio")]); })()'); ok(await js(sum) === s0 && await js('studio.F.index().then(l => l.length)') === 2, 'projet exporté puis réimporté à l’identique');

  // Import d'une prod avec tempo et tonalité
  await js('studio.F.create("Import")'); fs.copyFileSync(fs.readdirSync(DL).filter((q) => q.endsWith('.mp3')).map((q) => path.join(DL, q))[0], path.join(DATA, 'prodtest.bin'));
  await js('(async () => { const b = await (await fetch("/prises/prodtest.bin")).blob(); await studio.F.importFiles([new File([b], "ma prod.mp3")]); })()'); const im = await js('[studio.store.p.bpm, studio.store.p.key.root, studio.store.p.key.mode, studio.store.p.tracks[0].clips[0].start]'); console.log('   prod importée :', im.join(' ')); ok(Math.abs(im[0] - 140) < 1, 'tempo de la prod retrouvé');

  // Styles restants : aucun ne casse, niveau raisonnable
  for (const k of await js('Object.keys(studio.G.STYLES)')) { const l = await js(`(async () => { await studio.F.create('S'); studio.makeSong('${k}', true); const r = await studio.bounce({}); return r.lufs; })()`); if (!(l > -26 && l < -6)) fails.push(`${k} à ${l}`); console.log('  ', k, l.toFixed(1), 'LUFS'); }
  // Palette, aide, petit écran
  await key('k', 'KeyK', 2); await cdp('Input.insertText', { text: 'reverb voix' }); await sleep(150); await shot('16-palette'); await js('document.querySelector("dialog").close()');
  await js('document.querySelector("#menus button").click()'); await sleep(100); await shot('17-menu'); await js('document.querySelector(".menu").remove()');
  await js('studio.home("open")'); await sleep(300); await shot('18-morceaux'); await js('document.querySelector("dialog").close()');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1180, height: 720, deviceScaleFactor: 1, mobile: false }); await sleep(300); await shot('19-petit');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(400); ok(await js('document.documentElement.scrollWidth <= 391'), 'pas de débordement sur téléphone'); await shot('20-telephone');
  ok(!errors.length, 'aucune erreur dans la page'); if (errors.length) console.log(errors.slice(0, 8).join('\n'));
  console.log(fails.length ? `\n${fails.length} échec(s) :\n- ${fails.join('\n- ')}` : '\nTout passe.');
  bye(fails.length ? 1 : 0);
} catch (e) { console.error(e.message, '\nErreurs :', errors.slice(0, 6).join('\n')); await shot('erreur').catch(() => {}); bye(1); }
