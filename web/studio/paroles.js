// Paroles : syllabes, rimes et prompteur calé sur la musique.
import { store, begin, commit, edit, emit, on } from './model.js';
import { E, position, seek } from './engine.js';
import { $, $$, esc, fill } from './ui.js';

const flat = (w) => w.toLowerCase().replace(/œ/g, 'oe').replace(/[’']/g, ' ').replace(/[^a-zà-ÿ\s-]/g, '').replace(/-/g, ' ').trim();
const mute = (w) => (/^(les|des|mes|tes|ses|ces|es|je|te|me|se|le|de|ne|ce|que)$/.test(w) ? w : w.replace(/([^aeiouyàâéèêëîïôûùü])(e|es|ent)$/, '$1').replace(/([iuéy])(e|es)$/, '$1').replace(/(gu|qu)(e|es)$/, '$1'));
/** Nombre de syllabes d'une ligne, « e » muets non comptés en fin de mot. */
export const syllables = (line) => flat(line).split(/\s+/).filter(Boolean).reduce((n, w) => n + Math.max(/[aeiouyà-ÿ]/.test(w) ? 1 : 0, (mute(w).replace(/ien|ion|ier/g, 'i').match(/[aeiouyàâéèêëîïôûùü]+/g) || []).length), 0);
/** Son de fin d'un mot, écrit de façon phonétique : deux mots avec le même son riment. */
export function sound(word) {
  const w0 = flat(word).split(/\s+/).pop();
  if (!w0) return '';
  let w = w0;
  const had = /[^aeiouyà-ÿ](e|es|ent)$/.test(w) && !/^(les|des|mes|tes|ses|ces|je|te|me|se|le|de|ne|ce|que)$/.test(w) && !/(ment|vent|cent|dent|lent)$/.test(w);
  if (/^(les|des|mes|tes|ses|ces|est|et)$/.test(w)) return 'é';
  w = w.replace(/(er|ez|ée|ées|és)$/, (m) => (/^(mer|fer|hier|hiver|cher|fier|enfer|ver|super|amer)$/.test(w0) ? 'èr' : 'é'));
  if (had) w = w.replace(/(e|es|ent)$/, ''); else w = w.replace(/([iuéy])(e|es|ent)$/, '$1').replace(/[sxtdpzg]+$/, (m, i) => (i < 2 ? m : ''));
  w = w.replace(/eaux?|aux?/g, 'ô').replace(/oin/g, 'w5').replace(/oi|oy/g, 'wa').replace(/(ai|ei|ê|è|ë)(?!n|m)/g, 'è').replace(/ien(?![aeiouy])/g, 'j5').replace(/(ain|ein|in|im|yn|un|um|aim)(?![aeiouynmh])/g, '5').replace(/(an|am|en|em)(?![aeiouynm])/g, '@').replace(/(on|om)(?![aeiouynm])/g, '§').replace(/ain|ein/g, 'èn').replace(/oeu|eu/g, 'ø').replace(/ou|oû|où/g, 'U').replace(/ph/g, 'f').replace(/qu|q|k|c(?![eiyéèh])/g, 'k').replace(/gn/g, 'ñ').replace(/g(?=[eiyéè])/g, 'j').replace(/ill(?=$|e)/g, 'ij').replace(/([a-zà-ÿ])\1/g, '$1').replace(/y/g, 'i').replace(/[âà]/g, 'a').replace(/ô/g, 'o').replace(/[îï]/g, 'i').replace(/[ûü]/g, 'u').replace(/h/g, '');
  const m = w.match(/[aeiouéèøU5@§][^aeiouéèøU5@§]*$/);
  return m ? m[0].replace(/^e(?=.)/, 'è') : w;
}
const WORDS = 'nuit bruit fuite suite ennui pluie vie envie oublie folie mélancolie amie ennemi parti fini pays minuit appui jamais vrai paix secret regret effet reflet respect projet sommet soleil sommeil réveil pareil conseil veille merveille oreille abeille coeur peur douleur sueur chaleur couleur bonheur malheur erreur moteur hauteur valeur rancoeur ailleurs heure meilleur amour toujours jour retour détour parcours secours tour cours sourd lourd court temps longtemps printemps avant devant argent talent moment serment tourment violent absent présent souvent vent sang rang enfant perdant gagnant vivant maintenant doucement chemin demain main matin destin festin fin faim loin besoin témoin coin bien rien lien chien sien soutien passion mission raison maison saison prison horizon poison trahison ambition question émotion attention monde seconde profonde tombe ombre sombre nombre rêve grève trêve sève lève frère mère père terre guerre colère misère lumière prière derrière hier enfer mer fer hiver univers travers vers revers envers place glace trace face espace menace audace classe passe masse casse impasse larme arme charme drame âme flamme femme programme ville tranquille fragile facile difficile famille fille brille habille étoile voile toile voix choix fois froid droit toi moi roi loi foi joie proie exploit étroit noir soir espoir miroir couloir histoire victoire gloire mémoire croire voir pouvoir savoir départ regard hasard retard cauchemar rempart part art tard phare gare rare feu jeu dieu lieu yeux mieux adieu vieux cieux peu bleu deux sérieux dangereux heureux rue vue perdu vécu venu connu tenu inconnu imprévu absolu déçu têtu mur dur futur blessure aventure murmure nature armure allure brûlure voiture route doute goutte écoute redoute tout bout goût coup loup fou genou rendez-vous nous vous jaloux courroux courage orage visage image page rage voyage message partage nuage étage virage mirage beau eau niveau drapeau bateau cerveau cadeau tableau couteau peau rideau numéro studio micro héros zéro trop repos dos mots flow solo chaud faux chose pose rose cause pause école parole vole folle colle épaule rôle drôle contrôle danse chance silence absence distance confiance ambiance violence enfance souffrance vengeance avance balance blesse stresse promesse tristesse jeunesse vitesse faiblesse adresse ivresse caresse liberté vérité fierté beauté cité été santé réalité fidélité obscurité qualité volonté passé blessé pensée année soirée fumée armée destinée idée fatigué abîmé calé respirer chanter briller tomber monter marcher rêver'.split(' ');
export const rhymes = (word) => { const s = sound(word), w = flat(word); return s ? WORDS.filter((q) => q !== w && sound(q) === s) : []; };

const el = $('#lyr'), HUE = ['#f2c14e', '#ff9c84', '#a9c3f2', '#a8dba0', '#e2a9ee', '#92d8dc', '#f5a9cd', '#d6dc84'];
let mode = 'write', lines = [], last = -1;
function ends(text) {
  const ls = text.split('\n'), key = ls.map((l) => { const w = flat(l).split(/\s+/).pop(); return w ? sound(w) : ''; }), col = new Map();
  key.forEach((k, i) => { if (k && !col.has(k) && key.some((q, j) => q === k && j !== i && Math.abs(i - j) < 7)) col.set(k, HUE[col.size % HUE.length]); });
  return ls.map((l, i) => { const m = l.match(/^(.*?)([\p{L}'’-]+)([^\p{L}]*)$/u), c = col.get(key[i]); return { l, c, m }; });
}
const paint = (q, dark) => (q.c && q.m ? `${esc(q.m[1])}<mark style="${dark ? 'color' : 'background'}:${q.c}">${esc(q.m[2])}</mark>${esc(q.m[3])}` : esc(q.l));
export function lyrics(force) {
  const p = store.p, pr = (p.prompt ??= { start: 0, bars: 1 });
  if (!force && el.childElementCount && document.activeElement?.id === 'ly') return;
  fill(el, `<div class="row"><span class="seg" role="group" aria-label="Mode"><button data-m="write" aria-pressed="${mode === 'write'}">Écrire</button><button data-m="read" aria-pressed="${mode === 'read'}">Prompteur</button></span></div>${mode === 'write'
    ? '<div class="pad2"><div id="bk" aria-hidden="true"></div><textarea id="ly" spellcheck="false" aria-label="Paroles" placeholder="Écris ici. Les mots qui riment prennent la même couleur."></textarea></div><p id="cnt" class="soft"></p><div id="rh"></div>'
    : `<div class="row"><label class="in">Chaque ligne dure <select id="pb">${[[0.5, 'une demi-mesure'], [1, '1 mesure'], [2, '2 mesures'], [4, '4 mesures']].map(([v, t]) => `<option value="${v}" ${pr.bars === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label><button class="btn sm" id="ps">Commencer à la tête de lecture</button></div><ol id="pt" data-scroll="pt"></ol>`}`);
  $$('[data-m]', el).forEach((b) => { b.onclick = () => { mode = b.dataset.m; lyrics(true); }; });
  if (mode === 'write') {
    const t = $('#ly', el), b = $('#bk', el);
    t.value = p.lyrics || '';
    const sync = () => { b.innerHTML = ends(t.value).map((q) => paint(q)).join('\n') + '\n '; b.scrollTop = t.scrollTop; };
    const line = () => {
      const i = t.value.slice(0, t.selectionStart).split('\n').length - 1, ls = t.value.split('\n'), n = syllables(ls[i] || ''), pv = i ? syllables(ls[i - 1]) : 0;
      $('#cnt', el).textContent = n ? `Cette ligne : ${n} syllabe${n > 1 ? 's' : ''}${pv ? `, la précédente : ${pv}` : ''}.` : 'Place le curseur sur une ligne pour compter ses syllabes.';
      const src = ls[i]?.trim() ? ls[i] : ls[i - 1] || '', w = flat(src).split(/\s+/).pop(), r = w ? rhymes(w).slice(0, 14) : [];
      $('#rh', el).innerHTML = r.length ? `<p>Rime avec « ${esc(w)} »</p><div class="chips s">${r.map((q) => `<button data-w="${q}">${q}</button>`).join('')}</div>` : '';
    };
    t.oninput = () => { begin('Paroles'); store.p.lyrics = t.value; sync(); line(); };
    t.onchange = () => commit(); t.onscroll = () => { b.scrollTop = t.scrollTop; }; t.onclick = t.onkeyup = line;
    $('#rh', el).onclick = (e) => { const w = e.target.dataset.w; if (!w) return; begin('Rime'); t.setRangeText(w, t.selectionStart, t.selectionEnd, 'end'); store.p.lyrics = t.value; commit(); t.focus(); sync(); line(); };
    sync(); line();
  } else {
    lines = ends(p.lyrics || '').filter((q) => q.l.trim() && !/^\s*[[(].*[\])]\s*$/.test(q.l));
    last = -1;
    $('#pt', el).innerHTML = lines.map((q, i) => `<li data-i="${i}"><button>${paint(q, true)}</button><small>${syllables(q.l)}</small></li>`).join('') || '<li><button>Écris d’abord tes paroles.</button></li>';
    $('#pb', el).onchange = (e) => edit('Prompteur', () => { store.p.prompt.bars = Number(e.target.value); });
    $('#ps', el).onclick = () => edit('Prompteur', () => { store.p.prompt.start = Math.round(position()); });
    $('#pt', el).onclick = (e) => { const li = e.target.closest('li[data-i]'); if (li) seek(store.p.prompt.start + li.dataset.i * store.p.prompt.bars * store.p.sig); };
  }
}
export function frame() {
  if (mode !== 'read' || !el.offsetParent || !store.p.prompt) return;
  const p = store.p.prompt, i = Math.floor((position() - p.start) / (p.bars * store.p.sig) + 1e-6);
  if (i === last) return;
  last = i;
  const ls = $$('#pt li', el);
  ls.forEach((l, k) => l.classList.toggle('now', k === i));
  if (ls[i] && E.playing) { const o = $('#pt', el); o.scrollTo({ top: ls[i].offsetTop - o.clientHeight * 0.35, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
}
on((w) => { if (w === 'open') lyrics(true); else if (w === 'edit') lyrics(); });
export { emit };
