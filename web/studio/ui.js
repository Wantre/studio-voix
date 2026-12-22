// Petites briques d'interface : menus, boutons rotatifs, fenêtres, messages.
import { begin, commit, emit, clamp } from './model.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const num = (n, d = 1) => Number(n).toFixed(d).replace('.', ',').replace(/^-(0(,0+)?)$/, '$1');

/** Remplace le contenu sans perdre le focus du clavier ni le défilement. */
export function fill(el, html) {
  const a = document.activeElement, k = a && el.contains(a) ? a.dataset.k : null, sc = $$('[data-scroll]', el).map((n) => [n.dataset.scroll, n.scrollTop, n.scrollLeft]);
  el.innerHTML = html;
  for (const [n, t, l] of sc) { const q = $(`[data-scroll="${n}"]`, el); if (q) { q.scrollTop = t; q.scrollLeft = l; } }
  if (k) $(`[data-k="${CSS.escape(k)}"]`, el)?.focus({ preventScroll: true });
}

// ---------- Messages ----------
let toastT = 0;
export function toast(text, o = {}) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(text)}</span>${o.action ? `<button>${esc(o.action)}</button>` : ''}`;
  t.className = 'on' + (o.bad ? ' bad' : '');
  if (o.action) $('button', t).onclick = () => { t.className = ''; o.run(); };
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.className = ''; }, o.bad ? 9000 : o.action ? 7000 : 3600);
}
export const fail = (e) => { console.error(e); toast(`Ça a bloqué : ${String(e?.message || e).split('\n')[0]}`, { bad: true }); };
export const guard = (f) => async (...a) => { try { return await f(...a); } catch (e) { fail(e); } };
const jobs = new Map();
/** Travail en cours, affiché dans la barre du haut. */
export function busy(id, text) { if (text) jobs.set(id, text); else jobs.delete(id); const b = $('#busy'); b.textContent = [...jobs.values()].pop() || ''; b.hidden = !jobs.size; }

// ---------- Icônes ----------
const I = {
  play: '<path d="M7 4.5v15l12-7.5z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>', start: '<path d="M5 5h2.6v14H5zM19 5v14L8.6 12z"/>', loop: '<path d="M7 7h9.5V4l5 4.5-5 4.500V10H9v4H6V8a1 1 0 0 1 1-1zM17 17H7.500v3l-5-4.500 5-4.500V14H15v-4h3v6a1 1 0 0 1-1 1z"/>',
  metro: '<path d="M9 3h6l4 18H5zM10.600 5 8 17h8L14.200 9l-2.400 6-1.500-.6L13.600 6l-.2-1z"/>', undo: '<path d="M9 4v4h5a6 6 0 0 1 0 12H8v-3h6a3 3 0 0 0 0-6H9v4L2.500 9.500z"/>', redo: '<path d="M15 4v4h-5a6 6 0 0 0 0 12h6v-3h-6a3 3 0 0 1 0-6h5v4l6.500-5.500z"/>',
  plus: '<path d="M10.500 4h3v6.500H20v3h-6.500V20h-3v-6.500H4v-3h6.500z"/>', more: '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>', close: '<path d="m5.600 3.500 6.400 6.400 6.400-6.400 2.100 2.100-6.400 6.400 6.400 6.400-2.100 2.100-6.400-6.400-6.400 6.400-2.100-2.100 6.400-6.400-6.400-6.400z"/>',
  mic: '<path d="M12 2a3.500 3.500 0 0 1 3.500 3.500v6a3.500 3.500 0 0 1-7 0v-6A3.500 3.500 0 0 1 12 2zM5 11h2.200a4.800 4.800 0 0 0 9.600 0H19a7 7 0 0 1-5.800 6.900V22h-2.400v-4.100A7 7 0 0 1 5 11z"/>', keys: '<path d="M3 4h18v16H3zM5 6v12h3v-5H7V6zm12 0v7h-1v5h3V6zm-7 0v7H9.500v5h5v-5H14V6z"/>', drum: '<path d="M3 4h7v7H3zM14 4h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  search: '<path d="M10 3a7 7 0 1 1-4.300 12.500A7 7 0 0 1 10 3zm0 2.600a4.400 4.400 0 1 0 0 8.800 4.400 4.400 0 0 0 0-8.800zM15.500 17.400l1.900-1.900 4.600 4.600-1.900 1.900z"/>', dice: '<path fill-rule="evenodd" d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 3.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm8 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm-4 3.800a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm-4 3.800a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm8 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400z"/>',
  wind: '<path d="M3 8h10.500a2 2 0 1 0-2-2H9a4.500 4.500 0 1 1 4.500 4.500H3zm0 4.500h14.500a3.700 3.700 0 1 1-3.700 3.700h2.500a1.200 1.200 0 1 0 1.200-1.200H3z"/>', tune: '<path d="M3 17h4V7h5v6h5V4h4v2.600h-1.500V15.500H9.500v-6h-0V19.600H3z"/>',
};
export const icon = (n) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">${I[n] || ''}</svg>`;

