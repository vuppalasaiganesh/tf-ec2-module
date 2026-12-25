'use strict';
// Loopback endpoint used by src/mcp.js and the Jarvis tool. Runs only while "agent access" is on.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app } = require('electron');

class Control {
  constructor(handle) { this.handle = handle; this.file = path.join(app.getPath('userData'), 'control.json'); }

  async start() {
    if (this.server) return;
    const token = crypto.randomBytes(32).toString('hex');
    const expected = Buffer.from(`Bearer ${token}`);
    this.server = http.createServer((req, res) => {
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const given = Buffer.from(req.headers.authorization || '');
      // Web pages always send Origin on a POST; local tools never do.
      if (req.headers.origin || req.method !== 'POST' || req.url !== '/tool' || req.headers.host !== `127.0.0.1:${this.port}` ||
        given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) { req.resume(); return send(403, { error: 'Not allowed.' }); }
      let raw = '';
      req.setEncoding('utf8');
      req.on('data', (c) => { raw += c; if (raw.length > 100000) req.destroy(); });
      req.on('end', async () => {
        try { const { name, args, who } = JSON.parse(raw); send(200, { result: await this.handle(String(name), args || {}, String(who || 'An outside agent').slice(0, 40)) }); }
        catch (e) { send(400, { error: e.message }); }
      });
    });
    await new Promise((ok, no) => this.server.once('error', no).listen(0, '127.0.0.1', ok));
    this.port = this.server.address().port;
    fs.rmSync(this.file, { force: true });
    fs.writeFileSync(this.file, JSON.stringify({ port: this.port, token }), { mode: 0o600 });
  }
  stop() {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
    fs.rmSync(this.file, { force: true });
  }
}
module.exports = { Control };
