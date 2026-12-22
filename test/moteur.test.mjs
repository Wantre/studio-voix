import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chante } from './voix-synthese.mjs';
import { FFT, hz2midi, median, quantile, lufs, midi2hz, encodeWav, decodeWav, peak, db, rng, resample, mean } from '../web/dsp/core.js';
import { trackPitch } from '../web/dsp/pitch.js';
import { chooseNotes, tunedCurve, pitchMarks, psola, forceToTune, scaleSet } from '../web/dsp/tune.js';
import { bandSpectrum, BANDS, analyzeBeat, voiceProfile, deriveSettings, Chroma, bestKeys, fitBeat, flSheet } from '../web/dsp/analyze.js';
import { prepareTake, tuneTake, renderMix, renderRaw, limiter, denoise } from '../web/dsp/mix.js';
import { makeBeat, STYLES } from '../web/dsp/beats.js';

const sr = 48000;
const key = { root: 9, mode: 'minor', tuning: 0 }; // La mineur
const MEL = [[57, -45, 'a'], [60, 38, 'o'], [62, -55, 'e', 1], [64, 42, 'a'], [62, 48, 'i'], [60, -40, 'a', 1], [59, 35, 'o'], [57, -30, 'a'], [55, 45, 'e', 1], [57, -48, 'a']];
const faux = () => chante(MEL.map(([midi, cents, vowel, s]) => ({ midi, cents, vowel, s, dur: 0.55 })), sr);
fs.mkdirSync('test/sorties', { recursive: true });
const save = (n, ...c) => fs.writeFileSync(`test/sorties/${n}.wav`, Buffer.from(encodeWav(c, sr)));
const inKey = (f0, k) => { const s = [...scaleSet(k)]; return [...f0].filter((f) => f > 0).map((f) => { const m = hz2midi(f) - (k.tuning || 0) / 100; return Math.min(...s.map((d) => Math.abs(((m - d + 18) % 12) - 6))) * 100; }); };

test('FFT aller-retour', () => {
  const r = rng(3), n = 1024, re = Float64Array.from({ length: n }, () => r() - 0.5), im = new Float64Array(n), o = re.slice();
  const f = FFT.get(n); f.transform(re, im); f.transform(re, im, true);
  assert.ok(Math.max(...re.map((v, i) => Math.abs(v - o[i]))) < 1e-12);
});

test('LUFS : un sinus 1 kHz à -20 dBFS stéréo vaut -20 LUFS (±0,2)', () => {
  const x = Float32Array.from({ length: sr * 5 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 997 * i) / sr));
  const l = lufs([x, x], sr);
  assert.ok(Math.abs(l + 20) < 0.2, `LUFS ${l}`);
});

test('WAV 24 bits aller-retour', () => {
  const x = Float32Array.from({ length: 500 }, (_, i) => Math.sin(i / 9) * 0.8);
  const d = decodeWav(encodeWav([x], sr));
  assert.equal(d.sr, sr);
  assert.ok(Math.max(...d.chs[0].map((v, i) => Math.abs(v - x[i]))) < 1e-6);
});

test('suivi de hauteur : < 10 cents d’erreur, aucun saut d’octave', () => {
  const v = faux(), t = trackPitch(v.x, sr);
  const e = [];
  let miss = 0, tot = 0;
  for (let i = 0; i < t.f0.length; i++) {
    const ref = v.f0[Math.round(i * t.hop * sr)];
    if (!ref) continue;
    tot++;
    if (!t.f0[i]) { miss++; continue; }
    e.push(Math.abs(hz2midi(t.f0[i]) - hz2midi(ref)) * 100);
  }
  console.log(`   erreur médiane ${median(e).toFixed(1)} c, p95 ${quantile(e, 0.95).toFixed(1)} c, manqué ${((100 * miss) / tot).toFixed(1)} %`);
  assert.ok(median(e) < 10 && quantile(e, 0.98) < 100 && miss / tot < 0.12);
});

for (const [nom, lo] of [['voix grave', -12], ['voix haute', 10]]) test(`suivi de hauteur : ${nom}`, () => {
  const v = chante(MEL.map(([m, cents, vowel]) => ({ midi: m + lo, cents, vowel, dur: 0.5 })), sr, { seed: 5 });
  const t = trackPitch(v.x, sr), e = [];
  for (let i = 0; i < t.f0.length; i++) { const ref = v.f0[Math.round(i * t.hop * sr)]; if (ref && t.f0[i]) e.push(Math.abs(hz2midi(t.f0[i]) - hz2midi(ref)) * 100); }
  console.log(`   médiane ${median(e).toFixed(1)} c, p98 ${quantile(e, 0.98).toFixed(1)} c`);
  assert.ok(quantile(e, 0.98) < 100);
});

