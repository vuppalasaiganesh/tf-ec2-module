'use strict';
const $ = (id) => document.getElementById(id);
const T = (t) => (S?.settings.language === 'te' && TELUGU[t]) || t;
const mac = vihari.platform === 'darwin';
document.body.classList.toggle('mac', mac);
const key = (k) => (mac ? k.replace('Ctrl+', '⌘').replace('Shift+', '⇧').replace('Alt+', '⌥') : k);

/** Builds elements from data. Page content only ever arrives here as text. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v; else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const PATHS = {
  back: 'M15 5l-7 7 7 7', forward: 'M9 5l7 7-7 7', reload: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', star: 'M12 4l2.5 5.2 5.5.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.5-.8z',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z', reader: 'M5 5h14M5 10h14M5 15h14M5 20h8', split: 'M4 5h16v14H4zM12 5v14', chat: 'M4 5h16v11H10l-5 4v-4H4z', menu: 'M5 7h14M5 12h14M5 17h14', sound: 'M5 10v4h3l4 4V6L8 10zM16 9c1.5 2 1.5 4 0 6', mute: 'M5 10v4h3l4 4V6L8 10zM16 10l4 4M20 10l-4 4',
  mic: 'M12 4a3 3 0 0 0-3 3v4a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v3', down: 'M12 4v11M7 11l5 5 5-5M5 20h14', open: 'M9 5H5v14h14v-4M13 4h7v7M20 4l-9 9', up: 'M6 15l6-6 6 6', lower: 'M6 9l6 6 6-6',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', PATHS[name]); s.append(p);
  return s;
}
const btn = (name, label, fn, more = {}) => h('button', { title: T(label), 'aria-label': T(label), onclick: fn, ...more }, icon(name));

async function call(name, ...args) {
  const r = await vihari.call(name, ...args);
  if (r.error) throw new Error(r.error);
  return r.value;
}
const run = (name, ...args) => call(name, ...args).catch((e) => toast(e.message));

let S = null, layers = new Set(), asks = [], view = '';
/** While any layer is open the interface sits above the page. */
function layer(name, on) { if (on) layers.add(name); else layers.delete(name); return run('overlay', layers.size > 0); }
let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3200); }

const active = () => S.tabs.find((t) => t.id === S.activeId);
const internal = (t) => t?.url.match(/^vihari:\/\/(\w+)/)?.[1];
const nice = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const favicon = (t) => t.loading ? h('span', { class: 'icon busy' }) : t.favicon ? h('img', { class: 'icon', src: t.favicon, alt: '' }) : h('span', { class: 'icon' }, internal(t) ? '·' : (nice(t.url)[0] || '·').toUpperCase());

// --- toolbar -------------------------------------------------------------------
const address = h('input', { id: 'url', spellcheck: false, autocomplete: 'off', role: 'combobox', 'aria-controls': 'suggest', onfocus: () => address.select(), oninput: suggest, onkeydown: addressKey, onblur: () => setTimeout(closeSuggest, 150) });
const bar = {
  back: btn('back', 'Back', () => run('back')), forward: btn('forward', 'Forward', () => run('forward')), reload: btn('reload', 'Reload', () => run(active()?.loading ? 'stop' : 'reload')),
  shield: h('button', { class: 'shield', onclick: () => run('shields') }), star: btn('star', 'Bookmark this page', () => run('bookmark')), reader: btn('reader', 'Reader', () => run('reader')),
  split: btn('split', 'Split view', () => run('split')), down: btn('down', 'Downloads', () => run('go', 'vihari://downloads', { newTab: true })), chat: btn('chat', 'Assistant', () => toggleAssistant()), menu: btn('menu', 'Command palette', () => palette()),
};
$('bar').append(bar.back, bar.forward, bar.reload, h('div', { id: 'address' }, bar.shield, address, bar.reader, bar.star, $('toast')), $('findbar'), bar.split, bar.down, bar.chat, bar.menu);

