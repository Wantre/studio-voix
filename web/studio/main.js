// Assemblage du studio : menus, transport, raccourcis, accueil.
import * as A from '../audio.js';
import { NOTES_FR, keyFr } from '../dsp/analyze.js';
import { store, T, findClip, edit, emit, on, clone, uid, spb, endBeat, setBpm, doUndo, doRedo, history, newTrack, midiClip, drumClip, audioClip, COLORS, AUTO, clamp } from './model.js';
import { voiceBuf, E, play, stop, seek, position, start, sync, preview, bounce } from './engine.js';
import * as F from './files.js';
import * as TL from './timeline.js';
import * as ED from './editors.js';
import * as MX from './mixer.js';
import * as R from './rec.js';
import * as LY from './paroles.js';
import * as G from './generate.js';
import * as SC from './scene.js';
import { W, MONDES, teinte, initScene, setMonde, scene, mesure } from './mondes.js';
import { INST, KITS } from './instruments.js';
import { MASTER } from './fx.js';
import { $, $$, esc, num, icon, menu, closeMenus, menuOpen, dialog, ask, confirmer, toast, fail, guard, fill, fmtVal } from './ui.js';

// ---------- Panneaux ----------
let tab = 'editor', side = 'make';
function show(t) {
  tab = t;
  if (SC.isScene()) SC.setVue('morceau');
  $$('#tabs [data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === t));
  for (const id of ['editor', 'voice', 'fx', 'mix']) $('#' + id).hidden = id !== t;
  document.body.classList.remove('nodock');
  if (store.p) { if (t === 'editor') ED.show(); MX.panels(); }
}
function showSide(s) { side = s; $$('#stabs [data-side]').forEach((b) => b.setAttribute('aria-selected', b.dataset.side === s)); for (const id of ['make', 'sounds', 'lyr']) $('#' + id).hidden = id !== s; document.body.classList.remove('noside'); if (s === 'lyr' && store.p) LY.lyrics(true); }
MX.onTab(show);
$('#tabs').onclick = (e) => { const b = e.target.closest('button'); if (b?.dataset.tab) show(b.dataset.tab); else if (b?.id === 'dockx') { document.body.classList.toggle('nodock'); TL.redraw(); } };
$('#stabs').onclick = (e) => { const b = e.target.closest('button'); if (b?.dataset.side) showSide(b.dataset.side); };
$('#sidex').onclick = () => { document.body.classList.toggle('noside'); TL.redraw(); };
// Poignée pour agrandir le bas
$('#grip').onpointerdown = (e) => { const g = e.currentTarget, h0 = $('#dock').offsetHeight, y = e.clientY; g.setPointerCapture(e.pointerId); g.onpointermove = (m) => document.documentElement.style.setProperty('--dock', clamp(h0 + y - m.clientY, 170, innerHeight - 260) + 'px'); g.onpointerup = () => { g.onpointermove = g.onpointerup = null; }; };
$('#grip').onkeydown = (e) => { const d = { ArrowUp: 30, ArrowDown: -30 }[e.key]; if (d) { document.documentElement.style.setProperty('--dock', clamp($('#dock').offsetHeight + d, 170, innerHeight - 260) + 'px'); e.preventDefault(); e.stopPropagation(); } };

// ---------- Monde et scène ----------
initScene($('#decor')); scene.strip = $('#top'); scene.orb = $('#play');
const saveW = (id) => { F.prefs.monde = id; F.savePrefs(); };
const mondes = () => SC.choisir(saveW);
SC.hooks({ openTab: (t) => show(t), vue: (v) => { $$('#vues button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === v)); if (v === 'morceau') TL.redraw(); } });
$('#vues').onclick = (e) => { const b = e.target.closest('button'); if (b) SC.setVue(b.dataset.v); };
const vue = () => SC.setVue(SC.isScene() ? 'morceau' : 'scene');
const anim = () => { F.prefs.fige = scene.off = !scene.off; scene.force = true; F.savePrefs(); };
addEventListener('resize', () => { scene.force = true; });

// ---------- Actions ----------
const sel = () => store.sel.size > 0, tr = () => T(store.track);
const addTrack = (kind, name, o) => { const t = newTrack(kind, name, o); edit('Ajouter une piste', (p) => { p.tracks.push(t); store.track = t.id; }); emit('sel'); return t; };
export const addInst = (id) => { addTrack('inst', INST[id].nom, { inst: id, rev: 0.12, vol: -3 }); show('editor'); };
const addDrum = (kit = 'trap', g = 'trap') => { const t = newTrack('drum', KITS[kit].nom, { kit }), s = Math.floor(position() / store.p.sig) * store.p.sig, c = drumClip(s, 16, {}, { ...G.groove(g), name: G.GROOVES[g][0] }); t.clips.push(c); edit('Batterie', (p) => { p.tracks.push(t); }); TL.select([c.id], c); show('editor'); };
const pick = (accept, multi, f) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multi; i.onchange = () => i.files.length && guard(f)([...i.files]); i.click(); };
const importer = () => pick('audio/*,.mid,.midi,.studio,.wav,.mp3,.flac,.ogg,.m4a', true, (l) => F.importFiles(l, TL.snap(position(), 1), store.track));
const toggle = guard(async () => { if (R.recording()) return R.endRecord(); if (E.playing) stop(); else await play(); });
const loopSel = () => { const l = [...store.sel].map((id) => findClip(id)[0]).filter(Boolean); edit('Boucle', (p) => { if (l.length) p.loop = { on: true, a: Math.min(...l.map((c) => c.start)), b: Math.max(...l.map((c) => c.start + c.len)) }; else { p.loop.on = !p.loop.on; if (p.loop.b <= p.loop.a) p.loop.b = p.loop.a + 16; } }); };
const delSel = () => { if (sel()) TL.remove(new Set(store.sel)); };
const mergeSel = guard(async () => {
  const t = tr(), l = t?.clips.filter((c) => store.sel.has(c.id));
  if (!l?.length) return toast('Choisis des clips d’une même piste');
  const a = Math.min(...l.map((c) => c.start)), b = Math.max(...l.map((c) => c.start + c.len));
  const keep = store.p, only = clone(keep); only.tracks = only.tracks.map((q) => (q.id === t.id ? { ...q, fx: [], vol: 0, pan: 0, rev: 0, dly: 0, filt: 0, auto: {}, clips: q.clips.filter((c) => store.sel.has(c.id)) } : { ...q, clips: [] }));
  let r; store.p = only; try { r = await bounce({ a, b, master: false }); } finally { store.p = keep; }
  const src = await F.addAsset(`${t.name} fusion`, [r.L, r.R], r.sr);
  if (t.kind === 'audio') edit('Fusionner', () => { const off = t.voice.clean.on || t.voice.tune.on; t.clips = t.clips.filter((c) => !store.sel.has(c.id)); t.clips.push(audioClip(a, b - a, src, { name: 'Fusion' })); if (off) t.voice.clean.on = t.voice.tune.on = false; });
  else edit('Convertir en audio', (p) => { const n = newTrack('audio', `${t.name} audio`, { vol: t.vol, pan: t.pan, rev: t.rev, dly: t.dly, clips: [audioClip(a, b - a, src, { name: t.name })] }); p.tracks.splice(p.tracks.indexOf(t) + 1, 0, n); t.mute = true; });
  toast(t.kind === 'audio' ? 'Clips fusionnés' : 'Converti en audio, la piste d’origine est en muet');
});
const dupTrack = (t = tr()) => t && edit('Dupliquer la piste', (p) => { const n = clone(t); n.id = uid('t'); n.name += ' 2'; n.clips.forEach((c) => { c.id = uid('c'); }); n.fx.forEach((f) => { f.id = uid('f'); }); p.tracks.splice(p.tracks.indexOf(t) + 1, 0, n); store.track = n.id; });
const delTrack = (t = tr()) => t && edit('Supprimer la piste', (p) => { p.tracks = p.tracks.filter((q) => q.id !== t.id); if (store.track === t.id) store.track = p.tracks[0]?.id ?? null; });
const newVoice = (name) => { const t = R.voiceTrack(name); show('voice'); return t; };
const hum = () => R.record({ name: 'Fredonne', then: (c, t) => ED.humFrom(c, t) }), beatbox = () => R.record({ name: 'Beatbox', then: (c, t) => ED.beatFrom(c, t) });
const crop = () => edit('Repères', (p) => { let t = 0; p.markers = [['Intro', 4], ['Couplet', 16], ['Refrain', 8], ['Couplet', 16], ['Refrain', 8], ['Sortie', 4]].map(([name, b]) => { const m = { t, name }; t += b * p.sig; return m; }); });

/** Chaque commande : [id, texte, raccourci, action, état]. Les menus, la palette et le clavier lisent la même liste. */
const M = {
  Fichier: () => [['Nouveau morceau…', '', () => home('new')], ['Ouvrir…', 'Ctrl+O', () => home('open')], ['Renommer…', '', renameProject], ['Dupliquer le morceau', '', F.copyProject], '-', ['Enregistrer une version…', 'Ctrl+S', async () => { await F.saveNow(); const n = await ask('Enregistrer une version', 'Nom de la version', `Version du ${new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`); if (n) { await F.saveVersion(n); toast('Version enregistrée'); } }], ['Revenir à une version…', '', versions], '-', ['Importer un son, un MIDI ou un projet…', 'Ctrl+I', importer], ['Exporter le morceau…', 'Ctrl+E', exporter], ['Exporter les pistes séparées', '', F.exportStems], ['Exporter les notes en MIDI', '', F.exportMidi], ['Exporter le projet complet', '', F.exportProject]],
  Édition: () => [[`Annuler${history.undo().length ? ' : ' + history.undo().at(-1).label.toLowerCase() : ''}`, 'Ctrl+Z', undo, !history.undo().length], [`Rétablir${history.redo().length ? ' : ' + history.redo().at(-1).label.toLowerCase() : ''}`, 'Ctrl+Y', redo, !history.redo().length], '-', ['Couper à la tête de lecture', 'S', TL.cut], ['Copier', 'Ctrl+C', TL.copy, !sel()], ['Coller', 'Ctrl+V', TL.paste], ['Dupliquer', 'Ctrl+D', () => TL.duplicate(new Set(store.sel)), !sel()], ['Supprimer', 'Suppr', delSel, !sel()], ['Tout sélectionner', 'Ctrl+A', () => TL.select(store.p.tracks.flatMap((t) => t.clips.map((c) => c.id)))], '-', ['Fusionner ou convertir en audio', 'Ctrl+J', mergeSel, !sel()], ['Couper le son du clip', '0', () => edit('Muet', () => { for (const id of store.sel) { const [c] = findClip(id); c.mute = !c.mute; } }), !sel()]],
  Piste: () => [['Nouvelle voix', 'Ctrl+T', () => newVoice('Voix')], ['Nouvel instrument…', '', () => { showSide('sounds'); }], ['Nouvelle batterie', '', () => addDrum()], ['Nouvelle piste audio vide', '', () => addTrack('audio', 'Audio')], '-', ['Renommer…', '', () => TL.rename(tr()), !tr()], ['Dupliquer', '', () => dupTrack(), !tr()], ['Supprimer', '', () => delTrack(), !tr()], '-', ['Automatiser le volume', 'A', () => edit('Automation', () => { const t = tr(); t.lane = t.lane ? null : 'vol'; }), !tr()], ['Anti-respiration', '', () => edit('Anti-respiration', () => { const o = tr().voice.clean; o.on = !o.on; }), tr()?.kind !== 'audio', tr()?.voice?.clean.on], ['Autotune', '', () => edit('Autotune', () => { const o = tr().voice.tune; o.on = !o.on; }), tr()?.kind !== 'audio', tr()?.voice?.tune.on]],
  Insérer: () => [['Morceau complet…', '', () => { showSide('make'); $('#make button').focus(); }], ['Batterie', '', () => addDrum()], ['Accords', '', () => insNotes('Accords', 'rhodes', () => G.chords(store.p.key, G.PROGS[Math.floor(Math.random() * 6)][1], 'tenu'))], ['Mélodie', '', () => insNotes('Mélodie', 'cloche', () => G.melody(store.p.key, G.PROGS[Math.floor(Math.random() * 6)][1]))], ['Basse 808', '', () => insNotes('808', 'b808', () => G.bass(store.p.key, G.PROGS[Math.floor(Math.random() * 6)][1]))], '-', ['Repère ici…', '', async () => { const n = await ask('Nouveau repère', 'Nom', 'Refrain'); if (n) edit('Repère', (p) => p.markers.push({ t: Math.round(position()), name: n })); }], ['Structure couplet, refrain', '', crop]],
  Outils: () => [['Mixer pour moi', '', async () => { show('mix'); await MX.autoMix(); }], ['Fredonner une mélodie', '', hum], ['Faire une batterie à la bouche', '', beatbox], '-', ['Micro et casque…', '', R.audioSettings], ['Assistant voix et autotune', '', () => { F.saveNow().then(() => { location.href = 'voix.html'; }); }], ['Clavier musical', 'K', () => R.setKb(!R.kb.on), false, R.kb.on], ['Métronome', 'C', metro, false, E.metro], '-', ['Trouver le tempo et la tonalité du clip', '', detect, findClip(store.clip)[0]?.type !== 'audio']],
  Affichage: () => [['Vue Scène', 'V', vue, false, SC.isScene()], ['Choisir ton monde…', 'W', mondes], ['Décor animé', '', anim, false, !scene.off], '-', ['Zoomer', '+', () => TL.zoom(1.4)], ['Dézoomer', '-', () => TL.zoom(0.71)], ['Tout voir', 'Z', TL.zoomAll], ['Suivre la lecture', 'F', () => { TL.view.follow = !TL.view.follow; }, false, TL.view.follow], '-', ['Éditeur', '1', () => show('editor')], ['Voix', '2', () => show('voice')], ['Son et effets', '3', () => show('fx')], ['Mixeur', '4', () => show('mix')], '-', ['Panneau du bas', 'B', () => { document.body.classList.toggle('nodock'); TL.redraw(); }, false, !document.body.classList.contains('nodock')], ['Panneau de droite', 'N', () => { document.body.classList.toggle('noside'); TL.redraw(); }, false, !document.body.classList.contains('noside')], ['Plein écran', '', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())]],
  Aide: () => [['Chercher une commande…', 'Ctrl+K', palette], ['Premiers pas', '', guide], ['Raccourcis clavier', '?', keysHelp]],
};
const items = (n) => M[n]().map((q) => (q === '-' ? q : { t: q[0], k: q[1], run: q[2], off: q[3], on: q[4] }));
$('#menus').innerHTML = Object.keys(M).map((n) => `<button data-menu="${n}" aria-haspopup="menu" aria-expanded="false">${n}</button>`).join('');
const openM = (b) => { const r = b.getBoundingClientRect(); menu(items(b.dataset.menu), r.left, r.bottom + 2, b); b.setAttribute('aria-expanded', 'true'); };
$('#menus').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.getAttribute('aria-expanded') === 'true') closeMenus(); else openM(b); };
$('#menus').onpointerover = (e) => { const b = e.target.closest('button'); if (b && menuOpen() && $('#menus [aria-expanded="true"]') && b.getAttribute('aria-expanded') !== 'true') openM(b); };
$('#menus').addEventListener('menustep', (e) => { const l = $$('#menus button'), i = l.indexOf(e.target); openM(l[(i + e.detail + l.length) % l.length]); });

const undo = () => { const l = doUndo(); if (l) toast(`Annulé : ${l.toLowerCase()}`); }, redo = () => { const l = doRedo(); if (l) toast(`Rétabli : ${l.toLowerCase()}`); };
function metro() { E.metro = !E.metro; paintT(); }
function insNotes(name, inst, f) { const s = Math.floor(position() / store.p.sig) * store.p.sig, c = midiClip(s, 16, f(), { name }), t = newTrack('inst', name, { inst, rev: 0.15, vol: -4, clips: [c] }); edit(name, (p) => p.tracks.push(t)); TL.select([c.id], c); show('editor'); }
const renameProject = async () => { const n = await ask('Renommer le morceau', 'Nom', store.p.name); if (n) edit('Renommer', (p) => { p.name = n; }); };
$('#pname').onclick = renameProject;
async function detect() {
  const [c] = findClip(store.clip), b = store.assets.get(c.src);
  if (b.duration < 6) return toast('Il faut au moins 6 secondes de son');
  const L = b.getChannelData(0), r = await A.dsp('analyze', { L, R: b.numberOfChannels > 1 ? b.getChannelData(1) : L, sr: b.sampleRate });
  if (await confirmer('Tempo et tonalité', `J’entends ${num(r.bpm, 1)} BPM en ${keyFr(r.key)}. Régler le morceau dessus ?`, 'Régler le morceau')) { edit('Tempo et tonalité', (p) => { const k = r.bpm / p.bpm; for (const t of p.tracks) for (const q of t.clips) if (q.type === 'audio') q.len *= k; p.bpm = Math.round(r.bpm * 100) / 100; p.key = { root: r.key.root, mode: r.key.mode }; c.bpm = r.bpm; }); }
}
async function versions() {
  const l = await F.versions();
  const d = dialog(l.length ? `<ul class="list">${l.map((v, i) => `<li><button data-i="${i}"><b>${esc(v.name)}</b><small>${new Date(v.t).toLocaleString('fr-FR')}</small></button></li>`).join('')}</ul>` : '<p>Aucune version pour l’instant. Ctrl+S en enregistre une.</p>', { title: 'Revenir à une version' });
  d.addEventListener('click', guard(async (e) => { const b = e.target.closest('[data-i]'); if (!b) return; d.close(); const v = l[b.dataset.i]; await F.saveVersion('Avant retour'); await F.load(store.p.id, v.f); await F.saveNow(); toast(`Revenu à ${v.name}`); }));
}
function exporter() {
  const l = store.p.loop, d = dialog(`<form method="dialog"><fieldset><legend>Format</legend>${A.enLigne ? '' : '<label class="ck"><input type="radio" name="f" value="mp3" checked> MP3 320, à partager</label>'}<label class="ck"><input type="radio" name="f" value="wav16" ${A.enLigne ? 'checked' : ''}> WAV 16 bits, qualité CD</label><label class="ck"><input type="radio" name="f" value="wav24"> WAV 24 bits, pour un studio</label></fieldset>
    <label class="f">Puissance<select id="lu"><option value="-9">Fort, comme un son de rap (−9 LUFS)</option><option value="-14">Spotify et YouTube (−14 LUFS)</option><option value="">Ne pas toucher</option></select></label>${l.b > l.a ? '<label class="ck"><input type="checkbox" id="lp"> Seulement la boucle</label>' : ''}<div class="row end"><button class="btn" type="button" data-x>Annuler</button><button class="btn main" value="ok">Exporter</button></div></form>`, { title: 'Exporter le morceau', onClose: guard(async (r) => { if (r !== 'ok') return; if (!store.p.tracks.some((t) => t.clips.length)) throw new Error('le morceau est vide'); await MX.voiceReady(); const q = await F.exportMix(v); toast(`Exporté, ${num(q.lufs)} LUFS`); }) });
  const v = { format: A.enLigne ? 'wav16' : 'mp3', target: -9, range: null };
  $('#lu', d).value = store.p.master.lufs <= -12 ? '-14' : '-9'; v.target = Number($('#lu', d).value);
  d.onchange = () => { v.format = $('[name=f]:checked', d).value; v.target = $('#lu', d).value ? Number($('#lu', d).value) : null; v.range = $('#lp', d)?.checked ? [l.a, l.b] : null; };
}
function palette() {
  const all = Object.keys(M).flatMap((n) => items(n).filter((q) => q !== '-' && !q.off).map((q) => ({ ...q, m: n }))).concat(Object.entries(MONDES).map(([k, m]) => ({ t: `Monde ${m.nom}`, m: 'Affichage', run: () => { setMonde(k); saveW(k); } })), Object.entries(G.STYLES).map(([k, s]) => ({ t: `Créer un morceau ${s.nom}`, m: 'Créer', run: () => makeSong(k) })), Object.entries(INST).map(([k, s]) => ({ t: `Ajouter ${s.nom}`, m: s.cat, run: () => addInst(k) })), Object.entries(MX.presets()).map(([k, s]) => ({ t: `Style de voix ${s[0]}`, m: 'Voix', run: () => { const t = tr(); if (t?.kind !== 'audio') return toast('Choisis d’abord une piste de voix'); MX.usePreset(t, k); show('voice'); } })));
  const d = dialog('<input id="q" placeholder="Cherche une action, un instrument, un style" aria-label="Chercher" autocomplete="off"><ul class="list" id="res"></ul>', { cls: 'pal' }), n = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let r = [], i = 0;
  const draw = () => { const q = n($('#q', d).value).split(/\s+/).filter(Boolean); r = all.filter((a) => q.every((w) => n(a.t + ' ' + a.m).includes(w))).slice(0, 9); i = Math.min(i, Math.max(0, r.length - 1)); $('#res', d).innerHTML = r.map((a, k) => `<li><button data-i="${k}" class="${k === i ? 'on' : ''}"><b>${esc(a.t)}</b><small>${esc(a.k || a.m)}</small></button></li>`).join('') || '<li><p>Rien trouvé.</p></li>'; };
  const go = (k) => { const a = r[k]; if (a) { d.close(); guard(a.run)(); } };
  $('#q', d).oninput = () => { i = 0; draw(); };
  $('#q', d).onkeydown = (e) => { if (e.key === 'ArrowDown') i = Math.min(r.length - 1, i + 1); else if (e.key === 'ArrowUp') i = Math.max(0, i - 1); else if (e.key === 'Enter') { e.preventDefault(); return go(i); } else return; e.preventDefault(); draw(); };
  $('#res', d).onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) go(b.dataset.i); };
  draw();
}
const keysHelp = () => dialog(`<div class="kbs">${[['Espace', 'Lecture, pause'], ['R', 'Enregistrer'], ['Entrée', 'Retour au début'], ['S', 'Couper le clip'], ['L', 'Boucler la sélection'], ['Ctrl+Z / Ctrl+Y', 'Annuler, rétablir'], ['Ctrl+D', 'Dupliquer'], ['Suppr', 'Supprimer'], ['Ctrl+K', 'Chercher une commande'], ['K', 'Clavier musical'], ['C', 'Métronome'], ['M', 'Piste en muet'], ['A', 'Automation'], ['V', 'Vue Scène'], ['W', 'Choisir ton monde'], ['Z', 'Voir tout le morceau'], ['1 à 4', 'Éditeur, voix, effets, mixeur'], ['Ctrl+molette', 'Zoom'], ['Maj pendant un déplacement', 'Sans la grille'], ['Alt+glisser', 'Copier un clip']].map(([k, t]) => `<kbd>${k}</kbd><span>${t}</span>`).join('')}</div><p class="soft">Clavier musical allumé : la rangée du milieu joue les notes blanches, celle du dessus les noires. W et X changent d’octave.</p>`, { title: 'Raccourcis clavier' });
const guide = () => dialog(`<ol class="steps"><li><b>Une musique.</b> Dans Créer, à droite, choisis un style : tu obtiens batterie, basse, accords et mélodie à modifier. Ou dépose ta prod n’importe où.</li><li><b>Ta voix.</b> Clique sur le bouton rouge. Tu as une mesure de compte, puis tu chantes. Espace pour arrêter.</li><li><b>Nettoyer.</b> Dans l’onglet Voix, l’anti-respiration est déjà allumé. Les souffles enlevés sont marqués en rouge sous la prise.</li><li><b>Mixer.</b> Dans Mixeur, « Mixer pour moi » règle tous les niveaux.</li><li><b>Exporter.</b> ${A.enLigne ? 'En WAV' : 'En MP3 ou WAV'}, en haut à droite.</li></ol>`, { title: 'Premiers pas' });

