'use strict';
const path = require('node:path');
const { BaseWindow, WebContentsView, Menu, clipboard, shell, session, nativeTheme, screen } = require('electron');
const { resolveInput, parse, isPrivateHost, ENGINES, site } = require('./urls');

let nextId = 1, nextPrivate = 1;
const INTERNAL = /^vihari:\/\/(\w+)$/;
const TITLES = { newtab: 'New tab', settings: 'Settings', history: 'History', bookmarks: 'Bookmarks', downloads: 'Downloads' };

class Win {
  constructor(hub, { isPrivate = false, saved } = {}) {
    this.hub = hub;
    this.isPrivate = isPrivate;
    this.partition = isPrivate ? `private-${nextPrivate++}` : null;
    this.tabs = [];
    this.closed = [];
    this.asks = new Map();
    this.bounds = { x: 0, y: 0, width: 0, height: 0 };
    this.space = saved?.space || hub.store.settings.data.spaces[0].id;
    this.lastActive = {};
    const area = screen.getPrimaryDisplay().workAreaSize;
    this.base = new BaseWindow({
      width: Math.min(1440, area.width), height: Math.min(920, area.height), minWidth: 720, minHeight: 480, title: 'Vihari',
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden', trafficLightPosition: { x: 14, y: 16 },
      ...(process.platform === 'darwin' ? {} : { titleBarOverlay: this.titleOverlay() }),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#161a1d' : '#f1f3f2', ...(saved?.bounds || {}),
    });
    this.ui = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), partition: 'ui', sandbox: true, contextIsolation: true } });
    this.ui.setBackgroundColor('#00000000');
    this.base.contentView.addChildView(this.ui);
    this.fit();
    this.base.on('resize', () => this.fit());
    this.base.on('focus', () => { hub.last = this; });
    this.base.on('close', () => hub.closing(this));
    this.base.on('closed', () => {
      for (const t of this.tabs) this.drop(t);
      for (const done of this.asks.values()) done(false);
      if (!this.ui.webContents.isDestroyed()) this.ui.webContents.close();
      if (this.isPrivate) session.fromPartition(this.partition).clearStorageData();
      hub.wins.delete(this);
    });
    const uiwc = this.ui.webContents;
    uiwc.on('will-navigate', (e) => e.preventDefault());
    uiwc.setWindowOpenHandler(() => ({ action: 'deny' }));
    uiwc.loadFile(path.join(__dirname, 'ui/index.html'));

    for (const t of saved?.tabs || []) this.add({ ...t, asleep: true, background: true });
    if (this.tabs.length) this.activate(this.tabs[Math.min(saved.active || 0, this.tabs.length - 1)].id);
    else this.add({});
  }

  titleOverlay() { const dark = nativeTheme.shouldUseDarkColors; return { color: dark ? '#161a1d' : '#f1f3f2', symbolColor: dark ? '#dfe5e4' : '#1c2426', height: 43 }; }
  fit() { const [width, height] = this.base.getContentSize(); this.ui.setBounds({ x: 0, y: 0, width, height }); this.arrange(); }
  get active() { return this.tabs.find((t) => t.id === this.activeId); }
  get split() { return this.tabs.find((t) => t.id === this.splitId); }
  tab(id) { return this.tabs.find((t) => t.id === id); }
  sessionFor(space) {
    if (this.isPrivate) return this.hub.prepare(session.fromPartition(this.partition));
    return this.hub.prepare(session.fromPartition(space === 'main' ? 'persist:main' : `persist:space-${space}`));
  }

  // --- tabs ---------------------------------------------------------------
  add({ url = 'vihari://newtab', title, space = this.space, pinned = false, background = false, asleep = false, after, view, secret = false, entries, index }) {
    const tab = { id: nextId++, url, title: title || TITLES[url.match(INTERNAL)?.[1]] || url, space, pinned, secret, asleep, entries, index, blocked: 0, seen: Date.now(), view: null };
    const at = after ? this.tabs.indexOf(after) + 1 : this.tabs.length;
    this.tabs.splice(at, 0, tab);
    if (view) this.adopt(tab, view);
    if (!background) this.activate(tab.id);
    if (!view && !asleep && !INTERNAL.test(url)) this.load(tab, url);
    this.push();
    return tab;
  }

  adopt(tab, view) {
    tab.view = view;
    tab.asleep = false;
    const wc = view.webContents;
    this.hub.byContents.set(wc.id, { win: this, tab });
    wc.setWebRTCIPHandlingPolicy('default_public_interface_only');
    view.setBackgroundColor('#ffffff');
    const update = () => this.push();
    const moved = (url) => {
      // A secret tab's address can hold a token, so its query is never shown or stored.
      tab.url = tab.secret ? url.split(/[?#]/)[0] : url;
      tab.error = null; tab.reader = null;
      if (!this.isPrivate && !tab.secret && /^https?:/.test(url)) this.hub.store.visit(url, wc.getTitle());
      this.arrange(); update();
    };
    wc.on('did-start-loading', () => { tab.loading = true; update(); });
    wc.on('did-stop-loading', () => { tab.loading = false; update(); });
    wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { tab.blocked = 0; tab.favicon = null; tab.dirty = false; } });
    wc.on('did-navigate', (_e, url) => moved(url));
    wc.on('did-navigate-in-page', (_e, url, main) => main && moved(url));
    wc.on('page-title-updated', (_e, title) => { tab.title = title; if (!this.isPrivate && !tab.secret) this.hub.store.retitle(tab.url, title); update(); });
    wc.on('page-favicon-updated', (_e, icons) => this.favicon(tab, icons[0]));
    wc.on('audio-state-changed', (e) => { tab.audible = e.audible; update(); });
    wc.on('did-fail-load', (_e, code, text, url, main) => {
      if (!main || code === -3) return;
      const upgraded = this.hub.shields.upgraded.get(wc.id);
      const http = upgraded && parse(url)?.hostname === parse(upgraded.url)?.hostname ? upgraded.url : null;
      tab.error = { code, text, url, http };
      tab.url = url; tab.loading = false;
      this.arrange(); update();
    });
    wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') { tab.error = { code: 0, text: 'CRASHED', url: tab.url }; this.arrange(); update(); } });
    wc.on('found-in-page', (_e, r) => this.send('found', { n: r.activeMatchOrdinal, of: r.matches }));
    wc.on('enter-html-full-screen', () => { this.full = tab.id; this.arrange(); });
    wc.on('leave-html-full-screen', () => { this.full = null; this.arrange(); });
    wc.on('input-event', (_e, input) => {
      if (/^(mouseDown|rawKeyDown|keyDown|touchStart|gestureTap)$/.test(input.type)) { tab.input = Date.now(); if (/Key/i.test(input.type)) tab.dirty = true; }
      if (input.type === 'mouseDown' && this.splitId && this.activeId !== tab.id && this.splitId === tab.id) { this.splitId = this.activeId; this.activeId = tab.id; this.push(); }
    });
    wc.on('context-menu', (_e, p) => this.contextMenu(tab, p));
    wc.on('destroyed', () => { if (tab.view === view) { tab.view = null; this.close(tab.id); } });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (!/^(https?:|about:blank|blob:)/.test(url)) return { action: 'deny' };
      // No click or key press just before means the page opened it by itself.
      if (Date.now() - (tab.input || 0) > 5000) { this.send('toast', { key: 'popup', detail: site(tab.url) }); return { action: 'deny' }; }
      return {
        action: 'allow',
        createWindow: (options) => {
          const child = new WebContentsView(options);
          this.add({ url, space: tab.space, after: tab, background: disposition === 'background-tab', view: child });
          if (!options.webContents) child.webContents.loadURL(url);
          return child.webContents;
        },
      };
    });
  }

  load(tab, url) {
    if (INTERNAL.test(url)) {
      this.unload(tab);
      Object.assign(tab, { url, title: TITLES[url.match(INTERNAL)[1]] || url, favicon: null, error: null, reader: null, asleep: false, entries: null, loading: false, secret: false });
      this.arrange(); this.push();
      return null;
    }
    if (!tab.view) this.adopt(tab, new WebContentsView({ webPreferences: { session: this.sessionFor(tab.space), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true } }));
    tab.error = null; tab.reader = null;
    if (!tab.secret) tab.url = url;
    tab.view.webContents.loadURL(url).catch(() => {});
    this.arrange(); this.push();
    return tab.view.webContents;
  }

  wake(tab) {
    if (!tab.asleep) return;
    tab.asleep = false;
    if (INTERNAL.test(tab.url)) return;
    const { entries, index, url } = tab;
    tab.entries = null;
    this.adopt(tab, new WebContentsView({ webPreferences: { session: this.sessionFor(tab.space), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true } }));
    const wc = tab.view.webContents;
    if (entries?.length) wc.navigationHistory.restore({ entries, index }).catch(() => {}); else wc.loadURL(url).catch(() => {});
  }

  sleep(tab) {
    if (!tab.view || tab.id === this.activeId || tab.id === this.splitId) return;
    const h = tab.view.webContents.navigationHistory;
    tab.entries = h.getAllEntries(); tab.index = h.getActiveIndex();
    this.unload(tab);
    tab.asleep = true; tab.loading = false;
    this.push();
  }

  unload(tab) {
    const view = tab.view;
    if (!view) return;
    tab.view = null;
    this.drop({ view });
  }
  drop({ view }) {
    if (!view) return;
    if (!this.base.isDestroyed()) this.base.contentView.removeChildView(view);
    if (view.webContents && !view.webContents.isDestroyed()) { this.hub.byContents.delete(view.webContents.id); view.webContents.close(); }
  }

  activate(id) {
    const tab = this.tab(id);
    if (!tab) return;
    if (id === this.splitId) this.splitId = this.activeId;
    else if (this.split && this.split.space !== tab.space) this.splitId = null;
    if (this.active) this.active.seen = Date.now();
    this.activeId = id;
    this.space = tab.space;
    this.lastActive[tab.space] = id;
    tab.seen = Date.now();
    this.wake(tab);
    this.arrange();
    this.push();
    if (tab.view && !tab.error) tab.view.webContents.focus(); else if (!this.ui.webContents.isDestroyed()) this.ui.webContents.focus();
  }

  close(id) {
    const tab = this.tab(id);
    if (!tab) return;
    const peers = this.tabs.filter((t) => t.space === tab.space);
    const i = peers.indexOf(tab);
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      const h = tab.view.webContents.navigationHistory;
      tab.entries = h.getAllEntries(); tab.index = h.getActiveIndex();
    }
    if (!INTERNAL.test(tab.url) && !tab.secret) this.closed.push({ url: tab.url, title: tab.title, space: tab.space, pinned: tab.pinned, entries: tab.entries, index: tab.index, asleep: true });
    if (this.closed.length > 30) this.closed.shift();
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    this.unload(tab);
    if (this.splitId === id) this.splitId = null;
    if (this.activeId === id) {
      const next = this.split || peers[i + 1] || peers[i - 1];
      if (next) { if (next.id === this.splitId) this.splitId = null; this.activeId = null; this.activate(next.id); }
      else if (this.tabs.length === 0) return this.base.close();
      else { const space = tab.space; this.activeId = null; this.add({ space }); }
    }
    this.arrange(); this.push();
  }

  reopen() { const t = this.closed.pop(); if (t) this.add({ ...t, space: this.hub.store.settings.data.spaces.some((s) => s.id === t.space) ? t.space : this.space }); }

  setSpace(id) {
    const last = this.tab(this.lastActive[id]) || this.tabs.find((t) => t.space === id);
    if (last) this.activate(last.id); else this.add({ space: id });
  }

  go(input, { newTab = false, background = false } = {}) {
    const url = resolveInput(input, this.hub.store.settings.data.engine);
    if (!url) return;
    if (newTab || !this.active) this.add({ url, background });
    else { this.active.entries = null; this.active.asleep = false; this.load(this.active, url); this.active.view?.webContents.focus(); }
  }

  // --- layout -------------------------------------------------------------
  /** The interface is one transparent layer: below the page normally, above it when a menu or dialog is open. */
  arrange() {
    if (this.base.isDestroyed()) return;
    const cv = this.base.contentView;
    const shown = [this.active, this.split].filter((t) => t?.view && !t.error && !t.reader);
    for (const t of this.tabs) if (t.view && !shown.includes(t)) t.view.setVisible(false);
    const b = this.bounds, both = !!(this.active && this.split), half = Math.floor((b.width - 6) / 2);
    const order = both && this.tabs.indexOf(this.split) < this.tabs.indexOf(this.active) ? [this.split, this.active] : [this.active, this.split];
    const [w, h] = this.base.getContentSize();
    for (const t of shown) {
      const full = this.full === t.id;
      t.view.setBounds(full ? { x: 0, y: 0, width: w, height: h }
        : both ? { x: b.x + (order[0] === t ? 0 : half + 6), y: b.y, width: half, height: b.height } : b);
      t.view.setBorderRadius(full ? 0 : 8);
      t.view.setVisible(full || (!this.full && b.width > 0));
      if (!cv.children.includes(t.view)) cv.addChildView(t.view);
    }
    const kids = cv.children;
    if (this.overlay && !this.full) { if (kids[kids.length - 1] !== this.ui) cv.addChildView(this.ui); }
    else if (kids[0] !== this.ui) cv.addChildView(this.ui, 0);
  }

  // --- interface ----------------------------------------------------------
  send(type, data) { if (!this.ui.webContents.isDestroyed()) this.ui.webContents.send('event', type, data); }
  push() { this.timer ??= setTimeout(() => { this.timer = null; if (!this.base.isDestroyed()) { this.send('state', this.state()); this.hub.saveSession(); } }, 30); }

  state() {
    const s = this.hub.store.settings.data;
    const nav = this.active?.view?.webContents.navigationHistory;
    return {
      isPrivate: this.isPrivate, space: this.space, spaces: this.isPrivate ? [] : s.spaces, activeId: this.activeId, splitId: this.splitId,
      canBack: !!nav?.canGoBack(), canForward: !!nav?.canGoForward(), zoom: this.active?.view ? Math.round(this.active.view.webContents.getZoomFactor() * 100) : 100,
      shields: this.active ? !s.shieldsOff[site(this.active.url)] : true, lists: this.hub.shields.status,
      bookmarked: !!this.active && this.hub.store.bookmarks.data.some((b) => b.url === this.active.url),
      settings: s, engines: Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v.name])),
      tabs: this.tabs.map((t) => ({ id: t.id, url: t.url, title: t.title, favicon: t.favicon, space: t.space, pinned: t.pinned, loading: t.loading, audible: t.audible,
        muted: !!t.view?.webContents.isAudioMuted(), asleep: t.asleep, error: t.error, reader: t.reader ? { ...t.reader, text: undefined } : null, blocked: t.blocked, live: !!t.view })),
      downloads: this.hub.downloadList(this.isPrivate ? this : null),
    };
  }

  /** Shows a question in the browser's own interface and waits. Resolves false when dismissed. */
  ask(info) {
    return new Promise((done) => {
      const id = nextId++;
      const end = (v) => { if (this.asks.delete(id)) { clearTimeout(timer); this.send('unask', id); done(v); } };
      const timer = setTimeout(() => end(false), 150000);
      this.asks.set(id, end);
      this.send('ask', { id, ...info });
      if (info.kind === 'agent' && !this.base.isFocused()) this.base.flashFrame(true);
    });
  }

  async favicon(tab, url) {
    if (!url || !tab.view) return;
    try {
      if (!url.startsWith('data:image/')) {
        if (!/^https?:/.test(url) || (isPrivateHost(parse(url).hostname) && !isPrivateHost(parse(tab.url)?.hostname))) return;
        const res = await tab.view.webContents.session.fetch(url, { credentials: 'omit' });
        const type = (res.headers.get('content-type') || '').split(';')[0];
        const data = Buffer.from(await res.arrayBuffer());
        if (!res.ok || !/^image\//.test(type) || data.length > 150000) return;
        url = `data:${type};base64,${data.toString('base64')}`;
      }
      tab.favicon = url;
      this.push();
    } catch {}
  }

  contextMenu(tab, p) {
    const wc = tab.view.webContents, L = this.hub.label.bind(this.hub);
    const items = [], add = (...x) => items.push(...x), line = { type: 'separator' };
    const web = /^https?:/.test(p.linkURL);
    if (web) add({ label: L('Open link in new tab'), click: () => this.add({ url: p.linkURL, space: tab.space, after: tab, background: true }) },
      { label: L('Open link in split view'), click: () => { this.splitId = this.add({ url: p.linkURL, space: tab.space, after: tab, background: true }).id; this.arrange(); this.push(); } },
      { label: L('Open link in private window'), click: () => this.hub.open({ isPrivate: true, url: p.linkURL }) },
      { label: L('Copy link'), click: () => clipboard.writeText(p.linkURL) }, line);
    if (p.mediaType === 'image') add({ label: L('Save image'), click: () => wc.downloadURL(p.srcURL) }, { label: L('Copy image'), click: () => wc.copyImageAt(p.x, p.y) }, line);
    if (p.misspelledWord) add(...p.dictionarySuggestions.slice(0, 4).map((w) => ({ label: w, click: () => wc.replaceMisspelling(w) })), line);
    const text = p.selectionText.trim();
    if (p.isEditable) add({ role: 'undo' }, { role: 'redo' }, line, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' }, line);
    else if (text) add({ role: 'copy' });
    if (text) add({ label: L('Search the web for selection'), click: () => this.go('? ' + text.slice(0, 300), { newTab: true }) },
      { label: L('Explain with assistant'), click: () => this.send('assist', { action: 'explain', text: text.slice(0, 8000) }) },
      { label: L('Translate to Telugu'), click: () => this.send('assist', { action: 'telugu', text: text.slice(0, 8000) }) },
      { label: L('Remember in Vidya'), click: () => this.send('assist', { action: 'remember', text: text.slice(0, 500) }) }, line);
    if (!web && !text && !p.isEditable) add({ label: L('Back'), enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: L('Reload'), click: () => wc.reload() },
      { label: L('Summarize page'), click: () => this.send('assist', { action: 'summary' }) }, line);
    add({ label: L('Inspect'), click: () => wc.inspectElement(p.x, p.y) });
    Menu.buildFromTemplate(items).popup({ window: this.base });
  }

  saved() {
    const keep = this.tabs.filter((t) => !t.secret);
    return { bounds: this.base.getNormalBounds(), space: this.space, active: Math.max(0, keep.indexOf(this.active)),
      tabs: keep.map((t) => ({ url: t.url, title: t.title, space: t.space, pinned: t.pinned })) };
  }
}
module.exports = { Win };
