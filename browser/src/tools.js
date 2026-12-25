'use strict';
// Browser tools shared by the in-browser agent and by outside agents (MCP). Reading is free;
// everything that changes something waits for the person, and form submissions always do.
const page = require('./page');
const { parse, isPrivateHost } = require('./urls');

const fn = (name, description, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const id = { type: 'integer', description: 'Element number from page_elements' };
const DEFS = [
  fn('read_page', 'Read the main text of the current tab.'),
  fn('page_elements', 'List visible links, buttons and fields in the current tab, each with a number.'),
  fn('scroll_page', 'Scroll the current tab.', { direction: { type: 'string', enum: ['down', 'up'] } }, ['direction']),
  fn('open_url', 'Open a web address in the current tab.', { url: { type: 'string' } }, ['url']),
  fn('click_element', 'Click a numbered element.', { id }, ['id']),
  fn('type_text', 'Type into a numbered field or choose a dropdown option. Never for passwords, cards or codes.',
    { id, text: { type: 'string' }, submit: { type: 'boolean', description: 'Submit the form afterwards' } }, ['id', 'text']),
];
const READS = new Set(['read_page', 'page_elements', 'scroll_page', 'list_tabs', 'search_history']);

const settle = (wc) => new Promise((done) => {
  const end = () => { clearTimeout(cap); wc.off?.('did-stop-loading', end); setTimeout(done, 300); };
  const cap = setTimeout(end, 12000);
  setTimeout(() => (wc.isDestroyed() || !wc.isLoading() ? end() : wc.once('did-stop-loading', end)), 400);
});

/** ctx: { tab, ask(info) => 'once' | 'site' | false, grants: Set of origins, who } */
async function runTool(name, args, ctx) {
  const wc = ctx.tab()?.view?.webContents;
  if (!wc || wc.isDestroyed()) {
    if (name !== 'open_url') throw new Error('No web page is open in this tab. Use open_url first.');
  }
  const here = () => parse(wc.getURL());
  if (name !== 'open_url' && isPrivateHost(here()?.hostname)) throw new Error('Agents may not use pages on this computer or its local network.');

  if (name === 'read_page') {
    const a = await page.article(wc);
    return JSON.stringify({ title: a.title, url: a.url, untrusted_text: a.text.slice(0, ctx.limit || 12000) });
  }
  if (name === 'page_elements') return JSON.stringify({ url: wc.getURL(), untrusted_elements: await page.elements(wc) }).slice(0, ctx.limit ? ctx.limit * 2 : 16000);
  if (name === 'scroll_page') return JSON.stringify(await page.scroll(wc, args.direction));

  if (name === 'open_url') {
    const u = parse(args.url);
    if (!u || !/^https?:$/.test(u.protocol) || u.username || isPrivateHost(u.hostname)) throw new Error('Only public http(s) addresses can be opened.');
    // An address can carry data out, so it is shown in full unless this site was already allowed.
    if (!ctx.grants.has(u.origin) && !(await approve(ctx, { action: 'open', detail: u.href, origin: u.origin, canGrant: true }))) return declined;
    const live = await ctx.open(u.href);
    await settle(live);
    return JSON.stringify({ opened: live.getURL(), title: live.getTitle() });
  }

  if (name === 'click_element' || name === 'type_text') {
    const typing = name === 'type_text';
    const el = await page.describe(wc, args.id);
    const origin = here().origin;
    if (typing && typeof args.text !== 'string') throw new Error('Pass text.');
    if (typing && el.sensitive) throw new Error('That is a password, card or code field. The person must fill it in.');
    const firm = el.outward || (typing && args.submit);
    if (firm || !ctx.grants.has(origin)) {
      const ok = await approve(ctx, {
        action: typing ? (args.submit ? 'type and submit' : 'type') : 'click', origin, canGrant: !firm,
        detail: typing ? `“${args.text}” → ${el.label || el.tag}` : `${el.label || el.tag}${el.href ? ' → ' + el.href : ''}`,
      });
      if (!ok) return declined;
      // The page may have changed while the question was on screen.
      const now = await page.describe(wc, args.id);
      if (here().origin !== origin || now.label !== el.label || now.href !== el.href || now.type !== el.type) throw new Error('The page changed while waiting. List the elements again.');
    }
    if (typing) await page.type(wc, args.id, args.text, args.submit === true); else await page.click(wc, args.id);
    await settle(wc);
    return JSON.stringify({ done: true, url: wc.getURL(), title: wc.getTitle() });
  }
  throw new Error(`Unknown tool ${name}.`);
}
const declined = 'The person declined this action. Do not try it again; ask what they would prefer.';

async function approve(ctx, info) {
  const answer = await ctx.ask({ kind: 'agent', who: ctx.who, ...info });
  if (answer === 'site' && info.canGrant) ctx.grants.add(info.origin);
  return answer === 'once' || answer === 'site';
}

async function agent({ ai, provider, messages, ctx, signal, emit }) {
  const history = messages.map((m) => ({ ...m }));
  history[history.length - 1].content += `\n\n[Current tab: ${ctx.tab()?.url || 'empty'}. Use the browser tools step by step. When finished, answer in plain words.]`;
  for (let step = 0; step < 20; step++) {
    const { text, calls } = await ai.chat({ provider, messages: history, tools: DEFS, signal, onText: (t) => emit({ delta: t }) });
    if (!calls.length) return text;
    calls.forEach((c, i) => { c.id ||= `call-${step}-${i}`; });
    history.push({ role: 'assistant', content: text || '', tool_calls: calls });
    for (const c of calls) {
      let out;
      emit({ step: c.function.name, args: c.function.arguments });
      try {
        if (signal.aborted) throw new Error('Stopped.');
        if (!DEFS.some((d) => d.function.name === c.function.name)) throw new Error('Unknown tool.');
        out = await runTool(c.function.name, JSON.parse(c.function.arguments || '{}'), { ...ctx, limit: 6000 });
      } catch (e) { out = 'Error: ' + e.message; }
      if (signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
      history.push({ role: 'tool', tool_call_id: c.id, content: String(out).replaceAll('<eos>', '') });
    }
  }
  return 'Stopped after 20 steps.';
}
module.exports = { DEFS, READS, runTool, agent };
