// Effets : même code en direct et à l'export (contexte hors-ligne).
import { makeIr } from '../dsp/mix.js';
import { uid } from './model.js';

const G = (c, v = 1) => { const g = c.createGain(); g.gain.value = v; return g; };
const BQ = (c, type, f, q = 0.707, g = 0) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = g; return b; };
const undb = (d) => Math.pow(10, d / 20);
const link = (...n) => { for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]); return n[n.length - 1]; };
const to = (prm, v, c) => prm.setTargetAtTime(v, c.currentTime, 0.012);
const curve = (f) => Float32Array.from({ length: 2049 }, (_, i) => f(i / 1024 - 1));
const irs = new Map();
export function irBuffer(c, decay, tone = 0.5) {
  const k = [c.sampleRate, decay.toFixed(1), tone.toFixed(1)].join();
  if (!irs.has(k)) {
    const [l, r] = makeIr(c.sampleRate, decay, 23);
    // Couleur de la salle : un simple passe-bas sur la réponse.
    const a = Math.exp((-2 * Math.PI * (1800 + tone * 13000)) / c.sampleRate);
    for (const x of [l, r]) { let z = 0; for (let i = 0; i < x.length; i++) { z = x[i] * (1 - a) + z * a; x[i] = z; } }
    irs.set(k, [l, r]);
  }
  const [l, r] = irs.get(k), b = c.createBuffer(2, l.length, c.sampleRate);
  b.copyToChannel(l, 0); b.copyToChannel(r, 1);
  return b;
}
/** Sec + traité. */
function wet(c, mix, build) {
  const i = G(c), o = G(c), d = G(c, 1 - mix), w = G(c, mix);
  link(i, d, o);
  build(i, w);
  w.connect(o);
  return { in: i, out: o, mix: (v) => { to(d.gain, 1 - v, c); to(w.gain, v, c); } };
}
const N = (nom, min, max, def, unit = '', log = false) => ({ nom, min, max, def, unit, log });