// ---------- Transport ----------
function paintT() {
  const p = store.p; if (!p) return;
  $('#play').innerHTML = icon(E.playing ? 'stop' : 'play'); $('#play').setAttribute('aria-label', E.playing ? 'Arrêter' : 'Lire');
  scene.orbRec = R.recording(); scene.force = true;
  $('#rec').setAttribute('aria-pressed', R.recording()); $('#loop').setAttribute('aria-pressed', p.loop.on); $('#metro').setAttribute('aria-pressed', E.metro); $('#kbd').setAttribute('aria-pressed', R.kb.on);
  $('#undo').disabled = !history.undo().length; $('#redo').disabled = !history.redo().length;
  $('#pname').textContent = p.name; document.title = `${p.name}, Studio`;
  if (document.activeElement !== $('#bpm')) $('#bpm').value = String(p.bpm).replace('.', ',');
  $('#kr').value = p.key.root; $('#km').value = p.key.mode; $('#sig').value = p.sig;
}
for (const [i, n] of [['undo', 'undo'], ['redo', 'redo'], ['zero', 'start'], ['loop', 'loop'], ['metro', 'metro'], ['kbd', 'keys']]) $('#' + i).innerHTML = icon(n);
$('#kr').innerHTML = NOTES_FR.map((n, i) => `<option value="${i}">${n}</option>`).join('');
$('#play').onclick = toggle; $('#rec').onclick = () => R.record(); $('#zero').onclick = () => seek(0); $('#loop').onclick = () => edit('Boucle', (p) => { p.loop.on = !p.loop.on; if (p.loop.b <= p.loop.a) Object.assign(p.loop, { a: 0, b: 16 }); }); $('#metro').onclick = metro; $('#kbd').onclick = () => R.setKb(!R.kb.on);
$('#undo').onclick = undo; $('#redo').onclick = redo; $('#export').onclick = exporter; $('#find').onclick = palette;
$('#bpm').onchange = (e) => { const v = parseFloat(e.target.value.replace(',', '.')); if (v) setBpm(v); e.target.blur(); paintT(); };
$('#bpm').onkeydown = (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { setBpm(store.p.bpm + (e.key === 'ArrowUp' ? 1 : -1)); e.target.value = store.p.bpm; e.preventDefault(); } if (e.key === 'Enter') e.target.blur(); };
let taps = [];
$('#tap').onclick = () => { const n = performance.now(); if (taps.length && n - taps.at(-1) > 2200) taps = []; taps.push(n); if (taps.length > 3) setBpm(Math.round(60000 / ((n - taps[0]) / (taps.length - 1)))); else toast(`Tape encore ${4 - taps.length} fois en rythme`); };
const newKey = (root, mode) => { const o = store.p.key, d = ((root - o.root + 18) % 12) - 6, notes = store.p.tracks.some((t) => t.kind === 'inst' && t.clips.length); edit('Tonalité', (p) => { p.key = { root, mode }; if (d && notes) for (const t of p.tracks) if (t.kind === 'inst' && t.inst !== 'sampler') for (const c of t.clips) for (const n of c.notes || []) n.n += d; }); if (d && notes) toast('Les notes ont suivi la nouvelle tonalité'); };
$('#kr').onchange = (e) => newKey(Number(e.target.value), store.p.key.mode); $('#km').onchange = (e) => newKey(store.p.key.root, e.target.value); $('#sig').onchange = (e) => edit('Mesure', (p) => { p.sig = Number(e.target.value); });
$('#snap').onchange = (e) => { TL.view.snap = Number(e.target.value); };

