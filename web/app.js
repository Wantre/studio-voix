// Navigation entre les six étapes.
import * as A from './audio.js';
import { store } from './audio.js';
import { S, $, main, lcd, save, guard, fail, active, player, prodPlayer, keyScale } from './state.js';
import { micro, voix } from './etapes-voix.js';
import { prod, cabine, oreille, final } from './etapes-son.js';

const STEPS = [
  { id: 'micro', nom: 'Micro', view: micro, can: () => true, done: () => A.micOpen() },
  { id: 'voix', nom: 'Ta voix', view: voix, can: () => A.micOpen() || !!S.profile, done: () => !!S.profile },
  { id: 'prod', nom: 'Prod', view: prod, can: () => !!S.profile, done: () => !!S.prod },
  { id: 'cabine', nom: 'Cabine', view: cabine, can: () => !!S.prod, done: () => S.takes.length > 0 },
  { id: 'oreille', nom: 'À l’oreille', view: oreille, can: () => active().length > 0, done: () => S.duels },
  { id: 'final', nom: 'Final', view: final, can: () => active().length > 0, done: () => false },
];
const step = (id) => STEPS.find((s) => s.id === id);

function nav() {
  $('#nav').innerHTML = STEPS.map((s, i) => `<button data-s="${s.id}" ${S.step === s.id ? 'aria-current="step"' : ''} class="${s.done() ? 'done' : ''}" ${s.can() ? '' : 'disabled'}>${i + 1} ${s.nom}</button>`).join('');
}
$('#nav').onclick = (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.s); };

let cleanups = [];
async function go(id) {
  const s = step(id);
  if (!s.can()) return;
  cleanups.forEach((f) => f());
  const mine = (cleanups = []);
  player.stop();
  prodPlayer.stop();
  S.step = id;
  save();
  nav();
  main.innerHTML = '';
  lcd.live({ title: 'Un instant…', scale: keyScale() });
  scrollTo({ top: 0 });
  main.focus({ preventScroll: true });
  try { await s.view({ go, nav, onLeave: (f) => mine.push(f) }); } catch (e) { fail(e); }
  nav();
}

A.onChunk(({ d }) => lcd.feed(d, A.ctx.sampleRate));

const old = await store.getJson('etat.json').catch(() => null);
if (old) Object.assign(S, old);
const back = step(S.step) || STEPS[0];
if (S.profile && back.id !== 'micro') {
  // Le navigateur exige un clic avant d'ouvrir le son : on propose de reprendre où on en était.
  nav();
  lcd.live({ title: 'Content de te revoir' });
  main.innerHTML = `<section class="wide"><h2>On reprend ?</h2><p>Ta voix, tes réglages et tes prises sont enregistrés.</p><div class="pads"><button class="pad main" id="c">Reprendre à « ${back.nom} »</button><button class="link" id="m">Revérifier le micro</button></div></section>`;
  $('#c').onclick = guard(async () => { await A.ensureCtx(); if (S.outId) await A.setOutput(S.outId).catch(() => {}); await go(back.can() ? back.id : 'voix'); });
  $('#m').onclick = () => go('micro');
} else go('micro');