// ---------- Menus ----------
let openMenu = null;
export function closeMenus() { openMenu?.remove(); openMenu = null; $$('[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }
/** items : [{ t, k, run, off, on, sub }] ou '-' */
export function menu(items, x, y, from = null) {
  closeMenus();
  const m = document.createElement('div');
  m.className = 'menu';
  m.setAttribute('role', 'menu');
  const list = items.filter(Boolean);
  m.innerHTML = list.map((it, i) => (it === '-' ? '<hr>' : it.head ? `<p>${esc(it.head)}</p>` : `<button role="menuitem" data-i="${i}" ${it.off ? 'disabled' : ''}>${it.color ? `<i style="background:${it.color}"></i>` : `<b>${it.on ? '✓' : ''}</b>`}<span>${esc(it.t)}</span>${it.k ? `<kbd>${esc(it.k)}</kbd>` : ''}</button>`)).join('');
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  m.style.top = Math.max(6, y + r.height > innerHeight - 6 ? Math.max(6, innerHeight - r.height - 6) : y) + 'px';
  m.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const it = list[b.dataset.i]; closeMenus(); from?.focus?.({ preventScroll: true }); guard(it.run)(); };
  m.onkeydown = (e) => {
    const bs = $$('button:not(:disabled)', m), i = bs.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') bs[(i + 1) % bs.length]?.focus(); else if (e.key === 'ArrowUp') bs[(i - 1 + bs.length) % bs.length]?.focus();
    else if (e.key === 'Escape') { closeMenus(); from?.focus?.(); } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && from?.dataset.menu) from.dispatchEvent(new CustomEvent('menustep', { detail: e.key === 'ArrowRight' ? 1 : -1, bubbles: true })); else return;
    e.preventDefault(); e.stopPropagation();
  };
  openMenu = m;
  $('button:not(:disabled)', m)?.focus({ preventScroll: true });
  return m;
}
addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target) && !e.target.closest?.('[data-menu]')) closeMenus(); }, true);
export const menuOpen = () => !!openMenu;

// ---------- Fenêtres ----------
export function dialog(html, o = {}) {
  const d = document.createElement('dialog');
  d.className = 'dlg ' + (o.cls || '');
  d.innerHTML = `${o.title ? `<header><h2>${esc(o.title)}</h2><button class="ic" data-x aria-label="Fermer">${icon('close')}</button></header>` : ''}<div class="body">${html}</div>`;
  document.body.append(d);
  d.addEventListener('close', () => { o.onClose?.(d.returnValue); d.remove(); });
  d.addEventListener('click', (e) => { if (e.target.closest('[data-x]') || (e.target === d && !o.keep)) d.close(''); });
  d.showModal();
  return d;
}
export const ask = (title, label, value = '') => new Promise((res) => {
  const d = dialog(`<form method="dialog"><label class="f">${esc(label)}<input id="v" value="${esc(value)}" maxlength="80" autocomplete="off"></label><div class="row end"><button class="btn" type="button" data-x>Annuler</button><button class="btn main" value="ok">Valider</button></div></form>`, { title, onClose: (r) => res(r === 'ok' ? v : null) });
  let v = value;
  const i = $('#v', d);
  i.oninput = () => { v = i.value.trim(); };
  i.select();
});
export const confirmer = (title, text, yes) => new Promise((res) => {
  dialog(`<p>${esc(text)}</p><form method="dialog" class="row end"><button class="btn" value="">Annuler</button><button class="btn rec" value="ok">${esc(yes)}</button></form>`, { title, onClose: (r) => res(r === 'ok') });
});