// ---------- Créer ----------
function makeSong(id, short = false) {
  const s = G.song(id, store.p.key, { short }), full = store.p.tracks.some((t) => t.clips.length);
  edit(`Morceau ${G.STYLES[id].nom}`, (p) => {
    if (!full) { p.bpm = s.bpm; p.tracks = p.tracks.filter((t) => t.clips.length || t.kind === 'audio'); p.markers = s.markers; p.loop = { on: false, a: 0, b: 16 }; }
    p.tracks.push(...s.tracks);
    p.fx.dlyDiv = 0.75;
  });
  store.track = s.tracks[0].id; const c = s.tracks[0].clips[0]; TL.select([c.id], c);
  TL.zoomAll(); show('editor');
  toast(`${G.STYLES[id].nom} en ${keyFr(store.p.key)}${full ? ', ajouté à ton morceau' : ''}`, { action: 'Écouter', run: () => { seek(0); play(0); } });
}
$('#make').innerHTML = `<h3>Un morceau de départ</h3><p class="soft">Batterie, basse, accords et mélodie, écrits dans ta tonalité. Clique encore pour en avoir un autre.</p><div class="styles">${Object.entries(G.STYLES).map(([k, s]) => `<button data-s="${k}"><b>${s.nom}</b><small>${s.desc}</small><i>${s.bpm}</i></button>`).join('')}</div><label class="ck"><input type="checkbox" id="short"> Juste une boucle de 8 mesures</label>
  <h3>Avec ta bouche</h3><button class="big" id="hum">${icon('mic')}<span><b>Fredonner une mélodie</b><small>Ta voix devient des notes de piano, de cloche, de ce que tu veux</small></span></button><button class="big" id="bbx">${icon('drum')}<span><b>Beatboxer une batterie</b><small>« Poum tchak » devient grosse caisse et caisse claire</small></span></button>
  <h3>Ta voix</h3><button class="big rec" id="nv">${icon('mic')}<span><b>Nouvelle piste de voix</b><small>Anti-respiration et autotune déjà réglés</small></span></button><button class="big" id="imp">${icon('plus')}<span><b>Importer une prod</b><small>MP3, WAV, MIDI : le tempo et la tonalité sont trouvés</small></span></button>`;
