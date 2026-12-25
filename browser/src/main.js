'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, ipcMain, Menu, shell, dialog, clipboard, nativeTheme, session, desktopCapturer, webContents } = require('electron');

if (process.env.VIHARI_PROFILE) app.setPath('userData', path.resolve(process.env.VIHARI_PROFILE));
else app.setPath('userData', path.join(app.getPath('appData'), 'Vihari'));
app.setName('Vihari');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
// Sites should see ordinary Chromium, not an app they may refuse.
app.userAgentFallback = app.userAgentFallback.replace(/ (vihari|Vihari|Electron)\/\S+/g, '');

const { Store, SECRETS } = require('./store');
const { Shields } = require('./shields');
const { Win } = require('./window');
const { AI } = require('./ai');
const { Control } = require('./control');
const { runTool, agent, READS } = require('./tools');
const page = require('./page');
const { calc, parse, site, isPrivateHost } = require('./urls');
const TELUGU = require('./ui/telugu.js');

const store = new Store();
const S = () => store.settings.data;
const jobs = new Map();
const downloads = new Map();
let shields, ai, control, quitting = false;

const hub = {
  store, wins: new Set(), byContents: new Map(), last: null,
  get shields() { return shields; },
  label: (t) => (S().language === 'te' && TELUGU[t]) || t,
  open(opts = {}) {
    const w = new Win(hub, opts);
    hub.wins.add(w);
    hub.last = w;
    if (opts.url) w.ui.webContents.once('did-finish-load', () => w.go(opts.url));
    return w;
  },
  everyday() { return hub.last && !hub.last.isPrivate && hub.wins.has(hub.last) ? hub.last : [...hub.wins].find((w) => !w.isPrivate); },
  saveSession() {
    if (quitting) return;
    const windows = [...hub.wins].filter((w) => !w.isPrivate && !w.base.isDestroyed()).map((w) => w.saved());
    if (windows.length) { store.session.data = { windows }; store.session.save(); }
  },
  // The last window closing keeps its tabs for next time; one of several closing does not.
  closing(w) { if (!w.isPrivate && [...hub.wins].filter((x) => !x.isPrivate).length === 1) hub.saveSession(); },
  downloadList(privateWin) { return [...downloads.values()].filter((d) => d.win === privateWin).reverse().map(({ item, win, ...d }) => d); },
  prepare,
};

// --- sessions: shields, permissions, downloads ------------------------------
const prepared = new WeakSet();
const SILENT = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock', 'mediaKeySystem']);
const NAMES = { media: 'Use your camera or microphone', geolocation: 'Know your location', notifications: 'Show notifications', 'clipboard-read': 'Read your clipboard',
  openExternal: 'Open another application', 'storage-access': 'Use its cookies on this page', 'top-level-storage-access': 'Use its cookies on this page', midi: 'Use MIDI devices', 'idle-detection': 'Know when you are away' };

