// L/R checks of the one-click calibration: polarity with a confidence, same/opposite polarity of a pair, balance, "same speaker twice".
// Synthetic two-way speakers in a room: woofer (2nd-order high-pass 55 Hz, low-pass 2.8 kHz) plus a tweeter wired in reverse on purpose
// (usual with 2nd-order crossovers), so the biggest spike at the seat is often negative although the speaker is wired correctly.
import { test, ok, eq, near, suite, done } from './harness.mjs';
import { polarityOf, relativePolarity, balanceOf, sameSpeaker } from '../web/js/lrcheck.js';
import { irToCurve, peakIndex } from '../web/js/measure.js';

const SR = 48000;
function biquad(x, kind, fc, q) {
  const w0 = 2 * Math.PI * fc / SR, c = Math.cos(w0), al = Math.sin(w0) / (2 * q), a0 = 1 + al;
  const [b0, b1, b2] = kind === 'LP' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  const y = new Float64Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const o = (b0 * x[i] + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = o; y[i] = o; }
  return y;
}
// deterministic noise (no Math.random)
function noise(n, amp, seed) { let s = seed >>> 0; const v = new Float64Array(n); for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; v[i] = ((s / 4294967296) - 0.5) * 2 * amp; } return v; }
/** One speaker at the seat: direct sound + reflections [delayMs, gain]; wiring +1 / -1; tweeter level (linear). */
function speaker({ wiring = 1, refl = [[2.6, 0.55], [4.3, 0.45], [7.9, 0.35]], tw = 1.4, seed = 1, nAmp = 2e-4, d0 = 3 } = {}) {
  const n = Math.round(0.6 * SR), imp = new Float64Array(n); imp[Math.round(0.02 * SR)] = 1;
  const woof = biquad(biquad(imp, 'HP', 55, 0.707), 'LP', 2800, 0.5), twe = biquad(biquad(imp, 'HP', 2800, 0.5), 'HP', 900, 0.707);
  const one = woof.map((v, i) => v - tw * twe[i]);   // tweeter reversed by design
  const ir = new Float64Array(n);
  for (const [ms, g] of [[d0, 1], ...refl.map(([t, g]) => [d0 + t, g])]) { const s = Math.round(ms / 1000 * SR); for (let i = 0; i + s < n; i++) ir[i + s] += g * one[i]; }
  const nz = noise(n, nAmp, seed);
  for (let i = 0; i < n; i++) ir[i] = wiring * ir[i] + nz[i];
  const p = peakIndex(ir), pre = Math.round(0.005 * SR), st = Math.max(0, p.index - pre);
  const cut = Float32Array.from(ir.slice(st, st + Math.round(0.5 * SR)));
  return { ir: cut, sr: SR, irPeak: p.index - st, peakSign: p.sign };
}
const L = speaker({ seed: 3 }), R = speaker({ refl: [[3.4, 0.6], [5.1, 0.4], [9.6, 0.3]], seed: 7 }), Rrev = speaker({ wiring: -1, refl: [[3.4, 0.6], [5.1, 0.4], [9.6, 0.3]], seed: 7 });

suite('polarity');
test('the biggest spike of a correctly wired two-way speaker can be negative (why the old peak-sign check said 反相)', () => {
  console.log(`  peak sign L ${L.peakSign}, R ${R.peakSign}`);
  ok(L.peakSign < 0 && R.peakSign < 0, 'the synthetic speaker should show the old false alarm');
});
test('woofer-band polarity: correct wiring reads +1, reversed wiring -1, with a confidence', () => {
  const a = polarityOf(L), b = polarityOf(R), c = polarityOf(Rrev);
  console.log(`  L ${a.sign} (conf ${a.conf}), R ${b.sign} (conf ${b.conf}), R reversed ${c.sign} (conf ${c.conf})`);
  eq(a.sign, 1); eq(b.sign, 1); eq(c.sign, -1);
});
test('a strong reflection right after the direct sound makes it "can\'t tell", never a wrong answer', () => {
  for (const g of [0.9, 1.1, 1.4]) for (const t of [0.3, 0.6, 1.0]) {
    const m = speaker({ refl: [[t, -g]], seed: 11 }), p = polarityOf(m);
    ok(p.sign >= 0, `reflection ${t} ms x${-g}: said reversed (conf ${p.conf})`);
  }
});
test('noise only: can\'t tell, or at least no confident answer either way is required', () => {
  const n = Math.round(0.5 * SR), m = { ir: Float32Array.from(noise(n, 1, 5)), sr: SR, irPeak: 1000 };
  const p = polarityOf(m); ok(p.conf < 4, 'conf ' + p.conf);
});
test('missing data: sign 0', () => { eq(polarityOf(null).sign, 0); eq(polarityOf({ ir: [], sr: SR }).sign, 0); });

suite('L/R polarity');
test('same wiring: +1; one reversed: -1 (different reflections on each side)', () => {
  const s = relativePolarity(L, R), o = relativePolarity(L, Rrev);
  console.log(`  same r=${s.r}, opposite r=${o.r}`);
  eq(s.sign, 1); eq(o.sign, -1);
});

suite('balance');
test('verdicts and which side is louder', () => {
  eq(balanceOf(-20, -20.3), { diff: -0.3, verdict: 'ok', louder: 'L' });
  eq(balanceOf(-20, -19), { diff: 1, verdict: 'slight', louder: 'R' });
  eq(balanceOf(-20, -22.5).verdict, 'off');
  eq(balanceOf(-20, -20).louder, '');
  eq(balanceOf(NaN, 1), null);
});

suite('same speaker twice');
test('two runs of one speaker are flagged, two speakers are not', () => {
  const c = m => irToCurve(m.ir, m.sr, { peak: m.irPeak, windowMs: 300 });
  const again = speaker({ seed: 99 }), s1 = sameSpeaker(c(L), c(again), 0, 0), s2 = sameSpeaker(c(L), c(R), 0, 0.12), s3 = sameSpeaker(c(L), c(R), 0, 0);
  console.log(`  same speaker rms ${s1.rmsDb} dB; L vs R rms ${s2.rmsDb} dB`);
  ok(s1.same, 'same speaker not flagged'); ok(!s2.same, 'L/R flagged'); ok(!s3.same, 'L/R at equal distance flagged');
  ok(!sameSpeaker(c(L), c(again), 0, 0.3).same, 'different arrival = not the same run');
});
done('lrcheck.test.mjs');