$('#make').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.s) makeSong(b.dataset.s, $('#short').checked); if (b.id === 'hum') hum(); if (b.id === 'bbx') beatbox(); if (b.id === 'nv') newVoice(store.p.tracks.some((t) => t.name === 'Voix') ? 'Voix 2' : 'Voix'); if (b.id === 'imp') importer(); };

// ---------- Sons ----------
function sounds(q = '') {
  const n = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), k = n(q), cat = {};
  const add = (c, id, t, s) => { if (n(t + ' ' + c).includes(k)) (cat[c] ??= []).push(`<li draggable="true" data-d="${id}"><button class="ic" data-h="${id}" aria-label="Écouter ${esc(t)}">${icon('play')}</button><span>${esc(t)}</span><button class="btn sm" data-add="${id}">Ajouter</button></li>`); };
  for (const [i, d] of Object.entries(INST)) if (i !== 'sampler') add(d.cat, 'i:' + i, d.nom);
  for (const [i, d] of Object.entries(KITS)) add('Batteries', 'k:' + i, d.nom);
  for (const [i, d] of Object.entries(G.GROOVES)) add('Rythmes', 'g:' + i, d[0]);
  for (const [a, m] of Object.entries(store.p?.assets || {})) add('Tes sons', 'a:' + a, m.name);
  $('#slist').innerHTML = Object.entries(cat).map(([c, l]) => `<details ${k || c === 'Batteries' || c === 'Basses' ? 'open' : ''}><summary>${c} <small>${l.length}</small></summary><ul>${l.join('')}</ul></details>`).join('') || '<p>Aucun son ne porte ce nom.</p>';
}
$('#sounds').innerHTML = '<input id="sq" type="search" placeholder="Chercher un son" aria-label="Chercher un son"><div id="slist"></div>';
$('#sq').oninput = (e) => sounds(e.target.value);
const kitOf = { boom: 'boom', lofi: 'lofi', house: 'e909', jersey: 'e909', afro: 'afro', reggaeton: 'afro', phonk: 'phonk', drill: 'drill' };
let prevA = null;
const hearS = guard(async (d) => { const [k, i] = d.split(/:(.*)/); prevA?.stop(); prevA = null; if (k === 'i') preview(i, 'inst', INST[i].cat === 'Basses' ? [36, 39, 36] : [60, 63, 67]); else if (k === 'k') preview(i, 'kit'); else if (k === 'g') preview(kitOf[i] || 'trap', 'kit'); else { await start(); prevA = A.ctx.createBufferSource(); prevA.buffer = store.assets.get(i); prevA.connect(A.ctx.destination); prevA.start(0, 0, 6); } });
const addS = (d, b = Math.floor(position() / store.p.sig) * store.p.sig, t = null) => { const [k, i] = d.split(/:(.*)/); if (k === 'i') { if (t?.kind === 'inst') edit('Instrument', () => { t.inst = i; t.ip = {}; }); else addInst(i); } else if (k === 'k') { if (t?.kind === 'drum') edit('Kit', () => { t.kit = i; }); else addDrum(i, 'trap'); } else if (k === 'g') { if (t?.kind === 'drum') { const c = drumClip(b, 16, {}, { ...G.groove(i), name: G.GROOVES[i][0] }); edit('Rythme', () => t.clips.push(c)); TL.select([c.id], c); } else addDrum(kitOf[i] || 'trap', i); } else { const m = store.p.assets[i], c = audioClip(b, m.dur / spb(), i, { name: m.name }); edit('Ajouter un son', (p) => { let q = t?.kind === 'audio' ? t : null; if (!q) { q = newTrack('audio', m.name); p.tracks.push(q); } q.clips.push(c); }); TL.select([c.id], c); } };
$('#sounds').onclick = (e) => { const b = e.target.closest('button'); if (b?.dataset.h) hearS(b.dataset.h); if (b?.dataset.add) addS(b.dataset.add); };
$('#sounds').ondragstart = (e) => { const d = e.target.closest?.('[data-d]')?.dataset.d; if (d) e.dataTransfer.setData('text/plain', d); };

