// Générateur : accords, mélodies, basses et batteries écrits en notes modifiables, dans la tonalité du projet.
import { SCALES } from '../dsp/tune.js';
import { newTrack, midiClip, drumClip } from './model.js';
import { newFx } from './fx.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const chance = (p) => Math.random() < p;
/** Degré de gamme → note. */
export function degree(key, d, oct = 4) { const s = SCALES[key.mode === 'chromatic' ? 'minor' : key.mode]; return 12 * (oct + 1) + key.root - (key.root > 7 ? 12 : 0) + s[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7); }
const PROGS = [['Sombre', [0, 5, 2, 6]], ['Mélancolique', [0, 3, 5, 4]], ['Épique', [5, 6, 0, 0]], ['Tendue', [0, 0, 5, 4]], ['Espoir', [2, 6, 0, 5]], ['Nuit', [0, 6, 5, 6]], ['Soul', [3, 4, 2, 5]], ['Deux accords', [0, 5, 0, 5]]];
export const progNames = PROGS.map((p) => p[0]);
export const voicing = (key, d, seventh) => [0, 2, 4, ...(seventh ? [6] : [])].map((q) => { let m = degree(key, d + q, 4); while (m > 67) m -= 12; while (m < 53) m += 12; return m; }).sort((a, b) => a - b);
const N = (t, d, n, v = 0.8) => ({ t, d, n, v });

export function chords(key, prog, style = 'tenu', bars = 4) {
  const out = [];
  for (let b = 0; b < bars; b++) {
    const c = voicing(key, prog[b % prog.length], style === 'soul' || style === 'tenu7'), t = b * 4;
    if (style === 'arpege') [0, 1, 2, 1, 0, 2, 1, 2].forEach((k, i) => out.push(N(t + i / 2, 0.55, c[k % c.length], i % 2 ? 0.6 : 0.78)));
    else if (style === 'pulse') for (const s of [0, 1.5, 3]) c.forEach((n) => out.push(N(t + s, s === 3 ? 0.9 : 1.35, n, 0.7)));
    else if (style === 'soul') for (const [s, d, v] of [[0, 1.7, 0.75], [1.75, 0.6, 0.55], [2.5, 1.4, 0.7]]) c.forEach((n) => out.push(N(t + s, d, n, v)));
    else if (style === 'contre') for (const s of [0.5, 1.5, 2.5, 3.5]) c.forEach((n) => out.push(N(t + s, 0.3, n, 0.75)));
    else c.forEach((n) => out.push(N(t, 3.95, n, 0.68)));
  }
  return out;
}
/** Mélodie : un motif de deux mesures, répété avec une fin différente, qui vise les notes des accords. */
export function melody(key, prog, { dens = 0.5, oct = 5, bars = 4 } = {}) {
  const rh = pick([[0, 0.75, 1.5, 2.5, 3], [0, 0.5, 1, 1.75, 2.5, 3.25], [0, 1.5, 2, 3], [0.5, 1, 1.5, 2.5, 3.5], [0, 0.75, 1.5, 2, 2.75, 3.5]]).filter((t, i) => i === 0 || chance(0.55 + dens * 0.5));
  const start = pick([0, 2, 4]), steps = rh.map((_, i) => (i ? pick([-2, -1, -1, 1, 1, 2, 0]) : 0)), alt = steps.map((s) => (chance(0.3) ? pick([-1, 1, 2]) : s));
  const out = [];
  for (let b = 0; b < bars; b++) {
    const ch = prog[b % prog.length], st = b % 4 === 3 ? alt : steps;
    let d = ch + start - (ch > 3 ? 7 : 0);
    rh.forEach((t, i) => {
      if (b % 4 === 3 && i > rh.length - 2 && chance(0.6)) return;
      d = Math.max(-3, Math.min(9, d + st[i]));
      if (t % 2 === 0 && chance(0.7)) { const tones = [0, 2, 4, 7].map((q) => ch - (ch > 3 ? 7 : 0) + q); d = tones.reduce((a, q) => (Math.abs(q - d) < Math.abs(a - d) ? q : a)); }
      out.push(N(b * 4 + t, Math.min(1.5, (rh[i + 1] ?? 4) - t) * 0.95, degree(key, d, oct), 0.65 + Math.random() * 0.25));
    });
  }
  return out;
}
const lowRoot = (key, d) => { let m = degree(key, d, 2); while (m > 40) m -= 12; while (m < 28) m += 12; return m; };
export function bass(key, prog, kicks = [[0, 2.5], [0, 1.75, 2.5]], { slide = false, bars = 4 } = {}) {
  const out = [];
  for (let b = 0; b < bars; b++) {
    const n = lowRoot(key, prog[b % prog.length]), k = kicks[b % kicks.length];
    k.forEach((t, i) => { const e = k[i + 1] ?? 4; out.push(N(b * 4 + t, e - t - (slide ? 0 : 0.06), n, 0.9)); });
    if (slide && b % 2) out.push(N(b * 4 + 3.25, 0.7, n + pick([5, 7, 12]), 0.85));
  }
  return out;
}