let options = [], chosen = -1, suggestSerial = 0;
async function suggest() {
  const n = ++suggestSerial, found = await call('suggest', address.value).catch(() => []);
  if (n !== suggestSerial || document.activeElement !== address) return;
  options = found; chosen = -1;
  if (!found.length) return closeSuggest();
  const r = $('address').getBoundingClientRect();
  Object.assign($('suggest').style, { left: r.left + 'px', top: r.bottom + 6 + 'px', width: r.width + 'px' });
  $('suggest').replaceChildren(...found.map((o, i) => h('button', { class: 'pick', role: 'option', tabIndex: -1, onmousedown: (e) => { e.preventDefault(); choose(i); } }, h('b', {}, o.title), h('span', { class: 'dim' }, o.url ? nice(o.url) : ''), h('kbd', {}, { tab: '⇥', bookmark: '★', history: '', calc: '⧉' }[o.kind]))));
  if ($('suggest').hidden) { $('suggest').hidden = false; const a = address.selectionStart, b = address.selectionEnd; await layer('suggest', true); address.focus(); address.setSelectionRange(a, b); }
}
function closeSuggest() { suggestSerial++; options = []; if (!$('suggest').hidden) { $('suggest').hidden = true; layer('suggest', false); } }
function choose(i) {
  const o = options[i];
  closeSuggest(); address.blur();
  if (!o) return;
  if (o.kind === 'calc') { run('copy', o.value); toast(o.value + ' ✓'); } else if (o.kind === 'tab') run('activate', o.id); else run('go', o.url);
}
function addressKey(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (options.length) { chosen = (chosen + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length; [...$('suggest').children].forEach((c, i) => c.classList.toggle('on', i === chosen)); }
  } else if (e.key === 'Enter' && !e.isComposing) {
    if (chosen >= 0) return choose(chosen);
    const text = address.value; closeSuggest(); address.blur(); run('go', text, { newTab: e.altKey });
  } else if (e.key === 'Escape') { closeSuggest(); address.blur(); paintBar(); }
}
function paintBar() {
  const t = active(), page = t && !internal(t);
  if (document.activeElement !== address) address.value = page ? t.url : '';
  address.placeholder = T('Search or enter address');
  bar.back.disabled = !S.canBack; bar.forward.disabled = !S.canForward; bar.reload.disabled = !page;
  bar.reload.replaceChildren(icon(t?.loading ? 'close' : 'reload'));
  bar.shield.hidden = !page || !/^https?:/.test(t.url);
  bar.shield.classList.toggle('off', !S.shields);
  bar.shield.replaceChildren(icon('shield'), S.shields && t?.blocked ? String(t.blocked) : '');
  bar.shield.title = `${T(S.shields ? 'Protected' : 'Shields down')}${S.lists === 'failed' ? ' (ad filter lists could not be downloaded)' : S.lists === 'loading' ? ' (ad filter lists are loading)' : ''}`;
  bar.star.hidden = bar.reader.hidden = !page; bar.star.classList.toggle('on', S.bookmarked); bar.reader.classList.toggle('on', !!t?.reader);
  bar.split.classList.toggle('on', !!S.splitId); bar.chat.classList.toggle('on', !$('assistant').hidden);
  bar.down.hidden = !S.downloads.length; bar.down.classList.toggle('on', S.downloads.some((d) => d.state === 'progressing'));
}

// --- tabs ------------------------------------------------------------------------
let dragging;
function tabRow(t) {
  return h('div', { class: `tab${t.id === S.activeId ? ' active' : t.id === S.splitId ? ' split' : ''}${t.asleep ? ' asleep' : ''}`, role: 'tab', tabIndex: 0, 'aria-selected': String(t.id === S.activeId), title: `${t.title}\n${t.url}`, draggable: true,
    onclick: () => run('activate', t.id), onauxclick: (e) => e.button === 1 && run('close', t.id), onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) run('activate', t.id); },
    oncontextmenu: () => tabMenu(t), ondragstart: () => { dragging = t.id; }, ondragover: (e) => e.preventDefault(), ondrop: () => dragging && run('move', dragging, t.id) },
  favicon(t), h('span', { class: 'name' }, t.title || t.url),
  (t.audible || t.muted) && btn(t.muted ? 'mute' : 'sound', 'Mute or unmute', (e) => { e.stopPropagation(); run('mute', t.id); }, { class: 'sound' }),
  btn('close', 'Close tab', (e) => { e.stopPropagation(); run('close', t.id); }));
}
function tabMenu(t) {
  const act = (label, ...c) => h('button', { class: 'pick', onclick: () => { closeDialog(); run(...c); } }, h('b', {}, T(label)));
  dialog(h('h2', {}, t.title), act('Pin or unpin', 'pin', t.id), act('Duplicate tab', 'duplicate', t.id), act('Mute or unmute', 'mute', t.id), t.id !== S.activeId && act('Split view', 'split', t.id), act('Sleep other tabs', 'sleepOthers'), act('Close tab', 'close', t.id));
}
function paintTabs() {
  const here = S.tabs.filter((t) => t.space === S.space), old = $('side').querySelector('.tabs'), top = old?.scrollTop || 0;
  const list = h('div', { class: 'tabs', role: 'tablist' }, here.filter((t) => !t.pinned).map(tabRow));
  const pins = here.filter((t) => t.pinned);
  $('side').replaceChildren(...[
    pins.length && h('div', { class: 'pins' }, pins.map(tabRow)),
    h('button', { class: 'tab new', onclick: () => run('newTab') }, icon('plus'), h('span', { class: 'name' }, T('New tab'))), list,
    S.isPrivate ? h('div', { class: 'spaces dim' }, T('Private window'))
      : h('div', { class: 'spaces' }, S.spaces.map((s) => { const d = h('span', { class: 'dot' }); d.style.color = s.color; return h('button', { class: s.id === S.space ? 'on' : '', onclick: () => run('setSpace', s.id), oncontextmenu: () => spaceMenu(s) }, d, s.name); }), btn('plus', 'New space', newSpace)),
  ].filter(Boolean));
  list.scrollTop = top;
}
function newSpace() {
  const name = h('input', { type: 'text', maxLength: 30, placeholder: 'College' }), color = h('input', { type: 'color', value: '#6d7fd0' });
  const go = () => { closeDialog(); run('addSpace', name.value, color.value); };
  name.onkeydown = (e) => e.key === 'Enter' && go();
  dialog(h('h2', {}, T('New space')), h('p', { class: 'dim' }, 'Each space has its own cookies and sign-ins, so two accounts on one site stay apart.'), h('div', { class: 'tools' }, name, color), ends(['Create', go]));
}
function spaceMenu(s) {
  if (s.id === 'main') return;
  dialog(h('h2', {}, s.name), h('p', {}, 'Removing this space closes its tabs and erases its cookies and site data.'), ends(['Remove', () => { closeDialog(); run('removeSpace', s.id); }]));
}

