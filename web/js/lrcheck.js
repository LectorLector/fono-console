// Left / right checks on the one-click calibration results, with a confidence so a room measurement never claims what it can't back up:
//   polarityOf()      polarity of one speaker from the woofer band of its direct sound (+1 / -1 / 0 = can't tell)
//   relativePolarity() do two speakers of a pair have the same polarity? (correlation of their direct sound)
//   balanceOf()       level difference of a pair (500-2000 Hz) and a plain verdict
//   sameSpeaker()     were both runs really the same speaker? (the measurement routing did not happen, e.g. Equalizer APO not active)
// Pure maths, no DOM. Measurements are {ir, sr, irPeak} as produced by measure.js (irPeak = index of the broadband main peak).
//
// Why not the sign of the biggest peak (measure.js `polarity`): in a passive two-way speaker the tweeter is often wired in reverse
// on purpose (2nd-order crossovers), and at the listening seat the biggest spike can be the tweeter, the woofer or a reflection.
// Its sign flips with the mic position, so it says nothing about the wiring. The woofer band (below ~1 kHz) moves the air forward
// for a positive signal in every normal speaker, so its first lobe is the one to read; when the lobes on both sides are about
// as big, the answer is "can't tell".
import { smooth } from './dsp.js';

export const POL_FC = 1000;        // Hz: woofer band used for polarity
export const POL_CONF = 2;         // the main lobe must be at least this many times the strongest opposite lobe nearby
export const REL_MIN = 0.6;        // |correlation| needed to call the L/R polarity same / opposite
export const BAL = [0.75, 1.5];    // dB: balanced below the first, slightly off below the second, else unbalanced (as diagnose.js TH.levelDb)
export const SAME_RMS = 0.6;       // dB: two runs whose 200-2000 Hz curves differ less than this (shape) came from one speaker

