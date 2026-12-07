// Shared UI helpers.
import { h } from './widgets.js';
import { t as tl } from './i18n.js';
import { add as logAdd } from './applog.js';
import { classifyInput, LOOPBACK_MSG, ARRAY_INTRO, ARRAY_STEPS, UNCAL_INTRO, UNCAL_STEPS } from './capture.js';
export { h };
export const $ = (sel, root = document) => root.querySelector(sel);
// ================================================================ utils
export const fmtTime = s => { if (!isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };
export const sgn = (v, d = 1) => (v > 0 ? '+' : '') + v.toFixed(d);
export const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let toastT;
export function toast(msg, bad = false) {
  try { logAdd('toast', msg, bad ? 'warn' : 'info'); } catch {}
  const t = $('#toast'); t.textContent = tl(msg); t.classList.toggle('bad', bad); t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200);
}
export async function api(path, opt = {}) {
  const r = await fetch(path, opt);
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(j?.error || r.statusText); e.status = r.status; e.body = j; throw e; }
  return j;
}
export const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

export function setupCanvas(c) {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, hh = c.clientHeight;
  if (!w || !hh) return null;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hh);
  return { g, w, h: hh };
}

/** Generic log-frequency graph. */
export function drawGraph(c, o) {
  const s = setupCanvas(c); if (!s) return;
  const { g, w, h: H } = s;
  const pad = { l: 40, r: 12, t: 10, b: 22, ...o.pad };
  const fmin = o.fmin || 20, fmax = o.fmax || 20000, dmin = o.dmin, dmax = o.dmax;
  const X = f => pad.l + (Math.log(f / fmin) / Math.log(fmax / fmin)) * (w - pad.l - pad.r);
  const Y = d => pad.t + (1 - (d - dmin) / (dmax - dmin)) * (H - pad.t - pad.b);
  g.font = '11px ' + css('--font-disp'); g.lineWidth = 1;
  const grid = css('--grid'), ink3 = css('--ink-3');
  g.strokeStyle = grid; g.fillStyle = ink3;
  if (o.bare) { g.strokeStyle = ink3; g.beginPath(); g.moveTo(pad.l, Y(0) + .5); g.lineTo(w - pad.r, Y(0) + .5); g.stroke(); }
  for (const f of o.bare ? [] : [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
    if (f < fmin || f > fmax) continue;
    g.beginPath(); g.moveTo(X(f) + .5, pad.t); g.lineTo(X(f) + .5, H - pad.b); g.stroke();
    g.textAlign = 'center'; g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), X(f), H - 6);
  }
  const step = o.dstep || 5;
  for (let d = Math.ceil(dmin / step) * step; d <= dmax && !o.bare; d += step) {
    g.strokeStyle = d === 0 && o.zero ? ink3 : grid;
    g.beginPath(); g.moveTo(pad.l, Y(d) + .5); g.lineTo(w - pad.r, Y(d) + .5); g.stroke();
    g.textAlign = 'right'; g.fillStyle = ink3; g.fillText((d > 0 && o.zero ? '+' : '') + d, pad.l - 6, Y(d) + 4);
  }
  for (const b of o.bands || []) { g.fillStyle = b.color; g.fillRect(X(b.f0), pad.t, X(b.f1) - X(b.f0), H - pad.t - pad.b); }
  for (const m of o.markers || []) {
    g.strokeStyle = m.color; g.setLineDash(m.dash || [3, 3]); g.beginPath(); g.moveTo(X(m.f) + .5, pad.t); g.lineTo(X(m.f) + .5, H - pad.b); g.stroke(); g.setLineDash([]);
    if (m.label) { g.fillStyle = m.color; g.textAlign = 'left'; g.fillText(m.label, X(m.f) + 3, pad.t + 11 + (m.row || 0) * 12); }
  }
  for (const cv of o.curves || []) {
    g.strokeStyle = cv.color; g.lineWidth = cv.width || 2; g.setLineDash(cv.dash || []);
    g.beginPath(); let started = false;
    for (let i = 0; i < cv.f.length; i++) {
      const f = cv.f[i]; if (f < fmin || f > fmax) continue;
      const y = Y(Math.max(dmin - 50, Math.min(dmax + 50, cv.db[i])));
      if (!started) { g.moveTo(X(f), y); started = true; } else g.lineTo(X(f), y);
    }
    g.stroke(); g.setLineDash([]);
    if (cv.fill) { g.lineTo(X(Math.min(fmax, cv.f[cv.f.length - 1])), Y(0)); g.lineTo(X(Math.max(fmin, cv.f[0])), Y(0)); g.closePath(); g.fillStyle = cv.fill; g.fill(); }
  }
  for (const pt of o.points || []) { g.fillStyle = pt.color; g.beginPath(); g.arc(X(pt.f), Y(pt.db), 3.5, 0, Math.PI * 2); g.fill(); }
  return { X, Y };
}

