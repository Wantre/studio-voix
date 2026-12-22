// Parcours complet dans un vrai Chrome (muet), avec un faux chanteur à la place du micro.
// Usage : node test/parcours.mjs <dossier de sortie>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chante } from './voix-synthese.mjs';
import { encodeWav, decodeWav, resample } from '../web/dsp/core.js';

const OUT = path.resolve(process.argv[2] || 'test/sorties/parcours');
const DATA = path.join(OUT, 'prises'), PROF = path.join(OUT, 'chrome'), DL = path.join(OUT, 'exports');
for (const d of [DATA, DL]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
const PORT = 4871, DBG = 9333, sr = 48000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Voix du faux chanteur ----------
const wav = (name, x) => fs.writeFileSync(path.join(DATA, name), Buffer.from(encodeWav([x], sr)));
const note = (midi, cents, vowel, dur, s) => ({ midi, cents, vowel, dur, s });
const MEL = [[50, -45, 'a'], [53, 38, 'o'], [55, -55, 'e', 1], [57, 42, 'a'], [55, 48, 'i'], [53, -40, 'a', 1], [52, 35, 'o'], [50, -30, 'a'], [48, 45, 'e', 1], [50, -48, 'a']];
const song = chante([...MEL, ...MEL, ...MEL].map(([m, c, v, s]) => note(m, c, v, 0.5, s)), sr, { noise: 0.0015, amp: 0.4 }).x;
wav('t-chant.wav', song);
wav('t-tenue.wav', chante([note(50, 10, 'a', 6)], sr, { noise: 0.0015, amp: 0.4, vibrato: 30 }).x);
wav('t-sirene.wav', chante([43, 46, 49, 52, 55, 58, 61, 64, 60, 55, 50, 45].map((m) => note(m, 0, 'o', 0.65)), sr, { noise: 0.0015, amp: 0.4, gap: 0 }).x);
const h = 'test/sorties/hortense.wav';
let talk = song;
if (fs.existsSync(h)) { const b = fs.readFileSync(h); const w = decodeWav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); talk = resample(w.chs[0], w.sr / sr).map((v) => v * 0.6); }
wav('t-parle.wav', talk);
fs.writeFileSync(path.join(DATA, 't-micro16.wav'), Buffer.from(encodeWav([talk], sr, 16)));
wav('t-silence.wav', new Float32Array(sr).map(() => (Math.random() - 0.5) * 0.0015));

// ---------- Serveur + Chrome ----------
const server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(PORT), STUDIO_DATA: DATA }, stdio: 'inherit' });
fs.rmSync(PROF, { recursive: true, force: true });
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--mute-audio', '--no-first-run', `--remote-debugging-port=${DBG}`, `--user-data-dir=${PROF}`, '--window-size=1280,1000', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + path.join(DATA, 't-micro16.wav'), 'about:blank'], { stdio: 'ignore' });
const bye = (c) => { chrome.kill(); server.kill(); setTimeout(() => process.exit(c), 300); };