// --- dialogs ----------------------------------------------------------------------
let shutDialog = null;
function dialog(...kids) { return openDialog({}, ...kids); }
function openDialog({ cls = '', onclose } = {}, ...kids) {
  closeDialog();
  const d = h('div', { class: 'dialog ' + cls, role: 'dialog', 'aria-modal': 'true', tabIndex: -1 }, ...kids);
  document.body.append(d); $('veil').hidden = false;
  shutDialog = () => { shutDialog = null; d.remove(); $('veil').hidden = true; layer('dialog', false); onclose?.(); nextAsk(); };
  layer('dialog', true).then(() => (d.querySelector('input') || d).focus());
  return d;
}
function closeDialog() { shutDialog?.(); }
$('veil').onclick = closeDialog;
const ends = (...list) => h('div', { class: 'end' }, h('button', { class: 'edge', onclick: closeDialog }, T('Cancel')), list.map(([t, f]) => h('button', { class: 'main', onclick: f }, T(t))));

function nextAsk() {
  if (shutDialog || !asks.length) return;
  const a = asks.shift(); let value = false;
  const pick = (v) => () => { value = v; closeDialog(); };
  const b = (label, v, cls = 'edge') => h('button', { class: cls, onclick: pick(v) }, T(label));
  const done = { onclose: () => { current = null; run('answer', a.id, value); } };
  current = a.id;
  if (a.kind === 'screen') return openDialog(done, h('h2', {}, `Share a screen with ${a.origin}?`), h('div', { class: 'screens' }, a.sources.map((s) => h('button', { onclick: pick(s.id) }, h('img', { src: s.image, alt: '' }), h('span', {}, s.name)))), h('div', { class: 'end' }, b("Don't allow", false)));
  if (a.kind === 'permission') return openDialog(done, h('h2', {}, a.origin), h('p', {}, a.title + (a.detail ? `: ${a.detail}` : '')), h('div', { class: 'end' }, a.lasting && b('Block', 'never'), b("Don't allow", false), b('Allow once', 'once'), a.lasting && b('Always allow', 'always', 'main')));
  const verb = { open: 'open an address', click: 'click', type: 'type', 'type and submit': 'type and submit' }[a.action];
  openDialog(done, h('h2', {}, `${a.who} wants to ${verb}`), h('p', { class: 'dim' }, a.origin), h('p', { class: 'what' }, a.detail), h('div', { class: 'end' }, b("Don't allow", false), a.canGrant && b('Allow on this site for this task', 'site'), b('Allow once', 'once', 'main')));
}
let current = null;

// --- command palette ----------------------------------------------------------------
function palette() {
  const page = (u) => () => run('go', u, { newTab: true });
  const COMMANDS = [
    ['New tab', 'Ctrl+T', () => run('newTab')], ['New private window', 'Ctrl+Shift+N', () => run('newWindow', true)], ['New window', 'Ctrl+N', () => run('newWindow', false)], ['Reopen closed tab', 'Ctrl+Shift+T', () => run('reopen')],
    ['Summarize page', '', () => assist({ action: 'summary' })], ['Assistant', 'Ctrl+J', () => toggleAssistant(true)], ['Save to Vidya', '', saveVidya], ['Reader', 'Ctrl+Alt+R', () => run('reader')], ['Split view', 'Ctrl+Shift+S', () => run('split')],
    ['Find in page', 'Ctrl+F', find], ['Screenshot', '', async () => { try { toast(await call('screenshot')); } catch (e) { toast(e.message); } }], ['Save as PDF', 'Ctrl+Shift+P', async () => { try { toast(await call('pdf')); } catch (e) { toast(e.message); } }], ['Print', 'Ctrl+P', () => run('print')], ['Picture in picture', 'Ctrl+Alt+P', () => run('pip')],
    ['Copy link', '', () => run('copyUrl')], ['Pin or unpin', '', () => run('pin')], ['Sleep other tabs', '', () => run('sleepOthers')], ['History', 'Ctrl+Y', page('vihari://history')], ['Bookmarks', 'Ctrl+Shift+B', page('vihari://bookmarks')], ['Downloads', '', page('vihari://downloads')], ['Settings', 'Ctrl+,', page('vihari://settings')],
    ['Inspect', mac ? 'Alt+⌘I' : 'Ctrl+Shift+I', () => run('devtools')],
  ];
  const list = h('div', { class: 'list' }), input = h('input', { placeholder: T('Search tabs, pages and commands'), 'aria-label': T('Search tabs, pages and commands') });
  let rows = [], at = 0, n = 0;
  const pick = (i) => { const r = rows[i]; closeDialog(); r?.go(); };
  const paint = () => { list.replaceChildren(...rows.map((r, i) => h('button', { class: 'pick' + (i === at ? ' on' : ''), tabIndex: -1, onclick: () => pick(i) }, h('b', {}, r.title), h('span', { class: 'dim' }, r.note || ''), h('kbd', {}, r.key || '')))); list.children[at]?.scrollIntoView({ block: 'nearest' }); };
  input.oninput = async () => {
    const q = input.value.trim().toLowerCase(), mine = ++n;
    const cmds = COMMANDS.filter(([t]) => (t + ' ' + T(t)).toLowerCase().includes(q)).map(([t, k, go]) => ({ title: T(t), key: key(k), go }));
    const found = q ? await call('suggest', q).catch(() => []) : [];
    if (mine !== n) return;
    rows = [...cmds, ...found.filter((f) => f.url).map((f) => ({ title: f.title, note: nice(f.url), go: () => (f.kind === 'tab' ? run('activate', f.id) : run('go', f.url, { newTab: true })) }))];
    if (q) rows.push({ title: input.value, note: S.engines[S.settings.engine], go: () => run('go', input.value, { newTab: true }) });
    at = 0; paint();
  };
  input.onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; paint(); } else if (e.key === 'Enter' && !e.isComposing) pick(at); };
  openDialog({ cls: 'palette' }, input, list); input.oninput();
}

