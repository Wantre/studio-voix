// Vue Scène : le morceau devient un paysage. Chaque piste est un objet qui bouge avec son propre son ;
// on le tire vers le haut pour monter le volume, sur les côtés pour le placer à gauche ou à droite.
import { store, T, begin, commit, edit, emit, on, clamp, endBeat } from './model.js';
import { E, position, seek } from './engine.js';
import { W, MONDES, teinte, rgb, scene, drawScene, placer, projeter, vignette, setMonde } from './mondes.js';
import { level, rename } from './timeline.js';
import { $, $$, esc, num, slider, dialog, guard } from './ui.js';

const stage = $('#stage');
stage.innerHTML = '<div id="obs"></div><p class="hint" id="shint"></p><aside id="obj"></aside><div id="marches" aria-label="Parties du morceau"></div>';
const obs = $('#obs'), card = $('#obj'), mar = $('#marches');
let vue = 'morceau', openTab = () => {}, afterChange = () => {};
export const hooks = (o) => { openTab = o.openTab; afterChange = o.vue; };
export const isScene = () => vue === 'scene';
export function setVue(v) {
  vue = v;
  document.body.classList.toggle('scene', v === 'scene');
  scene.vue = v === 'scene' ? 'plein' : 'bandeau';
  scene.bodies = []; scene.force = true;
  if (v === 'scene') build();
  afterChange(v);
}
/** L'accueil montre le monde seul. */
export function chez(on) { document.body.classList.toggle('chez', on); scene.vue = on || vue === 'scene' ? 'plein' : 'bandeau'; scene.bodies = on ? deco() : []; scene.force = true; if (!on && vue === 'scene') build(); }
const deco = (id = W.id) => (id === 'sillons' ? Array.from({ length: 9 }, (_, i) => ({ p: placer(id, i, 9, 0, 0), c: [...rgb(i % 3 === 2 ? '#c3201a' : '#d8281f'), 0] })) : []);

const dB = (v) => (v <= -60 ? 'muet' : `${num(v, 0)} dB`);
function build() {
  const p = store.p;
  if (!p || vue !== 'scene') return;
  const f = document.activeElement?.dataset?.o;
  obs.innerHTML = p.tracks.slice(0, 12).map((t) => `<button class="ob${t.id === store.track ? ' on' : ''}${t.mute ? ' off' : ''}" data-o="${t.id}" aria-label="${esc(t.name)}, volume ${dB(t.vol)}"><span>${esc(t.name)}<small>${dB(t.vol)}</small></span></button>`).join('');
  if (f) $(`[data-o="${f}"]`, obs)?.focus({ preventScroll: true });
  $('#shint').textContent = p.tracks.length ? 'Tire un objet vers le haut pour l’entendre plus fort, sur les côtés pour le placer.' + (p.tracks.length > 12 ? ` ${p.tracks.length - 12} autre(s) piste(s) dans l’arrangement.` : '') : 'Rien ici pour l’instant. Repasse en vue Morceau et choisis un style dans Créer.';
  sections(); fiche();
}
function fiche() {
  const t = T(store.track);
  card.hidden = !t;
  if (!t) return;
  if (card.contains(document.activeElement) && document.activeElement.type === 'range' && card.dataset.t === t.id) return;
  card.dataset.t = t.id;
  card.innerHTML = `<header style="--c:${teinte(t.color)}"><i class="dot"></i><b>${esc(t.name)}</b></header>`;
  const s = (nom, k, min, max, def, o = {}) => slider(card, { nom, min, max, def, get: () => clamp(t[k] || 0, min, max), set: (v) => { t[k] = k === 'vol' && v <= -40 ? -60 : v; }, ...o }, 'sc');
  s('Volume', 'vol', -40, 6, 0, { fmt: dB }); s('Côté', 'pan', -1, 1, 0, { fmt: (v) => (Math.abs(v) < 0.02 ? 'centre' : `${Math.round(Math.abs(v) * 100)} % ${v < 0 ? 'gauche' : 'droite'}`) });
  s('Réverbe', 'rev', 0, 1, 0); s('Écho', 'dly', 0, 1, 0); s('Filtre', 'filt', -1, 1, 0, { fmt: (v) => (Math.abs(v) < 0.02 ? 'aucun' : v < 0 ? `étouffé ${Math.round(-v * 100)} %` : `aminci ${Math.round(v * 100)} %`) });
  const r = document.createElement('div');
  r.className = 'row';
  r.innerHTML = `<button class="btn sm" data-b="mute" aria-pressed="${t.mute}">Muet</button><button class="btn sm" data-b="solo" aria-pressed="${t.solo}">Seul</button><button class="btn sm" data-b="open">${t.kind === 'audio' ? 'Régler la voix' : 'Ouvrir'}</button>`;
  card.append(r);
  card.onclick = (e) => { const b = e.target.closest('[data-b]')?.dataset.b; if (b === 'mute') edit('Muet', () => { t.mute = !t.mute; }); if (b === 'solo') edit('Solo', () => { t.solo = !t.solo; }); if (b === 'open') { setVue('morceau'); openTab(t.kind === 'audio' ? 'voice' : 'editor'); } };
}
/** Les parties du morceau en escalier : plus il y a de pistes qui jouent, plus la marche est haute. */
function sections() {
  const p = store.p, end = endBeat(), m = [...p.markers].sort((a, b) => a.t - b.t).filter((q) => q.t < end);
  if (!m.length || m[0].t > 0) m.unshift({ t: 0, name: 'Début' });
  const n = Math.max(1, p.tracks.length);
  mar.innerHTML = m.map((q, i) => { const z = m[i + 1]?.t ?? end, k = p.tracks.filter((t) => !t.mute && t.clips.some((c) => c.start < z - 0.01 && c.start + c.len > q.t + 0.01)).length / n; return `<button style="flex:${Math.max(1, z - q.t)} 1 0;height:${34 + 62 * k}%" data-a="${q.t}" data-z="${z}" title="Aller à ${esc(q.name)}">${esc(q.name)}<i></i></button>`; }).join('');
}
mar.onclick = (e) => { const b = e.target.closest('[data-a]'); if (b) seek(Number(b.dataset.a)); };