function prepare(ses) {
  if (prepared.has(ses)) return ses;
  prepared.add(ses);
  shields.attach(ses);
  const originOf = (u) => { const o = parse(u)?.origin; return o === 'null' ? '' : o || ''; };
  const priv = (wc) => hub.byContents.get(wc?.id)?.win.isPrivate;
  ses.setPermissionCheckHandler((wc, perm, origin, d) => {
    if (SILENT.has(perm)) return true;
    const kinds = perm === 'media' ? [d.mediaType === 'unknown' ? null : d.mediaType].filter(Boolean) : [''];
    return !priv(wc) && kinds.length > 0 && kinds.every((k) => S().permissions[`${originOf(origin)}|${perm}${k && ':' + k}`] === true);
  });
  ses.setPermissionRequestHandler(async (wc, perm, done, d) => {
    if (SILENT.has(perm)) return done(true);
    const owner = hub.byContents.get(wc?.id);
    const origin = originOf(d.requestingUrl || wc?.getURL());
    if (!owner || !NAMES[perm] || !origin) return done(false);
    const kinds = perm === 'media' ? (d.mediaTypes?.length ? d.mediaTypes : ['audio', 'video']) : [''];
    const keys = kinds.map((k) => `${origin}|${perm}${k && ':' + k}`);
    // Launching another application is asked every time: the address can carry anything.
    const lasting = perm !== 'openExternal' && !owner.win.isPrivate;
    if (lasting && keys.every((k) => S().permissions[k] === true)) return done(true);
    if (lasting && keys.some((k) => S().permissions[k] === false)) return done(false);
    const a = await owner.win.ask({ kind: 'permission', origin, title: NAMES[perm], detail: perm === 'openExternal' ? String(d.externalURL || '').slice(0, 300) : kinds.filter(Boolean).join(', '), lasting });
    if (lasting && (a === 'always' || a === 'never')) { for (const k of keys) S().permissions[k] = a === 'always'; store.settings.save(); }
    done(a === 'once' || a === 'always');
  });
  ses.setDisplayMediaRequestHandler(async (req, done) => {
    const wc = req.frame && webContents.fromFrame(req.frame);
    const owner = hub.byContents.get(wc?.id);
    if (!owner) return done({});
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 240, height: 150 } });
      const pick = await owner.win.ask({ kind: 'screen', origin: originOf(req.securityOrigin), sources: sources.map((s) => ({ id: s.id, name: s.name, image: s.thumbnail.toDataURL() })) });
      const video = sources.find((s) => s.id === pick);
      done(video ? { video } : {});
    } catch { done({}); }
  }, { useSystemPicker: true });
  ses.on('will-download', (_e, item, wc) => {
    const owner = hub.byContents.get(wc?.id);
    const id = `d${Date.now()}${downloads.size}`;
    if (!S().askDownload) {
      const dir = app.getPath('downloads');
      const { name, ext } = path.parse(path.basename(item.getFilename()) || 'download');
      let target = path.join(dir, name + ext);
      const taken = (p) => fs.existsSync(p) || [...downloads.values()].some((d) => d.state === 'progressing' && d.path === p);
      for (let n = 1; taken(target); n++) target = path.join(dir, `${name} (${n})${ext}`);
      item.setSavePath(target);
    }
    const d = { id, item, win: owner?.win.isPrivate ? owner.win : null, name: item.getFilename(), url: item.getURL(), state: 'progressing', got: 0, total: item.getTotalBytes(), path: item.getSavePath(), paused: false };
    downloads.set(id, d);
    const sync = (state) => {
      Object.assign(d, { state, got: item.getReceivedBytes(), total: item.getTotalBytes(), paused: item.isPaused(), path: item.getSavePath() || d.path });
      if (d.path) d.name = path.basename(d.path);
      for (const w of hub.wins) w.push();
    };
    item.on('updated', (_e2, state) => sync(state));
    item.once('done', (_e2, state) => { sync(state); d.item = null; owner?.win.send('toast', { key: state === 'completed' ? 'downloaded' : 'downloadFailed', detail: d.name }); });
    sync('progressing');
  });
  if (ses.isPersistent()) for (const dir of S().extensions) ses.extensions?.loadExtension(dir).catch((e) => console.error('Extension:', e.message));
  return ses;
}

// --- assistant ---------------------------------------------------------------
function toolContext(win, who, newTab) {
  let bound = win.activeId;
  return {
    who, grants: new Set(), tab: () => win.tab(bound), ask: (i) => win.ask(i),
    open: async (url) => {
      if (newTab || !win.tab(bound)) bound = win.add({ url }).id; else win.load(win.tab(bound), url);
      return win.tab(bound).view.webContents;
    },
  };
}
async function readTabs(win, ids) {
  const out = [];
  for (const id of ids.slice(0, 6)) {
    const t = win.tab(id);
    if (t && !t.view && t.asleep) { win.wake(t); win.arrange(); await new Promise((r) => { const wc = t.view?.webContents; if (!wc) return r(); wc.once('did-stop-loading', r); setTimeout(r, 15000); }); }
    if (!t?.view || t.secret) continue;
    const a = await page.article(t.view.webContents);
    out.push({ title: a.title, url: a.url, text: a.text });
  }
  if (ids.length && !out.length) throw new Error('There is no readable web page in this tab.');
  return out;
}

