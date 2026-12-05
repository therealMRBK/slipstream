// Security behaviour of the HTTP layer, with no database needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'slipstream-'));
process.env.SETUP_TOKEN = 'test-token';
const { createServer } = await import('../server/index.js');
let srv, base;
before(async () => { srv = createServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`; });
after(() => srv.close());

test('security headers and CSP', async () => {
  const r = await fetch(base + '/');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});
test('api is closed before setup and needs the setup code', async () => {
  assert.equal((await fetch(base + '/api/v1/q/overview')).status, 401);
  assert.equal((await fetch(base + '/api/v1/setup/check')).status, 403);
  assert.equal((await fetch(base + '/api/v1/setup/check', { headers: { 'x-setup-token': 'test-token' } })).status, 200);
});
test('state-changing requests must be same-origin JSON', async () => {
  const r = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 403);
  const x = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
  assert.equal(x.status, 403);
});
test('no path traversal', async () => {
  const r = await fetch(base + '/..%2f..%2fpackage.json');
  assert.notEqual(r.status, 200);
});