/** Zero-phase 2nd-order Butterworth low-pass (forward + backward, so lobes stay where they are). */
function lowpass(x, sr, fc) {
  const w0 = 2 * Math.PI * fc / sr, c = Math.cos(w0), al = Math.sin(w0) / (2 * Math.SQRT1_2), a0 = 1 + al;
  const b0 = (1 - c) / 2 / a0, b1 = (1 - c) / a0, b2 = b0, a1 = -2 * c / a0, a2 = (1 - al) / a0;
  const run = v => { const y = new Float64Array(v.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < v.length; i++) { const o = b0 * v[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v[i]; y2 = y1; y1 = o; y[i] = o; } return y; };
  const f = run(x); f.reverse(); const b = run(f); b.reverse(); return b;
}

/** The woofer-band direct sound of a measurement: low-passed IR from 0 to irPeak + 25 ms, and where the direct sound is. */
function lfDirect(m, fc = POL_FC) {
  const sr = m.sr, pk = Math.max(0, m.irPeak | 0), n = Math.min(m.ir.length, pk + Math.round(0.025 * sr));
  return { y: lowpass(Float64Array.from(m.ir.subarray ? m.ir.subarray(0, n) : m.ir.slice(0, n)), sr, fc), pk, sr };
}

/**
 * Polarity of one speaker. Looks at the low-passed IR from 1.5 ms before to 2 ms after the broadband main peak (the direct sound;
 * the first reflection off the floor or a desk usually comes later), takes the first strong lobe (the direct sound) and compares it
 * with the biggest lobe of the opposite sign in the same window. Returns {sign: +1 | -1 | 0, conf} (sign 0 = can't tell, conf = main / opposite lobe).
 */
export function polarityOf(m, { fc = POL_FC, conf: need = POL_CONF } = {}) {
  if (!m?.ir?.length || !(m.sr >= 8000)) return { sign: 0, conf: 0 };
  const { y, pk, sr } = lfDirect(m, fc), a = Math.max(0, pk - Math.round(0.0015 * sr)), b = Math.min(y.length, pk + Math.round(0.002 * sr));
  let mx = 0; for (let i = a; i < b; i++) mx = Math.max(mx, Math.abs(y[i]));
  // the direct sound comes first: the earliest lobe that reaches 60 % of the biggest one (a later, bigger lobe is a reflection)
  let mi = a; while (mi < b - 1 && Math.abs(y[mi]) < 0.6 * mx) mi++;
  while (mi < b - 1 && Math.sign(y[mi + 1]) === Math.sign(y[mi]) && Math.abs(y[mi + 1]) >= Math.abs(y[mi])) mi++;
  const s = Math.sign(y[mi]) || 1; let opp = 0;
  for (let i = a; i < b; i++) if (Math.sign(y[i]) === -s) opp = Math.max(opp, Math.abs(y[i]));
  const conf = opp > 0 ? Math.abs(y[mi]) / opp : Infinity;
  return { sign: conf >= need ? s : 0, conf: Math.round(Math.min(conf, 99) * 100) / 100 };
}

/**
 * Same or opposite polarity of two speakers (normally the same model): normalised cross-correlation of their woofer-band direct
 * sound (1 ms before to 3 ms after the main peak), over lags up to +-1 ms. Returns {sign: +1 same | -1 opposite | 0 can't tell, r}.
 */
export function relativePolarity(a, b, { fc = POL_FC } = {}) {
  if (!a?.ir?.length || !b?.ir?.length || a.sr !== b.sr) return { sign: 0, r: 0 };
  const A = lfDirect(a, fc), B = lfDirect(b, fc), sr = a.sr, pre = Math.round(0.001 * sr), len = Math.round(0.004 * sr), L = Math.round(0.001 * sr);
  const seg = (o, s) => { const v = new Float64Array(len); for (let i = 0; i < len; i++) { const j = s + i; v[i] = j >= 0 && j < o.y.length ? o.y[j] : 0; } return v; };
  const x = seg(A, A.pk - pre), ex = Math.sqrt(x.reduce((p, v) => p + v * v, 0));
  let best = 0;
  for (let l = -L; l <= L; l++) {
    const y = seg(B, B.pk - pre + l), ey = Math.sqrt(y.reduce((p, v) => p + v * v, 0));
    if (!(ex > 0 && ey > 0)) continue;
    let s = 0; for (let i = 0; i < len; i++) s += x[i] * y[i];
    const r = s / (ex * ey); if (Math.abs(r) > Math.abs(best)) best = r;
  }
  return { sign: Math.abs(best) >= REL_MIN ? Math.sign(best) : 0, r: Math.round(best * 100) / 100 };
}

/** Level difference of a pair: levels in dB (500-2000 Hz median). diff = R - L; verdict 'ok' | 'slight' | 'off'; louder = 'L' | 'R' | ''. */
export function balanceOf(levelL, levelR) {
  if (!Number.isFinite(levelL) || !Number.isFinite(levelR)) return null;
  const diff = Math.round((levelR - levelL) * 10) / 10, d = Math.abs(diff);
  return { diff, verdict: d < BAL[0] ? 'ok' : d < BAL[1] ? 'slight' : 'off', louder: d < 0.05 ? '' : diff > 0 ? 'R' : 'L' };
}

/**
 * Did two runs measure the same speaker? Their 1/6-octave curves (level difference removed) are nearly identical both in the bass
 * (100-500 Hz, where a run repeats very well) and higher up (500-5000 Hz, where two speakers differ by every small asymmetry of the
 * room and the desk), and they arrived at the same time. Two real speakers differ by a few dB, a repeated run of one speaker by a few
 * tenths. A perfectly mirror-symmetric setup could still fool it, so the UI words it as "looks like", not as a fact.
 * Returns {same, rmsDb (the larger of the two bands), dtMs}.
 */
export function sameSpeaker(ca, cb, arrA = 0, arrB = 0) {
  const none = { same: false, rmsDb: NaN, dtMs: NaN };
  if (!ca?.f?.length || !cb?.f?.length) return none;
  const a = smooth(ca, 6), b = smooth(cb, 6);
  const at = (c, f) => { let i = 0; while (i < c.f.length - 2 && c.f[i + 1] < f) i++; const t = (f - c.f[i]) / ((c.f[i + 1] - c.f[i]) || 1); return c.db[i] + (c.db[i + 1] - c.db[i]) * Math.max(0, Math.min(1, t)); };
  const band = (lo, hi) => {
    const d = []; for (const [i, f] of a.f.entries()) if (f >= lo && f <= hi) d.push(a.db[i] - at(b, f));
    if (d.length < 6) return NaN;
    const m = d.reduce((p, v) => p + v, 0) / d.length; return Math.sqrt(d.reduce((p, v) => p + (v - m) ** 2, 0) / d.length);
  };
  const lo = band(100, 500), hi = band(500, 5000), dt = Math.abs((arrA || 0) - (arrB || 0));
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return none;
  const rms = Math.max(lo, hi);
  return { same: rms < SAME_RMS && dt < 0.05, rmsDb: Math.round(rms * 100) / 100, dtMs: Math.round(dt * 1000) / 1000 };
}

/**
 * The routing self-check of a measurement of FL: its timing beep and its sweep both come from FL, so its arrival is 0 by definition.
 * Anything else means the sweep or the beep came out of another speaker (the routing did not take effect). Returns true when suspicious.
 */
export const flArrivalOff = arrFL => Number.isFinite(arrFL) && Math.abs(arrFL) > 0.1;

// ---------------------------------------------------------------------------------------------------------------------------
// Distance and level of a pair, analysed together.
// The measurement only knows arrival DIFFERENCES: the timing chirp and the sweep both travel through the air, so the system
// latency and the absolute mic distance cancel out. A difference of dt ms = dt * 34.3 cm of path. Below DELAY_MIN_MS (about
// 3.4 cm, a few samples at 48 kHz, less than a head movement) a delay is not worth applying.
// A farther speaker is also quieter at the mic: point source, 20*log10((d + dd) / d). With the mic close to the speakers this
// part is large (3 cm at 50 cm = 0.5 dB), at 2 m it is small. What it does not explain is the speaker / placement itself.
export const SOUND_CM_PER_MS = 34.3;
export const DELAY_MIN_MS = 0.1;

/** Expected level change (dB, at the mic) of a speaker dCm farther than the other one, the nearer one at micM metres. */
export function distanceDb(dCm, micM) {
  if (!Number.isFinite(dCm) || !(micM > 0)) return 0;
  const d = micM * 100;
  return -20 * Math.log10((d + Math.abs(dCm)) / d) * Math.sign(dCm);
}

/**
 * One pair, a then b. levelA / levelB: 500-2000 Hz level (dB) at the mic; dtMs: arrival of b minus arrival of a; micM: mic distance.
 * Returns {cm: b farther by (negative = nearer), delay: needs a delay?, diff: measured b-a dB, distDb: what the distance explains,
 *          spkDb: the rest (speaker / placement), gain: needs a level correction?, cause: 'none' | 'distance' | 'speaker' | 'both'}.
 */
export function pairAnalysis({ levelA, levelB, dtMs, micM = 1 }) {
  const cm = Number.isFinite(dtMs) ? dtMs * SOUND_CM_PER_MS : NaN;
  const delay = Number.isFinite(dtMs) && Math.abs(dtMs) >= DELAY_MIN_MS;
  const diff = Number.isFinite(levelA) && Number.isFinite(levelB) ? levelB - levelA : NaN;
  const distDb = delay ? distanceDb(cm, micM) : 0;
  const spkDb = Number.isFinite(diff) ? diff - distDb : NaN;
  const gain = Number.isFinite(diff) && Math.abs(diff) >= BAL[0];
  const dBig = Math.abs(distDb) >= BAL[0] / 2, sBig = Math.abs(spkDb) >= BAL[0];
  const cause = !gain && !delay ? 'none' : dBig && sBig ? 'both' : dBig || (delay && !sBig) ? 'distance' : 'speaker';
  return { cm, delay, diff, distDb, spkDb, gain, cause };
}

/** Arrival times of the pairs with a difference below DELAY_MIN_MS set to their mean (so no delay is suggested for them). */
export function snapArrivals(t, pairs = [['FL', 'FR'], ['SL', 'SR']]) {
  const out = { ...t };
  for (const [a, b] of pairs) {
    if (Number.isFinite(out[a]) && Number.isFinite(out[b]) && Math.abs(out[a] - out[b]) < DELAY_MIN_MS) out[a] = out[b] = (out[a] + out[b]) / 2;
  }
  return out;
}