// --- find ------------------------------------------------------------------------------
const findText = h('input', { 'aria-label': 'Find', oninput: () => run('find', findText.value), onkeydown: (e) => { if (e.key === 'Enter') run('find', findText.value, { forward: !e.shiftKey, findNext: false }); } }), findCount = h('span', { class: 'dim' });
$('findbar').append(findText, findCount, btn('up', 'Back', () => run('find', findText.value, { forward: false, findNext: false })), btn('lower', 'Forward', () => run('find', findText.value, { forward: true, findNext: false })), btn('close', 'Stop', () => closeFind()));
function find() { if (!active()?.live) return; $('findbar').hidden = false; run('focusUi').then(() => { findText.focus(); findText.select(); }); }
function closeFind() { if ($('findbar').hidden) return; $('findbar').hidden = true; findCount.textContent = ''; run('findStop'); }

addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (shutDialog) closeDialog(); else closeFind(); });

// --- built-in pages -------------------------------------------------------------------------
const sheet = (cls, ...kids) => h('div', { class: 'sheet ' + cls }, ...kids);
const PAGES = {
  async newtab() {
    const input = h('input', { placeholder: T('Search or enter address'), 'aria-label': T('Search or enter address') });
    const facts = h('div', { class: 'facts' });
    const sites = S.isPrivate ? [] : await call('topSites');
    if (!S.isPrivate) call('aiStatus').then((st) => {
      const one = (name, k) => h('button', { onclick: () => (st[k].ok ? run('openAssistant', k) : run('go', 'vihari://settings')), title: st[k].detail || st[k].error }, h('span', { class: 'dot ' + (st[k].ok ? 'good' : 'dim') }), `${name}: ${T(st[k].ok ? 'Connected' : 'Not connected')}`);
      facts.append(one('విద్య', 'vidya'), one('Jarvis', 'jarvis'), h('button', { onclick: () => run('go', 'vihari://settings') }, icon('shield'), S.settings.blockedTotal.toLocaleString()));
    }).catch(() => {});
    return sheet('start', h('p', { class: 'word', lang: 'te' }, 'విహారి'), h('form', { onsubmit: (e) => { e.preventDefault(); run('go', input.value); } }, input),
      S.isPrivate ? h('p', { class: 'dim' }, 'History and cookies from this window are erased when it closes. Sites and your network provider can still see your visits.')
        : h('div', { class: 'sites' }, sites.map((s) => h('button', { onclick: () => run('go', s.url), title: s.url }, h('span', { class: 'icon' }, s.name[0].toUpperCase()), h('span', {}, s.name)))), facts);
  },
  async history() {
    const list = h('div'), q = h('input', { placeholder: T('Search history'), oninput: () => fill() });
    const fill = async () => { const rows = await call('history', q.value); list.replaceChildren(...(rows.length ? rows.map((r) => itemRow(r.title, `${new Date(r.at).toLocaleString()} · ${nice(r.url)}`, r.url, async () => { await call('removeHistory', r.url); fill(); })) : [h('p', { class: 'dim' }, T('Nothing here yet.'))])); };
    await fill();
    return sheet('', h('h1', {}, T('History')), h('div', { class: 'tools' }, q, h('button', { class: 'edge', onclick: clearDialog }, T('Clear data'))), list);
  },
  async bookmarks() {
    const list = h('div'), q = h('input', { placeholder: T('Search bookmarks'), oninput: () => fill() });
    const fill = async () => { const rows = await call('bookmarks', q.value); list.replaceChildren(...(rows.length ? rows.map((r) => itemRow(r.title, nice(r.url), r.url, async () => { await call('removeBookmark', r.url); fill(); })) : [h('p', { class: 'dim' }, T('Nothing here yet.'))])); };
    await fill();
    return sheet('', h('h1', {}, T('Bookmarks')), h('div', { class: 'tools' }, q, h('button', { class: 'edge', onclick: async () => { try { toast(`${await call('importBookmarks')} imported`); fill(); } catch (e) { toast(e.message); } } }, 'Import from another browser')), list);
  },
  async downloads() {
    const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
    return sheet('', h('h1', {}, T('Downloads')), S.downloads.length ? S.downloads.map((d) => {
      const go = d.state === 'progressing', b = (t, a) => h('button', { class: 'edge', onclick: () => run('download', d.id, a) }, t);
      return h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', {}, d.name), h('div', { class: 'dim' }, go ? `${mb(d.got)}${d.total ? ' / ' + mb(d.total) : ''}` : `${d.state} · ${nice(d.url)}`), go && h('progress', d.total ? { max: d.total, value: d.got } : {})),
        go ? [b(d.paused ? 'Resume' : 'Pause', d.paused ? 'resume' : 'pause'), b(T('Cancel'), 'cancel')] : [d.state === 'completed' && b('Open', 'open'), d.state === 'completed' && b('Show', 'show'), b(T('Remove'), 'forget')]);
    }) : h('p', { class: 'dim' }, T('Nothing here yet.')));
  },
  async settings() {
    const s = S.settings, has = await call('hasSecrets');
    const row = (name, note, ctl) => h('label', { class: 'row set' }, h('div', { class: 'grow' }, h('div', {}, T(name)), note && h('div', { class: 'dim' }, note)), ctl);
    const save = (k, v) => call('set', k, v).then(() => { if (k === 'language') { view = ''; paint(); } }).catch((e) => toast(e.message));
    const tick = (k) => h('input', { type: 'checkbox', checked: s[k], onchange: (e) => save(k, e.target.checked) });
    const pick = (k, o) => { const el = h('select', { onchange: () => save(k, el.value) }, Object.entries(o).map(([v, t]) => h('option', { value: v }, t))); el.value = s[k]; return el; };
    const text = (k, type = 'text') => h('input', { type, value: s[k], onchange: (e) => save(k, e.target.value) });
    const secret = (k) => h('input', { type: 'password', placeholder: has[k] ? '••••••••  saved' : '', autocomplete: 'off', onchange: async (e) => { try { const r = await call('setSecret', k, e.target.value); toast(r.persisted ? 'Saved in the system keychain' : 'Kept until you quit: this computer has no keychain'); } catch (x) { toast(x.message); } } });
    const status = (k) => { const el = h('span', { class: 'dim' }, '…'); call('aiStatus').then((st) => { el.textContent = st[k].ok ? st[k].detail : st[k].error; el.className = st[k].ok ? 'good' : 'bad'; }).catch(() => {}); return el; };
    return sheet('', h('h1', {}, T('Settings')),
      h('h2', {}, T('General')),
      row('Language', '', pick('language', { en: 'English', te: 'తెలుగు' })), row('Search engine', 'Shortcuts: !g !yt !gh !w !te !so !npm !maps', pick('engine', S.engines)), row('Theme', '', pick('theme', { system: 'System', light: 'Light', dark: 'Dark' })), row('Tab layout', '', pick('tabs', { vertical: 'Side', top: 'Top' })),
      row('Restore tabs at start', '', tick('restore')), row('Put tabs to sleep after', 'Minutes without use. 0 turns this off. Tabs playing sound or holding typed text stay awake.', text('sleepMinutes', 'number')), row('Ask where to save each download', '', tick('askDownload')),
      h('div', { class: 'row set' }, h('div', { class: 'grow' }, h('div', {}, 'Default browser'), h('div', { class: 'dim' }, 'Works from an installed copy.')), h('button', { class: 'edge', onclick: async () => toast((await call('makeDefault')) ? 'Your system may ask you to confirm' : 'Your system did not accept the change') }, 'Make default')),
      h('h2', {}, T('Privacy')),
      row('Block ads and trackers', { ready: 'Filter lists are active.', loading: 'Filter lists are loading.', failed: 'Filter lists could not be downloaded. Retrying every five minutes.' }[S.lists], tick('blockAds')), row('Block third-party cookies', '', tick('blockThirdPartyCookies')), row('Upgrade to HTTPS', '', tick('httpsUpgrade')), row('Remove tracking parameters from links', '', tick('stripTracking')), row('Send Global Privacy Control', 'Tells sites not to sell or share your data.', tick('gpc')),
      h('div', { class: 'row set' }, h('div', { class: 'grow' }, 'Browsing data'), h('button', { class: 'edge', onclick: clearDialog }, T('Clear data'))),
      h('h2', {}, 'విద్య · Vidya'), row('Server', 'python chat.py BUNDLE', text('vidyaUrl')), row('API key', 'Only if you started it with --api-key', secret('vidyaKey')), h('div', { class: 'row' }, h('div', { class: 'grow' }, 'Status'), status('vidya')),
      h('h2', {}, 'Jarvis'), row('Bridge', './bridge.py', text('jarvisUrl')), row('Bridge token', 'The part after ?t= in the address that ./bridge.py --url prints', secret('jarvisToken')), h('div', { class: 'row' }, h('div', { class: 'grow' }, 'Status'), status('jarvis')),
      h('h2', {}, 'Other model'), row('Server', 'Any OpenAI-compatible address, such as Ollama', text('customUrl')), row('Model', '', text('customModel')), row('API key', '', secret('customKey')), row('Reply language', '', pick('replyLanguage', { auto: 'Same as my question', te: 'తెలుగు', en: 'English' })),
      h('h2', {}, 'Agent access'), row('Let Vidya, Jarvis and MCP clients use this browser', 'They can read your open tabs and history. Opening, clicking and typing still ask you each time. Private windows are never included.', tick('agentAccess')),
      h('h2', {}, 'Extensions'), h('p', { class: 'dim' }, 'Load an unpacked extension folder. Many Chrome extensions work only partly, and toolbar buttons are not shown.'),
      s.extensions.map((d) => h('div', { class: 'row' }, h('div', { class: 'grow' }, d), h('button', { class: 'edge', onclick: () => run('removeExtension', d) }, T('Remove')))), h('div', { class: 'tools' }, h('button', { class: 'edge', onclick: async () => { try { const n = await call('addExtension'); if (n) { toast(n); view = ''; paint(); } } catch (e) { toast(e.message); } } }, 'Load extension folder')));
  },
};
const itemRow = (title, note, url, remove) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('button', { class: 'link', onclick: () => run('go', url) }, title), h('div', { class: 'dim' }, note)), btn('close', 'Remove', remove));
function clearDialog() {
  const box = (v, t, on) => h('label', { class: 'row' }, h('div', { class: 'grow' }, t), h('input', { type: 'checkbox', value: v, checked: on }));
  const d = dialog(h('h2', {}, T('Clear data')), box('history', 'Browsing history', true), box('cache', 'Cached files', true), box('cookies', 'Cookies and site data (signs you out everywhere)', false), box('permissions', 'Site permissions', false),
    ends(['Clear data', async () => { const k = [...d.querySelectorAll('input:checked')].map((i) => i.value); closeDialog(); await run('clearData', k); view = ''; paint(); }]));
}
const ERRORS = { '-105': 'This address was not found. Check the spelling.', '-106': 'You are offline.', '-102': 'The site refused the connection.', '-118': 'The site took too long to answer.', '-7': 'The site took too long to answer.', 0: 'This page crashed.' };
function errorPage(t) {
  const cert = t.error.code <= -200 && t.error.code > -300, http = t.error.http;
  return sheet('', h('h1', {}, ERRORS[t.error.code] || (cert ? 'This connection is not secure.' : 'This page did not load.')), h('p', {}, nice(t.error.url)), cert && h('p', {}, 'The site’s certificate could not be trusted. Someone may be intercepting the connection, or the site is set up wrongly.'),
    http && h('p', {}, 'Vihari tried HTTPS because the address was HTTP. Over plain HTTP, others on the network can read and change the page.'), h('p', { class: 'dim' }, t.error.text), h('div', { class: 'tools' }, h('button', { class: 'main', onclick: () => run('reload') }, T('Try again')), http && h('button', { class: 'edge', onclick: () => run('allowHttp') }, T('Continue with HTTP'))));
}
function readerPage(t) {
  const r = t.reader;
  return sheet('reader', h('h1', {}, r.title), h('p', { class: 'dim' }, [r.byline, nice(r.url)].filter(Boolean).join(' · ')), h('div', { class: 'tools' }, h('button', { class: 'edge', onclick: () => speak(r.blocks.map((b) => b.text).join('\n')) }, T('Read aloud')), h('button', { class: 'edge', onclick: () => run('reader') }, T('Back'))),
    r.blocks.map((b) => h(b.tag === 'h1' ? 'h2' : b.tag === 'li' ? 'p' : b.tag, r.lang ? { lang: r.lang } : {}, (b.tag === 'li' ? '• ' : '') + b.text)));
}
async function paintContent() {
  const t = active(), name = internal(t);
  const next = !t ? '' : t.error ? `error ${t.id} ${t.error.url} ${t.error.code}` : t.reader ? `reader ${t.id} ${t.reader.url}` : name === 'downloads' ? `downloads ${JSON.stringify(S.downloads)}` : name ? `${name} ${t.id} ${S.lists} ${S.settings.language} ${S.settings.extensions.length}` : 'page';
  if (next === view) return;
  view = next;
  const el = next === 'page' || !next ? null : t.error ? errorPage(t) : t.reader ? readerPage(t) : await (PAGES[name] || (async () => sheet('', h('h1', {}, 'There is no such page.'))))();
  if (view !== next) return;
  const top = $('content').firstElementChild?.scrollTop || 0;
  $('content').replaceChildren(...(el ? [el] : []));
  if (name === 'settings' && el) el.scrollTop = top;
  if (name === 'newtab' && document.activeElement === document.body) address.focus();
}

