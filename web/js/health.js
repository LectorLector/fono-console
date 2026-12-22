// Is the sound really being processed? Pure functions (no DOM); tested in tests/health.test.mjs.
// "The config file was written" is not enough: Equalizer APO must also be installed on the output that plays now, be active
// (a restart after installing), and the config must hold something for that output.

/** Processing commands in an Equalizer APO config that apply to the output `guid`. */
export function activeCommands(text, guid) {
  const out = []; let on = true;
  for (const raw of String(text || '').split('\n')) {
    const l = raw.trim(); if (!l || l[0] === '#') continue;
    const d = /^Device:\s*(.*)$/i.exec(l);
    if (d) { on = d[1].split(';').some(p => { p = p.trim().toLowerCase(); return p === 'all' || (!!guid && p === String(guid).toLowerCase()); }); continue; }
    if (on && /^(Filter|Preamp|Copy|Delay|Convolution|GraphicEQ)\b/i.test(l) && !/^Preamp:\s*-?0(\.0+)?\s*dB$/i.test(l)) out.push(l);
  }
  return out;
}
export const activeLines = (text, guid) => activeCommands(text, guid).length;

/** Commands of the user's own in config.txt (anything besides comments and Fono's Include): they run on top of Fono's settings. */
export function foreignLines(configTxt) {
  return String(configTxt || '').replace(/^\ufeff/, '').split(/\r?\n/).map(l => l.trim())
    .filter(l => l && l[0] !== '#' && !/^Include:\s*fono_console\.txt$/i.test(l) && !/^Preamp:\s*-?0(\.0+)?\s*dB$/i.test(l));
}

export const deviceLabel = d => (d ? `${d.name || ''}${d.iface ? ' (' + d.iface + ')' : ''}`.trim() : '');

/**
 * x: { eapo: {ok, err}, sys, devices, defDev, bypass, profileOff, config } -> { code, level, dev }
 * level: 'ok' working | 'idle' ready but nothing to do | 'off' switched off by the user | 'warn' | 'bad' | '' not known yet
 */
export function chainStatus(x) {
  const e = x.eapo || {}, sys = x.sys || {}, dev = (x.devices || []).find(d => d.guid === x.defDev) || null;
  const r = (code, level) => ({ code, level, dev });
  if (e.err === 'no-eapo' || sys.eapoFound === false) return r('no-eapo', 'bad');
  if (e.err === 'permission') return r('permission', 'bad');
  if (e.ok === false) return r('write', 'bad');
  if (!dev || e.ok == null) return r('wait', '');
  if (dev.eapo === false) return r('device', 'bad');
  if (dev.fxoff) return r('fxoff', 'bad');
  if (dev.pend) return r('reboot', 'warn');
  if (x.bypass) return r('bypass', 'off');
  if (x.profileOff) return r('profile-off', 'off');
  return activeLines(x.config, x.defDev) ? r('ok', 'ok') : r('idle', 'idle');
}