let ws, id = 0;
const pend = new Map(), errors = [];
async function connect() {
  for (let i = 0; i < 60; i++) {
    try { const t = (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find((q) => q.type === 'page'); if (t) { ws = new WebSocket(t.webSocketDebuggerUrl); break; } } catch { /* Chrome démarre */ }
    await sleep(250);
  }
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'debug') console.log('   ', m.params.args.map((a) => a.value).join(' '));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.description || a.value).join(' '));
  };
}
const cdp = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pend.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const until = async (cond, ms = 60000, what = cond) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(`!!(${cond})`)) return; await sleep(120); } await shot('blocage'); throw new Error('Délai dépassé : ' + what + '\n' + (await js('document.querySelector("#main").innerText.slice(0,600)'))); };
const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
const shot = async (name, full = true) => { const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64')); };

// Micro de test, branché dans le moteur audio de la page : on y joue ce qu'on veut,
// et on peut y renvoyer le son du casque avec 200 ms de retard.
const MIC = `
(() => {
  const real = AudioNode.prototype.connect;
  let bus, loop, delay, cur;
  AudioContext.prototype.createMediaStreamSource = function () {
    if (!bus) { bus = this.createGain(); delay = this.createDelay(1); delay.delayTime.value = 0.2; loop = this.createGain(); loop.gain.value = 0; real.call(delay, loop); real.call(loop, bus); }
    return bus;
  };
  AudioNode.prototype.connect = function (dst, ...a) {
    if (delay && dst === this.context.destination) real.call(this, delay);
    return real.call(this, dst, ...a);
  };
  const cache = {};
  window.__sing = async (name, offset = 0) => { cur?.stop(); cur = null; if (!name) return; cache[name] ??= await bus.context.decodeAudioData(await (await fetch('/prises/' + name)).arrayBuffer()); cur = bus.context.createBufferSource(); cur.buffer = cache[name]; cur.loop = true; real.call(cur, bus); cur.start(0, offset); };
  window.__loop = (g) => { loop.gain.value = g; };
})();`;

const log = (...a) => console.log('•', ...a);
try {
  await connect();
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  // D'abord le vrai chemin du micro, sans rien détourner.
  await cdp('Page.navigate', { url: `http://localhost:${PORT}/voix.html` });
  await until('document.querySelector("#ok")');
  await click('#ok');
  await until('document.querySelector("#next")');
  const real = await js(`(async () => { const A = await import('/audio.js'); const c = A.capture(A.ctx.currentTime + 0.1); await A.sleep(8); const x = await c.stop(); let zeros = 0, run = 0; for (const v of x) { run = v === 0 ? run + 1 : 0; if (run === 1024) zeros++; } return { ...(await A.dsp('check', { x, sr: A.ctx.sampleRate, noiseDb: null })), secs: x.length / A.ctx.sampleRate, sr: A.ctx.sampleRate, zeros }; })()`);
  log('micro réel de Chrome :', JSON.stringify(real));
  if (real.voiced < 2) throw new Error('micro réel mal capté');
  await cdp('Page.navigate', { url: 'about:blank' });
  fs.rmSync(path.join(DATA, 'etat.json'), { force: true });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: MIC });
  await cdp('Page.navigate', { url: `http://localhost:${PORT}/voix.html` });
  await until('document.querySelector("#ok")');
  await shot('1a-accueil');

  // 1. Micro
  await click('#ok');
  await until('document.querySelector("#next")');
  await js('__sing("t-chant.wav")');
  await sleep(2500);
  log('niveau :', await js('document.querySelector("#lv").textContent'));
  await shot('1b-micro');
  await js('__sing(null)'); await js('__loop(0.5)');
  await click('#cal');
  await until('/Retard mesuré|pas bien entendu/.test(document.querySelector("#calr").textContent)', 15000);
  log('retard :', await js('document.querySelector("#calr").textContent'));
  await js('__loop(0)');
  await click('#next');

  // 2. Exercices
  const voice = { 'Ne dis rien': 't-silence.wav', 'Parle normalement': 't-parle.wav', 'Tiens une note': 't-tenue.wav', 'Fais la sirène': 't-sirene.wav', 'Répète chaque note': 't-tenue.wav', 'Rappe ces quatre lignes': 't-parle.wav', Chantonne: 't-chant.wav' };
  for (let k = 0; k < 7; k++) {
    await until('document.querySelector("#go") && !document.querySelector("#go").disabled', 20000);
    const t = await js('document.querySelector("h2").textContent');
    await js(`__sing(${JSON.stringify(voice[t])})`);
    await click('#go');
    if (k === 1 || k === 4) { await sleep(6500); await shot(`2-${k}`); }
    await until(`document.querySelector("h2").textContent !== ${JSON.stringify(t)} || document.querySelector("#v.bad")`, 40000, t);
    log(t, '→', await js('(document.querySelector("#v")||{}).textContent'));
    if (await js('!!document.querySelector("#v.bad")')) throw new Error('exercice refusé : ' + t);
  }
  await js('__sing(null)');
  await until('document.querySelector("#n")', 60000);
  await sleep(300);
  await shot('2-profil');
  log(await js('document.querySelector("dl.facts").innerText.replace(/\\n+/g, " | ")'));

  // 3. Prod
  await click('#n');
  await until('document.querySelector("[data-st]")');
  await click('[data-st=melo]');
  await until('document.querySelector("#pl")', 60000);
  await sleep(300);
  await shot('3-prod');

  // 4. Cabine, d'abord avec le casque renvoyé dans le micro : la prise doit se caler sur la prod.
  await click('#pr #n');
  await until('document.querySelector("#r")');
  await js('__loop(0.6)');
  await js('(() => { const w = document.querySelector("#w"), r = w.getBoundingClientRect(); w.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width * 0.22, clientY: r.top + 40 })); })()');
  await click('#r'); await sleep(8000); await shot('4a-prise'); await click('#r');
  await until('document.querySelector("#r").textContent === "Enregistrer" && !document.querySelector("#r").disabled', 60000);
  await js('__loop(0)');
  const st1 = JSON.parse(fs.readFileSync(path.join(DATA, 'etat.json')));
  // Comparaison directe prise / prod
  const { makeBeat } = await import('../web/dsp/beats.js');
  const takeSr = decodeWav(((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))(fs.readFileSync(path.join(DATA, st1.takes[0].id + '.wav'))));
  const beat = makeBeat('melo', { root: st1.prod.key.root, mode: 'minor' }, takeSr.sr);
  const x = takeSr.chs[0], o = Math.round(st1.takes[0].start * takeSr.sr);
  let bl = 0, bv = -1;
  for (let lag = -9600; lag <= 9600; lag += 4) { let s = 0; for (let i = 96000; i < 240000; i += 7) s += x[i] * (beat.L[i + o + lag] + beat.R[i + o + lag] || 0); if (Math.abs(s) > bv) { bv = Math.abs(s); bl = lag; } }
  log(`calage de la prise sur la prod après correction : ${((bl / takeSr.sr) * 1000).toFixed(1)} ms (retard simulé : 200 ms + navigateur)`);
  if (Math.abs(bl / takeSr.sr) > 0.012) throw new Error('prise mal calée');
  await click('[data-del]'); await sleep(200); await click('[data-del]'); await sleep(800);

  // Vraie prise chantée
  await js('__sing("t-chant.wav")');
  await click('#r'); await sleep(17000); await click('#r');
  await until('document.querySelector("#r").textContent === "Enregistrer" && !document.querySelector("#r").disabled && document.querySelector(".takes")', 90000);
  await js('__sing(null)');
  await click('#pl'); await sleep(4500); await shot('4b-cabine'); await click('#pl');
  log('coach :', await js('document.querySelector(".takes small").textContent'));

  // 5. Duels
  await click('#n');
  for (let k = 0; k < 6; k++) {
    await until(`document.querySelector("#k") && !document.querySelector("#k").disabled && document.querySelectorAll(".todo .ok").length === ${k}`, 90000, 'duel ' + (k + 1));
    await click('[data-v="1"]'); await sleep(350);
    if (k === 0) await shot('5-oreille');
    await click(k === 5 ? '#eq' : '#k');
  }
  // 6. Final
  await until('document.querySelector("[data-x]") && document.querySelector(".sheet section")', 60000);
  await sleep(6000);
  await click('#pl'); await sleep(3500); await shot('6-final'); await click('#pl');
  await js('(() => { const e = document.querySelector("#k-harmony"); e.value = 0.5; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); })()');
  await sleep(5000);
  for (const k of ['mix', 'voix', 'tune']) { await click(`[data-x=${k}]`); await until('/Fichier prêt/.test(document.querySelector("#v").textContent) && !document.querySelector("[data-x]").disabled', 90000, 'export ' + k); await sleep(600); }
  log('exports :', fs.readdirSync(DL).map((f) => `${f} (${(fs.statSync(path.join(DL, f)).size / 1e6).toFixed(1)} Mo)`).join(', '));

  // Rechargement : tout doit revenir.
  await cdp('Page.navigate', { url: `http://localhost:${PORT}/voix.html` });
  await until('document.querySelector("#c")');
  await click('#c');
  await until('document.querySelector("[data-x]") && document.querySelector(".sheet section")', 60000);
  await sleep(7000);
  await click('#pl'); await sleep(800);
  log('après rechargement :', await js('document.querySelector("#pl").textContent'));

  // Import d'une prod par fichier (MP3 fabriqué à partir d'une prod maison décalée).
  if (process.argv[3]) {
    await click('[data-s=prod]');
    await until('document.querySelector("#file")', 30000);
    const doc = await cdp('DOM.getDocument'); const n = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#file' });
    await cdp('DOM.setFileInputFiles', { nodeId: n.nodeId, files: [path.resolve(process.argv[3])] });
    await until('document.querySelector("#key")', 60000, 'import');
    await sleep(400);
    log('import :', await js('document.querySelector("#pr dl").innerText.replace(/\\n+/g, " | ")'));
    await shot('3b-import');
    await js('(() => { const e = document.querySelector("#sh"); e.value = "1"; e.dispatchEvent(new Event("change")); })()');
    await until('document.querySelector("#sh") && document.querySelector("#sh").value === "1" && !document.querySelector("#sh").disabled', 60000, 'transposition');
    await sleep(500);
    log('transposée +1 :', await js('document.querySelector("#pr dl").innerText.replace(/\\n+/g, " | ")'));
  }

  // Petit écran
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await click('[data-s=final]'); await until('document.querySelector(".sheet section")', 60000); await sleep(3000);
  log('débordement mobile :', await js('document.documentElement.scrollWidth - innerWidth'), 'px');
  await shot('7-mobile');
  log('erreurs :', errors.length ? errors : 'aucune');
  bye(errors.length ? 1 : 0);
} catch (e) { console.error('ÉCHEC', e.message, '\nerreurs page :', errors); await shot('echec').catch(() => {}); bye(1); }
