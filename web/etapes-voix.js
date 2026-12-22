// Étapes 1 et 2 : régler le micro, puis mesurer la voix avec sept exercices.
import * as A from './audio.js';
import { dsp, store } from './audio.js';
import { S, $, $$, main, lcd, buf, save, guard, esc, fr, lat, needMic, openMic } from './state.js';
import { keyFr, keyEn, noteName } from './dsp/analyze.js';

// ---------- 1. Micro ----------
export async function micro({ go, onLeave, nav }) {
  main.innerHTML = `
    <section><h2>On règle ton micro</h2><div id="m"></div></section>
    <aside class="side">
      <h3>Pour une bonne prise</h3>
      <p>Mets ton casque : si la prod sort des enceintes, le micro la reprend et c’est irrattrapable.</p>
      <p>Place-toi à une largeur de main du micro, un peu de côté pour que les « p » ne claquent pas.</p>
      <p>Choisis la pièce la plus étouffée : rideaux, lit, vêtements. Un mur nu renvoie ta voix.</p>
    </aside>`;
  const m = $('#m');

  const setup = async (first) => {
    const { mics, outs, defaultOut } = await A.devices();
    // Premier passage : on prend le vrai micro, pas un micro virtuel.
    if (first && mics[0] && mics[0].id !== S.micId) await openMic(mics[0].id);
    if (S.outId) await A.setOutput(S.outId).catch(() => { S.outId = ''; });
    lcd.live({ title: 'Parle ou rappe' });
    const opt = (l, sel) => l.map((d) => `<option value="${esc(d.id)}" ${d.id === sel ? 'selected' : ''}>${esc(d.label)}</option>`).join('');
    const def = defaultOut.replace(/^.*? - /, '');
    m.innerHTML = `
      <label class="f">Micro<select id="mic">${opt(mics, S.micId)}</select></label>
      ${outs.length && A.ctx.setSinkId ? `<label class="f">Casque<select id="out"><option value="">Celui de Windows${def ? ` (${esc(def)})` : ''}</option>${opt(outs, S.outId)}</select></label>` : ''}
      <p class="verdict" id="lv" aria-live="polite">Parle fort, comme quand tu rappes.</p>
      <p class="verdict bad" id="bt"></p>
      <h3>Mesure du retard</h3>
      <p>Un casque sans fil fait arriver ta voix en retard sur la prod. Colle un écouteur contre le micro, volume à moitié, puis lance la mesure. Des bips vont sortir du casque.</p>
      <div class="pads"><button class="pad" id="cal">Mesurer le retard</button><button class="pad main" id="next">Continuer</button></div>
      <p class="verdict" id="calr" aria-live="polite">${S.latency !== null ? `Retard mesuré : ${Math.round(S.latency * 1000)} ms, corrigé tout seul.` : ''}</p>`;
    const warn = () => { $('#bt').textContent = A.isWireless(S.micLabel) ? 'Ce micro est celui d’un casque sans fil : le son sera étouffé. Prends plutôt un micro branché.' : ''; };
    warn();
    let hot = 0, clip = -1e9;
    $('#mic').onchange = guard(async (e) => { await openMic(e.target.value); hot = 0; warn(); });
    if ($('#out')) $('#out').onchange = guard(async (e) => { S.outId = e.target.value; await A.setOutput(S.outId); S.latency = null; $('#calr').className = 'verdict'; $('#calr').textContent = 'Casque changé : refais la mesure.'; save(); });
    $('#next').onclick = () => go('voix');
    $('#cal').onclick = guard(async () => {
      const out = $('#calr');
      $('#cal').disabled = $('#next').disabled = true;
      out.className = 'verdict'; out.textContent = 'Ne bouge plus…';
      const r = await A.measureLatency().finally(() => { if ($('#cal')) $('#cal').disabled = $('#next').disabled = false; });
      if (r.confidence > 1.6) {
        S.latency = r.latency;
        save();
        out.className = 'verdict good';
        out.textContent = `Retard mesuré : ${Math.round(r.latency * 1000)} ms. Je le corrige sur toutes tes prises.`;
      } else {
        out.className = 'verdict bad';
        out.textContent = 'Je n’ai pas bien entendu les bips. Colle l’écouteur pile sur le micro, monte un peu le son, et recommence.';
      }
    });
    const off = A.onChunk(({ d }) => { let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); hot = Math.max(p, hot * 0.996); if (p > 0.98) clip = performance.now(); });
    const iv = setInterval(() => {
      const el = $('#lv');
      if (!el) return;
      const db = 20 * Math.log10(hot + 1e-6);
      const [t, c] = performance.now() - clip < 2500 ? ['Ça sature. Baisse le volume du micro dans Windows ou recule un peu.', 'bad']
        : db < -45 ? ['Parle fort, comme quand tu rappes.', '']
        : db < -24 ? ['Trop faible. Rapproche-toi, ou monte le volume du micro dans Windows.', 'bad'] : ['Niveau parfait.', 'good'];
      if (el.textContent !== t) { el.textContent = t; el.className = 'verdict ' + c; }
    }, 300);
    onLeave(() => { off(); clearInterval(iv); });
    nav();
  };

  if (A.micOpen()) return setup(false);
  lcd.live({ title: 'Bienvenue' });
  m.innerHTML = `<p>Je vais t’écouter, mesurer ta voix, puis régler l’autotune et le mix pour elle. Tout reste sur ton PC.</p>
    <div class="pads"><button class="pad main" id="ok">Autoriser le micro</button></div><p class="verdict bad" id="err" role="alert"></p>`;
  $('#ok').onclick = async () => {
    const first = !S.micId;
    try {
      await A.ensureCtx();
      await openMic(S.micId || undefined).catch((e) => { if (e.name === 'NotAllowedError') throw e; return openMic(); });
      await setup(first);
    } catch (e) {
      $('#err').textContent = e.name === 'NotAllowedError' ? 'Le navigateur bloque le micro. Clique sur l’icône à gauche de l’adresse, autorise le micro, puis réessaie.'
        : e.name === 'NotFoundError' ? 'Aucun micro trouvé. Branche-le puis réessaie.' : `Micro inaccessible (${e.message}). Ferme les logiciels qui l’utilisent, puis réessaie.`;
    }
  };
}