export const FX = {
  eq: { nom: 'Égaliseur', cat: 'Couleur', desc: 'Six bandes à déplacer sur la courbe', p: {
    f1: N('Coupe-bas', 20, 600, 30, 'Hz', true), f2: N('Grave', 40, 800, 120, 'Hz', true), g2: N('Grave', -15, 15, 0, 'dB'), f3: N('Bas-médium', 120, 2500, 400, 'Hz', true), g3: N('Bas-médium', -15, 15, 0, 'dB'),
    f4: N('Médium', 500, 8000, 2500, 'Hz', true), g4: N('Médium', -15, 15, 0, 'dB'), f5: N('Aigu', 2000, 18000, 9000, 'Hz', true), g5: N('Aigu', -15, 15, 0, 'dB'), f6: N('Coupe-haut', 1000, 20000, 20000, 'Hz', true) },
    make(c, p) {
      const n = [BQ(c, 'highpass', p.f1), BQ(c, 'lowshelf', p.f2, 0.7, p.g2), BQ(c, 'peaking', p.f3, 1, p.g3), BQ(c, 'peaking', p.f4, 0.9, p.g4), BQ(c, 'highshelf', p.f5, 0.7, p.g5), BQ(c, 'lowpass', p.f6)];
      link(...n);
      return { in: n[0], out: n[5], nodes: n, set(k, v) { const b = n[Number(k[1]) - 1]; to(k[0] === 'f' ? b.frequency : b.gain, v, c); } };
    } },
  comp: { nom: 'Compresseur', cat: 'Dynamique', desc: 'Tient le volume', p: { thr: N('Seuil', -60, 0, -22, 'dB'), ratio: N('Taux', 1, 20, 4, ':1'), att: N('Attaque', 0.0005, 0.2, 0.006, 's', true), rel: N('Relâche', 0.02, 1, 0.12, 's', true), gain: N('Gain', -6, 18, 0, 'dB') },
    make(c, p) {
      const n = c.createDynamicsCompressor(), g = G(c, undb(p.gain));
      n.knee.value = 8; n.threshold.value = p.thr; n.ratio.value = p.ratio; n.attack.value = p.att; n.release.value = p.rel;
      n.connect(g);
      return { in: n, out: g, gr: () => -n.reduction, set(k, v) { if (k === 'gain') to(g.gain, undb(v), c); else n[{ thr: 'threshold', ratio: 'ratio', att: 'attack', rel: 'release' }[k]].value = v; } };
    } },
  gate: { nom: 'Porte de bruit', cat: 'Dynamique', desc: 'Coupe le son sous un seuil', p: { thr: N('Seuil', -80, -10, -45, 'dB'), rel: N('Relâche', 0.01, 1, 0.15, 's', true), floor: N('Réduction', -80, 0, -40, 'dB') }, make: (c, p) => wk(c, 'gate', p) },
  deess: { nom: 'Dé-esseur', cat: 'Voix', desc: 'Adoucit les « s »', p: { f: N('Fréquence', 3000, 10000, 5500, 'Hz', true), amt: N('Force', 0, 1, 0.5) },
    make(c, p) {
      const i = G(c), o = G(c), l1 = BQ(c, 'lowpass', p.f), l2 = BQ(c, 'lowpass', p.f), h1 = BQ(c, 'highpass', p.f), h2 = BQ(c, 'highpass', p.f), d = c.createDynamicsCompressor(), m = G(c);
      const amt = (v) => { d.threshold.value = -22 - v * 24; m.gain.value = undb(-v * 5); };
      d.ratio.value = 8; d.attack.value = 0.001; d.release.value = 0.05; d.knee.value = 6; amt(p.amt);
      const dl = c.createDelay(0.05); dl.delayTime.value = 0.006; // même retard que le compresseur
      link(i, l1, l2, dl, o); link(i, h1, h2, d, m, o);
      return { in: i, out: o, set(k, v) { if (k === 'amt') amt(v); else for (const b of [l1, l2, h1, h2]) to(b.frequency, v, c); } };
    } },
  sat: { nom: 'Chaleur', cat: 'Couleur', desc: 'Saturation douce', p: { drive: N('Poussée', 0, 24, 6, 'dB'), mix: N('Dosage', 0, 1, 0.6) }, make: (c, p) => shaper(c, p, (x) => Math.tanh(x + 0.12) - Math.tanh(0.12)) },
  dist: { nom: 'Distorsion', cat: 'Couleur', desc: 'Sale et agressif', p: { drive: N('Poussée', 0, 40, 18, 'dB'), mix: N('Dosage', 0, 1, 0.5) }, make: (c, p) => shaper(c, p, (x) => Math.sign(x) * (1 - Math.exp(-Math.abs(x) * 1.6))) },
  crush: { nom: 'Bitcrush', cat: 'Couleur', desc: 'Vieille console, lo-fi', p: { bits: N('Bits', 2, 16, 9), rate: N('Finesse', 0.02, 1, 0.35), mix: N('Dosage', 0, 1, 0.7) }, make: (c, p) => wk(c, 'crush', p) },
  phone: { nom: 'Téléphone', cat: 'Voix', desc: 'Voix dans un vieux combiné', p: { mix: N('Dosage', 0, 1, 1), nas: N('Nasal', 0, 18, 9, 'dB') },
    make(c, p) { let b; const w = wet(c, p.mix, (i, o) => { b = BQ(c, 'peaking', 1700, 1.2, p.nas); const s = c.createWaveShaper(); s.curve = curve((x) => Math.tanh(3 * x) * 0.6); link(i, BQ(c, 'highpass', 480), BQ(c, 'highpass', 480), b, s, BQ(c, 'lowpass', 3200), BQ(c, 'lowpass', 3200), o); }); return { ...w, set: (k, v) => (k === 'mix' ? w.mix(v) : to(b.gain, v, c)) }; } },
  filter: { nom: 'Filtre', cat: 'Mouvement', desc: 'Passe-bas résonnant avec balayage', p: { f: N('Fréquence', 60, 18000, 1200, 'Hz', true), q: N('Résonance', 0.3, 18, 3), rate: N('Vitesse', 0.05, 8, 0.25, 'Hz', true), depth: N('Balayage', 0, 1, 0) },
    make(c, p) { const a = BQ(c, 'lowpass', p.f, p.q), l = c.createOscillator(), d = G(c, p.depth * 2800); l.frequency.value = p.rate; link(l, d, a.detune); l.start(); return { in: a, out: a, kill: () => l.stop(), set(k, v) { if (k === 'f') to(a.frequency, v, c); if (k === 'q') to(a.Q, v, c); if (k === 'rate') to(l.frequency, v, c); if (k === 'depth') to(d.gain, v * 2800, c); } }; } },
  chorus: { nom: 'Chorus', cat: 'Mouvement', desc: 'Élargit et fait onduler', p: { rate: N('Vitesse', 0.05, 6, 0.7, 'Hz', true), depth: N('Profondeur', 0, 1, 0.45), mix: N('Dosage', 0, 1, 0.45) }, make: (c, p) => modDelay(c, p, 0.016, 0.005, 0) },
  flanger: { nom: 'Flanger', cat: 'Mouvement', desc: 'Effet avion', p: { rate: N('Vitesse', 0.03, 4, 0.2, 'Hz', true), depth: N('Profondeur', 0, 1, 0.7), mix: N('Dosage', 0, 1, 0.5) }, make: (c, p) => modDelay(c, p, 0.003, 0.0024, 0.6) },
  phaser: { nom: 'Phaser', cat: 'Mouvement', desc: 'Tourne dans le spectre', p: { rate: N('Vitesse', 0.03, 6, 0.35, 'Hz', true), depth: N('Profondeur', 0, 1, 0.6), mix: N('Dosage', 0, 1, 0.5) },
    make(c, p) { const l = c.createOscillator(), d = G(c, p.depth * 2400); l.frequency.value = p.rate; l.connect(d); l.start(); const w = wet(c, p.mix, (i, o) => { const s = [300, 600, 1100, 2000, 3400, 5200].map((f) => { const b = BQ(c, 'allpass', f, 0.6); d.connect(b.detune); return b; }); link(i, ...s, o); }); return { ...w, kill: () => l.stop(), set(k, v) { if (k === 'mix') w.mix(v); if (k === 'rate') to(l.frequency, v, c); if (k === 'depth') to(d.gain, v * 2400, c); } }; } },
  trem: { nom: 'Hachoir', cat: 'Mouvement', desc: 'Coupe le son en rythme', p: { div: N('Division', 1, 16, 8, '/mes.'), depth: N('Profondeur', 0, 1, 0.9), sq: N('Dureté', 0, 1, 0.7) },
    make(c, p, e) { const g = G(c, 1 - p.depth / 2), l = c.createOscillator(), s = c.createWaveShaper(), d = G(c, p.depth / 2); const fr = (v) => (e.bpm / 240) * Math.round(v), cv = (q) => curve((x) => Math.tanh(x * (1 + q * 14)) / Math.tanh(1 + q * 14)); l.frequency.value = fr(p.div); s.curve = cv(p.sq); link(l, s, d, g.gain); l.start(); return { in: g, out: g, kill: () => l.stop(), set(k, v) { if (k === 'div') l.frequency.value = fr(v); if (k === 'depth') { to(g.gain, 1 - v / 2, c); to(d.gain, v / 2, c); } if (k === 'sq') s.curve = cv(v); } }; } },
  delay: { nom: 'Écho', cat: 'Espace', desc: 'Répétitions calées sur le tempo', p: { div: N('Temps', 0.25, 2, 0.75, 'noires'), fb: N('Répétitions', 0, 0.9, 0.35), tone: N('Clarté', 500, 12000, 3500, 'Hz', true), mix: N('Dosage', 0, 1, 0.25) },
    make(c, p, e) { let a, b, f, t; const tm = (v) => Math.min(3.9, (Math.round(v * 4) / 4) * 60 / e.bpm); const w = wet(c, p.mix, (i, o) => { a = c.createDelay(4); b = c.createDelay(4); f = G(c, p.fb); t = BQ(c, 'lowpass', p.tone); const m = c.createChannelMerger(2), mo = G(c, 1); mo.channelCount = 1; mo.channelCountMode = 'explicit'; a.delayTime.value = b.delayTime.value = tm(p.div); link(i, mo, BQ(c, 'highpass', 250), t, a); a.connect(m, 0, 0); link(a, b); b.connect(m, 0, 1); link(b, f, t); m.connect(o); }); return { ...w, set(k, v) { if (k === 'mix') w.mix(v); if (k === 'fb') to(f.gain, v, c); if (k === 'tone') to(t.frequency, v, c); if (k === 'div') a.delayTime.value = b.delayTime.value = tm(v); } }; } },
  reverb: { nom: 'Réverbe', cat: 'Espace', desc: 'De la cabine à la cathédrale', p: { size: N('Taille', 0.3, 6, 1.8, 's'), tone: N('Clarté', 0, 1, 0.5), mix: N('Dosage', 0, 1, 0.25) },
    make(c, p) { let v; const q = { ...p }; const w = wet(c, p.mix, (i, o) => { v = c.createConvolver(); v.normalize = false; v.buffer = irBuffer(c, p.size, p.tone); link(i, BQ(c, 'highpass', 220), v, o); }); let t; return { ...w, set(k, x) { q[k] = x; if (k === 'mix') w.mix(x); else { clearTimeout(t); t = setTimeout(() => { v.buffer = irBuffer(c, q.size, q.tone); }, 120); } } }; } },
  width: { nom: 'Largeur', cat: 'Espace', desc: 'Resserre ou élargit la stéréo', p: { w: N('Largeur', 0, 2, 1.3) },
    make(c, p) { const i = G(c), s = c.createChannelSplitter(2), m = c.createChannelMerger(2); i.channelCount = 2; i.channelCountMode = 'explicit'; const a = [G(c), G(c), G(c), G(c)]; i.connect(s); s.connect(a[0], 0); s.connect(a[1], 1); s.connect(a[2], 0); s.connect(a[3], 1); a[0].connect(m, 0, 0); a[1].connect(m, 0, 0); a[2].connect(m, 0, 1); a[3].connect(m, 0, 1); const set = (_, v) => { a[0].gain.value = a[3].gain.value = (1 + v) / 2; a[1].gain.value = a[2].gain.value = (1 - v) / 2; }; set('w', p.w); return { in: i, out: m, set }; } },
  duck: { nom: 'Pompe', cat: 'Dynamique', desc: 'S’efface à chaque coup d’une autre piste', side: true, p: { amt: N('Force', 0, 1, 0.7), rel: N('Retour', 0.03, 0.8, 0.18, 's', true) }, make(c, p) { const n = new AudioWorkletNode(c, 'duck', { numberOfInputs: 2, outputChannelCount: [2] }); for (const k in p) if (n.parameters.has(k)) n.parameters.get(k).value = p[k]; return { in: n, out: n, side: n, set: (k, v) => { n.parameters.get(k).value = v; } }; } },
  limit: { nom: 'Limiteur', cat: 'Dynamique', desc: 'Fort sans jamais saturer', p: { gain: N('Gain', -6, 24, 3, 'dB'), ceil: N('Plafond', -12, 0, -1, 'dB'), rel: N('Relâche', 0.01, 0.6, 0.09, 's', true) }, make: (c, p) => wk(c, 'limit', p) },
  tune: { nom: 'Autotune direct', cat: 'Voix', desc: 'Pour t’entendre corrigé en chantant', p: { force: N('Force', 0, 1, 0.85), mix: N('Dosage', 0, 1, 1) }, make(c, p, e) { const r = wk(c, 'tune', p, { processorOptions: { scale: e.scale } }); return { ...r, scale: (s) => r.in.port.postMessage(s) }; } },
};
function wk(c, name, p, o = {}) {
  const n = new AudioWorkletNode(c, name, { outputChannelCount: [2], ...o });
  let gr = 0;
  if (name === 'limit') n.port.onmessage = (e) => { gr = e.data; };
  for (const k in p) if (n.parameters.has(k)) n.parameters.get(k).value = p[k];
  return { in: n, out: n, gr: () => gr, set: (k, v) => { n.parameters.get(k).value = v; } };
}
function shaper(c, p, f) {
  let g, o;
  const w = wet(c, p.mix, (i, x) => { g = G(c, undb(p.drive)); const s = c.createWaveShaper(); s.curve = curve((v) => f(v * 4)); s.oversample = '4x'; const pre = G(c, 0.25); o = G(c, undb(-p.drive * 0.55)); link(i, g, pre, s, o, x); });
  return { ...w, set(k, v) { if (k === 'mix') w.mix(v); else { to(g.gain, undb(v), c); to(o.gain, undb(-v * 0.55), c); } } };
}
function modDelay(c, p, base, amp, fb) {
  const l = c.createOscillator(), a = G(c, amp * p.depth), b = G(c, -amp * p.depth);
  l.frequency.value = p.rate; l.connect(a); l.connect(b); l.start();
  const w = wet(c, p.mix, (i, o) => { const m = c.createChannelMerger(2); [a, b].forEach((q, k) => { const d = c.createDelay(0.1); d.delayTime.value = base; q.connect(d.delayTime); i.connect(d); if (fb) link(d, G(c, fb), d); d.connect(m, 0, k); }); m.connect(o); });
  return { ...w, kill: () => l.stop(), set(k, v) { if (k === 'mix') w.mix(v); if (k === 'rate') to(l.frequency, v, c); if (k === 'depth') { to(a.gain, amp * v, c); to(b.gain, -amp * v, c); } } };
}
export const fxDef = (type) => Object.fromEntries(Object.entries(FX[type].p).map(([k, d]) => [k, d.def]));
export const newFx = (type, p = {}) => ({ id: uid('f'), type, on: true, p: { ...fxDef(type), ...p } });