async function outside(name, args, who) {
  if (!S().agentAccess) throw new Error('Agent access is off.');
  const win = hub.everyday();
  if (!win) throw new Error('No ordinary window is open.');
  if (name === 'list_tabs') return JSON.stringify(win.tabs.filter((t) => !t.secret).map((t) => ({ title: t.title, url: t.url, active: t.id === win.activeId })));
  if (name === 'search_history') return JSON.stringify(store.searchHistory(args.query, 30).map(({ url, title, at }) => ({ url, title, visited: new Date(at).toISOString() })));
  if (win.active?.secret && READS.has(name)) throw new Error('This tab is not shared with agents.');
  return runTool(name, args, toolContext(win, who, true));
}

// --- commands from the interface ----------------------------------------------
const wcOf = (w) => { const v = w.active?.view; if (!v) throw new Error('There is no web page in this tab.'); return v.webContents; };
const EDITABLE = new Set(['language', 'engine', 'theme', 'tabs', 'restore', 'sleepMinutes', 'httpsUpgrade', 'blockAds', 'blockThirdPartyCookies', 'stripTracking', 'gpc', 'askDownload',
  'provider', 'replyLanguage', 'agentAccess', 'vidyaUrl', 'jarvisUrl', 'customUrl', 'customModel']);

const commands = {
  state: (w) => w.state(),
  bounds(w, b) { w.bounds = Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, Math.max(0, Math.round(+b[k] || 0))])); w.arrange(); },
  overlay(w, on) { if (w.overlay === !!on) return; w.overlay = !!on; w.arrange(); if (on) w.ui.webContents.focus(); else if (w.active?.view && !w.active.error && !w.active.reader) w.active.view.webContents.focus(); },
  focusUi: (w) => w.ui.webContents.focus(),
  answer(w, id, value) { w.asks.get(id)?.(value); },
  go: (w, text, opts) => w.go(text, opts),
  newTab(w) { w.add({}); w.send('focus', 'address'); },
  newWindow: (w, isPrivate) => { hub.open({ isPrivate }); },
  activate: (w, id) => w.activate(id),
  close: (w, id) => w.close(id ?? w.activeId),
  reopen: (w) => w.reopen(),
  pin(w, id) { const t = w.tab(id ?? w.activeId); t.pinned = !t.pinned; w.push(); },
  mute(w, id) { const t = w.tab(id ?? w.activeId); const c = t?.view?.webContents; c?.setAudioMuted(!c.isAudioMuted()); w.push(); },
  move(w, id, beforeId) {
    const t = w.tab(id), b = w.tab(beforeId);
    if (!t || t === b) return;
    w.tabs.splice(w.tabs.indexOf(t), 1);
    w.tabs.splice(b ? w.tabs.indexOf(b) : w.tabs.length, 0, t);
    w.arrange(); w.push();
  },
  duplicate(w, id) { const t = w.tab(id ?? w.activeId); w.add({ url: t.url, space: t.space, after: t }); },
  sleepOthers(w) { for (const t of w.tabs) w.sleep(t); },
  back: (w) => wcOf(w).navigationHistory.goBack(),
  forward: (w) => wcOf(w).navigationHistory.goForward(),
  reload(w, hard) { const t = w.active; if (t.error) return void w.load(t, t.error.url); const c = t.view?.webContents; if (hard) c?.reloadIgnoringCache(); else c?.reload(); },
  stop: (w) => w.active?.view?.webContents.stop(),
  allowHttp(w) { const http = w.active?.error?.http; if (!http) return; S().httpAllowed[parse(http).hostname] = true; store.settings.save(); w.load(w.active, http); },
  zoom(w, d) { const c = wcOf(w); c.setZoomFactor(d === 0 ? 1 : Math.min(4, Math.max(0.3, c.getZoomFactor() + d))); w.push(); },
  find(w, text, opts = {}) { if (text) wcOf(w).findInPage(text, opts); else wcOf(w).stopFindInPage('clearSelection'); },
  findStop: (w) => w.active?.view?.webContents.stopFindInPage('keepSelection'),
  split(w, id) {
    if (w.splitId) w.splitId = null;
    else {
      const other = w.tab(id) || w.tabs.filter((t) => t.space === w.space && t.id !== w.activeId).sort((a, b) => b.seen - a.seen)[0] || w.add({ background: true });
      if (other.id === w.activeId) return;
      w.wake(other); w.splitId = other.id;
    }
    w.arrange(); w.push();
  },
  setSpace: (w, id) => w.setSpace(id),
  addSpace(w, name, color) {
    const id = 's' + Date.now().toString(36);
    S().spaces.push({ id, name: String(name).trim().slice(0, 30) || 'Space', color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#6d7fd0' });
    store.settings.save(); w.setSpace(id);
  },
  async removeSpace(w, id) {
    if (id === 'main') throw new Error('The first space stays.');
    S().spaces = S().spaces.filter((s) => s.id !== id);
    store.settings.save();
    for (const x of hub.wins) {
      if (x.isPrivate) continue;
      if (x.space === id) x.setSpace('main');
      for (const t of x.tabs.filter((y) => y.space === id)) x.close(t.id);
      x.push();
    }
    await session.fromPartition(`persist:space-${id}`).clearData();
  },
  shields(w) {
    const key = site(w.active?.url || '');
    if (!key) return;
    if (S().shieldsOff[key]) delete S().shieldsOff[key]; else S().shieldsOff[key] = true;
    store.settings.save(); w.active.view?.webContents.reload(); w.push();
  },
  bookmark(w) {
    const t = w.active, list = store.bookmarks.data;
    if (!t || t.url.startsWith('vihari:') || t.secret) return;
    const i = list.findIndex((b) => b.url === t.url);
    if (i >= 0) list.splice(i, 1); else list.unshift({ url: t.url, title: t.title, at: Date.now() });
    store.bookmarks.save(); w.push();
  },
  bookmarks: (w, q = '') => store.bookmarks.data.filter((b) => (b.title + b.url).toLowerCase().includes(String(q).toLowerCase())).slice(0, 1000),
  removeBookmark(w, url) { store.bookmarks.data = store.bookmarks.data.filter((b) => b.url !== url); store.bookmarks.save(); w.push(); },
  async importBookmarks(w) {
    const home = app.getPath('appData');
    const found = ['BraveSoftware/Brave-Browser', 'Google/Chrome', 'google-chrome', 'Microsoft Edge', 'chromium', 'Chromium', 'Arc/User Data']
      .map((p) => path.join(home, p, 'Default', 'Bookmarks')).find((p) => fs.existsSync(p));
    const { filePaths } = await dialog.showOpenDialog(w.base, { title: 'Bookmarks', defaultPath: found || os.homedir(), properties: ['openFile', 'showHiddenFiles'] });
    if (!filePaths[0]) return 0;
    const raw = fs.readFileSync(filePaths[0], 'utf8'), out = [];
    if (raw.trimStart().startsWith('{')) {
      const walk = (n) => { if (n.type === 'url') out.push([n.url, n.name]); for (const c of n.children || []) walk(c); };
      Object.values(JSON.parse(raw).roots || {}).forEach((n) => n && typeof n === 'object' && walk(n));
    } else {
      const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
      for (const m of raw.matchAll(/<a\s[^>]*?href="([^"]+)"[^>]*>([^<]*)</gi)) out.push([plain(m[1]), plain(m[2])]);
    }
    const have = new Set(store.bookmarks.data.map((b) => b.url));
    const fresh = out.filter(([u]) => /^https?:/.test(u) && !have.has(u) && have.add(u));
    store.bookmarks.data.push(...fresh.map(([url, title]) => ({ url, title: title || url, at: Date.now() })));
    store.bookmarks.save();
    return fresh.length;
  },
  history: (w, q) => store.searchHistory(q, 300),
  removeHistory(w, url) { store.history.data = store.history.data.filter((h) => h.url !== url); store.history.save(); },
  topSites() {
    const seen = new Map();
    for (const h of store.history.data.slice(0, 3000)) { const k = site(h.url); const e = seen.get(k); if (e) e.n += h.n; else if (k) seen.set(k, { url: parse(h.url).origin, name: k, n: h.n }); }
    return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  },
  async clearData(w, kinds) {
    if (kinds.includes('history')) { store.history.data = []; store.history.save(); for (const x of hub.wins) x.closed = []; }
    const sessions = S().spaces.map((s) => session.fromPartition(s.id === 'main' ? 'persist:main' : `persist:space-${s.id}`));
    for (const s of sessions) {
      if (kinds.includes('cookies')) await s.clearStorageData();
      if (kinds.includes('cache')) await s.clearCache();
    }
    if (kinds.includes('permissions')) { S().permissions = {}; S().httpAllowed = {}; store.settings.save(); }
  },
  suggest(w, text) {
    const q = String(text).trim(), out = [], seen = new Set();
    if (!q) return out;
    const sum = calc(q);
    if (sum !== null) out.push({ kind: 'calc', title: `= ${sum}`, value: sum });
    const add = (kind, e) => { if (!seen.has(e.url)) { seen.add(e.url); out.push({ kind, title: e.title, url: e.url, id: e.id }); } };
    const words = q.toLowerCase().split(/\s+/), hit = (e) => { const h = (e.title + ' ' + e.url).toLowerCase(); return words.every((x) => h.includes(x)); };
    w.tabs.filter((t) => t.id !== w.activeId && !t.url.startsWith('vihari:') && hit(t)).slice(0, 3).forEach((t) => add('tab', t));
    store.bookmarks.data.filter(hit).slice(0, 3).forEach((b) => add('bookmark', b));
    store.searchHistory(q, 60).sort((a, b) => b.n - a.n).slice(0, 6).forEach((h) => add('history', h));
    return out.slice(0, 9);
  },
  set(w, key, value) {
    if (!EDITABLE.has(key)) throw new Error('Unknown setting.');
    if (key.endsWith('Url')) {
      const u = parse(value);
      if (!u || !/^https?:$/.test(u.protocol)) throw new Error('Enter an http(s) address.');
      if (u.protocol === 'http:' && !isPrivateHost(u.hostname)) throw new Error('Use https for a server outside your own network.');
    }
    S()[key] = key === 'sleepMinutes' ? Math.max(0, Math.min(1440, +value || 0)) : value;
    store.settings.save();
    if (key === 'theme') nativeTheme.themeSource = value;
    if (key === 'language') buildMenu();
    if (key === 'agentAccess') { if (value) return control.start(); control.stop(); }
    for (const x of hub.wins) x.push();
  },
  setSecret(w, name, value) { if (!SECRETS.includes(name)) throw new Error('Unknown secret.'); return store.setSecret(name, String(value).trim()); },
  hasSecrets: () => Object.fromEntries(SECRETS.map((k) => [k, !!store.secret(k)])),
  download(w, id, action) {
    const d = downloads.get(id);
    if (!d) return;
    if (action === 'pause') { d.paused = true; d.item?.pause(); }
    if (action === 'resume') { d.paused = false; d.item?.resume(); }
    if (action === 'cancel') d.item?.cancel();
    if (action === 'show') shell.showItemInFolder(d.path);
    if (action === 'open' && d.state === 'completed') return shell.openPath(d.path);
    if (action === 'forget' && !d.item) downloads.delete(id);
    w.push();
  },
  async reader(w) {
    const t = w.active;
    if (t?.reader) { t.reader = null; w.arrange(); w.push(); return; }
    const a = await page.article(wcOf(w));
    if (!a.blocks.length) throw new Error('No article was found on this page.');
    t.reader = a;
    w.arrange(); w.push();
  },
  async screenshot(w) {
    const image = await wcOf(w).capturePage();
    const file = path.join(app.getPath('downloads'), `vihari-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    fs.writeFileSync(file, image.toPNG());
    clipboard.writeImage(image);
    return path.basename(file);
  },
  async pdf(w) {
    const file = path.join(app.getPath('downloads'), `${(w.active.title || 'page').replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').trim().slice(0, 80) || 'page'}-${Date.now()}.pdf`);
    fs.writeFileSync(file, await wcOf(w).printToPDF({ printBackground: true }));
    return path.basename(file);
  },
  print: (w) => wcOf(w).print(),
  devtools: (w) => wcOf(w).toggleDevTools(),
  pip: (w) => wcOf(w).executeJavaScript('(async()=>{const v=[...document.querySelectorAll("video")].sort((a,b)=>b.clientWidth-a.clientWidth)[0]; if(!v) return false; if(document.pictureInPictureElement) await document.exitPictureInPicture(); else await v.requestPictureInPicture(); return true})()', true)
    .then((ok) => { if (!ok) throw new Error('No video was found on this page.'); }),
  copyUrl: (w) => clipboard.writeText(w.active.url),
  copy: (w, text) => clipboard.writeText(String(text)),
  async addExtension(w) {
    const { filePaths } = await dialog.showOpenDialog(w.base, { properties: ['openDirectory'] });
    if (!filePaths[0]) return null;
    const ext = await session.fromPartition('persist:main').extensions.loadExtension(filePaths[0]);
    S().extensions = [...new Set([...S().extensions, filePaths[0]])];
    store.settings.save(); w.push();
    return ext.name;
  },
  removeExtension(w, dir) {
    S().extensions = S().extensions.filter((d) => d !== dir);
    store.settings.save();
    for (const s of S().spaces) { const e = session.fromPartition(s.id === 'main' ? 'persist:main' : `persist:space-${s.id}`).extensions; for (const x of e.getAllExtensions()) if (x.path === dir) e.removeExtension(x.id); }
    w.push();
  },
  makeDefault: () => ['http', 'https'].every((p) => app.setAsDefaultProtocolClient(p)),

  aiStatus: () => ai.status(),
  async openAssistant(w, name) {
    if (name === 'vidya') return void w.add({ url: ai.base('vidya') + '/' });
    // The dashboard address carries the bridge token, so this tab stays out of history, sessions and agents.
    const t = w.add({ url: ai.base('jarvis') + '/hud', title: 'Jarvis', secret: true, asleep: true, background: true });
    t.asleep = false;
    w.load(t, `${ai.base('jarvis')}/hud?t=${encodeURIComponent(store.secret('jarvisToken'))}`);
    w.activate(t.id);
  },
  async chat(w, job, { provider, messages, tabs = [], act }) {
    const abort = new AbortController();
    jobs.set(job, abort);
    const emit = (d) => w.send('ai', { job, ...d });
    try {
      const pages = await readTabs(w, tabs);
      const text = act && provider !== 'jarvis'
        ? await agent({ ai, provider, messages, ctx: toolContext(w, provider === 'vidya' ? 'Vidya' : 'Assistant'), signal: abort.signal, emit })
        : (await ai.chat({ provider, messages, pages, signal: abort.signal, onText: (delta) => emit({ delta }) })).text;
      return { text };
    } catch (e) {
      if (e.name === 'AbortError' || abort.signal.aborted) return { stopped: true };
      throw e;
    } finally { jobs.delete(job); }
  },
  stopChat: (w, job) => jobs.get(job)?.abort(),
  transcribe: (w, provider, wav) => { if (!(wav instanceof Uint8Array) || wav.length > 7.5e6) throw new Error('Keep recordings under three minutes.'); return ai.transcribe(provider, wav); },
  async look(w, question) { return ai.look(await wcOf(w).capturePage(), question || 'Describe this page.'); },
  async saveVidya(w) { const [p] = await readTabs(w, [w.activeId]); await ai.saveToVidya(p.title, `${p.url}\n\n${p.text}`); return p.title; },
  rememberVidya: (w, text) => ai.saveToVidya(text.slice(0, 60), text, 'memory'),
};

ipcMain.handle('ui', async (event, name, args) => {
  const w = [...hub.wins].find((x) => x.ui.webContents === event.sender);
  if (!w || event.senderFrame !== event.sender.mainFrame || !Object.hasOwn(commands, name)) throw new Error('Not allowed.');
  // Errors travel as data so the interface shows the sentence, not Electron's wrapper around it.
  try { return { value: await commands[name](w, ...args) }; } catch (e) { return { error: e.message || String(e) }; }
});

// --- menu and shortcuts --------------------------------------------------------
function buildMenu() {
  const L = hub.label;
  const run = (name, ...args) => () => { const w = hub.wins.has(hub.last) ? hub.last : null; if (w) Promise.resolve().then(() => commands[name](w, ...args)).catch((e) => w.send('toast', { detail: e.message })); else if (name === 'newTab' || name === 'newWindow') hub.open({ isPrivate: args[0] === true }); };
  const ui = (type, data) => () => hub.last?.send(type, data);
  const item = (label, accelerator, click, more = {}) => ({ label: L(label), accelerator, click, ...more });
  const hidden = (accelerator, click) => ({ label: accelerator, accelerator, click, visible: false, acceleratorWorksWhenHidden: true });
  const line = { type: 'separator' };
  const cycle = (d) => () => { const w = hub.last; if (!w) return; const t = w.tabs.filter((x) => x.space === w.space); w.activate(t[(t.indexOf(w.active) + d + t.length) % t.length].id); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: L('File'), submenu: [
      item('New tab', 'CmdOrCtrl+T', run('newTab')), item('New window', 'CmdOrCtrl+N', run('newWindow', false)), item('New private window', 'CmdOrCtrl+Shift+N', run('newWindow', true)),
      item('Reopen closed tab', 'CmdOrCtrl+Shift+T', run('reopen')), line, item('Address bar', 'CmdOrCtrl+L', ui('focus', 'address')), item('Command palette', 'CmdOrCtrl+K', ui('focus', 'palette')), line,
      item('Save as PDF', 'CmdOrCtrl+Shift+P', run('pdf')), item('Print', 'CmdOrCtrl+P', run('print')), item('Close tab', 'CmdOrCtrl+W', run('close')), ...(process.platform === 'darwin' ? [] : [line, { role: 'quit' }]) ] },
    { role: 'editMenu' },
    { label: L('View'), submenu: [
      item('Reload', 'CmdOrCtrl+R', run('reload')), item('Reload without cache', 'CmdOrCtrl+Shift+R', run('reload', true)), hidden('F5', run('reload')), item('Find in page', 'CmdOrCtrl+F', ui('focus', 'find')), line,
      item('Zoom in', 'CmdOrCtrl+=', run('zoom', 0.1)), hidden('CmdOrCtrl+Plus', run('zoom', 0.1)), item('Zoom out', 'CmdOrCtrl+-', run('zoom', -0.1)), item('Actual size', 'CmdOrCtrl+0', run('zoom', 0)), line,
      item('Reader', 'CmdOrCtrl+Alt+R', run('reader')), item('Split view', 'CmdOrCtrl+Shift+S', run('split')), item('Picture in picture', 'CmdOrCtrl+Alt+P', run('pip')), item('Assistant', 'CmdOrCtrl+J', ui('focus', 'assistant')), line,
      item('Inspect', process.platform === 'darwin' ? 'Cmd+Alt+I' : 'Ctrl+Shift+I', run('devtools')), { role: 'togglefullscreen' } ] },
    { label: L('History'), submenu: [
      item('Back', process.platform === 'darwin' ? 'Cmd+[' : 'Alt+Left', run('back')), item('Forward', process.platform === 'darwin' ? 'Cmd+]' : 'Alt+Right', run('forward')), line,
      item('History', 'CmdOrCtrl+Y', run('go', 'vihari://history', { newTab: true })), item('Bookmarks', 'CmdOrCtrl+Shift+B', run('go', 'vihari://bookmarks', { newTab: true })), item('Bookmark this page', 'CmdOrCtrl+D', run('bookmark')),
      item('Downloads', 'CmdOrCtrl+Shift+J', run('go', 'vihari://downloads', { newTab: true })), item('Settings', 'CmdOrCtrl+,', run('go', 'vihari://settings', { newTab: true })) ] },
    { label: L('Tabs'), submenu: [ item('Next tab', 'Ctrl+Tab', cycle(1)), item('Previous tab', 'Ctrl+Shift+Tab', cycle(-1)), item('Pin or unpin', 'CmdOrCtrl+Shift+K', run('pin')), item('Mute or unmute', 'CmdOrCtrl+M', run('mute'), process.platform === 'darwin' ? { accelerator: 'Cmd+Shift+M' } : {}), item('Sleep other tabs', '', run('sleepOthers')),
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => hidden(`CmdOrCtrl+${n}`, () => { const w = hub.last; const t = w?.tabs.filter((x) => x.space === w.space); const pick = n === 9 ? t?.at(-1) : t?.[n - 1]; if (pick) w.activate(pick.id); })) ] },
    { role: 'windowMenu' },
  ]));
}