// ---------- 2. Ta voix ----------
const EX = [
  { id: 'silence', nom: 'Le silence', dur: 4, titre: 'Ne dis rien', txt: 'Ne parle pas, ne bouge pas. J’écoute le bruit de ta pièce pour savoir l’enlever.' },
  { id: 'parle', nom: 'Ta voix parlée', dur: 10, titre: 'Parle normalement', txt: 'Lis tranquillement, sans jouer un rôle.', dire: 'Salut, là je teste ma voix.\nJe parle comme d’habitude, sans forcer.\nC’est ma vraie voix, celle de tous les jours.', min: 2 },
  { id: 'tenue', nom: 'Une note tenue', dur: 7, titre: 'Tiens une note', txt: 'Fais un long « aaaa » sur la note la plus facile pour toi. Garde-la jusqu’au bout.', min: 2 },
  { id: 'sirene', nom: 'Du grave à l’aigu', dur: 9, titre: 'Fais la sirène', txt: 'Sur « ouuu », pars du plus grave, monte jusqu’au plus aigu, puis redescends. Moche, c’est normal.', min: 2.5 },
  { id: 'repete', nom: 'Répéter 5 notes', dur: 0, titre: 'Répète chaque note', txt: 'Une note sort du casque, tu la chantes juste après sur « aaa ». Cinq fois.', min: 2 },
  { id: 'rap', nom: 'Ton rap', dur: 18, titre: 'Rappe ces quatre lignes', txt: 'À ton rythme, avec ton énergie. Le texte importe peu, c’est ta voix que j’écoute.', dire: 'Six heures du mat’, la ville est froide, j’ai que mon son pour me tenir chaud\nJ’avance sans bruit, la tête baissée, mais dans ma tête je vise plus haut\nOn m’a dit laisse, c’est pas pour toi, j’ai dit passe-moi le micro\nSi ça casse je recommence, si ça passe je recommence plus gros', min: 4 },
  { id: 'chante', nom: 'Ton chant', dur: 16, titre: 'Chantonne', txt: 'Sur l’air qui te vient, même faux. Surtout même faux : c’est ça que je dois apprendre à corriger.', dire: 'Dans la nuit je cours encore\nJe cours après mes rêves d’or\nEt si je tombe je me relève\nJusqu’au matin, jusqu’à l’aurore', min: 4 },
];
let cur = 0;
let env = null;

export async function voix(e) {
  env = e;
  await needMic();
  const first = EX.findIndex((q) => !S.exMeta[q.id]);
  if (S.profile && first < 0) return showProfile();
  cur = Math.max(0, first);
  draw();
}
const todo = () => `<h3>Sept petits exercices</h3><ol class="todo">${EX.map((e, i) => `<li class="${S.exMeta[e.id] ? 'ok' : ''} ${i === cur ? 'now' : ''}">${e.nom}${S.exMeta[e.id] && i !== cur ? `<button class="link" data-ex="${i}">Refaire</button>` : ''}</li>`).join('')}</ol>`;
const bindTodo = () => $$('[data-ex]').forEach((b) => { b.onclick = () => { cur = Number(b.dataset.ex); draw(); }; });