// ---------- Chaînes prêtes à l'emploi ----------
const V = (clean, tune, fx, rev, dly) => ({ voice: { clean: { on: true, breath: 0.9, sens: 0.4, noise: 0.5, gate: 0.6, ...clean }, tune: { on: true, force: 70, formant: 1, width: 0, harmony: 0, ...tune } }, fx, rev, dly });
const vox = (o = {}) => [['eq', { f1: 95, f3: 330, g3: -3.5, f4: 3200, g4: 2.5, f5: 9500, g5: 3, ...o.eq }], ['comp', { thr: -26, ratio: 4, att: 0.004, rel: 0.1, gain: 2, ...o.comp }], ['deess', { f: 5200, amt: 0.5 }]];
export const VOCAL = {
  propre: ['Rap propre', 'Net, devant, presque sans effet', V({}, { on: false }, vox(), 0.08, 0.04)],
  melo: ['Autotune mélo', 'Trap chantée, doublée et large', V({}, { force: 88, width: 0.35 }, [...vox(), ['sat', { drive: 5, mix: 0.4 }]], 0.22, 0.16)],
  naturel: ['Chant naturel', 'Juste sans que ça s’entende', V({}, { force: 38, width: 0.12 }, vox({ comp: { ratio: 3 } }), 0.2, 0.08)],
  robot: ['Robot', 'Autotune à fond, note fixe', V({}, { force: 100, width: 0.5, harmony: 0.25 }, [...vox(), ['chorus', { mix: 0.25 }]], 0.2, 0.2)],
  drill: ['Drill', 'Grave, sec, agressif', V({}, { force: 55, formant: 0.95, width: 0.2 }, [...vox({ eq: { g4: 4 } }), ['dist', { drive: 12, mix: 0.18 }]], 0.06, 0.08)],
  planant: ['Planant', 'Loin, noyé, brillant', V({}, { force: 82, width: 0.5, harmony: 0.3 }, [...vox({ eq: { g5: 5 } }), ['chorus', { mix: 0.3 }]], 0.5, 0.35)],
  chorale: ['Chorale', 'Une voix devient quatre', V({}, { force: 80, width: 0.7, harmony: 0.9 }, vox(), 0.35, 0.05)],
  tel: ['Téléphone', 'Intro, ad-libs, réponses', V({}, { on: false }, [['phone', {}], ['comp', { thr: -30, ratio: 8 }]], 0.05, 0.15)],
  lofi: ['Cassette', 'Voix usée, chaude', V({ noise: 0.3 }, { force: 40 }, [['eq', { f1: 160, f6: 6500, g3: 2 }], ['crush', { bits: 11, rate: 0.55, mix: 0.4 }], ['sat', { drive: 9, mix: 0.7 }]], 0.18, 0.1)],
  geant: ['Géant', 'Voix démoniaque', V({}, { force: 75, formant: 0.82, width: 0.4 }, [...vox({ eq: { f1: 60, g2: 4 } }), ['sat', { drive: 10, mix: 0.5 }]], 0.25, 0.1)],
  stade: ['Stade', 'Refrain qui remplit la salle', V({}, { force: 85, width: 0.8, harmony: 0.45 }, [...vox(), ['width', { w: 1.5 }]], 0.45, 0.25)],
  adlib: ['Ad-libs', 'Derrière, large, avec écho', V({}, { force: 90, width: 0.9 }, [['eq', { f1: 280, f6: 9000 }], ['comp', { thr: -30, ratio: 6 }], ['width', { w: 1.7 }]], 0.3, 0.45)],
};
export const MASTER = {
  neutre: ['Neutre', [], -12], rap: ['Rap fort', [['eq', { f1: 28, g2: 1, f2: 80, f3: 300, g3: -1, f5: 10000, g5: 1.5 }], ['comp', { thr: -16, ratio: 2, att: 0.02, rel: 0.2, gain: 0 }], ['sat', { drive: 3, mix: 0.25 }]], -8.5],
  stream: ['Spotify, YouTube', [['eq', { f1: 25, g5: 1 }], ['comp', { thr: -14, ratio: 1.8, att: 0.03, rel: 0.25 }]], -13],
  chaud: ['Chaud, vinyle', [['eq', { f1: 30, g2: 2, f5: 9000, g5: -2 }], ['sat', { drive: 7, mix: 0.45 }]], -11],
  large: ['Large et brillant', [['eq', { f1: 28, g4: 1, g5: 3 }], ['width', { w: 1.35 }], ['comp', { thr: -16, ratio: 2, att: 0.02 }]], -10],
};
export const mk = (list) => list.map(([t, p]) => newFx(t, p));