test('autotune franc : la voix fausse retombe sur les bonnes notes', () => {
  const v = faux(), t = trackPitch(v.x, sr), c = chooseNotes(t, key);
  const wrong = [];
  for (const s of v.segs) { const a = Math.round((s.a + 0.12) / t.hop), b = Math.round((s.b - 0.05) / t.hop); const m = median([...c.notes.subarray(a, b)].filter(Boolean)); if (m !== s.midi) wrong.push([s.midi, s.cents, m]); }
  console.log('   notes mal choisies sans prod :', wrong.length, 'sur', v.segs.length);
  const y = psola(v.x, t, pitchMarks(v.x, t), tunedCurve(t, c, key, forceToTune(95)));
  save('faux', v.x); save('faux-tune95', y);
  const before = inKey(t.f0, key), after = inKey(trackPitch(y, sr).f0, key);
  console.log(`   écart à la gamme : ${median(before).toFixed(0)} → ${median(after).toFixed(1)} cents (p90 ${quantile(after, 0.9).toFixed(0)})`);
  assert.ok(wrong.length <= 1);
  assert.ok(median(after) < 5 && quantile(after, 0.9) < 20);
});

test('le timbre est conservé (formants) même après +2 demi-tons', () => {
  // Glissando large : les harmoniques balaient tout, le spectre moyen montre alors le vrai timbre.
  const v = chante([{ midi: 52, cents: 0, vowel: 'a', dur: 4 }], sr, { vibrato: 0, drift: 400 });
  const t = trackPitch(v.x, sr), m = pitchMarks(v.x, t);
  const up = psola(v.x, t, m, t.f0.map((f) => f * Math.pow(2, 2 / 12)));
  const a = bandSpectrum(v.x, sr), b = bandSpectrum(up, sr);
  const chip = bandSpectrum(resample(v.x, Math.pow(2, 2 / 12)), sr); // transposition naïve, pour comparer
  const i0 = BANDS.indexOf(500), i1 = BANDS.indexOf(4000);
  const ecart = (q) => { const d = []; for (let i = i0; i <= i1; i++) d.push(q[i] - a[i]); const off = mean(d); return [mean(d.map((x) => Math.abs(x - off))), off]; };
  const [dev, off] = ecart(b), [naif] = ecart(chip);
  console.log(`   écart de timbre ${dev.toFixed(1)} dB (transposition naïve : ${naif.toFixed(1)} dB), niveau ${off.toFixed(1)} dB`);
  assert.ok(dev < 1.5 && dev < naif / 2 && Math.abs(off) < 2.5);
});

test('sans correction, la resynthèse est quasi transparente', () => {
  const v = faux(), t = trackPitch(v.x, sr);
  const y = psola(v.x, t, pitchMarks(v.x, t), t.f0);
  const a = bandSpectrum(v.x, sr), b = bandSpectrum(y, sr);
  const d = a.map((q, i) => b[i] - q).slice(3);
  console.log('   écarts dB/bande', d.map((q) => q.toFixed(1)).join(' '));
  assert.ok(Math.max(...d.map(Math.abs)) < 2.5);
});

test('prods : tonalité et tempo retrouvés dans toutes les tonalités testées', () => {
  let ok = 0, n = 0, tp = 0;
  const same = (a, b) => [...scaleSet(a)].sort().join() === [...scaleSet({ ...b, mode: b.mode === 'harmonic' ? 'minor' : b.mode })].sort().join();
  for (const st of Object.keys(STYLES)) for (const root of [1, 5, 8]) {
    const b = makeBeat(st, { root, mode: 'minor' }, sr);
    const a = analyzeBeat(b.L, b.R, sr);
    n++;
    const good = same(b.key, a.key); if (good) ok++;
    const ratio = a.bpm / b.bpm; const tg = [0.5, 1, 2].some((k) => Math.abs(ratio - k) < 0.01); if (tg) tp++;
    console.log(`   ${st} ${root}: ${a.key.root}${a.key.mode} sûr ${a.sure.toFixed(2)} ${good ? 'ok' : 'NON'} | ${a.bpm} bpm / ${b.bpm} ${tg ? 'ok' : 'NON'} | ${a.lufs} LUFS crête ${db(Math.max(peak(b.L), peak(b.R))).toFixed(1)} accord ${a.key.tuning}c`);
    if (root === 5) save('prod-' + st, b.L, b.R);
  }
  assert.ok(ok === n && tp === n, `${ok}/${n} tonalités, ${tp}/${n} tempos`);
});