// ---------- Crochets de l'arrangement ----------
TL.setHooks({
  open: () => show('editor'), record: (t) => R.record({ track: t }), files: guard((l, b, t) => F.importFiles(l, b, t)), drop: (d, b, t) => addS(d, b, t),
  addMenu: (x, y) => menu([{ t: 'Voix', run: () => newVoice('Voix') }, { t: 'Batterie', run: () => addDrum() }, { t: 'Instrument…', run: () => { const o = {}; for (const [k, d] of Object.entries(INST)) if (k !== 'sampler') (o[d.cat] ??= []).push({ t: d.nom, run: () => { addInst(k); preview(k, 'inst', d.cat === 'Basses' ? [36] : undefined); } }); menu(Object.entries(o).flatMap(([n, l]) => [{ head: n }, ...l]), x, y); } }, { t: 'Audio vide', run: () => addTrack('audio', 'Audio') }, '-', { t: 'Importer un fichier…', run: importer }], x, y),
  clipMenu: ({ c, t }, x, y) => menu([{ t: 'Ouvrir', run: () => { store.clip = c.id; show('editor'); } }, { t: 'Renommer…', run: async () => { const n = await ask('Renommer le clip', 'Nom', c.name); if (n) edit('Renommer', () => { c.name = n; }); } }, '-', { t: 'Couper à la tête de lecture', k: 'S', run: TL.cut }, { t: 'Dupliquer', k: 'Ctrl+D', run: () => TL.duplicate(new Set(store.sel)) }, { t: 'Copier', k: 'Ctrl+C', run: TL.copy }, { t: 'Boucler dessus', k: 'L', run: loopSel }, { t: c.mute ? 'Remettre le son' : 'Couper le son', k: '0', run: () => edit('Muet', () => { c.mute = !c.mute; }) }, { t: t.kind === 'audio' ? 'Fusionner la sélection' : 'Convertir en audio', k: 'Ctrl+J', run: mergeSel }, ...(c.type === 'audio' ? ['-', { t: 'Transformer…', run: () => menu(ED.transforms(c, t), x, y) }, { t: 'Ajouter des voix…', run: () => menu(ED.layers(c, t), x, y) }] : []), '-', { t: 'Supprimer', k: 'Suppr', run: delSel }], x, y),
  trackMenu: (t, x, y) => menu([{ t: 'Renommer…', run: () => TL.rename(t) }, { t: 'Couleur…', run: () => menu(COLORS.map((c, i) => ({ t: `Teinte ${i + 1}`, color: teinte(c), run: () => edit('Couleur', () => { t.color = c; }) })), x, y) }, t.kind === 'inst' && { t: 'Changer d’instrument…', run: () => MX.pickInst(x, y, t) }, { t: 'Effets', run: () => { store.track = t.id; emit('sel'); show('fx'); } }, { t: t.lane ? 'Fermer l’automation' : 'Automation…', run: () => (t.lane ? edit('Automation', () => { t.lane = null; }) : menu(Object.entries(AUTO).map(([k, d]) => ({ t: d[0], run: () => edit('Automation', () => { t.lane = k; }) })), x, y)) }, '-', { t: 'Dupliquer', run: () => dupTrack(t) }, { t: 'Convertir en audio', off: !t.clips.length || t.kind === 'audio', run: () => { store.track = t.id; TL.select(t.clips.map((c) => c.id)); return mergeSel(); } }, { t: 'Vider la piste', off: !t.clips.length, run: () => edit('Vider la piste', () => { t.clips = []; }) }, { t: 'Supprimer la piste', run: () => delTrack(t) }], x, y),
});

