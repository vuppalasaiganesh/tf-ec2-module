'use strict';
// Network protection for every browsing session: filter lists, HTTPS upgrades, tracking parameters,
// third-party cookies, Global Privacy Control, and a wall between public sites and this machine's network.
const fs = require('node:fs');
const path = require('node:path');
const { app, ipcMain, net, webContents } = require('electron');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const { parse: parseHost } = require('tldts');
const { stripTracking, isPrivateHost, isThirdParty, site, parse } = require('./urls');

const WEEK = 7 * 864e5;

class Shields {
  constructor(store, onBlock) {
    this.s = store.settings;
    this.onBlock = onBlock;
    this.status = 'loading';
    this.upgraded = new Map(); // webContents id -> http URL that was upgraded
    ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => true);
    ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => this.cosmetics(event, url, msg));
  }

  async load() {
    const cache = path.join(app.getPath('userData'), 'filters.bin');
    const fetcher = (url, opts) => net.fetch(url, opts);
    const io = { path: cache, read: fs.promises.readFile, write: fs.promises.writeFile };
    try {
      const age = Date.now() - (await fs.promises.stat(cache).catch(() => ({ mtimeMs: 0 }))).mtimeMs;
      this.engine = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetcher, io);
      this.status = 'ready';
      if (age > WEEK && age < Date.now()) {
        const fresh = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetcher);
        await fs.promises.writeFile(cache, fresh.serialize());
        this.engine = fresh;
      }
    } catch (e) {
      if (!this.engine) this.status = 'failed';
      console.error('Filter lists:', e.message);
      setTimeout(() => this.load(), 5 * 60e3).unref();
    }
  }

  on(top) { return !this.s.data.shieldsOff[site(top)]; }

  topOf(details) {
    // During a main-frame load the committed URL is still the previous page.
    if (details.resourceType === 'mainFrame') return details.url;
    try {
      const top = details.frame?.top?.url;
      if (top && /^https?:/.test(top)) return top;
    } catch {}
    const wc = details.webContentsId && webContents.fromId(details.webContentsId);
    return (wc && !wc.isDestroyed() && wc.getURL()) || details.referrer || '';
  }

  attach(ses) {
    const all = { urls: ['<all_urls>'] };
    ses.registerPreloadScript({ type: 'frame', filePath: require.resolve('@ghostery/adblocker-electron-preload') });
    ses.webRequest.onBeforeRequest(all, (d, cb) => { try { cb(this.before(d)); } catch (e) { console.error(e); cb({}); } });
    ses.webRequest.onBeforeSendHeaders(all, (d, cb) => {
      const headers = d.requestHeaders;
      const top = this.topOf(d);
      if (this.s.data.gpc) headers['Sec-GPC'] = '1';
      if (this.dropCookies(d, top)) for (const k of Object.keys(headers)) if (k.toLowerCase() === 'cookie') delete headers[k];
      cb({ requestHeaders: headers });
    });
    ses.webRequest.onHeadersReceived(all, (d, cb) => {
      const top = this.topOf(d);
      const responseHeaders = d.responseHeaders || {};
      if (this.dropCookies(d, top)) for (const k of Object.keys(responseHeaders)) if (k.toLowerCase() === 'set-cookie') delete responseHeaders[k];
      if (this.engine && this.s.data.blockAds && this.on(top)) {
        return this.engine.onHeadersReceived({ ...d, responseHeaders }, (r) => cb(r.responseHeaders ? r : { responseHeaders }));
      }
      cb({ responseHeaders });
    });
  }

  dropCookies(d, top) {
    return this.s.data.blockThirdPartyCookies && d.resourceType !== 'mainFrame' && this.on(top) && isThirdParty(d.url, top);
  }

  before(d) {
    const s = this.s.data;
    const u = parse(d.url);
    if (!u || !/^(https?|wss?):$/.test(u.protocol)) return {};
    const top = this.topOf(d);
    if (d.resourceType === 'mainFrame') {
      if (d.method === 'GET') {
        const clean = s.stripTracking && this.on(d.url) ? stripTracking(d.url) : d.url;
        const c = parse(clean);
        if (s.httpsUpgrade && c.protocol === 'http:' && !isPrivateHost(c.hostname) && !s.httpAllowed[c.hostname] && (!c.port || c.port === '80')) {
          // A server that sends HTTPS straight back to HTTP would loop, so upgrade each address once per load.
          const last = this.upgraded.get(d.webContentsId);
          if (!last || last.url !== clean || Date.now() - last.at > 10000) {
            this.upgraded.set(d.webContentsId, { url: clean, at: Date.now() });
            c.protocol = 'https:';
            return { redirectURL: c.href };
          }
        }
        if (clean !== d.url) return { redirectURL: clean };
      }
      return {};
    }
    const t = parse(top);
    // A public page has no business reaching the router, Vidya, Jarvis or anything else on this network.
    if (t && /^https?:$/.test(t.protocol) && !isPrivateHost(t.hostname) && isPrivateHost(u.hostname)) {
      this.count(d);
      return { cancel: true };
    }
    if (!this.engine || !s.blockAds || !this.on(top)) return {};
    let out = {};
    this.engine.onBeforeRequest({ ...d, id: d.id, referrer: top || d.referrer }, (r) => { out = r; });
    if (out.cancel || out.redirectURL) this.count(d);
    return out;
  }

  count(d) {
    this.s.data.blockedTotal++;
    this.s.save();
    this.onBlock(d.webContentsId, site(d.url));
  }

  async cosmetics(event, url, msg) {
    const frame = event.senderFrame;
    if (!this.engine || !frame || !this.s.data.blockAds) return;
    const top = frame.top?.url || url;
    if (!/^https?:/.test(frame.url) || !this.on(top)) return;
    const host = parseHost(frame.url);
    const first = msg === undefined;
    const { active, styles, scripts } = this.engine.getCosmeticsFilters({
      url: frame.url, hostname: host.hostname || '', domain: host.domain || '',
      classes: msg?.classes, hrefs: msg?.hrefs, ids: msg?.ids,
      getBaseRules: first, getInjectionRules: first, getExtendedRules: false, getRulesFromHostname: first, getRulesFromDOM: !first,
    });
    if (active === false) return;
    if (styles) event.sender.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {});
    for (const code of scripts) frame.executeJavaScript(code).catch(() => {});
  }
}
module.exports = { Shields };