obs.onpointerdown = (e) => {
  const b = e.target.closest('.ob'); if (!b || e.button) return;
  const t = T(b.dataset.o), x = e.clientX, y = e.clientY, v0 = Math.max(-40, t.vol), p0 = t.pan;
  if (store.track !== t.id) { store.track = t.id; emit('sel'); }
  b.setPointerCapture(e.pointerId);
  let moved = false;
  b.onpointermove = (m) => {
    const dx = m.clientX - x, dy = y - m.clientY;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) { moved = true; begin('Placer'); }
    t.vol = clamp(v0 + dy * 0.12, -40, 6); if (t.vol <= -40) t.vol = -60;
    t.pan = Math.abs(p0 + dx * 0.006) < 0.05 ? 0 : clamp(p0 + dx * 0.006, -1, 1);
    $('small', b).textContent = dB(t.vol) + (t.pan ? (t.pan < 0 ? ' à gauche' : ' à droite') : '');
    emit('param');
  };
  b.onpointerup = b.onpointercancel = () => { b.onpointermove = b.onpointerup = b.onpointercancel = null; if (moved) commit(); };
};
obs.ondblclick = (e) => { const t = T(e.target.closest('.ob')?.dataset.o); if (t) rename(t); };
obs.onkeydown = (e) => {
  const t = T(e.target.closest('.ob')?.dataset.o); if (!t) return;
  const d = { ArrowUp: ['vol', 1], ArrowDown: ['vol', -1], ArrowLeft: ['pan', -0.1], ArrowRight: ['pan', 0.1] }[e.key];
  if (e.key === 'Enter') { store.track = t.id; emit('sel'); build(); } else if (d) edit(d[0] === 'vol' ? 'Volume' : 'Côté', () => { t[d[0]] = d[0] === 'vol' ? clamp(t.vol + d[1], -40, 6) : clamp(t.pan + d[1], -1, 1); }); else return;
  e.preventDefault(); e.stopPropagation();
};

