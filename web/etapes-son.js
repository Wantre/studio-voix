// Étapes 3 à 6 : la prod, la cabine, le test à l'oreille, le rendu final.
import * as A from './audio.js';
import { dsp, store } from './audio.js';
import { reviewRange } from './lcd.js';
import { S, $, $$, main, lcd, buf, save, note, guard, fail, esc, fr, mmss, lat, active, lead, needMic, player, prodPlayer, refreshPlay, useBeat, decode, drawWave, buildMix, mix, restoreAudio, keyScale } from './state.js';
import { keyFr, keyEn, NOTES_FR, NOTES_EN, flSheet } from './dsp/analyze.js';
import { encodeWav } from './dsp/core.js';
import { STYLES } from './dsp/beats.js';

const mod12 = (n) => ((n % 12) + 12) % 12;
const LEGEND = 'Ta voix en bleu, l’autotune en jaune';
const clickTime = (e, dur) => { const r = e.currentTarget.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * dur; };
/** Redessine une forme d'onde à chaque image tant qu'elle est à l'écran. */
function animate(opts, onLeave) {
  let raf = 0;
  const loop = () => { const c = $('#w'); if (!c) return; drawWave(c, buf.beat.L, opts()); raf = requestAnimationFrame(loop); };
  loop();
  onLeave(() => cancelAnimationFrame(raf));
}
const toggleRaw = () => { const b = $('#ab'), on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); player.select(on ? 1 : 0); };
async function loadMix(keepPos) {
  const m = await buildMix();
  player.load([A.toBuffer(m.L, m.R), A.toBuffer(m.rL, m.rR)], keepPos);
  return m;
}
async function showCurves(id) {
  const t = S.takes.find((q) => q.id === id);
  const c = await dsp('curves', { id, key: S.prod.key, s: S.settings });
  lcd.time = () => (mix.data ? mix.data.t0 + player.time() : 0);
  lcd.review({ ...c, start: t.start, range: reviewRange(c.raw, c.tuned) }, { title: LEGEND, sub: keyFr(S.prod.key), scale: keyScale() });
}

// ---------- 3. Prod ----------
async function pickStyle(style) {
  const k = S.profile.bestKeys[0];
  note('Je fabrique la prod dans ta tonalité…');
  const r = await dsp('makeBeat', { style, key: { root: k.root, mode: 'minor' }, sr: A.ctx.sampleRate });
  useBeat(r.L, r.R, r.info, { type: 'maison', style, name: STYLES[style].nom, marks: r.marks, shift: 0 });
  save();
}
async function importBeat(file) {
  note('J’écoute la prod…');
  const ab = await file.arrayBuffer();
  let d;
  try { d = await decode(ab.slice(0)); } catch { return false; }
  const { info } = await dsp('loadBeat', { ...d, sr: A.ctx.sampleRate });
  useBeat(d.L, d.R, info, { type: 'import', name: file.name.replace(/\.[^.]+$/, ''), shift: 0, key0: info.key });
  await store.put('prod.bin', ab);
  save();
  return true;
}
async function shiftBeat(semis) {
  note('Je transpose la prod…');
  const { name, key0, keySet } = S.prod;
  const r = await dsp('shiftBeat', { semis });
  useBeat(r.L, r.R, r.info, { type: 'import', name, shift: semis, key0, keySet });
  // La tonalité d'origine fait foi : on la décale au lieu de la deviner à nouveau.
  S.prod.key = { ...key0, root: mod12(key0.root + semis) };
  save();
}