function draw(msg = '', cls = '') {
  const e = EX[cur];
  lcd.live({ title: e.titre });
  main.innerHTML = `<section><h2>${e.titre}</h2><p>${e.txt}</p>${e.dire ? `<p class="say">${e.dire}</p>` : ''}
    <div class="pads"><button class="pad rec" id="go">Enregistrer</button></div><p class="verdict ${cls}" id="v" aria-live="polite">${msg}</p></section><aside class="side">${todo()}</aside>`;
  $('#go').onclick = guard(run);
  bindTodo();
}

async function run() {
  const e = EX[cur], sr = A.ctx.sampleRate, btn = $('#go'), v = $('#v');
  let quit = false, done = false;
  env.onLeave(() => { quit = true; });
  btn.disabled = true;
  $$('[data-ex]').forEach((b) => { b.disabled = true; });
  v.className = 'verdict';
  for (let k = e.id === 'silence' ? 1 : 3; k > 0; k--) { lcd.sub = `Dans ${k}`; v.textContent = `Prêt ? ${k}`; await A.sleep(0.8); if (quit) return; }
  v.textContent = '';
  lcd.sub = '';
  const t0 = A.ctx.currentTime + 0.05;
  const cap = A.capture(t0);
  let dur = e.dur;
  const targets = [];
  if (e.id === 'repete') {
    // Cinq notes autour de la note confortable, dans la zone facile.
    const c = Math.round(S.exMeta.tenue?.comfort ?? 55), L = lat();
    [0, 2, 4, -3, 0].forEach((d, i) => { const at = 0.2 + i * 3.6; A.tone(c + d, t0 + at, 1.2); targets.push({ midi: c + d, on: at, t0: at + 1.4 + L, t1: at + 3.4 + L }); });
    dur = 0.2 + 5 * 3.6 + L;
  } else if (dur > 8) {
    btn.disabled = false;
    btn.textContent = 'J’ai fini';
    btn.onclick = () => { done = true; };
  }
  lcd.recording = true;
  for (;;) {
    const u = A.ctx.currentTime - t0;
    lcd.progress = u / dur;
    if (targets.length) {
      const i = Math.max(0, targets.findLastIndex((t) => u >= t.on)), t = targets[i];
      const listen = u - t.on < 1.25;
      lcd.target = t.midi;
      lcd.title = listen ? `Écoute (${i + 1} sur 5)` : 'À toi';
      lcd.recording = !listen;
    } else lcd.sub = `${Math.max(0, Math.ceil(dur - u))} s`;
    if (u >= dur || done) break;
    await A.sleep(0.05);
    if (quit) return cap.cancel();
  }
  const x = await cap.stop();
  if (quit) return;
  btn.disabled = true;
  lcd.live({ title: 'J’écoute…' });
  const c = await dsp('check', { x, sr, noiseDb: null });
  console.debug('exercice', JSON.stringify({ id: e.id, sr, secs: x.length / sr, ...c }));
  let msg = '';
  if (e.id === 'silence') msg = c.peak < -100 ? 'Aucun son du tout. Vérifie que ton micro n’est pas coupé.' : c.peak > -14 ? 'J’ai entendu du bruit. Refais-le sans bouger.' : '';
  else if (c.clip > 12) msg = 'Ça a saturé. Recule un peu et refais-le.';
  else if (c.peak < -36) msg = 'C’est trop faible. Rapproche-toi du micro et refais-le.';
  else if (c.voiced < e.min) msg = 'Je n’ai pas assez entendu ta voix. Refais-le un peu plus fort, jusqu’au bout.';
  if (msg) return draw(msg, 'bad');
  buf.ex[e.id] = x;
  const meta = { peak: c.peak, voiced: Math.round(c.voiced * 10) / 10 };
  if (targets.length) meta.targets = targets.map(({ midi, t0: a, t1: b }) => ({ midi, t0: a, t1: b }));
  if (e.id === 'tenue') meta.comfort = await dsp('comfort', { x, sr });
  S.exMeta[e.id] = meta;
  await store.putWav(`exo-${e.id}.wav`, [x], sr);
  save();
  const nx = EX.findIndex((q) => !S.exMeta[q.id]);
  if (nx < 0) return analyse();
  cur = nx;
  draw('Bien reçu. Exercice suivant.', 'good');
}

