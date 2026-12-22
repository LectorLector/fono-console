// Play / pause that stays in step with the real player (Spotify, YouTube Music…).
// A press shows at once; the player answers a moment later, and reports sent before it did must not flip the button and the turntable back.
export const HOLD_MIN = 900, HOLD_MAX = 4000;

/** The user asked session `id` to be 'Playing' or 'Paused' at time `now` (ms). */
export const holdFor = (id, want, now) => ({ id, want, at: now });

/**
 * Merge a fresh report with a pending press. posOf(id) = position shown right now.
 * Returns { sessions, hold, failed }: hold is null once settled; failed = the player never followed, its own state is shown again.
 */
export function mergeMedia(sessions, hold, now, posOf = () => null) {
  if (!hold) return { sessions, hold: null, failed: false };
  const s = sessions.find(x => x.id === hold.id), age = now - hold.at;
  if (!s) return { sessions, hold: null, failed: false };   // the player was closed
  const same = (s.status === 'Playing') === (hold.want === 'Playing');
  if (same) return { sessions, hold: age < HOLD_MIN ? hold : null, failed: false };
  if (age >= HOLD_MAX) return { sessions, hold: null, failed: true };
  return { sessions: sessions.map(x => x === s ? { ...s, status: hold.want, pos: posOf(s.id) ?? s.pos } : x), hold, failed: false };
}

/**
 * Which player the turntable shows and controls. The user's own choice (pick) wins; then a music app that plays, then whatever plays;
 * with everything paused it stays on the one shown last, so play resumes what pause stopped. Windows' "current" player (cur) only
 * breaks ties: it can be a paused browser tab while Spotify plays.
 */
export function chooseSession(sessions, { pick = '', last = '', cur = '' } = {}, isMusic = () => false) {
  const by = (list, id) => list.find(s => s.id === id), best = list => by(list, last) || by(list, cur) || list[0];
  const playing = sessions.filter(s => s.status === 'Playing');
  return by(sessions, pick) || best(playing.filter(s => isMusic(s.id))) || best(playing)
    || by(sessions, last) || best(sessions.filter(s => isMusic(s.id))) || best(sessions) || null;
}
/** A choice made by hand ends when another player starts while the chosen one is silent. */
export function keepPick(pick, before, after) {
  if (!pick || after.find(s => s.id === pick)?.status === 'Playing') return pick;
  const was = id => before.find(s => s.id === id)?.status === 'Playing';
  return after.some(s => s.id !== pick && s.status === 'Playing' && !was(s.id)) ? '' : pick;
}