// Batterie : 'x' coup, 'o' doux, chiffre = roulement.
const row = (s) => { const r = {}; [...s.replace(/\s/g, '')].forEach((c, i) => { if (c === 'x') r[i] = 0.95; else if (c === 'o') r[i] = 0.55; else if (/[2-6]/.test(c)) r[i] = [0.8, Number(c)]; }); return r; };
const G = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, row(v)]));
export const GROOVES = {
  trap: ['Trap', G({ kick: 'x......x..x..... x.........x.....', clap: '........x....... ........x.......', hat: 'x.o.x.o.x.o.x.o. x.o.x.o.x.o.3.4.', open: '................ ..............x.' })],
  trap2: ['Trap sautillante', G({ kick: 'x..x......x..... x.....x...x..x..', snare: '........x....... ........x.....o.', hat: 'x.oox.o.x.oox.3. x.o.xoo.x.o.6...' })],
  drill: ['Drill', G({ kick: 'x.....x....x.... x..x......x.....', snare: '........x....... ............x...', hat: 'x..x..x.x..x..x. x..x3.x.x..x..3.', rim: '.....o.......o.. ..o.......o.....' })],
  boom: ['Boom bap', G({ kick: 'x.x.......x..... x......x..x.....', snare: '....x.......x... ....x.......x..o', hat: 'x.o.x.o.x.o.x.o. x.o.x.o.x.o.x.x.' }), 0.45],
  lofi: ['Lo-fi', G({ kick: 'x......x..x..... x.....x...x.....', snare: '....x.......x... ....x.......x...', hat: 'o.x.o.x.o.x.o.x. o.x.o.x.o.x.oox.', shaker: '..o...o...o...o. ..o...o...o...o.' }), 0.6],
  house: ['House', G({ kick: 'x...x...x...x... x...x...x...x...', clap: '....x.......x... ....x.......x...', open: '..x...x...x...x. ..x...x...x...x.', hat: 'o.o.o.o.o.o.o.o. o.o.o.o.o.o.o.oo' })],
  afro: ['Afro', G({ kick: 'x.....x.x.....x. x.....x.x..x....', rim: '...x..x...x..... ...x..x...x..x..', shaker: 'x.oox.oox.oox.oo x.oox.oox.oox.oo', perc: '..x..x....x..x.. ..x..x....x.x.x.' }), 0.15],
  jersey: ['Jersey', G({ kick: 'x...x...x..x..x. x...x...x..x..x.', clap: '....x.......x... ....x.......x.o.', hat: '..x...x...x...x. ..x...x...x...x.' })],
  phonk: ['Phonk', G({ kick: 'x.....x.x.....x. x..x..x.x.....x.', clap: '....x.......x... ....x.......x...', hat: 'x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.3.', bell: 'x..x..x...x.x... x..x..x...x..x..' })],
  reggaeton: ['Reggaeton', G({ kick: 'x...x...x...x... x...x...x...x...', snare: '...x..x....x..x. ...x..x....x..x.', hat: 'o.o.o.o.o.o.o.o. o.o.o.o.o.o.o.o.' })],
};
export const groove = (id) => ({ rows: JSON.parse(JSON.stringify(GROOVES[id][1])), steps: 32, swing: GROOVES[id][2] || 0 });
/** Varie une batterie sans la dénaturer. */
export function vary(rows, steps) {
  const r = JSON.parse(JSON.stringify(rows));
  r.hat ??= {};
  for (let s = 0; s < steps; s++) { if (chance(0.12)) { if (r.hat[s]) r.hat[s] = chance(0.5) ? [0.75, pick([2, 3, 4])] : 0.55; else r.hat[s] = 0.5; } }
  if (r.kick) for (let s = 1; s < steps; s++) if (chance(0.09)) { if (r.kick[s]) delete r.kick[s]; else if (s % 2 === 0) r.kick[s] = 0.8; }
  return r;
}

