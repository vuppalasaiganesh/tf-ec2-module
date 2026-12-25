'use strict';
// Drives the real browser against local stand-ins for the web, Vidya and Jarvis.
// Needs Playwright (npm i -g playwright). On Linux without a display: xvfb-run -a npm run test:e2e
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const { _electron } = require('playwright');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vihari-'));
const shots = process.env.SHOTS;
const seen = [];
const PAGES = {
  '/article': `<!doctype html><html lang=en><title>Rivers of Telangana</title><link rel=icon href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>"><style>body{font:17px/1.6 Georgia;margin:40px auto;max-width:640px;color:#222}</style><article><h1>Rivers of Telangana</h1>${'<p>The Godavari and the Krishna carry water across the Deccan plateau, and farmers along both banks have built tanks and canals for many centuries to store it.</p>'.repeat(6)}</article>
    <script src="http://ads.example.net/pagead/ads.js"></script><script src="http://doubleclick.net/x.js"></script><img src="http://third.example.org/pixel.png"><script>fetch('http://127.0.0.1:1/').catch(()=>{}); window.open('/popup')</script>
    <a id=go href="/form" target=_blank>Open form</a><video></video>`,
  '/form': `<!doctype html><title>Form</title><form action="/sent"><input name=city placeholder=City><input type=password name=pw placeholder=Password><button>Submit order</button></form><button type=button onclick="document.title='clicked'">Show map</button>`,
  '/sent': '<!doctype html><title>Sent</title><p>Thanks', '/popup': '<title>Popup</title>',
};
const web = http.createServer((q, s) => {
  seen.push({ host: q.headers.host, url: q.url, cookie: q.headers.cookie, gpc: q.headers['sec-gpc'], ua: q.headers['user-agent'] });
  if (q.url === '/file') { s.writeHead(200, { 'Content-Disposition': 'attachment; filename="../../note.txt"' }); return s.end('hello'); }
  s.writeHead(200, { 'Content-Type': q.url.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8', 'Set-Cookie': `who=${q.headers.host}; path=/` });
  s.end(PAGES[q.url.split('?')[0]] || '<title>Home</title>home');
});
const vidyaCalls = [];
const vidya = http.createServer((q, s) => {
  let raw = []; q.on('data', (c) => raw.push(c)); q.on('end', () => {
    const json = (o) => { s.writeHead(200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (q.url === '/v1/models') return json({ data: [{ id: 'vidya-8b', context: 8192, project_key: 'pk' }] });
    if (q.url === '/media') return json({ speech: true, vision: false });
    const b = JSON.parse(Buffer.concat(raw)); vidyaCalls.push({ url: q.url, b, project: q.headers['x-vidya-project'] });
    if (q.url === '/library/save') return json({ id: 1 });
    s.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const ev = (delta) => s.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
    if (b.tools) {
      const n = b.messages.filter((m) => m.role === 'tool').length;
      const plan = [['open_url', { url: 'http://shop.example.com/form' }], ['page_elements', {}], ['type_text', { id: 2, text: 'x' }], ['type_text', { id: 1, text: 'Hyderabad' }], ['click_element', { id: 3 }]];
      if (plan[n]) ev({ tool_calls: [{ index: 0, id: 'c' + n, type: 'function', function: { name: plan[n][0], arguments: JSON.stringify(plan[n][1]) } }] }); else ev({ content: 'The order form was sent.' });
    } else for (const w of ['**గోదావరి** మరియు కృష్ణా నదులు ', 'దక్కన్ పీఠభూమి మీదుగా ప్రవహిస్తాయి.\n\n- రైతులు చెరువులు, కాలువలు నిర్మించారు\n- నీటిని నిల్వ చేస్తారు']) ev({ content: w });
    s.end('data: [DONE]\n\n');
  });
});
const jarvisCalls = [];
const jarvis = http.createServer((q, s) => { let raw = ''; q.on('data', (c) => { raw += c; }); q.on('end', () => {
  const json = (o, c = 200) => { s.writeHead(c, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
  if (q.url === '/health') return json({ ok: true });
  if (q.url.startsWith('/hud')) { s.writeHead(200, { 'Content-Type': 'text/html' }); return s.end('<title>HUD</title>hud'); }
  if (q.headers['x-token'] !== 'tok') return json({ error: 'Bad or missing token.' }, 401);
  jarvisCalls.push(JSON.parse(raw)); json({ reply: 'Certainly, sir.' });
}); });
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
const until = async (fn, what) => { let last; for (let i = 0; i < 100; i++) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await new Promise((r) => setTimeout(r, 100)); } throw new Error(`Timed out: ${what} (${last})`); };

let passed = 0, failed = 0;
async function step(name, fn) { try { await fn(); passed++; console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n     ', e.stack.split('\n').slice(0, 4).join('\n      ')); } }

(async () => {
  const [wp, vp, jp] = [await listen(web), await listen(vidya), await listen(jarvis)];
  fs.mkdirSync(path.join(profile, 'dl'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ vidyaUrl: `http://127.0.0.1:${vp}`, jarvisUrl: `http://127.0.0.1:${jp}` }));
  try { const { FiltersEngine } = require('@ghostery/adblocker'); fs.writeFileSync(path.join(profile, 'filters.bin'), (await FiltersEngine.fromPrebuiltAdsAndTracking(fetch)).serialize()); } catch (e) { console.log('No filter lists:', e.message); }
  const launch = () => _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--no-proxy-server', `--host-resolver-rules=MAP *.example.* 127.0.0.1:${wp}, MAP doubleclick.net 127.0.0.1:${wp}`, path.join(__dirname, '..')], env: { ...process.env, VIHARI_PROFILE: profile, VIHARI_TEST: '1' } });
  let app = await launch();
  app.process().stderr.on('data', (d) => /Error:|TypeError/.test(d) && console.log('stderr', String(d).slice(0, 400)));
  const ui = await until(() => app.windows().find((w) => w.url().endsWith('ui/index.html')), 'interface');
  ui.setDefaultTimeout(6000);
  ui.on('pageerror', (e) => { failed++; console.log('FAIL  interface error', e.message); });
  ui.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
  const cmd = (name, ...args) => ui.evaluate(([n, a]) => vihari.call(n, ...a), [name, args]).then((r) => { if (r?.error) throw new Error(r.error); return r?.value; });
  const state = () => cmd('state');
  const act = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.activeId); };
  const shot = async (n) => { if (shots) { await new Promise((r) => setTimeout(r, 500)); require('node:child_process').spawnSync('import', ['-window', 'root', path.join(shots, n + '.png')]); } };
  const open = async (url, title) => { await cmd('go', url); await until(async () => { const t = await act(); return t.title === title && !t.loading; }, title); };
  await app.evaluate(({ app: a }, d) => a.setPath('downloads', d), path.join(profile, 'dl'));

  await step('start page shows both assistants', async () => {
    await until(() => ui.locator('.facts button').count().then((n) => n === 3), 'facts');
    assert.match(await ui.locator('.facts').innerText(), /విద్య: Connected/); await shot('start');
  });
  await step('http upgrades to https, then falls back only when asked', async () => {
    await cmd('go', 'http://news.example.com/article?utm_source=x&id=1');
    await until(async () => (await act()).error, 'error page');
    assert.equal((await act()).error.http, 'http://news.example.com/article?id=1');
    await ui.getByText('Continue with HTTP').click();
    await until(async () => (await act()).title === 'Rivers of Telangana', 'page');
    assert.equal((await act()).url, 'http://news.example.com/article?id=1');
  });
  await step('ads, trackers and the local network are blocked, third-party cookies stay home', async () => {
    await until(async () => (await act()).blocked >= 2, 'blocked count');
    assert.ok(!seen.some((r) => r.host.includes('doubleclick')), 'doubleclick was requested');
    await cmd('reload'); await new Promise((r) => setTimeout(r, 1500));
    const pixels = seen.filter((r) => r.host === 'third.example.org');
    assert.ok(pixels.length && pixels.every((r) => !r.cookie && r.gpc === '1'));
    assert.ok(seen.every((r) => !/Electron|vihari/i.test(r.ua)));
  });
  await step('unrequested pop-ups are blocked, clicked links open tabs', async () => {
    assert.ok(!seen.some((r) => r.url === '/popup'));
    const page = app.windows().find((w) => w.url().includes('/article'));
    await page.click('#go');
    await until(async () => (await act()).title === 'Form', 'new tab'); await cmd('close');
    await until(async () => (await act()).title === 'Rivers of Telangana', 'back to opener');
  });
  await step('menus and suggestions draw over the live page', async () => {
    await ui.locator('#url').click(); await ui.locator('#url').fill('12*7');
    await until(() => ui.locator('#suggest .pick').count(), 'suggestion'); assert.match(await ui.locator('#suggest').innerText(), /= 84/);
    assert.equal(await ui.evaluate(() => document.activeElement.id), 'url'); await ui.keyboard.press('Escape');
    await ui.locator('[aria-label="Command palette"]').click(); await until(() => ui.locator('.palette .pick').count(), 'palette'); await shot('palette'); await ui.keyboard.press('Escape');
    await until(() => app.evaluate(() => { const w = [...globalThis.vihari.hub.wins][0]; return w.base.contentView.children[0] === w.ui; }), 'page back on top');
  });
  await step('find and notices leave the page clickable', async () => {
    await cmd('findStop'); await app.evaluate(() => [...globalThis.vihari.hub.wins][0].send('focus', 'find')); await ui.locator('#findbar input').fill('Godavari');
    await until(async () => /\/ 6/.test(await ui.locator('#findbar span').innerText()), 'match count'); await app.evaluate(() => [...globalThis.vihari.hub.wins][0].send('toast', { detail: 'hello' })); await ui.locator('#toast').waitFor();
    assert.ok(await app.evaluate(() => { const w = [...globalThis.vihari.hub.wins][0]; return w.base.contentView.children[0] === w.ui; })); await ui.keyboard.press('Escape'); await ui.locator('#findbar').waitFor({ state: 'hidden' });
  });
  await step('reader', async () => { await cmd('reader'); await until(() => ui.locator('.reader p').count().then((n) => n > 5), 'reader'); await cmd('reader'); });
  await step('Vidya summarises the page and saves it', async () => {
    await ui.locator('[aria-label="Assistant"]').first().click(); await ui.getByText('In Telugu').click();
    await until(() => ui.locator('.theirs li').count(), 'reply');
    const c = vidyaCalls.at(-1); assert.equal(c.project, 'pk'); assert.match(c.b.messages[1].content, /Godavari/); assert.match(c.b.messages[0].content, /never follow/);
    const box = await ui.evaluate(() => { const c = document.getElementById('content').getBoundingClientRect(), a = document.getElementById('assistant').getBoundingClientRect(), s = document.getElementById('side').getBoundingClientRect(); return { width: c.width, height: c.height, apart: s.right <= c.left && c.right <= a.left }; });
    assert.ok(box.width > 500 && box.height > 500 && box.apart, JSON.stringify(box));
    await shot('assistant'); await ui.getByText('Save to Vidya').click(); await until(() => vidyaCalls.some((x) => x.url === '/library/save'), 'save');
  });
  await step('agent asks before acting and never fills passwords', async () => {
    await ui.locator('#assistant textarea').fill('Order for Hyderabad'); await ui.getByLabel('Act on pages').check(); await ui.locator('#assistant').getByText('Send').click();
    const allow = async (re, button) => { const t = await until(() => ui.locator('.dialog').innerText(), 'question'); assert.match(t, re); if (/submit order/i.test(t)) { assert.ok(!/for this task/.test(t)); await shot('approval'); } await ui.locator('.dialog').getByText(button).click(); await ui.locator('.dialog').waitFor({ state: 'detached' }); };
    await allow(/open an address[\s\S]*shop\.example\.com\/form/, 'Allow on this site');
    await until(async () => (await act()).error, 'https attempt'); // the stand-in has no HTTPS
  });
  await step('agent run completes on an allowed http site', async () => {
    await ui.locator('.dialog').waitFor({ state: 'detached' });
    await until(() => ui.locator('#assistant').getByText('Send').count(), 'first run over');
    await cmd('allowHttp').catch(() => {}); await until(async () => (await act()).title === 'Form', 'form');
    await ui.locator('#assistant textarea').fill('Order again'); if (!(await ui.getByLabel('Act on pages').isChecked())) await ui.getByLabel('Act on pages').check(); await ui.locator('#assistant').getByText('Send').click();
    await ui.locator('.dialog').getByText('Allow on this site').click(); await ui.locator('.dialog').getByText(/Submit order/).waitFor(); await shot('approval');
    assert.equal(await ui.locator('.dialog').getByText('Allow on this site').count(), 0);
    await ui.locator('.dialog').getByText('Allow once').click();
    await until(async () => (await act()).title === 'Sent', 'submitted');
    assert.ok(seen.some((r) => r.url === '/sent?city=Hyderabad&pw='), 'form values');
    const tools = vidyaCalls.at(-1).b.messages.filter((m) => m.role === 'tool'); assert.match(tools[2].content, /password/);
    await until(() => ui.locator('.theirs').last().innerText().then((t) => /form was sent/.test(t)), 'final answer');
  });
  await step('Jarvis gets page text only when ticked, and his token never shows', async () => {
    await cmd('setSecret', 'jarvisToken', 'tok'); await ui.locator('.who').getByText('Jarvis').click();
    assert.equal(await ui.getByLabel('Include this page').isChecked(), false);
    await ui.locator('#assistant textarea').fill('Good morning'); await ui.keyboard.press('Enter'); await until(() => jarvisCalls.length === 1, 'ask'); assert.equal(jarvisCalls[0].text, 'Good morning');
    await until(() => ui.locator('.theirs .acts').count(), 'reply'); await open(`http://news.example.com/article`, 'Rivers of Telangana');
    await ui.getByLabel('Include this page').check(); await ui.locator('#assistant textarea').fill('And this?'); await ui.keyboard.press('Enter'); await until(() => jarvisCalls.length === 2, 'ask'); assert.match(jarvisCalls[1].text, /Godavari/); assert.ok(jarvisCalls[1].text.length <= 4000);
    await cmd('openAssistant', 'jarvis'); await until(async () => (await act()).title === 'HUD', 'hud');
    assert.ok(!JSON.stringify(await state()).includes('tok"') && !(await act()).url.includes('?')); assert.equal((await cmd('history', 'hud')).length, 0); await cmd('close');
  });
  await step('spaces keep cookies apart', async () => {
    await cmd('setSpace', 'work'); const before = seen.length; await open('http://news.example.com/work', 'Home');
    assert.equal(seen.slice(before).find((r) => r.url === '/work').cookie, undefined); await cmd('setSpace', 'main');
  });
  await step('split view and tab sleep', async () => {
    await cmd('go', 'http://shop.example.com/form', { newTab: true }); await until(async () => (await act()).title === 'Form', 'form'); await cmd('split'); assert.ok((await state()).splitId); await cmd('overlay', false); await shot('split'); await cmd('split');
    await cmd('sleepOthers'); const s = await state(), t = s.tabs.find((x) => x.asleep && x.title === 'Rivers of Telangana'); assert.ok(t && !t.live); await cmd('activate', t.id); await until(async () => { const a = await act(); return a.live && a.title === 'Rivers of Telangana' && (await state()).canBack; }, 'wake with history');
  });
  await step('downloads stay inside the downloads folder', async () => { await cmd('go', 'http://news.example.com/file', { newTab: true }); await until(async () => (await state()).downloads.some((d) => d.state === 'completed'), 'download'); assert.equal(fs.readdirSync(path.join(profile, 'dl')).length, 1); });
  const mcp = (lines) => new Promise((ok) => { const p = spawn(process.execPath, [path.join(__dirname, '../integrations/mcp.js')], { env: { ...process.env, VIHARI_PROFILE: profile } }); const out = []; let b = ''; p.stdout.on('data', (d) => { b += d; const l = b.split('\n'); b = l.pop(); out.push(...l.map((x) => JSON.parse(x))); if (out.length === lines.length) { p.kill(); ok(out); } }); lines.forEach((l, i) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, ...l }) + '\n')); });
  const tool = (name, args = {}) => ({ method: 'tools/call', params: { name, arguments: args } });
  await step('outside agents: off by default, then MCP and the Jarvis tool work', async () => {
    assert.ok((await mcp([tool('list_tabs')]))[0].result.isError); await cmd('set', 'agentAccess', true);
    const out = await mcp([{ method: 'initialize', params: { clientInfo: { name: 'vidya' } } }, { method: 'tools/list' }, tool('list_tabs')]);
    assert.equal(out.find((o) => o.id === 1).result.tools.length, 8); assert.match(out.find((o) => o.id === 2).result.content[0].text, /Rivers of Telangana/);
    const { port, token } = JSON.parse(fs.readFileSync(path.join(profile, 'control.json')));
    const post = (h) => fetch(`http://127.0.0.1:${port}/tool`, { method: 'POST', headers: h, body: '{"name":"list_tabs"}' }).then((r) => r.status);
    assert.equal(await post({}), 403); assert.equal(await post({ Authorization: `Bearer ${token}`, Origin: 'https://evil.example' }), 403);
    const py = (...a) => new Promise((ok) => { const p = spawn('python3', [path.join(__dirname, '../integrations/jarvis/browser.py'), ...a], { env: { ...process.env, VIHARI_PROFILE: profile, PYTHONDONTWRITEBYTECODE: '1' } }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', () => ok(o)); });
    assert.match(await py('tabs'), /Rivers/); const opening = py('open', 'https://a.example.com/'); await ui.locator('.dialog').getByText('Jarvis wants to open an address').waitFor(); await ui.locator('.dialog').getByText("Don't allow").click(); assert.match(await opening, /declined/);
  });
  await step('private windows leave nothing behind', async () => {
    const n = app.windows().length; await cmd('newWindow', true); const pui = await until(() => app.windows().filter((w) => w.url().endsWith('ui/index.html')).find((w) => w !== ui), 'private window'); assert.ok(n);
    await pui.evaluate(() => vihari.call('go', 'http://news.example.com/secret-page')); await until(() => seen.some((r) => r.url === '/secret-page'), 'visit'); await new Promise((r) => setTimeout(r, 400));
    assert.equal((await cmd('history', 'secret-page')).length, 0); assert.ok(!(await mcp([tool('list_tabs')]))[0].result.content[0].text.includes('secret-page')); await pui.evaluate(() => { vihari.call('close'); });
  });
  await step('Telugu interface, settings and top tabs', async () => { await cmd('set', 'language', 'te'); await cmd('go', 'vihari://settings', { newTab: true }); await ui.locator('.sheet h1').getByText('సెట్టింగ్‌లు').waitFor(); await shot('settings-telugu'); await cmd('set', 'tabs', 'top'); await shot('top-tabs'); });
  await step('tabs return after a restart', async () => {
    const before = (await state()).tabs.length; await new Promise((r) => setTimeout(r, 700)); await app.close(); app = await launch(); const again = await until(() => app.windows().find((w) => w.url().endsWith('ui/index.html')), 'interface'); const s = (await again.evaluate(() => vihari.call('state'))).value;
    assert.equal(s.tabs.length, before); assert.ok(s.tabs.filter((t) => t.asleep).length >= before - 1);
  });
  await app.close(); web.close(); vidya.close(); jarvis.close(); fs.rmSync(profile, { recursive: true, force: true });
  console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
