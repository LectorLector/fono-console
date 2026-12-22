// Play / pause stays in step with the player: late reports do not flip the button, a player that never follows does.
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test, ok, eq, suite, done } from './harness.mjs';
import { HOLD_MAX, HOLD_MIN, holdFor, mergeMedia } from '../web/js/media.js';

const ses = (status, pos = 10) => [{ id: 'a', status, pos }, { id: 'b', status: 'Paused', pos: 3 }];

suite('play / pause');
test('without a press the report is shown as it is', () => {
  const r = mergeMedia(ses('Playing'), null, 0); eq(r.sessions[0].status, 'Playing'); eq(r.hold, null); eq(r.failed, false);
});
test('a report from before the press does not flip the state or the position back', () => {
  const r = mergeMedia(ses('Paused', 10), holdFor('a', 'Playing', 1000), 1300, () => 10.3);
  eq(r.sessions[0].status, 'Playing'); eq(r.sessions[0].pos, 10.3); ok(r.hold); eq(r.sessions[1].status, 'Paused');
});
test('settles once the player followed, but not on a leftover of a quick double press', () => {
  const h = holdFor('a', 'Paused', 0);
  ok(mergeMedia(ses('Paused'), h, HOLD_MIN - 1).hold, 'still held');
  eq(mergeMedia(ses('Playing'), h, HOLD_MIN - 1).sessions[0].status, 'Paused');
  const r = mergeMedia(ses('Paused'), h, HOLD_MIN); eq(r.hold, null); eq(r.failed, false);
});
test('a player that never follows shows its real state again and says so', () => {
  const r = mergeMedia(ses('Paused'), holdFor('a', 'Playing', 0), HOLD_MAX); eq(r.sessions[0].status, 'Paused'); eq(r.hold, null); eq(r.failed, true);
});
test('a press is dropped when the player closes; stopped counts as paused', () => {
  eq(mergeMedia([], holdFor('a', 'Playing', 0), 10).hold, null);
  eq(mergeMedia(ses('Stopped'), holdFor('a', 'Paused', 0), HOLD_MAX).failed, false);
});

suite('bridge script');
test('Bluetooth is never read on the thread that serves play / pause; the script is ASCII', () => {
  const s = readFileSync(new URL('../assets/bridge.ps1', import.meta.url), 'latin1');
  ok(!/[^\x00-\x7f]/.test(s), 'ASCII only');
  const loop = s.slice(s.indexOf('# ---', s.indexOf('function Handle-Command')));
  ok(/Start-BT/.test(loop) && !/Get-PnpDevice/.test(loop) && !/Poll-BT/.test(s));
  ok(/BeginInvoke/.test(s) && s.indexOf('Get-PnpDevice') > s.indexOf('$btScript = {') && s.lastIndexOf('Get-PnpDevice') < s.indexOf('function Start-BT'));
});

suite('scripts');
test('every UI module parses (a plain `node --check file.js` misses errors in modules)', () => {
  const dir = new URL('../web/js/', import.meta.url);
  for (const f of readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const r = spawnSync(process.execPath, ['--check', '--input-type=module', '-'], { input: readFileSync(new URL(f, dir)) });
    ok(r.status === 0, `${f}: ${String(r.stderr).split('\n').find(l => /Error/.test(l)) || 'does not parse'}`);
  }
});
done('media');
