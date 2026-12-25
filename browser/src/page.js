'use strict';
// Reads and acts on pages from an isolated JavaScript world, so page scripts cannot see or tamper with it.
const fs = require('node:fs');
const WORLD = 1001;
const readability = fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8');

const run = (wc, code) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);

/** Main content as plain text blocks. No HTML crosses into the browser's own interface. */
async function article(wc) {
  return run(wc, `(() => { ${readability}
    let a = null;
    try { a = new Readability(document.cloneNode(true)).parse(); } catch {}
    const blocks = [];
    if (a && a.content) {
      const doc = new DOMParser().parseFromString(a.content, 'text/html');
      for (const el of doc.querySelectorAll('h1,h2,h3,h4,p,li,pre,blockquote')) {
        if (el.parentElement.closest('p,li,pre,blockquote')) continue;
        const text = (el.tagName === 'PRE' ? el.textContent : el.textContent.replace(/\\s+/g, ' ')).trim();
        if (text) blocks.push({ tag: el.tagName.toLowerCase(), text: text.slice(0, 20000) });
        if (blocks.length >= 3000) break;
      }
    }
    const text = blocks.length ? blocks.map(b => b.text).join('\\n') : '';
    const body = (document.body ? document.body.innerText : '').trim();
    return { title: (a && a.title) || document.title, byline: (a && a.byline) || '', lang: document.documentElement.lang || '',
      url: location.href, blocks, text: (text.length > 400 ? text : body || text).slice(0, 200000) };
  })()`);
}

const selection = (wc) => run(wc, 'String(getSelection()).slice(0, 20000)');

const SENSITIVE = /password|passcode|card.?number|cc-?(num|csc|exp)|cvv|cvc|security.?code|one.?time|otp|2fa|verification.?code|ssn|social.?security|aadhaar|routing|iban|upi.?pin|secret/i;
const OUTWARD = /\b(submit|send|post|publish|pay|purchase|buy|order|checkout|confirm|delete|remove|terminate|destroy|launch|create|deploy|apply|transfer|sign ?up|register|accept|agree|approve|save|share|log ?out|unsubscribe|subscribe)\b/i;

const LABEL = `(el) => (el.getAttribute('aria-label') || el.innerText || (/^(button|submit|reset)$/.test(el.type) ? el.value : '') || el.placeholder ||
  (el.labels && el.labels[0] && el.labels[0].innerText) || el.title || el.name || '').trim().replace(/\\s+/g, ' ').slice(0, 100)`;

/** Visible controls, numbered. The numbers stay valid until the next call or navigation. */
async function elements(wc) {
  return run(wc, `(() => { const label = ${LABEL}; const list = globalThis.__vihari = [];
    const walk = (root) => { for (const el of root.querySelectorAll('*')) {
      if (list.length >= 150) return;
      if (el.shadowRoot) walk(el.shadowRoot);
      if (!el.matches('a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[contenteditable=true]')) continue;
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      if (r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !el.disabled) list.push(el);
    } }; walk(document);
    return list.map((el, i) => ({ id: i + 1, tag: el.tagName.toLowerCase(), type: el.type || el.getAttribute('role') || '', label: label(el),
      ...(el.href ? { href: String(el.href).slice(0, 200) } : {}), ...(el.tagName === 'SELECT' ? { options: [...el.options].slice(0, 30).map(o => o.text.trim()) } : {}) }));
  })()`);
}

async function describe(wc, id) {
  if (!Number.isInteger(id)) throw new Error('Pass the numeric id from the elements list.');
  const d = await run(wc, `(() => { const label = ${LABEL}; const el = (globalThis.__vihari || [])[${id} - 1];
    if (!el || !el.isConnected) return null;
    return { label: label(el), tag: el.tagName.toLowerCase(), type: el.type || '', href: el.href ? String(el.href) : '',
      form: !!el.form, hint: [el.type, el.name, el.id, el.autocomplete, el.placeholder, label(el)].join(' ') }; })()`);
  if (!d) throw new Error('That element is gone. List the elements again.');
  d.sensitive = d.type === 'password' || SENSITIVE.test(d.hint);
  // Anything that sends data out, by its label or because it submits a form.
  d.outward = OUTWARD.test(d.label) || (d.form && (d.type === 'submit' || d.type === 'image'));
  return d;
}

const click = (wc, id) => run(wc, `(() => { const el = globalThis.__vihari[${id} - 1]; el.scrollIntoView({ block: 'center' }); el.click(); })()`);

async function type(wc, id, text, submit) {
  const native = await run(wc, `(() => { const el = globalThis.__vihari[${id} - 1]; el.scrollIntoView({ block: 'center' }); el.focus();
    if (el.tagName === 'SELECT') {
      const o = [...el.options].find(o => o.text.trim() === ${JSON.stringify(text)} || o.value === ${JSON.stringify(text)});
      if (!o) throw new Error('No such option.');
      el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true;
    }
    if (el.select) el.select(); else getSelection().selectAllChildren(el);
    return false; })()`);
  if (!native) await wc.insertText(text);
  if (submit) await run(wc, `(() => { const el = globalThis.__vihari[${id} - 1]; if (el.form) el.form.requestSubmit(); })()`);
}

const scroll = (wc, dir) => run(wc, `scrollBy({ top: innerHeight * ${dir === 'up' ? -0.85 : 0.85} }); ({ y: Math.round(scrollY), height: document.documentElement.scrollHeight })`);

module.exports = { article, selection, elements, describe, click, type, scroll, SENSITIVE, OUTWARD };