export async function prod({ go, onLeave, nav }) {
  await A.ensureCtx();
  await restoreAudio();
  const keys = S.profile.bestKeys.slice(0, 3);
  main.innerHTML = `<section class="wide"><h2>Choisis ta prod</h2><p>Les quatre pads fabriquent une prod en <strong>${keyFr(keys[0])}</strong>, la tonalité où ta voix est la plus à l’aise.</p>
    <div class="styles">${Object.entries(STYLES).map(([id, s]) => `<button class="pad" data-st="${id}" aria-pressed="${S.prod?.style === id}">${s.nom}<span>${s.desc}</span></button>`).join('')}</div>
    <div class="drop" id="drop"><p><strong>Tu as déjà une prod ?</strong> Glisse le MP3 ou le WAV ici. Je trouve sa tonalité et son tempo.</p><button class="pad" id="imp">Choisir un fichier</button><input type="file" id="file" accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg" hidden></div>
    <p class="verdict" id="pv" aria-live="polite"></p></section>
    <section id="pr"></section>
    <aside class="side"><h3>Trouver des prods à ta voix</h3><p>Cherche « type beat » avec une de tes tonalités, puis importe le fichier ici.</p><p>${keys.map((k) => `<a target="_blank" rel="noreferrer" href="https://www.youtube.com/results?search_query=${encodeURIComponent(`type beat ${NOTES_EN[k.root]} minor`)}">type beat ${NOTES_EN[k.root]} minor</a>`).join('<br>')}</p><p class="soft">Avant de publier un son, vérifie la licence de la prod.</p></aside>`;

  const detail = async () => {
    const p = S.prod;
    if (!p) return;
    const f = await dsp('fit', { key: p.key, profile: S.profile });
    const bpm = fr(p.bpm, p.bpm % 1 ? 1 : 0);
    lcd.live({ title: p.name, sub: `${keyFr(p.key)}, ${bpm} BPM`, scale: keyScale() });
    const major = p.key.mode === 'major';
    const keyOpts = ['minor', 'major'].flatMap((m) => NOTES_FR.map((n, i) => `<option value="${i},${m}" ${i === p.key.root && (m === 'major') === major ? 'selected' : ''}>${n} ${m === 'minor' ? 'mineur' : 'majeur'} (${NOTES_EN[i]}${m === 'minor' ? 'm' : ''})</option>`)).join('');
    const shOpts = [-3, -2, -1, 0, 1, 2, 3].map((d) => `<option value="${d}" ${d === p.shift ? 'selected' : ''}>${d === 0 ? 'Originale' : `${d > 0 ? '+' : '−'}${Math.abs(d)} demi-ton${Math.abs(d) > 1 ? 's' : ''}`}${f.shift && d === p.shift + f.shift ? ' (conseillé pour ta voix)' : ''}</option>`).join('');
    $('#pr').innerHTML = `<h3>${esc(p.name)}</h3><canvas class="wave" id="w"></canvas>
      <div class="pads"><button class="pad" data-play="prod" id="pl">Écouter</button><button class="pad main" id="n">Entrer en cabine</button></div>
      <dl class="facts"><dt>Tonalité</dt><dd>${keyFr(p.key)} (${keyEn(p.key)})${p.type === 'import' && p.sure < 0.35 && !p.keySet ? ', à vérifier' : ''}</dd><dt>Tempo</dt><dd>${bpm} BPM</dd><dt>Pour ta voix</dt><dd>${{ top: 'parfait, pile dans ta zone', ok: 'ça passe bien', loin: 'un peu loin de ta zone facile' }[f.fit]}</dd></dl>
      ${p.type === 'import' ? `<label class="f">Tonalité (change-la si l’autotune sonne faux)<select id="key">${keyOpts}</select></label><label class="f">Hauteur de la prod (le tempo suit, comme sur un vinyle)<select id="sh">${shOpts}</select></label>` : ''}`;
    $('#w').onclick = (e) => prodPlayer.seek(clickTime(e, p.dur));
    $('#pl').onclick = () => { prodPlayer.playing ? prodPlayer.stop() : prodPlayer.play(); refreshPlay(); };
    $('#n').onclick = () => go('cabine');
    if (p.type === 'import') {
      $('#key').onchange = guard(async (e) => {
        const [r, m] = e.target.value.split(',');
        const tuning = p.key.tuning || 0;
        S.prod.key = { root: Number(r), mode: m, tuning };
        S.prod.key0 = { root: mod12(Number(r) - p.shift), mode: m, tuning };
        S.prod.keySet = true;
        save();
        await detail();
      });
      $('#sh').onchange = guard((e) => busy(() => shiftBeat(Number(e.target.value))));
    }
    animate(() => ({ marks: S.prod.marks, pos: prodPlayer.time() }), onLeave);
  };
  const busy = async (f, bad = '') => {
    const v = $('#pv');
    prodPlayer.stop();
    $$('button, select', main).forEach((b) => { b.disabled = true; });
    v.className = 'verdict';
    v.textContent = 'Un instant…';
    let ok;
    try { ok = await f(); } finally { $$('button, select', main).forEach((b) => { b.disabled = false; }); }
    v.textContent = ok === false ? bad : '';
    if (ok === false) v.className = 'verdict bad';
    $$('[data-st]').forEach((q) => q.setAttribute('aria-pressed', q.dataset.st === S.prod?.style));
    await detail();
    nav();
  };
  $$('[data-st]').forEach((b) => { b.onclick = guard(() => busy(() => pickStyle(b.dataset.st))); });
  const take = guard((f) => busy(() => importBeat(f), 'Ce fichier n’est pas lisible. Essaie un MP3 ou un WAV.'));
  $('#imp').onclick = () => $('#file').click();
  $('#file').onchange = (e) => { if (e.target.files[0]) take(e.target.files[0]); e.target.value = ''; };
  const dz = $('#drop');
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); };
  await detail();
}