// ---------- Boutons rotatifs ----------
const knobs = new WeakMap();
const toU = (d, v) => (d.log ? Math.log(v / d.min) / Math.log(d.max / d.min) : (v - d.min) / (d.max - d.min));
const toV = (d, u) => { let v = d.log ? d.min * Math.pow(d.max / d.min, u) : d.min + u * (d.max - d.min); if (d.step) v = Math.round(v / d.step) * d.step; return clamp(v, d.min, d.max); };
export function fmtVal(d, v) {
  if (d.fmt) return d.fmt(v);
  if (d.unit === 'Hz') return v >= 1000 ? num(v / 1000, 1) + ' kHz' : Math.round(v) + ' Hz';
  if (d.unit === 's') return v < 1 ? Math.round(v * 1000) + ' ms' : num(v, 2) + ' s';
  if (d.min === 0 && d.max === 1 && !d.unit && !d.step) return Math.round(v * 100) + ' %';
  return num(v, d.step >= 1 ? 0 : Math.abs(d.max - d.min) > 30 ? 0 : 1) + (d.unit ? ' ' + d.unit : '');
}
const arc = (u, mid) => {
  const p = (q) => { const a = (-225 + 270 * q) * (Math.PI / 180); return [18 + 14 * Math.cos(a), 18 + 14 * Math.sin(a)]; };
  const a = Math.min(u, mid), b = Math.max(u, mid), [x0, y0] = p(a), [x1, y1] = p(b);
  return b - a < 0.004 ? '' : `M${x0.toFixed(1)} ${y0.toFixed(1)}A14 14 0 ${b - a > 0.667 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
};
/** d : { nom, min, max, def, unit, log, step, get, set } ; set(v) modifie le modèle. */
export function knob(host, d, key = '') {
  const el = document.createElement('div');
  el.className = 'knob';
  el.tabIndex = 0;
  el.dataset.k = 'kn' + key + d.nom;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', d.nom);
  el.setAttribute('aria-valuemin', d.min); el.setAttribute('aria-valuemax', d.max);
  el.innerHTML = `<svg viewBox="0 0 36 36" width="40" height="40" aria-hidden="true"><path class="tr" d="${arc(1, 0)}"/><path class="va"/><circle cx="18" cy="18" r="10"/><path class="ne"/></svg><span>${esc(d.nom)}</span><output></output>`;
  const mid = d.min < 0 && d.max > 0 && !d.log ? toU(d, 0) : 0;
  const draw = () => {
    const v = d.get(), u = clamp(toU(d, v), 0, 1), a = (-225 + 270 * u) * (Math.PI / 180);
    $('.va', el).setAttribute('d', arc(u, mid));
    $('.ne', el).setAttribute('d', `M${18 + 5.5 * Math.cos(a)} ${18 + 5.5 * Math.sin(a)}L${18 + 7.5 * Math.cos(a)} ${18 + 7.5 * Math.sin(a)}`);
    const t = fmtVal(d, v);
    $('output', el).textContent = t;
    el.setAttribute('aria-valuenow', +v.toFixed(3)); el.setAttribute('aria-valuetext', t);
  };
  const put = (v) => { d.set(v); draw(); emit('param'); };
  el.onpointerdown = (e) => {
    if (e.button) return;
    e.preventDefault(); el.focus(); el.setPointerCapture(e.pointerId);
    begin(d.nom);
    let u = toU(d, d.get()), y = e.clientY, x = e.clientX;
    el.onpointermove = (m) => { u = clamp(u + ((y - m.clientY) + (m.clientX - x)) * (m.shiftKey ? 0.0012 : 0.006), 0, 1); y = m.clientY; x = m.clientX; put(toV(d, u)); };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; commit(); };
  };
  const one = (v) => { begin(d.nom); put(v); commit(); };
  el.ondblclick = () => one(d.def);
  el.addEventListener('wheel', (e) => { if (document.activeElement !== el) return; e.preventDefault(); one(toV(d, clamp(toU(d, d.get()) - Math.sign(e.deltaY) * 0.03, 0, 1))); }, { passive: false });
  el.onkeydown = (e) => { const s = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02, PageUp: 0.1, PageDown: -0.1 }[e.key]; if (!s) return; e.preventDefault(); e.stopPropagation(); one(d.step ? clamp(d.get() + Math.sign(s) * d.step, d.min, d.max) : toV(d, clamp(toU(d, d.get()) + s, 0, 1))); };
  draw();
  knobs.set(el, draw);
  host.append(el);
  return el;
}
/** Curseur horizontal avec son nom et sa valeur. */
export function slider(host, d, key = '') {
  const el = document.createElement('label');
  el.className = 'sl';
  el.innerHTML = `<span>${esc(d.nom)}</span><output></output><input type="range" min="0" max="1" step="0.001" data-k="${esc('sl' + key + d.nom)}">${d.aide ? `<small>${esc(d.aide)}</small>` : ''}`;
  const i = $('input', el), o = $('output', el);
  const draw = () => { i.value = toU(d, d.get()); o.textContent = fmtVal(d, d.get()); i.setAttribute('aria-valuetext', o.textContent); };
  i.oninput = () => { begin(d.nom); d.set(toV(d, Number(i.value))); o.textContent = fmtVal(d, d.get()); emit('param'); };
  i.onchange = () => commit();
  el.ondblclick = () => { begin(d.nom); d.set(d.def); draw(); commit(); };
  draw();
  host.append(el);
  return el;
}

/** Zone de dessin nette sur tous les écrans. */
export function fit(cv) {
  const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
  const g = cv.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  return [g, w, h];
}
export const FONT = 'Bahnschrift, "DIN Alternate", "Roboto Condensed", "Arial Narrow", Arial, sans-serif';