// --- life cycle -----------------------------------------------------------------
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (e) => e.preventDefault());
});
app.on('second-instance', (_e, argv) => {
  const url = argv.slice(1).find((a) => /^https?:\/\//.test(a));
  const w = hub.everyday() || hub.open();
  if (url) w.go(url, { newTab: true });
  w.base.show();
});
let pendingUrl = process.argv.slice(1).find((a) => /^https?:\/\//.test(a));
app.on('open-url', (e, url) => {
  e.preventDefault();
  if (!/^https?:\/\//.test(url)) return;
  if (!app.isReady() || !shields) pendingUrl = url; else (hub.everyday() || hub.open()).go(url, { newTab: true });
});

app.whenReady().then(() => {
  nativeTheme.themeSource = S().theme;
  shields = new Shields(store, (id) => { const o = hub.byContents.get(id); if (o) { o.tab.blocked++; o.win.push(); } });
  ai = new AI(store);
  control = new Control(outside);
  // Only the browser's own interface uses this session, and only its microphone button needs a permission.
  const ui = session.fromPartition('ui');
  ui.setPermissionRequestHandler((_wc, perm, done, d) => done(perm === 'media' && !(d.mediaTypes || []).includes('video')));
  ui.setPermissionCheckHandler((_wc, perm, _o, d) => perm === 'media' && d.mediaType !== 'video');
  buildMenu();
  shields.load().then(() => { for (const w of hub.wins) w.push(); });
  if (S().agentAccess) control.start().catch((e) => console.error(e));
  const saved = S().restore ? store.session.data.windows : [];
  if (saved.length) saved.forEach((s) => hub.open({ saved: s })); else hub.open();
  if (pendingUrl) hub.last.go(pendingUrl, { newTab: true });
  nativeTheme.on('updated', () => { for (const w of hub.wins) if (process.platform !== 'darwin') w.base.setTitleBarOverlay(w.titleOverlay()); });
  setInterval(() => {
    const limit = S().sleepMinutes * 60e3;
    if (limit) for (const w of hub.wins) for (const t of w.tabs) if (t.view && !t.audible && !t.dirty && !t.loading && Date.now() - t.seen > limit) w.sleep(t);
  }, 60e3);
});
app.on('activate', () => { if (!hub.wins.size && shields) hub.open(store.session.data.windows[0] ? { saved: store.session.data.windows[0] } : {}); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { hub.saveSession(); quitting = true; });
app.on('will-quit', () => { control?.stop(); store.flush(); });
if (process.env.VIHARI_TEST) globalThis.vihari = { hub, commands, store, get shields() { return shields; } };
