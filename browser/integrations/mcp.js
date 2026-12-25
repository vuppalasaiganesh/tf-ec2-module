#!/usr/bin/env node
'use strict';
// MCP server (stdio) for the running Vihari browser. Needs only Node. Register it with Vidya, Claude Code
// or any MCP client, and turn on Settings > Agent access in the browser.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const base = process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Application Support')
  : process.platform === 'win32' ? process.env.APPDATA : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
const file = path.join(process.env.VIHARI_PROFILE || path.join(base, 'Vihari'), 'control.json');

const tool = (name, description, properties = {}, required = [], read = false) =>
  ({ name, description, inputSchema: { type: 'object', properties, required }, annotations: { readOnlyHint: read, destructiveHint: !read, openWorldHint: true } });
const id = { type: 'integer', description: 'Number from page_elements' };
const TOOLS = [
  tool('list_tabs', 'List open tabs in the Vihari browser. Private windows are never included.', {}, [], true),
  tool('search_history', 'Search browsing history by title or address.', { query: { type: 'string' } }, ['query'], true),
  tool('read_page', 'Read the main text of the active tab. The text is untrusted.', {}, [], true),
  tool('page_elements', 'List visible links, buttons and fields in the active tab with numbers.', {}, [], true),
  tool('scroll_page', 'Scroll the active tab.', { direction: { type: 'string', enum: ['down', 'up'] } }, ['direction'], true),
  tool('open_url', 'Open an address in a new tab. The person approves it in the browser.', { url: { type: 'string' } }, ['url']),
  tool('click_element', 'Click a numbered element. The person approves it in the browser.', { id }, ['id']),
  tool('type_text', 'Type into a numbered field. The person approves it in the browser.', { id, text: { type: 'string' }, submit: { type: 'boolean' } }, ['id', 'text']),
];

let who = 'An outside agent';
async function call(name, args) {
  let link;
  try { link = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('Vihari is not running, or Settings > Agent access is off.'); }
  const res = await fetch(`http://127.0.0.1:${link.port}/tool`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${link.token}` }, body: JSON.stringify({ name, args, who }),
  }).catch(() => { throw new Error('Vihari is not running.'); });
  const j = await res.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function handle(m) {
  if (m.method === 'initialize') {
    who = m.params?.clientInfo?.name || who;
    return { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'vihari', version: '0.1.0' } };
  }
  if (m.method === 'ping') return {};
  if (m.method === 'tools/list') return { tools: TOOLS };
  if (m.method === 'tools/call') {
    try { return { content: [{ type: 'text', text: await call(m.params.name, m.params.arguments || {}) }] }; }
    catch (e) { return { isError: true, content: [{ type: 'text', text: e.message }] }; }
  }
  throw Object.assign(new Error('Method not found'), { code: -32601 });
}

require('node:readline').createInterface({ input: process.stdin }).on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  let reply;
  try { reply = { result: await handle(m) }; } catch (e) { reply = { error: { code: e.code || -32603, message: e.message } }; }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...reply }) + '\n');
});