// --- assistant --------------------------------------------------------------------------------
const chat = { provider: 'vidya', messages: [], job: null, live: null };
const talk = h('div', { class: 'talk' }), box = h('textarea', { onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } } });
const withPage = h('input', { type: 'checkbox' }), withAll = h('input', { type: 'checkbox' }), acting = h('input', { type: 'checkbox' }), who = h('div', { class: 'who' }), quick = h('div', { class: 'quick' }), sendBtn = h('button', { class: 'main', onclick: () => (chat.job ? run('stopChat', chat.job) : submit()) });
const mic = btn('mic', 'Hold to speak', null, { class: 'mic', onpointerdown: (e) => { mic.setPointerCapture(e.pointerId); record(); }, onpointerup: () => recorder.stop(), onpointercancel: () => recorder.stop() });
const allLabel = h('label', {}, withAll, h('span')), pageLabel = h('label', {}, withPage, h('span')), actLabel = h('label', {}, acting, h('span'));
$('assistant').append(who, talk, quick, h('div', { class: 'compose' }, box, h('div', { class: 'under' }, mic, pageLabel, allLabel, h('span', { class: 'gap' }), sendBtn), h('div', { class: 'under' }, actLabel)));
who.style.flexWrap = 'wrap';
withPage.onchange = () => { if (withPage.checked) withAll.checked = false; }; withAll.onchange = () => { if (withAll.checked) withPage.checked = false; };