// ---------- 4. Cabine ----------
let startAt = 0;
function coach(c, off, voiced) {
  if (c.clip > 12) return 'Ça sature par moments. Recule un peu et refais-la.';
  if (c.peak < -30) return 'Ta voix est faible. Rapproche-toi du micro.';
  if (voiced < 1.5) return 'Je n’entends presque pas de voix sur cette prise.';
  if (off > 36) return 'Tes notes tombent souvent entre deux touches. L’autotune corrige, mais chante plus droit pour un rendu plus propre.';
  if (off > 22) return 'Bonne prise. Quelques notes flottent, l’autotune les rattrape.';
  return 'Très bonne prise, tu es déjà dans la tonalité.';
}

export async function cabine({ go, onLeave, nav }) {
  await needMic();
  await restoreAudio();
  const p = S.prod, scale = keyScale();
  startAt = Math.min(startAt, p.dur - 2);
  main.innerHTML = `<section class="wide"><canvas class="wave" id="w" role="img" aria-label="Prod : clique pour choisir où commencer"></canvas></section>
    <section><h2>Pose ta voix</h2><p>Clique sur la prod pour choisir où tu commences. Elle part trois secondes avant, le temps d’entrer dedans. Tu peux empiler des prises : couplet, refrain, backs.</p>
      <div class="pads"><button class="pad rec" id="r">Enregistrer</button><button class="pad" id="pl" data-play="mix" hidden>Écouter</button><button class="pad" id="ab" aria-pressed="false" hidden>Voix brute</button><button class="pad main" id="n" hidden>Choisir mon son</button></div>
      <p class="verdict" id="v" aria-live="polite"></p>
      <div id="tk"></div></section>
    <aside class="side"><label class="f">Tes paroles<textarea id="ly" placeholder="Écris ou colle ton texte ici."></textarea></label><p>Pour t’entendre, décale une oreillette. L’autotune arrive après la prise : ne cherche pas à chanter juste, cherche l’énergie.</p></aside>`;
  $('#ly').value = S.lyrics;
  $('#ly').oninput = (e) => { S.lyrics = e.target.value; save(); };
  let rec = null, pos;
  const idle = () => lcd.live({ title: 'Prêt', sub: `${keyFr(p.key)}, départ à ${mmss(startAt)}`, scale });
  idle();
  $('#w').onclick = (e) => {
    if (rec) return;
    const t = clickTime(e, p.dur);
    if (player.playing && mix.data) return player.seek(t - mix.data.t0);
    const near = (p.marks || []).find((q) => Math.abs(q.t - t) < p.dur * 0.015);
    startAt = near ? near.t : Math.max(0, t);
    idle();
  };
  animate(() => ({ marks: p.marks, takes: S.takes, start: startAt, pos: player.playing && mix.data ? mix.data.t0 + player.time() : rec ? pos : undefined }), onLeave);

  const remix = async (showId) => {
    player.stop();
    refreshPlay();
    if (!active().length) return idle();
    $('#pl').disabled = true;
    note('Je mixe…');
    await loadMix();
    await showCurves(showId || lead().id);
    if ($('#pl')) $('#pl').disabled = false;
  };
  const list = () => {
    $('#tk').innerHTML = S.takes.length ? `<h3>Tes prises</h3><ul class="takes">${S.takes.map((t, i) => `<li><input type="checkbox" aria-label="Garder la prise ${i + 1}" data-on="${t.id}" ${t.on ? 'checked' : ''}><strong>Prise ${i + 1}, à ${mmss(t.start + t.pre)}</strong><select aria-label="Rôle de la prise ${i + 1}" data-role="${t.id}"><option value="main">Voix principale</option><option value="back" ${t.role === 'back' ? 'selected' : ''}>Backs</option></select><button class="link" data-del="${t.id}">Supprimer</button><small>${esc(t.coach)}</small></li>`).join('')}</ul>` : '';
    for (const id of ['#pl', '#ab', '#n']) $(id).hidden = !active().length;
    const of = (id) => S.takes.find((t) => t.id === id);
    $$('[data-on]').forEach((c) => { c.onchange = guard(async () => { of(c.dataset.on).on = c.checked; save(); list(); await remix(); nav(); }); });
    $$('[data-role]').forEach((c) => { c.onchange = guard(async () => { of(c.dataset.role).role = c.value; await dsp('updateTake', { id: c.dataset.role, role: c.value }); save(); await remix(); }); });
    $$('[data-del]').forEach((c) => {
      c.onclick = guard(async () => {
        if (!c.dataset.sure) { c.dataset.sure = '1'; c.textContent = 'Supprimer pour de bon ?'; setTimeout(() => { if (c.isConnected) { delete c.dataset.sure; c.textContent = 'Supprimer'; } }, 3500); return; }
        const id = c.dataset.del;
        S.takes = S.takes.filter((t) => t.id !== id);
        await dsp('removeTake', { id });
        await store.del(`${id}.wav`);
        save(); list(); await remix(); nav();
      });
    });
  };
  $('#pl').onclick = () => { player.playing ? player.stop() : player.play(); refreshPlay(); };
  $('#ab').onclick = toggleRaw;
  player.select(0);
  $('#n').onclick = () => go(S.duels ? 'final' : 'oreille');

  const start = async () => {
    player.stop();
    refreshPlay();
    $('#v').textContent = '';
    const r = $('#r'), pre = Math.min(3, startAt), from = startAt - pre;
    if (pre < 2) {
      r.disabled = true;
      for (let k = 3; k > 0; k--) { lcd.live({ title: `Dans ${k}`, scale }); await A.sleep(0.7); if (!r.isConnected) return; }
      r.disabled = false;
    }
    const src = A.ctx.createBufferSource(), g = A.ctx.createGain();
    src.buffer = buf.beat.ab;
    g.gain.value = 0.7;
    src.connect(g).connect(A.ctx.destination);
    const t0 = A.ctx.currentTime + 0.12;
    const cap = A.capture(t0);
    src.start(t0, from);
    lcd.live({ title: 'Vas-y', scale, recording: true });
    rec = { cap, src, from, pre, iv: setInterval(() => {
      const u = A.ctx.currentTime - t0;
      pos = from + u;
      lcd.title = u < pre - 0.1 ? `Dans ${Math.ceil(pre - u)}` : 'Vas-y';
      lcd.sub = mmss(pos);
      lcd.progress = pos / p.dur;
      if (pos >= p.dur) stop().catch(fail);
    }, 60) };
    r.textContent = 'Stop';
  };
  const stop = async () => {
    const st = rec;
    if (!st || st.ending) return;
    st.ending = true;
    clearInterval(st.iv);
    const r = $('#r');
    r.disabled = true;
    const x = await st.cap.stop();
    st.src.stop();
    rec = null;
    try {
      lcd.live({ title: 'Je règle ta voix…', scale });
      const sr = A.ctx.sampleRate, id = `prise-${Date.now().toString(36)}`, dur = x.length / sr;
      const at = st.from - lat(); // le retard du casque et du micro est retiré ici
      await store.putWav(`${id}.wav`, [x], sr);
      const { check } = await dsp('addTake', { id, x, sr, start: at, role: 'main', denoise: S.settings.denoise, noiseDb: S.profile.noise });
      const cv = await dsp('curves', { id, key: p.key, s: S.settings });
      // Une nouvelle prise au même endroit prend la place de l'ancienne, qui reste dans la liste.
      for (const t of S.takes) {
        const o = Math.min(t.start + t.dur, at + dur) - Math.max(t.start, at);
        if (t.role === 'main' && t.on && o > 0.5 * Math.min(t.dur, dur)) t.on = false;
      }
      const t = { id, start: at, pre: st.pre, dur, role: 'main', on: true, coach: coach(check, cv.off, cv.voiced), off: Math.round(cv.off), peak: check.peak };
      S.takes.push(t);
      save();
      if (!r.isConnected) return;
      list();
      await remix(id);
    } finally {
      r.disabled = false;
      r.textContent = 'Enregistrer';
      nav();
    }
  };
  $('#r').onclick = guard(() => (rec ? stop() : start()));
  const keys = (e) => { if (e.code === 'Space' && !/TEXTAREA|SELECT|INPUT|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); $('#r').click(); } };
  addEventListener('keydown', keys);
  onLeave(() => { removeEventListener('keydown', keys); if (rec) { clearInterval(rec.iv); rec.cap.cancel(); rec.src.stop(); rec = null; } });
  list();
  if (active().length) await remix();
}

