// "Find a control" prompt (Ctrl K): type a word, jump to the page, tab and panel that holds it.
// The index is read from the page itself each time it opens, so new panels are found without a list to maintain.
import { h, $ } from './ui.js';

let E, box = null;
const clean = s => (s || '').replace(/\s+/g, ' ').trim();
const norm = s => clean(s).toLowerCase();
const SOURCES = [['.panel > .ph h2', 3], ['.tab', 3], ['.tgl-text b', 2], ['.knob-label', 2], ['.field > span', 1], ['summary', 1], ['button.btn', 1]];

/** Off in this speaker layout or by a feature switch. Closed tabs and folded sections do count: the finder opens them. */
function off(el, page) {
  for (let n = el; n && n !== page; n = n.parentElement) if (!n.matches('.set-pane, .tabpane') && getComputedStyle(n).display === 'none') return true;
  return false;
}
export function buildIndex(root = document) {
  const out = [], seen = new Set();
  for (const page of root.querySelectorAll('.page')) {
    const id = page.id.replace(/^page-/, ''), rail = root.querySelector(`#rail button[data-page="${CSS.escape(id)}"]`);
    if (!rail || rail.classList.contains('hidden-feature')) continue;
    const pname = clean(rail.querySelector('b')?.textContent);
    out.push({ t: pname, path: '', page: id, el: null, w: 4, keys: norm(pname + ' ' + (rail.querySelector('small')?.textContent || '')) });
    for (const [sel, w] of SOURCES) for (const el of page.querySelectorAll(sel)) {
      if (el.closest('.hidden-feature, .dl-bar, [data-eapo-banner]')) continue;
      const t = clean(el.firstChild?.nodeType === 3 ? el.firstChild.textContent : el.textContent); if (t.length < 2 || t.length > 40) continue;
      const panel = el.closest('.panel'), pt = clean(panel?.querySelector(':scope > .ph h2')?.textContent), k = id + '|' + pt + '|' + t;
      if (seen.has(k) || off(el, page)) continue; seen.add(k);
      const extra = el.matches('h2') ? el.parentElement.querySelector('.en')?.textContent : el.parentElement?.querySelector('small')?.textContent;
      out.push({ t, path: pt && pt !== t ? `${pname} › ${pt}` : pname, page: id, el, w, keys: norm(`${t} ${extra || ''} ${pt} ${pname}`) });
    }
  }
  return out;
}
/** Every word must match; names that start with the query come first, then panels before single buttons. */
export function rank(index, query, max = 9) {
  const words = norm(query).split(' ').filter(Boolean); if (!words.length) return index.filter(x => x.w === 4);
  return index.filter(x => words.every(w => x.keys.includes(w)))
    .map(x => { const t = norm(x.t), q = words.join(' '); return { x, s: (t === q ? 100 : t.startsWith(q) ? 60 : t.includes(q) ? 40 : 0) + x.w * 3 - t.length / 10 + (['play', 'fx'].includes(x.page) ? 1 : 0) }; })
    .sort((a, b) => b.s - a.s).slice(0, max).map(r => r.x);
}
function jump(it) {
  close(); E.goto(it.page);
  if (!it.el) return;
  show(it.el);
  // some pages rebuild themselves right after they open (Settings re-reads the system): point at the new copy
  let el = it.el, n = 0;
  const watch = setInterval(() => {
    if (!el.isConnected) { const again = buildIndex().find(x => x.page === it.page && x.path === it.path && x.t === it.t); if (again) { el = again.el; show(el); } }
    if (++n >= 12) clearInterval(watch);
  }, 100);
}
function show(el) {
  const set = el.closest('.set-pane'), tp = el.closest('.tabpane');
  if (set?.hidden) $(`#page-settings .tab[data-t="${set.dataset.st}"]`)?.click();
  if (tp && !tp.classList.contains('on')) { const i = [...tp.parentElement.querySelectorAll('.tabpane')].indexOf(tp); document.querySelectorAll('#page-measure .tab')[i]?.click(); }
  for (let d = el.closest('details:not([open])'); d; d = d.parentElement.closest('details:not([open])')) d.open = true;
  if (el.classList.contains('tab')) el.click();
  requestAnimationFrame(() => {
    const m = el.matches('h2') ? el.closest('.panel') : el.closest('.tgl, .knob, .field') || el;
    m.scrollIntoView({ block: 'center' });
    m.classList.add('found'); setTimeout(() => m.classList.remove('found'), 1800);
    const f = m.matches('button, [tabindex]') ? m : m.querySelector('button, input, select, [tabindex="0"]'); f?.focus({ preventScroll: true });
  });
}
function close() { box?.remove(); box = null; }

export function openFinder() {
  if (box) { close(); return; }
  const index = buildIndex(); let hits = [], sel = 0;
  const input = h('input', { type: 'text', id: 'findInput', placeholder: '輸入功能名稱，例如 低音、延遲、備份', autocomplete: 'off', spellcheck: 'false', 'aria-label': '找功能', 'aria-controls': 'findList' });
  const list = h('div', { class: 'fd-list', id: 'findList', role: 'listbox' });
  const draw = () => {
    hits = rank(index, input.value); sel = Math.min(sel, Math.max(0, hits.length - 1)); list.innerHTML = '';
    hits.forEach((it, i) => list.append(h('button', { class: 'fd-hit' + (i === sel ? ' on' : ''), type: 'button', role: 'option', 'aria-selected': String(i === sel), tabindex: -1, onclick: () => jump(it) }, h('b', {}, it.t), h('small', {}, it.path))));
    if (!hits.length) list.append(h('p', { class: 'fd-none' }, '找不到這個功能。換個說法，或到「設定 > 進階」看功能模組有沒有開。'));
  };
  input.oninput = () => { sel = 0; draw(); };
  box = h('div', { class: 'modal on fd', id: 'finder', role: 'dialog', 'aria-modal': 'true', 'aria-label': '找功能' },
    h('div', { class: 'fd-card' }, h('div', { class: 'fd-in' }, h('i', { 'aria-hidden': 'true' }, '>'), input, h('kbd', {}, 'Esc')), list));
  box.addEventListener('pointerdown', e => { if (e.target === box) close(); });
  box.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { close(); $('#findBtn')?.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) sel = (sel + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; draw(); }
    else if (e.key === 'Enter' && hits[sel]) { e.preventDefault(); jump(hits[sel]); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); close(); }
  });
  document.body.append(box); draw(); input.focus();
}
export function initFinder(env) {
  E = env;
  document.addEventListener('keydown', e => {
    if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || document.querySelector('.modal.on:not(#finder), .dw-modal')) return;
    e.preventDefault(); openFinder();
  });
}