// ---------- Clavier ----------
const typing = (e) => e.target.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable]') || $('dialog[open]');
addEventListener('keydown', (e) => {
  if (!store.p) return;
  const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (c && k === 'k') { e.preventDefault(); if (!$('dialog[open]')) palette(); return; }
  if (typing(e) || menuOpen()) { if (e.key === 'Escape') { closeMenus(); if (e.target.blur && !$('dialog[open]')) e.target.blur(); } return; }
  if (R.kb.on && !c && (e.code === 'KeyZ' || e.code === 'KeyX')) { if (!e.repeat) { R.kb.oct = clamp(R.kb.oct + (e.code === 'KeyX' ? 12 : -12), 24, 96); toast(`Octave ${R.kb.oct / 12 - 1}`); } return e.preventDefault(); }
  if (R.keyDown(e)) return e.preventDefault();
  const ctl = { z: e.shiftKey ? redo : undo, y: redo, c: TL.copy, v: TL.paste, x: () => { TL.copy(); delSel(); }, d: () => sel() && TL.duplicate(new Set(store.sel)), a: () => TL.select(store.p.tracks.flatMap((t) => t.clips.map((q) => q.id))), s: items('Fichier').find((q) => q.k === 'Ctrl+S').run, e: exporter, o: () => home('open'), i: importer, j: mergeSel, t: () => newVoice('Voix') };
  const one = { ' ': toggle, r: () => R.record(), enter: () => seek(0), home: () => seek(0), end: () => seek(endBeat()), s: TL.cut, l: loopSel, delete: delSel, backspace: delSel, k: () => R.setKb(!R.kb.on), c: metro, m: () => tr() && edit('Muet', () => { tr().mute = !tr().mute; }), a: () => tr() && edit('Automation', () => { tr().lane = tr().lane ? null : 'vol'; }), v: vue, w: mondes, z: TL.zoomAll, f: () => { TL.view.follow = !TL.view.follow; toast(TL.view.follow ? 'La vue suit la lecture' : 'La vue reste en place'); }, b: () => { document.body.classList.toggle('nodock'); TL.redraw(); }, n: () => { document.body.classList.toggle('noside'); TL.redraw(); }, '+': () => TL.zoom(1.4), '=': () => TL.zoom(1.4), '-': () => TL.zoom(0.71), '?': keysHelp, '0': () => sel() && edit('Muet', () => { for (const id of store.sel) { const [q] = findClip(id); q.mute = !q.mute; } }), arrowleft: () => seek(Math.max(0, position() - (e.shiftKey ? store.p.sig : 1))), arrowright: () => seek(position() + (e.shiftKey ? store.p.sig : 1)), arrowup: () => stepT(-1), arrowdown: () => stepT(1), escape: () => { if (R.recording()) R.endRecord(); else TL.select([]); } };
  const dg = e.code.match(/^Digit([1-4])$/)?.[1];
  const f = c ? ctl[k] : dg && !e.altKey ? () => show(['editor', 'voice', 'fx', 'mix'][dg - 1]) : e.code === 'Digit0' ? one[0] : one[k];
  if (!f || (e.target.closest?.('button') && (k === ' ' || k === 'enter')) || (e.target.type === 'range' && k.startsWith('arrow'))) return;
  e.preventDefault();
  guard(f)();
});
addEventListener('keyup', (e) => R.keyUp(e));
addEventListener('blur', () => { for (const n of [...R.kb.held.keys()]) R.up(n); });
const stepT = (d) => { const l = store.p.tracks, i = l.findIndex((t) => t.id === store.track); if (l.length) { store.track = l[clamp(i + d, 0, l.length - 1)].id; emit('sel'); } };