// ---------- Le monde écoute ----------
const F = new Uint8Array(2048), A = [0, 0, 0, 0], spin = { b: 0, at: 0 };
const band = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += F[i]; return s / (b - a) / 255; };
let phase = 0, seen = 0;
export function frame(now) {
  const p = store.p, play = E.playing;
  if (play && E.an) { E.an.getByteFrequencyData(F); const v = [band(3, 12), band(20, 170), band(260, 900)]; for (let i = 0; i < 3; i++) { const q = clamp((v[i] - [0.45, 0.25, 0.1][i]) * [1.9, 1.8, 2][i], 0, 1); A[i] += (q - A[i]) * (q > A[i] ? 0.6 : 0.13); } } else for (let i = 0; i < 3; i++) A[i] *= 0.92;
  A[3] = play ? 1 : 0; scene.A = A;
  // La bille roule sans jamais sauter, même quand la lecture boucle.
  const b = p ? position() : 0; if (p && play && spin.at) { const d = b - spin.b; if (d > 0 && d < 2) phase += d / p.sig; } spin.b = b; spin.at = play ? 1 : 0;
  if (vue === 'scene' && p && !document.body.classList.contains('chez')) {
    const top = stage.getBoundingClientRect(), n = p.tracks.length, el = obs.children, solo = p.tracks.some((t) => t.solo);
    scene.bodies = p.tracks.slice(0, 12).map((t, i) => {
      const off = t.mute || (solo && !t.solo), lv = off ? 0 : level(play ? E.g?.strips.get(t.id)?.an : null, 'sc' + t.id), q = placer(W.id, i, n, phase / 4, Math.min(1, lv)), c = rgb(teinte(t.color)), [x, y, r] = projeter(W.id, q, innerWidth, innerHeight);
      const o = el[i]; if (o) { o.classList.toggle('up', W.id === 'eclipse' && n > 4 && Math.floor(i / 2) % 2 === 1); const s = Math.max(17, r); o.style.width = o.style.height = 2 * s + 'px'; o.style.transform = `translate(${(x - s - top.left).toFixed(1)}px,${(y - s - top.top).toFixed(1)}px)`; }
      return { p: q, c: off ? [0.2, 0.2, 0.2, 0] : [...c, t.id === store.track ? 0.45 + lv * 0.5 : lv * 0.55] };
    });
    for (const s of mar.children) { const a = +s.dataset.a, z = +s.dataset.z, inn = b >= a && b < z; if (s.classList.contains('now') !== inn) s.classList.toggle('now', inn); s.lastChild.style.width = inn ? `${((b - a) / (z - a)) * 100}%` : 0; }
  } else if (document.body.classList.contains('chez') && now - seen > 60) { seen = now; scene.bodies = deco(); }
  // Pendant un calcul (export, mix), le décor attend : tout le processeur va au son.
  if (play || scene.force || $('#busy').hidden) drawScene(now, phase % 1000, play);
}
on((w) => { if (vue !== 'scene' || !store.p) return; if (w === 'edit' || w === 'open') build(); if (w === 'sel') { $$('.ob', obs).forEach((q) => q.classList.toggle('on', q.dataset.o === store.track)); fiche(); } });

/** Choisir son monde, avec un vrai aperçu de chacun. */
export function choisir(save) {
  const d = dialog(`<div class="worlds">${Object.entries(MONDES).map(([k, m]) => `<button data-w="${k}" aria-pressed="${k === W.id}"><canvas width="400" height="225"></canvas><span><b>${m.nom}</b><small>${m.desc}</small></span></button>`).join('')}</div>`, { title: 'Ton monde', cls: 'wd' });
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-w]'); if (!b) return; setMonde(b.dataset.w); if (document.body.classList.contains('chez')) scene.bodies = deco(); $$('[data-w]', d).forEach((q) => q.setAttribute('aria-pressed', q === b)); save(b.dataset.w); });
  guard(async () => { for (const c of $$('canvas', d)) { if (!d.isConnected) return; await vignette(c.closest('button').dataset.w, c, deco(c.closest('button').dataset.w)); } })();
  return d;
}