async function analyse() {
  main.innerHTML = '<section class="wide"><h2>J’analyse ta voix…</h2><p>Hauteur, justesse, souffle, sifflantes, dynamique. Quelques secondes.</p></section>';
  lcd.live({ title: 'Analyse en cours' });
  const sr = A.ctx.sampleRate, ex = {};
  for (const { id } of EX) {
    buf.ex[id] ??= await store.getWav(`exo-${id}.wav`);
    if (buf.ex[id]) ex[id] = id === 'repete' ? { x: buf.ex[id], targets: S.exMeta.repete.targets } : buf.ex[id];
  }
  const { profile, settings } = await dsp('profile', { ex, sr });
  Object.assign(S, { profile, settings, duels: false });
  await dsp('setNoise', { x: buf.ex.silence });
  await store.putJson('profil.json', { profile, settings });
  save();
  showProfile();
}

const type = (p) => (p.center < 50 ? 'grave' : p.center < 57 ? 'médium' : p.center < 64 ? 'médium aiguë' : 'aiguë');
function showProfile() {
  const p = S.profile, s = S.settings;
  cur = -1;
  const just = p.accuracy === null ? 'non mesurée' : p.accuracy < 25 ? 'très bonne' : p.accuracy < 50 ? 'correcte, l’autotune fera le reste' : p.accuracy < 90 ? 'à côté, mais dans la bonne zone' : 'souvent à côté, je corrige fort';
  const khz = (f) => (f >= 1000 ? `${fr(f / 1000, 1)} kHz` : `${f} Hz`);
  const eq = [];
  if (s.eq.mud.g < -0.9) eq.push(`moins de boue vers ${khz(s.eq.mud.f)}`);
  if (s.eq.box.g < -0.9) eq.push(`moins de son de boîte vers ${khz(s.eq.box.f)}`);
  if (s.eq.presence.g > 0.9) eq.push(`des mots plus nets vers ${khz(s.eq.presence.f)}`);
  if (s.eq.presence.g < -0.9) eq.push(`des mots plus doux vers ${khz(s.eq.presence.f)}`);
  if (s.eq.air.g > 0.9) eq.push('de l’air tout en haut');
  const tips = [];
  if (p.accuracy > 150) tips.push('Tu n’as pas retrouvé les cinq notes. Monte un peu le casque et refais « Répéter 5 notes » : mon réglage sera plus précis.');
  if (p.snr < 32) tips.push(`Ta pièce est bruyante : ta voix ne dépasse le bruit que de ${p.snr} dB. Éteins ce qui souffle, ou chante plus près du micro.`);
  if (p.wobble > 28) tips.push('Ta note tenue tremble. Prends une vraie respiration avant, et chante plus fort : une voix retenue bouge plus.');
  if (p.drift < -35) tips.push('Tes notes descendent à la fin. Garde du souffle pour les fins de phrase.');
  if (p.dynamics > 11) tips.push('Ton volume bouge beaucoup. Reste à la même distance du micro.');
  if (p.bias < -35) tips.push('Tu chantes un peu sous la note. Vise plus haut dans ta tête, l’autotune sonnera plus naturel.');
  if (!tips.length) tips.push('Rien à corriger dans ta façon de prendre le son. Garde cette distance et cette énergie.');
  lcd.live({ title: `Voix ${type(p)}`, sub: `${noteName(p.low)} à ${noteName(p.high)}` });
  main.innerHTML = `<section><h2>Voilà ta voix, et ce que j’en fais</h2>
    <dl class="facts">
      <dt>Type</dt><dd>${type(p)}, à l’aise autour de ${noteName(p.center)}</dd>
      <dt>Étendue</dt><dd>${noteName(p.low)} à ${noteName(p.high)}</dd>
      <dt>Justesse</dt><dd>${just}${p.accuracy !== null ? ` (écart moyen ${p.accuracy} % d’un demi-ton)` : ''}</dd>
      <dt>Autotune conseillé</dt><dd>${s.force} sur 100</dd>
      <dt>Timbre</dt><dd>${eq.length ? eq.join(', ') : 'presque rien à toucher, ton micro sonne déjà bien'}</dd>
      <dt>Sifflantes</dt><dd>adoucies de ${fr(s.deess.amount)} dB autour de ${khz(p.sibFreq)}</dd>
    </dl>
    <h3>Tes meilleures tonalités</h3>
    <p>${p.bestKeys.slice(0, 3).map((k) => `<strong>${keyFr(k)}</strong> (${keyEn(k)})`).join(', ')}. Une prod dans une de ces tonalités tombe pile dans ta zone facile.</p>
    <div class="pads"><button class="pad main" id="n">Choisir une prod</button><button class="link" id="redo">Refaire tous les exercices</button></div></section>
    <aside class="side"><h3>À travailler</h3>${tips.map((t) => `<p>${t}</p>`).join('')}${todo()}</aside>`;
  $('#n').onclick = () => env.go('prod');
  $('#redo').onclick = () => { S.exMeta = {}; cur = 0; save(); draw(); };
  bindTodo();
  env.nav();
}