function toggleAssistant(on = $('assistant').hidden) { $('assistant').hidden = !on; paintAssistant(); paintBar(); if (on) box.focus(); }
function setProvider(p) { if (chat.job) return toast('Wait for this reply to finish.'); chat.provider = p; chat.messages = []; talk.replaceChildren(); run('set', 'provider', p); defaults(); paintAssistant(); }
// Jarvis can act on the whole computer, so page text goes to him only when it is ticked by hand.
function defaults() { withPage.checked = chat.provider !== 'jarvis'; withAll.checked = false; acting.checked = false; }
function paintAssistant() {
  if ($('assistant').hidden) return;
  const j = chat.provider === 'jarvis';
  who.replaceChildren(...[['vidya', 'విద్య'], ['jarvis', 'Jarvis'], ['custom', S.settings.customModel || 'Other model']].map(([k, t]) => h('button', { class: k === chat.provider ? 'on' : '', 'aria-pressed': String(k === chat.provider), onclick: () => setProvider(k) }, t)), h('span', { class: 'gap' }),
    ...(j || chat.provider === 'vidya' ? [btn('open', 'Open full page', () => run('openAssistant', chat.provider))] : []), btn('plus', 'New chat', () => setProvider(chat.provider)), btn('close', 'Close tab', () => toggleAssistant(false), { title: '', 'aria-label': 'Close' }));
  quick.replaceChildren(...[['Summarize', () => assist({ action: 'summary' })], ['Key points', () => assist({ action: 'points' })], ['In Telugu', () => assist({ action: 'telugu' })], ...(chat.provider === 'vidya' ? [['Look at page', look], ['Save to Vidya', saveVidya]] : [])].map(([t, f]) => h('button', { onclick: f }, T(t))));
  pageLabel.lastChild.textContent = T('Include this page'); allLabel.lastChild.textContent = T('All tabs here'); actLabel.lastChild.textContent = T('Act on pages'); actLabel.hidden = j; mic.hidden = chat.provider === 'custom';
  box.placeholder = T('Ask anything'); box.setAttribute('aria-label', T('Ask anything')); sendBtn.textContent = T(chat.job ? 'Stop' : 'Send');
}
const PROMPTS = { summary: 'Summarize this page in a short paragraph.', points: 'List the most important points from this page.', telugu: 'Explain this page in simple Telugu (తెలుగు).', explain: 'Explain this in simple words:\n\n', teluguText: 'Translate this into Telugu (తెలుగు):\n\n' };
async function assist({ action, text }) {
  if (action === 'remember') { try { await call('rememberVidya', text); toast('Vidya ✓'); } catch (e) { toast(e.message); } return; }
  toggleAssistant(true);
  if (text) return submit(PROMPTS[action === 'telugu' ? 'teluguText' : action] + text, []);
  if (!active()?.live) return toast('Open a web page first.');
  submit(PROMPTS[action], [S.activeId], false);
}
async function submit(text = box.value.trim(), tabs, act = acting.checked && chat.provider !== 'jarvis') {
  if (!text || chat.job) return;
  tabs ??= act ? [] : withAll.checked ? S.tabs.filter((t) => t.space === S.space && /^https?:/.test(t.url)).map((t) => t.id).slice(0, 6) : withPage.checked && active()?.live ? [S.activeId] : [];
  box.value = '';
  chat.messages.push({ role: 'user', content: text });
  talk.append(h('div', { class: 'mine' }, text + (tabs.length ? `\n+ ${tabs.length === 1 ? S.tabs.find((t) => t.id === tabs[0])?.title || '' : tabs.length + ' tabs'}` : '')));
  const out = h('div', { class: 'theirs' }, h('span', { class: 'icon busy' }));
  talk.append(out); talk.scrollTop = talk.scrollHeight;
  chat.job = crypto.randomUUID(); chat.live = { out, text: '', steps: [] }; paintAssistant();
  try {
    const r = await call('chat', chat.job, { provider: chat.provider, messages: chat.messages.slice(-12), tabs, act });
    const final = r.stopped ? chat.live.text : r.text;
    if (final?.trim()) { chat.messages.push({ role: 'assistant', content: final }); chat.live.text = final; showReply(true); } else { chat.messages.pop(); out.replaceChildren(h('p', { class: 'dim' }, r.stopped ? 'Stopped.' : 'No answer came back.')); }
  } catch (e) { chat.messages.pop(); out.replaceChildren(h('p', { class: 'bad' }, e.message)); }
  chat.job = null; chat.live = null; paintAssistant();
}
function showReply(done) {
  const { out, text, steps } = chat.live, stay = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 60;
  out.replaceChildren(...steps.map((s) => h('div', { class: 'step' }, s)), ...markdown(text), ...(done ? [h('div', { class: 'acts' }, h('button', { onclick: () => run('copy', text) }, T('Copy')), h('button', { onclick: () => speak(text) }, T('Read aloud')))] : [h('span', { class: 'icon busy' })]));
  if (stay) talk.scrollTop = talk.scrollHeight;
}
function markdown(src) {
  const inline = (s) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((p) => (/^\*\*.+\*\*$/.test(p) ? h('strong', {}, p.slice(2, -2)) : /^`.+`$/.test(p) ? h('code', {}, p.slice(1, -1)) : p));
  const out = []; let list = null;
  src.split(/```/).forEach((part, i) => {
    if (i % 2) { out.push(h('pre', {}, part.replace(/^\w*\n/, ''))); return; }
    for (const line of part.split('\n')) {
      const li = line.match(/^\s*(?:([-*•])|\d+[.)])\s+(.*)/);
      if (li) { const kind = li[1] ? 'UL' : 'OL'; if (list?.tagName !== kind) out.push(list = h(kind.toLowerCase())); list.append(h('li', {}, inline(li[2]))); continue; }
      if (!line.trim()) continue;
      list = null; out.push(h('p', {}, inline(line.replace(/^#+\s*/, ''))));
    }
    list = null;
  });
  return out;
}
async function look() {
  if (chat.job) return;
  const q = box.value.trim(), out = h('div', { class: 'theirs' }, h('span', { class: 'icon busy' }));
  box.value = ''; talk.append(h('div', { class: 'mine' }, q || T('Look at page')), out);
  try { out.replaceChildren(...markdown(await call('look', q))); } catch (e) { out.replaceChildren(h('p', { class: 'bad' }, e.message)); }
  talk.scrollTop = talk.scrollHeight;
}
async function saveVidya() { try { toast(`Vidya ✓ ${await call('saveVidya')}`); } catch (e) { toast(e.message); } }
function speak(text) {
  if (speechSynthesis.speaking) return speechSynthesis.cancel();
  const te = /[\u0C00-\u0C7F]/.test(text), voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith(te ? 'te' : 'en'));
  if (!voice) return toast(te ? 'Install a Telugu voice in your system settings first.' : 'This computer has no speech voice.');
  // Long single utterances are cut off by some speech engines.
  for (const part of text.match(/[^.!?।\n]{1,300}[.!?।\n]*/g) || []) { const u = new SpeechSynthesisUtterance(part); u.voice = voice; u.lang = voice.lang; speechSynthesis.speak(u); }
}
const recorder = { want: false, stop() { this.want = false; if (this.rec?.state === 'recording') this.rec.stop(); } };
async function record() {
  if (recorder.rec?.state === 'recording') return;
  recorder.want = true;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('The microphone is not available. Check your system privacy settings.'); }
  if (!recorder.want) return stream.getTracks().forEach((t) => t.stop());
  const parts = [], rec = recorder.rec = new MediaRecorder(stream), provider = chat.provider;
  const cap = setTimeout(() => recorder.stop(), 170000);
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.onstop = async () => {
    clearTimeout(cap); mic.classList.remove('on'); stream.getTracks().forEach((t) => t.stop());
    try { const text = await call('transcribe', provider, await wav(new Blob(parts))); box.value = (box.value + ' ' + text).trim(); box.focus(); } catch (e) { toast(e.message); }
  };
  rec.start(); mic.classList.add('on');
}
/** Both assistants read 16 kHz mono WAV without extra codecs. */
async function wav(blob) {
  const ctx = new OfflineAudioContext(1, 1, 16000), audio = await ctx.decodeAudioData(await blob.arrayBuffer()), n = audio.length, mono = new Float32Array(n);
  for (let c = 0; c < audio.numberOfChannels; c++) audio.getChannelData(c).forEach((v, i) => { mono[i] += v / audio.numberOfChannels; });
  const d = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 16000, true); d.setUint32(28, 32000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, n * 2, true);
  mono.forEach((v, i) => d.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Uint8Array(d.buffer);
}

// --- start ---------------------------------------------------------------------------------------
function paint() {
  document.documentElement.lang = S.settings.language;
  document.body.classList.toggle('top', S.settings.tabs === 'top'); document.body.classList.toggle('private', S.isPrivate);
  paintBar(); paintTabs(); paintContent(); paintAssistant();
}
new ResizeObserver(() => { const r = $('content').getBoundingClientRect(); run('bounds', { x: r.x, y: r.y, width: r.width, height: r.height }); }).observe($('content'));
const MESSAGES = { popup: 'Pop-up blocked:', downloaded: 'Downloaded', downloadFailed: 'Download stopped:' };
vihari.on((type, data) => {
  if (type === 'state') { const first = !S; S = data; if (first) { chat.provider = S.settings.provider; defaults(); } paint(); }
  if (!S) return;
  if (type === 'focus') ({ address: () => { address.focus(); address.select(); }, palette, find, assistant: () => toggleAssistant() })[data]?.();
  if (type === 'toast') toast([MESSAGES[data.key], data.detail].filter(Boolean).join(' '));
  if (type === 'found') findCount.textContent = `${data.n} / ${data.of}`;
  if (type === 'assist') assist(data);
  if (type === 'ask') { asks.push(data); nextAsk(); }
  if (type === 'unask') { asks = asks.filter((a) => a.id !== data); if (current === data) closeDialog(); }
  if (type === 'ai' && chat.live && data.job === chat.job) {
    if (data.delta) chat.live.text += data.delta;
    if (data.step) { chat.live.steps.push(`${data.step.replace('_', ' ')} ${String(data.args || '').slice(0, 140)}`); chat.live.text = ''; }
    showReply(false);
  }
});
call('state').then((s) => { if (!S) { S = s; chat.provider = S.settings.provider; defaults(); paint(); } });