// ---------- Accueil ----------
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 90 ? 'à l’instant' : s < 3600 ? `il y a ${Math.round(s / 60)} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); };
async function home(mode = 'home') {
  if (R.recording()) return;
  const list = await F.index();
  $('#toast').className = '';
  const d = dialog(`${store.p ? `<button class="ic x" data-x aria-label="Fermer">${icon('close')}</button>` : ''}<div class="home"><section><h1>${store.p ? 'Un autre morceau ?' : 'On fait quoi ?'}</h1><div class="starts"><button data-n="voix" class="hero rec">${icon('mic')}<b>Enregistrer ma voix</b><small>Anti-respiration et autotune prêts</small></button><button data-n="prod" class="hero">${icon('plus')}<b>Partir d’une prod</b><small>Un MP3 ou un WAV, calé tout seul</small></button><button data-n="vide" class="hero">${icon('keys')}<b>Projet vide</b><small>Tout faire toi-même</small></button></div></section>
    <section class="mine"><h2>Tes morceaux</h2>${list.length ? `<ul class="list" data-scroll="pl">${list.map((q) => `<li><button data-o="${q.id}"><span class="bars">${(q.colors || []).map((c) => `<i style="background:${esc(teinte(c))}"></i>`).join('')}</span><b>${esc(q.name)}</b><small>${Math.round(q.bpm)} BPM, ${NOTES_FR[q.key.root]} ${{ major: 'majeur' }[q.key.mode] || 'mineur'}, ${ago(q.updated)}</small></button><button class="ic" data-del="${q.id}" aria-label="Supprimer ${esc(q.name)}">${icon('close')}</button></li>`).join('')}</ul>` : `<p class="soft">Ils apparaîtront ici. Tout est enregistré au fur et à mesure, ${A.enLigne ? 'dans ce navigateur' : 'sur ce PC'}.</p>`}<div class="row"><button class="btn sm" data-imp>Importer un projet</button><button class="btn sm" data-monde>Changer de monde</button><a class="btn sm" href="voix.html">${F.profil?.profile ? 'Refaire mes réglages de voix' : 'Régler ma voix (5 min)'}</a></div></section>
    <section class="ready"><h3>Ou choisis un style, tout est écrit pour toi</h3><div class="styles">${Object.entries(G.STYLES).map(([k, s]) => `<button data-s="${k}"><b>${s.nom}</b><small>${s.desc}</small><i>${s.bpm} BPM</i></button>`).join('')}</div></section></div>`, { cls: 'hm', keep: true, onClose: () => SC.chez(false) });
  SC.chez(true);
  if (!store.p) d.addEventListener('cancel', (e) => e.preventDefault());
  if (mode === 'open') $('[data-o]', d)?.focus();
  const fresh = async (name) => { const n = list.filter((q) => q.name.startsWith(name)).length; await F.create(n ? `${name} ${n + 1}` : name, { lyrics: list.length ? '' : F.profil?.lyrics || '' }); d.close(); TL.zoomAll(); };
  d.addEventListener('click', guard(async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.o) { await F.load(b.dataset.o); d.close(); TL.zoomAll(); }
    if (b.dataset.s) { await fresh(G.STYLES[b.dataset.s].nom); makeSong(b.dataset.s); }
    if (b.dataset.n === 'voix') { await fresh('Ma voix'); newVoice('Voix'); toast('Clique sur le bouton rouge quand tu es prêt'); }
    if ('monde' in b.dataset) return mondes();
    if (b.dataset.n === 'vide') await fresh('Nouveau morceau');
    if (b.dataset.n === 'prod') pick('audio/*', false, async (l) => { await fresh(l[0].name.replace(/\.\w+$/, '').slice(0, 60)); await F.importFiles(l, 0); newVoice('Voix'); TL.zoomAll(); });
    if ('imp' in b.dataset) pick('.studio', false, async (l) => { await F.importFiles(l); d.close(); TL.zoomAll(); });
    if (b.dataset.del) { const id = b.dataset.del, q = list.find((x) => x.id === id); if (store.p?.id === id) return toast('Ce morceau est ouvert, ouvre-en un autre d’abord'); const back = await F.dropProject(id); b.closest('li').remove(); toast(`${q.name} supprimé`, { action: 'Annuler', run: guard(async () => { await back(); d.close(); home(); }) }); }
  }));
}

// ---------- Démarrage ----------
on((w) => {
  if (w === 'play' || w === 'param') { if (w === 'play') paintT(); if (w === 'param') { MX.panels(); ED.show(); } return; }
  if (w === 'loop') return;
  paintT();
  if (w === 'open') { ED.show(true); MX.voicePanel(true); MX.fxPanel(true); MX.mixPanel(true); }
  if (w !== 'voice') MX.panels();
  if (tab === 'editor') ED.show();
  if (w === 'open' || w === 'edit') { const n = Object.keys(store.p.assets).length; if (n !== sounds.n || w === 'open') { sounds.n = n; sounds($('#sq').value); } }
});
const clock = $('#clock'), cbar = $('#cbar'), mm = $('#mm');
function tick(now = 0) {
  requestAnimationFrame(tick);
  SC.frame(now);
  if (!store.p) return;
  const b = position(), p = store.p, s = b * spb();
  clock.textContent = `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`;
  cbar.textContent = `${Math.floor(b / p.sig) + 1}.${Math.floor(b % p.sig) + 1}`;
  if (E.g) TL.meter(mm, TL.level(E.playing ? E.an : null, 'top'));
  TL.frame(); if (tab === 'editor') ED.frame(); if (tab === 'mix') MX.frame(); if (side === 'lyr') LY.frame();
}
/** Pour les tests automatiques et la console. */
window.studio = { SC, W, setMonde, scene, mesure, store, voiceBuf, E, A, F, R, MX, ED, TL, G, bounce, makeSong, addS, play, stop, seek, edit, sync, home, show, fmtVal, fill, MASTER };
try {
  await F.loadPrefs();
  scene.off = !!F.prefs.fige; setMonde(F.prefs.monde || 'eclipse');
  if (F.prefs.outId) { const o = A.ensureCtx; addEventListener('pointerdown', () => o().then(() => A.setOutput(F.prefs.outId)).catch(() => {}), { once: true }); }
  showSide('make'); show('editor');
  $('#editor').innerHTML = '';
  tick();
  const l = await F.index();
  if (F.prefs.last && l.some((q) => q.id === F.prefs.last)) { await F.load(F.prefs.last); TL.zoomAll(); } else await home();
} catch (e) { fail(e); }