/** Advice under an input-device list: a loopback input cannot measure anything; an array / communications microphone needs Windows' processing turned off; any other microphone without a calibration file (cal false) gets the set-up tips. Always returns an element. */
export function inputAdvice(label, { id, cal = true } = {}) {
  const c = classifyInput(label), box = h('div', { class: 'in-advice', ...(id ? { id } : {}) });
  if (c.loopback) box.append(h('div', { class: 'banner bad', role: 'alert' }, LOOPBACK_MSG));
  else if (c.array) box.append(h('div', { class: 'banner warn' }, h('b', {}, ARRAY_INTRO), h('ol', { class: 'wiz-tips' }, ...ARRAY_STEPS.map(x => h('li', {}, x)))));
  else if (label && !cal) box.append(h('details', { class: 'banner info mic-tips', open: '' }, h('summary', {}, h('b', {}, UNCAL_INTRO)), h('ol', { class: 'wiz-tips' }, ...UNCAL_STEPS.map(x => h('li', {}, x)))));
  return box;
}

/**
 * In-app confirm / choice dialog (never window.confirm). Resolves with the chosen button's value, or null on Esc / click outside / Cancel.
 *   dialog({ title, body: string | Node, choices: [{ label, value, kind: 'primary' | 'danger' | '' }], cancel: '取消', input: { value, placeholder, max } })
 * With `input` it resolves {value: <choice value>, text} instead.
 */
export function dialog({ title = '', body = '', choices = [{ label: '好', value: true, kind: 'primary' }], cancel = '取消', input = null } = {}) {
  return new Promise(res => {
    const prev = document.activeElement;
    let field = null;
    const done = v => { card.remove(); document.removeEventListener('keydown', onKey, true); try { prev?.focus?.(); } catch {} res(v); };
    const pick = v => done(input ? (v === null ? null : { value: v, text: field.value.trim() }) : v);
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pick(null); }
      if (e.key === 'Enter' && input && e.target === field) { e.preventDefault(); const c = choices.find(x => x.kind === 'primary') || choices[0]; pick(c.value); }
      if (e.key === 'Tab') { const f = [...card.querySelectorAll('button,input')].filter(x => !x.disabled); if (!f.length) return; const i = f.indexOf(document.activeElement); const n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i + 1) % f.length; e.preventDefault(); f[n].focus(); }
    };
    if (input) field = h('input', { type: 'text', class: 'dlg-input', value: input.value || '', placeholder: input.placeholder || '', maxlength: input.max || 60, 'data-i18n-skip': '' });
    const btns = choices.map(c => h('button', { type: 'button', class: 'btn' + (c.kind ? ' ' + c.kind : ''), onclick: () => pick(c.value) }, c.label));
    const card = h('div', { class: 'modal on dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-card dlg-card' },
        h('div', { class: 'modal-head' }, h('div', {}, h('h2', {}, title))),
        h('div', { class: 'modal-body' }, typeof body === 'string' ? h('p', { class: 'dlg-text' }, body) : body, field || ''),
        h('div', { class: 'dlg-foot' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => pick(null) }, cancel), ...btns)));
    card.addEventListener('pointerdown', e => { if (e.target === card) pick(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(card);
    (field || btns.find(b => b.classList.contains('primary')) || btns[0] || card).focus();
    if (field) field.select();
  });
}
/** Trigger a browser download of text / bytes. */
export function saveFile(name, data, type = 'application/octet-stream') {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
