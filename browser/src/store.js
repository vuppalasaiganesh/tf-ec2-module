'use strict';
// Local JSON storage. Everything stays in the profile folder on this machine.
const fs = require('node:fs');
const path = require('node:path');
const { app, safeStorage } = require('electron');

const file = (name) => path.join(app.getPath('userData'), name);

class Json {
  constructor(name, fallback) {
    this.path = file(name);
    this.data = fallback;
    try {
      const read = JSON.parse(fs.readFileSync(this.path, 'utf8'));
      this.data = Array.isArray(fallback) ? (Array.isArray(read) ? read : fallback) : { ...fallback, ...read };
    } catch (e) {
      // Keep an unreadable file for recovery instead of overwriting it.
      if (e.code !== 'ENOENT') { try { fs.renameSync(this.path, this.path + '.damaged'); } catch {} }
    }
  }
  save() { this.timer ??= setTimeout(() => this.flush(), 400); }
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    fs.writeFileSync(this.path + '.tmp', JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(this.path + '.tmp', this.path);
  }
}

const DEFAULTS = {
  language: 'en', engine: 'duckduckgo', theme: 'system', tabs: 'vertical', restore: true,
  sleepMinutes: 30, httpsUpgrade: true, blockAds: true, blockThirdPartyCookies: true, stripTracking: true,
  gpc: true, shieldsOff: {}, httpAllowed: {}, permissions: {}, blockedTotal: 0, askDownload: false,
  spaces: [{ id: 'main', name: 'Personal', color: '#d98a1f' }, { id: 'work', name: 'Work', color: '#2f8f83' }],
  provider: 'vidya', replyLanguage: 'auto', agentAccess: false, extensions: [],
  vidyaUrl: 'http://127.0.0.1:8766', jarvisUrl: 'http://127.0.0.1:8765', customUrl: 'http://127.0.0.1:11434/v1', customModel: '',
};
const SECRETS = ['vidyaKey', 'jarvisToken', 'customKey'];

class Store {
  constructor() {
    this.settings = new Json('settings.json', DEFAULTS);
    this.bookmarks = new Json('bookmarks.json', []);
    this.history = new Json('history.json', []);
    this.session = new Json('session.json', { windows: [] });
    this.vault = new Json('secrets.json', {});
    this.memory = {};
  }
  flush() { for (const j of [this.settings, this.bookmarks, this.history, this.session, this.vault]) if (j.timer) j.flush(); }

  secret(name) {
    if (this.memory[name] !== undefined) return this.memory[name];
    try { return this.vault.data[name] ? safeStorage.decryptString(Buffer.from(this.vault.data[name], 'base64')) : ''; } catch { return ''; }
  }
  /** Encrypted by the operating system keychain; kept only in memory if there is none. */
  setSecret(name, value) {
    if (!SECRETS.includes(name)) throw new Error('Unknown secret.');
    this.memory[name] = value;
    const strong = safeStorage.isEncryptionAvailable() &&
      (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
    if (!value) delete this.vault.data[name];
    else if (strong) this.vault.data[name] = safeStorage.encryptString(value).toString('base64');
    this.vault.save();
    return { persisted: !value || strong };
  }

  visit(url, title) {
    const h = this.history.data;
    const i = h.findIndex((e, n) => n < 500 && e.url === url);
    const old = i >= 0 ? h.splice(i, 1)[0] : null;
    h.unshift({ url, title: title || old?.title || url, at: Date.now(), n: (old?.n || 0) + 1 });
    if (h.length > 20000) h.length = 20000;
    this.history.save();
  }
  retitle(url, title) {
    const e = this.history.data.slice(0, 50).find((x) => x.url === url);
    if (e && title) { e.title = title; this.history.save(); }
  }
  searchHistory(q, limit = 200) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    for (const e of this.history.data) {
      const hay = (e.title + ' ' + e.url).toLowerCase();
      if (words.every((w) => hay.includes(w))) { out.push(e); if (out.length >= limit) break; }
    }
    return out;
  }
}
module.exports = { Store, DEFAULTS, SECRETS };
