// "Is the sound really processed?": status of the chain, and which outputs the generated config covers (each exactly once).
import { test, ok, eq, suite, done } from './harness.mjs';
import { defaultState } from '../web/js/state.js';
import { genConfig } from '../web/js/eapo.js';
import { activeCommands, activeLines, chainStatus, foreignLines } from '../web/js/health.js';
import { rank } from '../web/js/finder.js';
import { configProblems } from './cfgvalidate.mjs';

const A = '{aaaa}', B = '{bbbb}', C = '{cccc}';
const dev = (guid, o = {}) => ({ guid, name: 'Speakers', iface: 'Card', eapo: true, ...o });
const base = (o = {}) => ({ eapo: { ok: true, err: '' }, sys: { eapoFound: true }, devices: [dev(A), dev(B)], defDev: A, config: `Device: ${A}\nChannel: L R\nPreamp: -3 dB\n`, ...o });
const code = o => chainStatus(base(o)).code;

suite('chain status');
test('every reason the sound is not processed has its own answer', () => {
  eq(code(), 'ok'); eq(chainStatus(base()).level, 'ok');
  eq(code({ sys: { eapoFound: false } }), 'no-eapo');
  eq(code({ eapo: { ok: false, err: 'no-eapo' } }), 'no-eapo');
  eq(code({ eapo: { ok: false, err: 'permission' } }), 'permission');
  eq(code({ eapo: { ok: false, err: 'disk' } }), 'write');
  eq(code({ devices: [dev(A, { eapo: false })] }), 'device');
  eq(code({ devices: [dev(A, { fxoff: true })] }), 'fxoff');
  eq(code({ devices: [dev(A, { pend: true })] }), 'reboot');
  eq(code({ bypass: true }), 'bypass');
  eq(code({ profileOff: true }), 'profile-off');
  eq(code({ config: '' }), 'idle');
  eq(code({ defDev: B }), 'idle');          // the config only has a block for the other output
  eq(code({ devices: [] }), 'wait');
});
test('a missing Equalizer APO on the output wins over the bypass', () => eq(code({ bypass: true, devices: [dev(A, { eapo: false })] }), 'device'));

suite('active lines');
test('Device blocks: all, list, other device; 0 dB preamp is nothing', () => {
  eq(activeLines('Preamp: -2 dB', A), 1);
  eq(activeLines(`Device: ${B}; ${A}\nFilter: ON PK Fc 100 Hz Gain 1 dB Q 1`, A), 1);
  eq(activeLines(`Device: ${B}\nFilter: ON PK Fc 100 Hz Gain 1 dB Q 1\nDevice: all\nChannel: all`, A), 0);
  eq(activeLines('Device: all\nPreamp: 0 dB', A), 0);
});
test('foreign config.txt lines', () => {
  eq(foreignLines('# x\r\nInclude: fono_console.txt\r\n'), []);
  eq(foreignLines('Preamp: -6 dB\nInclude: example.txt\nInclude: fono_console.txt').length, 2);
});

suite('coverage of the outputs');
const count = (txt, guid) => { let on = true, n = 0; for (const l of txt.split('\n')) { const m = /^Device: (.*)$/.exec(l); if (m) on = m[1].split('; ').some(p => p === 'all' || p === guid); else if (on && l.startsWith('# --- FX')) n++; } return n; };
const st = f => { const s = defaultState(); s.fx.bass = 3; f?.(s); return s; };
const prof = { name: 'x', enabled: true, eqOn: true, fx: true, bass: 0, treble: 0, autoeq: null, crossfeed: { on: false } };
test('every output gets the effects exactly once', () => {
  const cases = {
    'nothing chosen': () => {},
    'nothing chosen, one headphone profile': s => { s.hp.profiles[B] = prof; },
    'speakers chosen': s => { s.dev.spark = A; },
    'speakers chosen + profile': s => { s.dev.spark = A; s.hp.profiles[B] = prof; },
    'multichannel + DAC': s => { s.room.layout = '4.0'; s.room.mode = 'quadA'; s.dev.cm = A; s.dev.spark = B; },
    'DAC on headphones without a stored profile': s => { s.dev.spark = A; s.dev.sparkLoad = 'headphones'; },
  };
  for (const [name, f] of Object.entries(cases)) {
    const t = genConfig(st(f), { devices: [A, B, C] }); ok(!configProblems(t, name).length, name);
    for (const g of [A, B, C]) eq(count(t, g), 1, `${name}: ${g}`);
  }
});
test('a switched-off headphone profile really is untouched', () => { const t = genConfig(st(s => { s.hp.profiles[B] = { ...prof, enabled: false }; }), { devices: [A, B] }); eq(activeLines(t, B), 0); ok(activeLines(t, A) > 0); });
test('room correction stays on the speakers', () => {
  const t = genConfig(st(s => { s.dev.spark = A; s.room.ch.FL.corr = { name: 'c', filters: [{ type: 'PK', fc: 50, gain: -8, q: 7 }] }; }), { devices: [A, B] });
  ok(t.split('Device: ').find(b => b.startsWith(A)).includes('# correction')); ok(!t.split('Device: ').find(b => b.startsWith(B)).includes('# correction'));
});
test('headphones on the DAC never get the room correction', () => { const t = genConfig(st(s => { s.dev.spark = A; s.dev.sparkLoad = 'headphones'; }), { devices: [A] }); ok(!t.includes('# --- room')); });
test('a strange device id cannot break out of its line', () => { const t = genConfig(st(), { devices: [A, 'x\nPreamp: 20 dB', '{a b}'] }); ok(!t.includes('20 dB') && !t.includes('{a b}')); });
test('the commands in effect: only this device, no comments, no neutral preamp', () => {
  const t = `# c\nDevice: ${A}\nPreamp: -3 dB\nChannel: L\nFilter: ON PK Fc 100 Hz Gain 1 dB Q 1\nDevice: ${B}\nPreamp: -9 dB`;
  eq(activeCommands(t, A).join('|'), 'Preamp: -3 dB|Filter: ON PK Fc 100 Hz Gain 1 dB Q 1');
});
test('find a control: exact names first, every word must match, empty query lists the pages', () => {
  const ix = [{ t: '重低音', page: 'room', w: 3, keys: '重低音 房間' }, { t: '低音', page: 'fx', w: 2, keys: '低音 音色 tone 音效' }, { t: '音效', page: 'fx', w: 4, keys: '音效 effect' }];
  eq(rank(ix, '低音').map(x => x.t).join(), '低音,重低音'); eq(rank(ix, '低音 音效').length, 1); eq(rank(ix, 'TONE')[0].t, '低音'); eq(rank(ix, 'zzz').length, 0); eq(rank(ix, ' ')[0].t, '音效');
});
done('health');
