// Safety net around "apply the calibration": what Fono writes to Equalizer APO keeps working when Fono is closed (Equalizer APO is a
// Windows audio plug-in that runs all the time), so a correction computed from a bad measurement must be easy to see, undo and bypass.
//   snapshotRoom()  the room settings a calibration can change, taken before it is applied
//   restoreRoom()   put them back
//   fitError()      how far a curve is from the calibration target inside the correction range (dB, peaks weigh more than dips,
//                   the same weighting as autoEQ's cost), with each curve normalised to its own 200-1500 Hz level so a gain change
//                   does not count as an error
//   verifyVerdict() compare the verification run with the measurement the correction was computed from
// Pure, no DOM.
import { smooth, interpCurve } from './dsp.js';
import { bandLevel } from './measure.js';

const KEYS = ['gain', 'delay', 'invert', 'corr'];

export function snapshotRoom(room, keys) {
  const ch = {};
  for (const k of keys) { const c = room.ch?.[k]; if (c) ch[k] = Object.fromEntries(KEYS.map(x => [x, x === 'corr' ? (c.corr ? JSON.parse(JSON.stringify(c.corr)) : null) : c[x]])); }
  return { when: new Date().toISOString(), correction: !!room.correction, ch, subAlign: room.sub?.align ? JSON.parse(JSON.stringify(room.sub.align)) : null };
}

export function restoreRoom(room, snap) {
  if (!snap) return false;
  room.correction = snap.correction;
  for (const [k, v] of Object.entries(snap.ch || {})) if (room.ch[k]) Object.assign(room.ch[k], v);
  if (room.sub) room.sub.align = snap.subAlign;
  return true;
}

/**
 * Error of `curve` against the target shape of autoEQ (target(f) - ref), on a 1/24-octave grid from lo to hi.
 * targetRel: f => dB relative to the reference level (0 at the reference band). Returns RMS dB, or NaN without data.
 */
export function fitError(curve, targetRel, lo, hi) {
  if (!curve?.f?.length || !(hi > lo)) return NaN;
  const sm = smooth(curve, 12), ref = bandLevel(sm, 200, 1500);
  let c = 0, n = 0;
  for (let f = lo; f <= hi; f *= Math.pow(2, 1 / 24)) {
    const e = interpCurve(sm, f) - ref - targetRel(f);
    c += e > 0 ? e * e : 0.35 * e * e; n++;
  }
  return n ? Math.sqrt(c / n) : NaN;
}

export const VERIFY_TOL = 0.5;   // dB: the verification may be this much worse than the prediction's starting point before it counts as failed

/**
 * per channel: {before, after} fitError values. Failed = a channel got worse than before (by more than VERIFY_TOL).
 * Returns {ok, worse: [keys], rows: [{k, before, after}]}.
 */
export function verifyVerdict(per) {
  const rows = Object.entries(per).filter(([, v]) => Number.isFinite(v.before) && Number.isFinite(v.after)).map(([k, v]) => ({ k, ...v }));
  const worse = rows.filter(r => r.after > r.before + VERIFY_TOL).map(r => r.k);
  return { ok: rows.length > 0 && worse.length === 0, worse, rows };
}