// ---------- Styles complets ----------
export const STYLES = {
  melo: { nom: 'Trap mélo', desc: 'Guitare et grosse 808', bpm: 140, kit: 'trap', g: 'trap', ch: ['guitare', 'arpege'], me: ['cloche', 5], ba: 'b808', prog: [0, 5, 2, 6], k: [[0, 1.75, 2.5], [0, 2.5]] },
  drill: { nom: 'Drill', desc: 'Piano sombre, 808 qui glisse', bpm: 142, kit: 'drill', g: 'drill', ch: ['piano', 'pulse'], me: ['stacc', 5], ba: 'b808d', prog: [0, 0, 5, 4], k: [[0, 1.5, 2.75], [0, 0.75, 2.5]], slide: true },
  boom: { nom: 'Boom bap', desc: 'Clavier chaud, batterie sèche', bpm: 90, kit: 'boom', g: 'boom', ch: ['rhodes', 'soul'], me: ['flute', 5], ba: 'sub', prog: [0, 3, 6, 2], k: [[0, 0.5, 2.5], [0, 1.75, 2.5]] },
  planant: { nom: 'Planant', desc: 'Nappes et boîte à musique', bpm: 128, kit: 'trap', g: 'trap2', ch: ['nappe', 'tenu7'], me: ['boite', 5], ba: 'b808', prog: [5, 6, 0, 0], k: [[0, 0.75, 2.5], [0, 1.5, 2.5]] },
  afro: { nom: 'Afro', desc: 'Percussions et plucks', bpm: 104, kit: 'afro', g: 'afro', ch: ['pluck', 'contre'], me: ['marimba', 5], ba: 'bslap', prog: [0, 3, 5, 4], k: [[0, 1.5, 2, 3.5], [0, 1.5, 2, 2.75]] },
  jersey: { nom: 'Jersey', desc: 'Kick en rafale, très dansant', bpm: 138, kit: 'e909', g: 'jersey', ch: ['super', 'contre'], me: ['pluck', 5], ba: 'sub', prog: [0, 5, 2, 6], k: [[0, 1, 2, 2.75, 3.5]] },
  phonk: { nom: 'Phonk', desc: 'Cowbell et saturation', bpm: 130, kit: 'phonk', g: 'phonk', ch: ['sombre', 'tenu'], me: ['phonk', 5], ba: 'b808d', prog: [0, 0, 5, 6], k: [[0, 1.5, 2, 3.5], [0, 0.75, 1.5, 2, 3.5]] },
  house: { nom: 'House', desc: 'Quatre temps, accords qui pompent', bpm: 124, kit: 'e909', g: 'house', ch: ['super', 'contre'], me: ['lead', 5], ba: 'reese', prog: [5, 6, 0, 0], k: [[0.5, 1.5, 2.5, 3.5]], pump: true },
  lofi: { nom: 'Lo-fi', desc: 'Doux, usé, pour écrire', bpm: 78, kit: 'lofi', g: 'lofi', ch: ['rhodes', 'soul'], me: ['piano', 5], ba: 'sub', prog: [3, 4, 2, 5], k: [[0, 1.75, 2.5]] },
};
/** Pistes d'un morceau entier, avec structure. Renvoie { tracks, markers, bpm }. */
export function song(id, key, { short = false } = {}) {
  const s = STYLES[id], S = short ? [['Boucle', 8]] : [['Intro', 4], ['Refrain', 8], ['Couplet', 16], ['Refrain', 8], ['Couplet', 16], ['Refrain', 8], ['Sortie', 4]];
  const ch = chords(key, s.prog, s.ch[1]), me = melody(key, s.prog, { oct: s.me[1] }), ba = bass(key, s.prog, s.k, { slide: s.slide }), gr = groove(s.g), v2 = vary(gr.rows, 32);
  const D = newTrack('drum', 'Batterie', { kit: s.kit }), B = newTrack('inst', 'Basse', { inst: s.ba, vol: -1 }), C = newTrack('inst', 'Accords', { inst: s.ch[0], vol: -5, rev: 0.18, pan: -0.12 }), M = newTrack('inst', 'Mélodie', { inst: s.me[0], vol: -5, rev: 0.28, dly: 0.14, pan: 0.15 });
  const markers = [];
  let t = 0;
  for (const [nom, bars] of S) {
    const L = bars * 4, intro = nom === 'Intro', out = nom === 'Sortie', verse = nom === 'Couplet';
    markers.push({ t, name: nom });
    C.clips.push(midiClip(t, L, structuredClone(ch), { clen: 16, name: 'Accords' }));
    if (!out) M.clips.push(midiClip(t, verse ? L / 2 : L, structuredClone(me), { clen: 16, name: 'Mélodie', ...(verse ? { start: t + L / 2 } : {}) }));
    if (!intro && !out) B.clips.push(midiClip(t, L, structuredClone(ba), { clen: 16, name: 'Basse' }));
    if (!out) D.clips.push(drumClip(intro ? t + L / 2 : t, intro ? L / 2 : L, intro ? { hat: structuredClone(gr.rows.hat) } : structuredClone(verse ? gr.rows : v2), { steps: 32, swing: gr.swing, name: GROOVES[s.g][0] }));
    t += L;
  }
  C.fx = [newFx('eq', { f1: 150 }), { ...newFx('duck', { amt: s.pump ? 0.85 : 0.35 }), from: D.id }];
  M.fx = [newFx('eq', { f1: 200 })];
  if (id === 'lofi' || id === 'boom') C.fx.push(newFx('crush', { bits: 12, rate: 0.6, mix: 0.35 }));
  B.fx = [{ ...newFx('duck', { amt: 0.3, rel: 0.09 }), from: D.id }];
  return { tracks: [D, B, C, M], markers: short ? [] : markers, bpm: s.bpm };
}
export { PROGS };