test('prod désaccordée de 30 cents : accordage retrouvé', () => {
  const b = makeBeat('melo', { root: 4, mode: 'minor' }, sr);
  const k = Math.pow(2, 30 / 1200);
  const a = analyzeBeat(resample(b.L, k), resample(b.R, k), sr);
  console.log('   accordage', a.key.tuning);
  assert.ok(Math.abs(a.key.tuning - 30) < 8);
});

test('chaîne complète : mix propre, sans saturation, voix audible', () => {
  const b = makeBeat('melo', { root: 9, mode: 'minor' }, sr);
  const a = analyzeBeat(b.L, b.R, sr), chroma = new Chroma(a.chroma);
  const v = chante([...MEL, ...MEL].map(([midi, cents, vowel, s]) => ({ midi, cents, vowel, s, dur: 0.4 })), sr, { noise: 0.004 });
  const noise = Float32Array.from({ length: sr * 2 }, ((r) => () => (r() - 0.5) * 0.004)(rng(8)));
  const prof = voiceProfile({ silence: noise, chante: v.x, rap: v.x, parle: v.x, tenue: v.x, sirene: v.x }, sr);
  const s = { ...deriveSettings(prof), harmony: 0.4 };
  const t0 = performance.now();
  const p = prepareTake(v.x, sr, noise, s.denoise);
  const t1 = performance.now();
  const tuned = tuneTake(p, key, chroma, s, 14);
  const t2 = performance.now();
  const m = renderMix({ takes: [{ tuned, start: 14, role: 'main' }], beat: b, s, bpm: b.bpm, sr });
  const t3 = performance.now();
  console.log(`   prépa ${(t1 - t0).toFixed(0)} ms, autotune ${(t2 - t1).toFixed(0)} ms, mix ${(t3 - t2).toFixed(0)} ms (${(m.L.length / sr).toFixed(0)} s de son)`);
  console.log(`   ${m.lufs.toFixed(1)} LUFS, crête ${db(peak(m.L)).toFixed(2)} dB, limiteur ${m.maxGr.toFixed(1)} dB, réglages`, JSON.stringify({ force: s.force, eq: s.eq, deess: s.deess, comp: s.comp, denoise: s.denoise }));
  save('mix', m.L, m.R); save('mix-voix', m.vL, m.vR);
  const raw = renderRaw({ takes: [{ x: v.x, start: 14 }], beat: b, sr, n: m.L.length }); save('mix-brut', raw.L, raw.R);
  assert.ok(peak(m.L) <= 0.892 && Math.abs(m.lufs + 10.5) < 1.5);
  assert.ok(![...m.L].some(Number.isNaN));
  assert.ok(flSheet(s, key, 140, prof).length === 6);
});

test('débruitage : le souffle baisse, la voix reste', () => {
  const r = rng(12), noise = Float32Array.from({ length: sr * 2 }, () => (r() - 0.5) * 0.02);
  const v = chante([{ midi: 55, cents: 0, vowel: 'a', dur: 1 }], sr, { noise: 0 }).x;
  const x = v.map((q) => q + (r() - 0.5) * 0.02);
  const y = denoise(x, noise, sr, 1);
  const lv = (z, a, b) => db(Math.sqrt(mean([...z.subarray(a * sr, b * sr)].map((q) => q * q))));
  console.log(`   silence ${lv(x, 0.02, 0.25).toFixed(1)} → ${lv(y, 0.02, 0.25).toFixed(1)} dB, voix ${lv(x, 0.5, 1).toFixed(1)} → ${lv(y, 0.5, 1).toFixed(1)} dB`);
  assert.ok(lv(x, 0.02, 0.25) - lv(y, 0.02, 0.25) > 8 && Math.abs(lv(x, 0.5, 1) - lv(y, 0.5, 1)) < 1);
});

test('profil : justesse et tonalités conseillées cohérentes', () => {
  const targets = [], notes = [];
  let t = 0.3;
  [[50, 60], [52, -70], [53, 50], [55, 80], [57, -65]].forEach(([m, c]) => { notes.push({ midi: m, cents: c, vowel: 'a', dur: 1 }); targets.push({ midi: m + 12, t0: t, t1: t + 1 }); t += 1.09; });
  const rep = chante(notes, sr, { drift: 5, vibrato: 5 });
  const p = voiceProfile({ repete: { x: rep.x, targets }, chante: rep.x, parle: rep.x, rap: rep.x, tenue: rep.x, sirene: rep.x }, sr);
  console.log('   justesse', p.accuracy, p.perNote.join(' '), 'centre', p.center.toFixed(1), 'top', p.bestKeys.slice(0, 3).map((k) => k.root).join(','));
  assert.ok(Math.abs(p.accuracy - 65) < 12);
  assert.equal(fitBeat({ root: p.bestKeys[0].root, mode: 'minor' }, p).fit, 'top');
});