// ---------- 5. À l'oreille ----------
export async function oreille({ go, onLeave }) {
  await A.ensureCtx();
  await restoreAudio();
  let gone = false;
  onLeave(() => { gone = true; });
  const ids = active().map((t) => t.id);
  const best = await dsp('best', { id: lead().id, secs: 8 });
  const range = [Math.max(0, best[0] - 0.4), Math.min(S.prod.dur, best[1] + 0.8)];
  const s = { ...S.settings };
  const base = s.force;
  // Chaque duel ne change qu'une chose ; les deux versions ont le même volume.
  const rounds = [
    { nom: 'Force de l’autotune', q: 'Quelle voix te plaît le plus ?', v: () => [{ force: Math.max(30, base - 25) }, { force: Math.min(100, base + 25) }], mid: { force: base } },
    { nom: 'Force, plus précis', q: 'Et entre ces deux-là ?', v: () => [{ force: Math.max(15, s.force - 12) }, { force: Math.min(100, s.force + 12) }], mid: {} },
    { nom: 'Couleur', q: 'Laquelle a la bonne couleur ?', v: () => [{ tone: -0.8 }, { tone: 0.8 }], mid: { tone: 0 } },
    { nom: 'Ambiance', q: 'Quel espace autour de la voix ?', v: () => [{ space: 0.15 }, { space: 0.65 }], mid: { space: 0.38 } },
    { nom: 'Épaisseur', q: 'Quelle épaisseur ?', v: () => [{ width: 0 }, { width: 0.75 }], mid: { width: 0.45 } },
    { nom: 'Timbre', q: 'Et ce timbre ?', v: () => [{ formant: 0.94 }, { formant: 1.05 }], mid: { formant: 1 } },
  ];
  let i = 0;
  const next = async (choice) => {
    if (choice) { Object.assign(s, choice); i++; }
    player.stop();
    if (i >= rounds.length) { S.settings = s; S.duels = true; save(); return go('final'); }
    const r = rounds[i];
    lcd.live({ title: `Écoute ${i + 1} sur ${rounds.length}`, sub: 'Je prépare les deux versions…', scale: keyScale() });
    main.innerHTML = `<section><h2>${r.q}</h2><p>Même prise, même volume, un seul réglage change. Bascule de l’une à l’autre pendant que ça tourne, puis garde celle que tu aimes. Il n’y a pas de mauvaise réponse.</p>
      <div class="duel"><button class="pad" data-v="0" aria-pressed="false" disabled>A</button><button class="pad" data-v="1" aria-pressed="false" disabled>B</button></div>
      <div class="pads"><button class="pad main" id="k" disabled>Garder A</button><button class="link" id="eq" disabled>Pas de préférence</button></div></section>
      <aside class="side"><h3>Tes choix</h3><ol class="todo">${rounds.map((q, k) => `<li class="${k < i ? 'ok' : ''} ${k === i ? 'now' : ''}">${q.nom}</li>`).join('')}</ol></aside>`;
    const v = r.v();
    if (Math.random() < 0.5) v.reverse(); // ordre au hasard, pour ne pas influencer l'oreille
    const bufs = [];
    for (const o of v) { const m = await dsp('render', { ids, key: S.prod.key, s: { ...s, ...o }, sr: A.ctx.sampleRate, range }); bufs.push(A.toBuffer(m.L, m.R)); }
    if (gone) return;
    player.load(bufs);
    let sel = 0;
    const press = (n) => {
      sel = n;
      player.select(n);
      $$('[data-v]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.v) === n));
      $('#k').textContent = `Garder ${'AB'[n]}`;
      if (!player.playing) player.play(0, [0, player.duration()]);
      lcd.sub = `Tu écoutes ${'AB'[n]}`;
    };
    $$('button', main).forEach((b) => { b.disabled = false; });
    $$('[data-v]').forEach((b) => { b.onclick = () => press(Number(b.dataset.v)); });
    $('#k').onclick = guard(() => next(v[sel]));
    $('#eq').onclick = guard(() => next(r.mid));
    press(0);
  };
  await next();
}

// ---------- 6. Final ----------
const word = (v, w) => w[Math.min(w.length - 1, Math.floor(v * w.length))];
const KNOBS = [
  ['force', 'Autotune', 0, 100, 1, (v) => `${v}, ${word(v / 101, ['naturel', 'discret', 'moderne', 'franc', 'robot'])}`],
  ['level', 'Volume de la voix', -6, 6, 0.5, (v) => `${v > 0 ? '+' : ''}${fr(v, 1)} dB`],
  ['tone', 'Couleur', -1, 1, 0.1, (v) => (v < -0.15 ? 'chaude' : v > 0.15 ? 'brillante' : 'neutre')],
  ['space', 'Ambiance', 0, 1, 0.05, (v) => word(v, ['sèche', 'légère', 'large', 'noyée'])],
  ['width', 'Épaisseur', 0, 1, 0.05, (v) => word(v, ['seule', 'doublée', 'épaisse', 'mur de voix'])],
  ['harmony', 'Harmonies', 0, 1, 0.05, (v) => (v < 0.03 ? 'aucune' : word(v, ['en fond', 'présentes', 'en avant']))],
  ['formant', 'Timbre', 0.86, 1.14, 0.01, (v) => (v < 0.985 ? 'plus grave' : v > 1.015 ? 'plus clair' : 'le tien')],
  ['nudge', 'Calage sur la prod', -150, 150, 5, (v) => (v === 0 ? 'mesuré' : `${Math.abs(v)} ms plus ${v > 0 ? 'tard' : 'tôt'}`)],
];
const sheetText = () => flSheet(S.settings, S.prod.key, S.prod.bpm, S.profile).map((b) => `${b.titre}\n${b.note}\n${b.lignes.map(([a, v]) => `  ${a} : ${v}`).join('\n')}`).join('\n\n');

export async function final({ go, onLeave }) {
  await A.ensureCtx();
  await restoreAudio();
  let gone = false;
  onLeave(() => { gone = true; });
  const p = S.prod, s = S.settings;
  main.innerHTML = `<section><h2>Ton son</h2><p>Compare avec ta voix brute, retouche si tu veux, puis exporte.</p>
      <canvas class="wave" id="w"></canvas>
      <div class="pads"><button class="pad main" id="pl" data-play="mix">Écouter</button><button class="pad" id="ab" aria-pressed="false">Voix brute</button></div>
      <h3>Exporter</h3>
      <div class="pads"><button class="pad" data-x="mix">Morceau complet</button><button class="pad" data-x="voix">Voix traitée</button><button class="pad" data-x="tune">Voix accordée, sans effets</button></div>
      <p class="verdict" id="v" aria-live="polite"></p>
      <p class="soft">Les fichiers sont en WAV et démarrent tous au début de la prod : glisse-les dans FL Studio, ils tombent en place.</p></section>
    <aside class="side"><div class="sliders">${KNOBS.map(([k, n, a, b, st]) => `<label for="k-${k}">${n}<output id="o-${k}"></output><input type="range" id="k-${k}" min="${a}" max="${b}" step="${st}" value="${s[k]}"></label>`).join('')}</div><button class="link" id="again">Refaire le test à l’oreille</button></aside>
    <section class="wide"><h2>La même chose dans FL Studio</h2><p>Mets ces plugins dans cet ordre sur ta piste voix. Tu retrouveras ce son sur toutes tes prods, en changeant seulement la tonalité.</p><div class="pads"><button class="pad" id="cp">Copier la fiche</button></div><div class="sheet" id="sh"></div></section>`;
  const sheet = () => {
    $('#sh').innerHTML = flSheet(s, p.key, p.bpm, S.profile).map((b) => `<section><h3>${b.titre}</h3><p class="soft">${b.note}</p><dl class="facts">${b.lignes.map(([a, v]) => `<dt>${a}</dt><dd>${v}</dd>`).join('')}</dl></section>`).join('');
    store.put('fiche-fl-studio.txt', sheetText()).catch((e) => note(e.message));
  };
  // Un seul calcul à la fois ; si un curseur bouge entre-temps, on refait avec la dernière valeur.
  let running = false, again = false;
  const remix = async () => {
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        note('Je recalcule…');
        await loadMix(true);
        if (gone) return;
        await showCurves(lead().id);
      } while (again);
    } finally { running = false; refreshPlay(); }
  };
  for (const [k, , , , , f] of KNOBS) {
    const el = $(`#k-${k}`), o = $(`#o-${k}`);
    const show = () => { o.textContent = f(Number(el.value)); };
    show();
    el.oninput = show;
    el.onchange = guard(async () => { s[k] = Number(el.value); save(); sheet(); await remix(); });
  }
  $('#pl').onclick = () => { player.playing ? player.stop() : player.play(); refreshPlay(); };
  $('#ab').onclick = toggleRaw;
  player.select(0);
  $('#again').onclick = () => go('oreille');
  $('#cp').onclick = guard(async () => { await navigator.clipboard.writeText(sheetText()); $('#cp').textContent = 'Fiche copiée'; setTimeout(() => { if ($('#cp')) $('#cp').textContent = 'Copier la fiche'; }, 1800); });
  $$('[data-x]').forEach((b) => {
    b.onclick = guard(async () => {
      const kind = b.dataset.x, v = $('#v'), sr = A.ctx.sampleRate;
      $$('[data-x]').forEach((q) => { q.disabled = true; });
      v.className = 'verdict';
      v.textContent = 'Je prépare le fichier…';
      try {
        let chs;
        if (kind === 'tune') chs = await dsp('dryStem', { ids: active().map((t) => t.id), key: p.key, s, sr });
        else { const m = await buildMix(true); chs = kind === 'mix' ? [m.L, m.R] : [m.vL, m.vR]; }
        const name = p.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'morceau';
        A.download(new Blob([encodeWav(chs, sr, 24)], { type: 'audio/wav' }), `${name} - ${{ mix: 'morceau', voix: 'voix traitée', tune: 'voix accordée' }[kind]}.wav`);
        v.className = 'verdict good';
        v.textContent = 'Fichier prêt, il est dans tes téléchargements.';
      } finally { $$('[data-x]').forEach((q) => { q.disabled = false; }); }
    });
  });
  $('#w').onclick = (e) => { if (mix.data) player.seek(clickTime(e, p.dur) - mix.data.t0); };
  animate(() => ({ marks: p.marks, takes: S.takes, pos: (mix.data?.t0 || 0) + player.time() }), onLeave);
  sheet();
  await remix();
}
