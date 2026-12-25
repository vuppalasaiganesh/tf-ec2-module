'use strict';
// Pure URL logic: no Electron, so it is unit tested directly.
const { getDomain } = require('tldts');

const ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
};
const BANGS = {
  g: ENGINES.google.url, d: ENGINES.duckduckgo.url, b: ENGINES.brave.url,
  yt: 'https://www.youtube.com/results?search_query=%s',
  gh: 'https://github.com/search?q=%s',
  w: 'https://en.wikipedia.org/w/index.php?search=%s',
  te: 'https://te.wikipedia.org/w/index.php?search=%s',
  so: 'https://stackoverflow.com/search?q=%s',
  npm: 'https://www.npmjs.com/search?q=%s',
  maps: 'https://www.google.com/maps/search/%s',
};
const TRACKING = /^(utm_\w+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|mc_eid|mc_cid|igshid|twclid|ttclid|yclid|_hsenc|_hsmi|vero_id|oly_enc_id|oly_anon_id|mkt_tok|srsltid)$/i;

const parse = (u) => { try { return new URL(u); } catch { return null; } };
const fill = (tpl, q) => tpl.replace('%s', () => encodeURIComponent(q));

/** Loopback, LAN, link-local, carrier NAT (Tailscale) and local-only names. */
function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa)$/.test(h)) return true;
  if (h.includes(':')) {
    const v4 = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (v4) {
      const a = parseInt(v4[1], 16), b = parseInt(v4[2], 16);
      return isPrivateHost(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`);
    }
    return h === '::' || h === '::1' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h);
  }
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return !h.includes('.');
  const [a, b] = [+m[1], +m[2]];
  return a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/** Address bar text to a URL: an address when it looks like one, otherwise a search. */
function resolveInput(input, engine = 'duckduckgo') {
  const text = String(input).trim();
  if (!text) return null;
  const search = (ENGINES[engine] || ENGINES.duckduckgo).url;
  if (text.startsWith('?') && text.length > 1) return fill(search, text.slice(1).trim());
  const bang = text.match(/^!(\w+)\s+(.+)$/s) || (/\s!\w+$/.test(text) && text.match(/^(.+)\s!(\w+)$/s));
  if (bang) {
    const [key, q] = text.startsWith('!') ? [bang[1], bang[2]] : [bang[2], bang[1]];
    if (Object.hasOwn(BANGS, key)) return fill(BANGS[key], q.trim());
  }
  if (/^vihari:\/\/\w+$/.test(text)) return text;
  if (/^(https?|file|view-source):/i.test(text) && parse(text)) return parse(text).href;
  if (/^about:blank$/i.test(text)) return 'about:blank';
  if (!/\s/.test(text) && !text.includes('@')) {
    const u = parse('http://' + text);
    if (u && u.hostname) {
      const typed = text.split(/[/:?#]/)[0].toLowerCase();
      const ip = /^\d+\.\d+\.\d+\.\d+$/.test(typed) || text.startsWith('[');
      const known = getDomain(u.hostname, { validateHostname: true, allowPrivateDomains: false }) &&
        require('tldts').parse(u.hostname).isIcann;
      if (ip || typed === 'localhost' || /^[\w-]+:\d+(\/|$)/.test(text) || /\.(local|localhost)$/.test(typed) || known) {
        return (isPrivateHost(u.hostname) ? 'http://' : 'https://') + u.href.slice(7);
      }
    }
  }
  return fill(search, text);
}

/** Removes known tracking parameters. Returns the same string when nothing changed. */
function stripTracking(url) {
  const u = parse(url);
  if (!u || !u.search) return url;
  const parts = u.search.slice(1).split('&');
  const kept = parts.filter((p) => !TRACKING.test(p.split('=')[0]));
  if (kept.length === parts.length) return url;
  u.search = kept.join('&');
  return u.href;
}

const site = (url) => {
  const u = parse(url);
  if (!u || !/^(https?|wss?):$/.test(u.protocol)) return '';
  return getDomain(u.hostname, { allowPrivateDomains: true }) || u.hostname;
};
const isThirdParty = (url, top) => { const a = site(url), b = site(top); return !!a && !!b && a !== b; };

/** Safe arithmetic for the address bar: numbers, + - * / % ^ and brackets. No eval. */
function calc(text) {
  const s = String(text).replace(/\s+/g, '');
  if (!/^[\d.+\-*/%^()]+$/.test(s) || !/\d[+\-*/%^]/.test(s) || s.length > 100) return null;
  let i = 0;
  const atom = () => {
    if (s[i] === '-') { i++; return -power(); }
    if (s[i] === '(') { i++; const v = sum(); if (s[i++] !== ')') throw 0; return v; }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    return +m[0];
  };
  const power = () => { const v = atom(); if (s[i] === '^') { i++; return v ** power(); } return v; };
  const product = () => {
    let v = power();
    while ('*/%'.includes(s[i] || ' ')) { const o = s[i++], r = power(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; }
    return v;
  };
  const sum = () => {
    let v = product();
    while ('+-'.includes(s[i] || ' ')) { const o = s[i++], r = product(); v = o === '+' ? v + r : v - r; }
    return v;
  };
  try {
    const v = sum();
    return i === s.length && Number.isFinite(v) ? String(+v.toPrecision(12)) : null;
  } catch { return null; }
}

module.exports = { ENGINES, BANGS, resolveInput, stripTracking, isPrivateHost, isThirdParty, site, calc, parse };
