// First-run setup wizard, three steps: what do you listen with -> is the sound really processed there -> what next.
// Everything else (music sources, look, modules) lives in Settings.
import { h, $, toast, api, post } from './ui.js';
import { keys } from './widgets.js';
import { startTour } from './tour.js';
import { layoutOf, layoutSubs } from './eapo.js';
import { deviceLabel, foreignLines } from './health.js';
import { getLang, t as tl } from './i18n.js';

let C;
const W = { step: 0, timer: 0, bundled: null, sig: '' };
const STEPS = [
  { id: 'listen', title: '你用什麼聽？' },
  { id: 'engine', title: '讓聲音經過 Fono' },
  { id: 'done', title: '完成' },
];

export function openSetup(ctx) {
  C = ctx; W.step = 0;
  let m = $('#setupModal');
  if (!m) { m = h('div', { class: 'modal', id: 'setupModal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '設定精靈' }); document.body.append(m); }
  m.classList.add('on');
  render();
}

function close(done) {
  clearInterval(W.timer);
  $('#setupModal')?.classList.remove('on');
  if (done) { C.S.ui.setupDone = true; C.saveState(); }
}

function render() {
  const m = $('#setupModal'); if (!m) return;
  clearInterval(W.timer);
  const cur = STEPS[W.step], body = h('div', { class: 'modal-body' });
  m.innerHTML = '';
  m.append(h('div', { class: 'modal-card' },
    h('div', { class: 'modal-head' },
      h('div', {}, h('small', {}, `設定精靈 · ${W.step + 1} / ${STEPS.length}`), h('h2', {}, cur.title)),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => close(false) }, '稍後再說')),
    body,
    h('div', { class: 'modal-foot' },
      W.step > 0 ? h('button', { class: 'btn', type: 'button', onclick: () => { W.step--; render(); } }, '上一步') : h('span'),
      cur.id === 'done'
        ? h('button', { class: 'btn primary big', type: 'button', id: 'setupStart', onclick: () => close(true) }, '開始使用')
        : h('button', { class: 'btn primary big', type: 'button', id: 'setupNext', onclick: () => { W.step++; render(); } }, '下一步'))));
  STEP_UI[cur.id](body);
}

// What to use: switches whole feature modules (Settings > Advanced has every one of them)
const GOALS = [
  { name: '曲庫', feats: ['lib'] }, { name: '混響', feats: ['reverb'] }, { name: '耳機調音', feats: ['hp'] },
  { name: 'FIR 相位校正', feats: ['fir'] }, { name: '進階量測（REW、底噪、模態）', feats: ['rew', 'noise', 'modes'], opt: true },
];
function goalKey(g) {
  const f = C.S.ui.features, on = () => (g.opt ? g.feats.every(k => f[k] === true) : g.feats.every(k => f[k] !== false));
  const b = h('button', { class: 'key' + (on() ? ' on' : ''), type: 'button', 'aria-pressed': String(on()) }, g.name);
  b.onclick = () => { const v = !on(); for (const k of g.feats) f[k] = v; if (layoutOf(C.S) === 'hp') f.hp = true; C.saveState(); C.applyFeatures(); b.classList.toggle('on', on()); b.setAttribute('aria-pressed', String(on())); };
  return b;
}

const row = (ok, title, sub, ...actions) => h('div', { class: 'setup-row' + (ok ? ' ok' : '') },
  h('i', { class: 'setup-led' }), h('div', {}, h('b', {}, title), sub ? h('small', {}, sub) : null), h('div', { class: 'setup-act' }, ...actions));
const btn = (label, fn, cls = '') => h('button', { class: 'btn ' + cls, type: 'button', onclick: fn }, label);

// Judged by what every device reports, never by brand: channel count (ch, from the Windows mix format), display audio,
// and whether the same USB device also records (inp: a microphone's headphone jack, or an audio interface).
const DEV_MULTI_NAME = /7\.1|5\.1|Multichannel|多聲道/i;   // only for an old bridge that does not report ch
const DEV_DISPLAY = /HDMI|DisplayPort|NVIDIA High Definition|AMD High Definition|Intel\(R\) Display|顯示器|Monitor/i;
const devText = d => `${d.iface || ''} ${d.name || ''}`;
const isMulti = d => (d.ch ? d.ch >= 4 : DEV_MULTI_NAME.test(devText(d)));
const isDisplay = d => DEV_DISPLAY.test(devText(d));

/** One pair of speakers plugs into any stereo output (dev.spark); subwoofers or a rear pair need a multichannel card (dev.cm). */
const speakerKey = lay => (lay === 'hp' ? '' : lay === '2.0' ? 'spark' : 'cm');
/** Suggest the output the speakers are on when none is chosen yet: what plays now, unless a multichannel card is needed. */
function suggestDevice() {
  const key = speakerKey(layoutOf(C.S)), devs = C.RT.devices || [], dv = C.S.dev;
  if (!key || dv[key] || !devs.length) return;
  const def = devs.find(d => d.guid === C.RT.defDev);
  const pick = key === 'spark' ? def
    : [def, ...devs].find(d => d && isMulti(d) && !isDisplay(d) && !d.inp) || devs.find(d => isMulti(d) && !isDisplay(d));   // a USB mic's headphone jack can be set to virtual 7.1: real multichannel cards first
  if (pick) { dv[key] = pick.guid; C.changed(); }
}
/** The output that has to be processed: the speakers, or whatever plays now. */
const targetDevice = () => { const key = speakerKey(layoutOf(C.S)), g = (key && C.S.dev[key]) || C.RT.defDev; return (C.RT.devices || []).find(d => d.guid === g) || null; };

const STEP_UI = {
  listen(box) {
    const CARDS = [
      { id: '2', name: '喇叭', sub: '左右一對', dots: ['FL', 'FR'] },
      { id: 'hp', name: '耳機', sub: '有線、USB 或藍牙', dots: [] },
      { id: '4', name: '前後四顆喇叭', sub: '接在多聲道音效卡', dots: ['FL', 'FR', 'SL', 'SR'] },
    ];
    const grid = h('div', { class: 'lay-grid three' }), extra = h('div', { class: 'setup-extra' });
    const pick = (front, subs) => {
      const id = front === 'hp' ? 'hp' : `${front}.${subs}`;
      C.setLayout(id);
      suggestDevice(); draw();
    };
    const draw = () => {
      const lay = layoutOf(C.S), front = lay === 'hp' ? 'hp' : lay[0], subs = layoutSubs(lay), key = speakerKey(lay);
      grid.innerHTML = ''; extra.innerHTML = '';
      for (const o of CARDS) {
        const dia = h('div', { class: 'lay-dia', 'aria-hidden': 'true' }, ...(o.id === 'hp' ? [h('span', { class: 'lay-hp' }, '耳機')] : o.dots.map(d => h('i', { class: 'lay-' + d }, d))));
        grid.append(h('button', { class: 'lay-card' + (front === o.id ? ' on' : ''), type: 'button', 'data-front': o.id, 'data-layout': o.id === 'hp' ? 'hp' : o.id + '.0', 'aria-pressed': String(front === o.id), onclick: () => pick(o.id, front === 'hp' ? 0 : subs) }, dia, h('b', {}, o.name), h('small', {}, o.sub)));
      }
      if (front === 'hp') { extra.append(h('p', { class: 'hint' }, '不用選裝置：接上的耳機會自動套用，型號之後在「耳機」頁選。')); return; }
      const sel = h('select', { id: 'setupDev' }, h('option', { value: '' }, '— 選擇輸出 —'), ...(C.RT.devices || []).map(d => h('option', { value: d.guid, selected: C.S.dev[key] === d.guid ? '' : null }, deviceLabel(d) || '喇叭')));
      sel.onchange = () => { C.S.dev[key] = sel.value; C.changed(); };
      extra.append(
        h('div', { class: 'field' }, h('span', {}, '重低音喇叭'), keys({ options: [{ id: 0, label: '無' }, { id: 1, label: '一顆' }, { id: 2, label: '兩顆' }], value: subs, onInput: v => pick(front, v) }).el),
        h('label', { class: 'field' }, h('span', {}, key === 'cm' ? '喇叭接在哪張多聲道音效卡？' : '喇叭接在哪個輸出？'), sel),
        h('p', { class: 'hint' }, '耳機也會用？選喇叭就好，耳機之後在「耳機」頁設定。'));
    };
    suggestDevice(); draw();
    W.timer = setInterval(() => { if (C.S.dev[speakerKey(layoutOf(C.S))] || !(C.RT.devices || []).length || document.activeElement?.id === 'setupDev') return; const n = $('#setupDev')?.options.length; suggestDevice(); if (n === 1) draw(); }, 800);   // the device list arrives a moment after the first start
    box.append(h('div', { class: 'lang-pick', 'data-i18n-skip': '' }, h('b', {}, 'Language · 語言'),
      ...[['zh-TW', '繁體中文'], ['en', 'English']].map(([id, label]) => h('button', { class: 'btn' + (getLang() === id ? ' primary' : ''), type: 'button', 'aria-pressed': String(getLang() === id), onclick: () => { if (getLang() !== id) C.switchLang(id); } }, label))), grid, extra);
  },

  /** Live check list: every line is something that would leave the sound untouched. */
  engine(box) {
    const list = h('div', { id: 'setupChecks' });
    box.append(list);
    const act = (path, ok) => () => post(path).then(r => { toast(typeof ok === 'function' ? ok(r) : ok); check(); }).catch(e => toast(e.body?.detail || e.message, true));
    const draw = () => {
      const sys = C.RT.sys || {}, d = targetDevice(), n = deviceLabel(d), found = !!sys.eapoFound, foreign = foreignLines(sys.configTxt).length > 0;
      const sig = JSON.stringify([found, sys.writable, foreign, d, W.bundled]); if (sig === W.sig && list.childElementCount) return;
      W.sig = sig; list.innerHTML = '';
      list.append(row(found, 'Equalizer APO', found ? '已安裝' : W.bundled === false ? '免費的系統等化器，聲音靠它處理。會開啟官方下載頁，裝好後回到這裡。' : '免費的系統等化器，聲音靠它處理。安裝時會問要處理哪些輸出：勾選你的喇叭或耳機。',
        found ? null : btn('安裝', act('/api/setup/eapo-install', r => (r.started === 'bundled' ? '已啟動安裝程式，請按「是」' : '已開啟下載頁')), 'primary')));
      if (!found) return;
      if (!d) list.append(row(false, '輸出裝置', '找不到輸出裝置：接上喇叭或耳機後會自動更新。'));
      else if (d.fxoff) list.append(row(false, n, '這個輸出的「音訊增強功能」被關掉了，請在 Windows 的裝置內容打開。', btn('開啟音效設定', () => post('/api/open', { url: 'ms-settings:sound' }), 'primary')));
      else list.append(row(d.eapo !== false, n, d.eapo === false ? '還沒有啟用。在開啟的視窗勾選它，按 OK。' : '已啟用', d.eapo === false ? btn('啟用', C.openSelector, 'primary') : null));
      if (d?.pend) list.append(row(false, '重新開機', '剛啟用的輸出要重新開機一次才會生效。可以先完成精靈，之後再重開。'));
      if (!sys.writable) list.append(row(false, '寫入權限', '讓 Fono 可以更新設定。Windows 會問一次，按「是」。', btn('授予', act('/api/eapo/fixperm', '已授予寫入權限'), 'primary')));
      if (foreign) list.append(row(false, '原有的設定', 'config.txt 裡還有不是 Fono 寫的設定，會和 Fono 的調整疊加。會先備份。', btn('備份並清掉', act('/api/eapo/takeover', '已備份並清掉'), 'primary')));
      const todo = [!sys.writable && ['/api/eapo/fixperm', '授予寫入權限'], foreign && ['/api/eapo/takeover', '備份並清掉原有設定'], d && d.eapo === false && ['/api/eapo/selector', '啟用輸出']].filter(Boolean);
      if (todo.length > 1) list.prepend(h('div', { class: 'setup-all' }, btn('全部自動處理', async e => {
        const b = e.currentTarget; b.disabled = true;
        for (const [path, name] of todo) { try { await post(path); } catch (er) { toast(`${tl(name)}：${er.body?.detail || er.message}`, true); break; } }
        b.disabled = false; check();
      }, 'primary big'), h('small', {}, '依序授權、備份原有設定，並打開輸出選擇視窗。')));
      if (d && d.eapo !== false && !d.fxoff && !d.pend && sys.writable && !foreign) list.append(h('p', { class: 'setup-ok', id: 'setupOk' }, '都好了：聲音會經過 Fono。'));
    };
    const check = async () => { await C.refreshSys(); draw(); };
    draw(); check();
    if (W.bundled == null) api('/api/setup/status').then(s => { W.bundled = !!s.eapo?.bundled; draw(); }).catch(() => {});
    W.timer = setInterval(check, 3000);
  },

  done(box) {
    const st = C.chainNow(), x = C.chainText(st), hp = layoutOf(C.S) === 'hp', good = ['ok', 'idle'].includes(st.code);
    const next = (title, sub, page, tab) => h('button', { class: 'next-card', type: 'button', 'data-next': tab || page, onclick: () => { close(true); tab ? C.openSettings(tab) : C.goto(page); } }, h('b', {}, title), h('small', {}, sub));
    box.append(row(good, x.t, x.d),
      h('h3', { class: 'setup-h' }, '接下來'),
      h('div', { class: 'next-grid' },
        hp ? next('選耳機型號', '套用這副耳機的頻響校正', 'hp') : next('校正喇叭與房間', '用麥克風量一次，約 5 分鐘', 'measure'),
        next('調音色', '挑一個預設，或自己轉旋鈕', 'fx'),
        next('接上音樂來源', 'Spotify 與 YouTube Music 桌面版', 'settings', 'music'),
        next('換外觀', '面板、配色、桌布、唱盤', 'settings', 'look')),
      h('h3', { class: 'setup-h' }, '要用哪些功能'),
      h('div', { class: 'goal-row' }, ...GOALS.map(goalKey)),
      h('div', { class: 'done-actions' },
        h('button', { class: 'btn ghost', type: 'button', id: 'setupTour', onclick: () => { close(true); startTour(C); } }, '功能導覽'),
        h('a', { class: 'btn ghost', id: 'setupDocs', href: '/guide/', target: '_blank', rel: 'noopener' }, '教學網站')));
  },
};
