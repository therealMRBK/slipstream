// Slipstream - a self-hosted dashboard for TeslaMate data. Zero framework: node:http + pg.
process.env.TZ = 'UTC'; // pg serialises Date objects in the process zone; TeslaMate stores UTC
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as config from './config.js';
import * as auth from './auth.js';
import * as db from './db.js';
import * as queries from './queries/index.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
const VERSION = JSON.parse(fs.readFileSync(path.join(WEB, '..', 'package.json'), 'utf8')).version;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };

const clientIp = (req) => (TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress || '?';
const isHttps = (req) => (process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : !!req.socket.encrypted || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https'));

function tileOrigin() {
  const t = config.get().ui?.tiles;
  if (!t || t.mode === 'none') return '';
  try { return new URL((t.mode === 'custom' ? t.url : 'https://tile.openstreetmap.org/x').replace(/\{[sxyz]\}/g, 'a')).origin; } catch { return ''; }
}

function secure(res) {
  const tiles = tileOrigin();
  res.setHeader('Content-Security-Policy', [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", `img-src 'self' data: blob:${tiles ? ' ' + tiles : ''}`,
    "connect-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
}

const json = (res, status, body, headers = {}) => {
  const s = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(s);
};

function readBody(req, max = 16384) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (d) => { n += d.length; if (n > max) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(d); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); } });
    req.on('error', reject);
  });
}

/** state-changing requests must be same-origin JSON */
function sameOrigin(req) {
  const o = req.headers.origin;
  if (o) { try { if (new URL(o).host !== (TRUST_PROXY && req.headers['x-forwarded-host'] ? req.headers['x-forwarded-host'] : req.headers.host)) return false; } catch { return false; } }
  return (req.headers['content-type'] || '').startsWith('application/json');
}

const authed = (req) => auth.validSession(auth.cookies(req).vs);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function dbFrom(b) {
  const port = Number(b?.port);
  return {
    host: str(b?.host, 253), port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 5432, user: str(b?.user, 63), password: typeof b?.password === 'string' ? b.password.slice(0, 200) : '',
    database: str(b?.database, 63), ssl: !!b?.ssl,
  };
}
const dbError = (e) => String(e?.code === 'ECONNREFUSED' ? 'Connection refused' : e?.code === 'ENOTFOUND' ? 'Host not found' : e?.code === '28P01' ? 'Wrong user or password' : e?.code === '3D000' ? 'Database does not exist'
  : e?.code === '42P01' ? 'This does not look like a TeslaMate database' : e?.message || 'Connection failed').slice(0, 200);

async function api(req, res, url) {
  const route = url.pathname.slice('/api/v1/'.length);
  const method = req.method;
  const ip = clientIp(req);
  const configured = config.isConfigured();
  const signedIn = configured && authed(req);

  if (route === 'auth/state' && method === 'GET') {
    return json(res, 200, { configured, authenticated: signedIn, version: VERSION, dbFromEnv: config.dbFromEnvComplete(), ui: signedIn ? { ...(config.get().ui ?? {}), carId: config.get().carId ?? null } : (configured ? { lang: config.get().ui?.lang } : undefined) });
  }
  if (method === 'POST' && !sameOrigin(req)) return json(res, 403, { error: 'forbidden' });

  if (route === 'auth/login' && method === 'POST') {
    if (!configured) return json(res, 409, { error: 'not_configured' });
    if (auth.limited(ip)) return json(res, 429, { error: 'too_many_attempts' });
    const b = await readBody(req);
    const a = config.get().admin;
    const okUser = auth.safeEq(str(b.username, 64).toLowerCase(), a.username.toLowerCase());
    const okPw = auth.checkPassword(typeof b.password === 'string' ? b.password.slice(0, 200) : '', a.hash);
    if (!(okUser && okPw)) { auth.fail(ip); return json(res, 401, { error: 'invalid_credentials' }); }
    auth.ok(ip);
    return json(res, 200, { ok: true }, { 'Set-Cookie': auth.sessionCookie(auth.makeSession(), isHttps(req), 14 * 86400) });
  }
  if (route === 'auth/logout' && method === 'POST') return json(res, 200, { ok: true }, { 'Set-Cookie': auth.sessionCookie('', isHttps(req), 0) });

  // ---- setup wizard: first run needs the one-time token from the server log; afterwards an admin session
  if (route.startsWith('setup/')) {
    const tokenOk = !configured && auth.safeEq(String(req.headers['x-setup-token'] || ''), auth.setupToken);
    if (!(tokenOk || signedIn)) { if (!configured) auth.fail(ip); return json(res, configured ? 401 : 403, { error: configured ? 'unauthorized' : 'setup_token_required' }); }
    if (!configured && auth.limited(ip)) return json(res, 429, { error: 'too_many_attempts' });
    if (route === 'setup/check' && method === 'GET') return json(res, 200, { ok: true, db: config.dbSettings() && { ...config.dbSettings(), password: '' }, dbFromEnv: config.dbFromEnvComplete(), ui: config.get().ui ?? {} });
    if (route === 'setup/test-db' && method === 'POST') {
      const b = await readBody(req);
      const s = b.useEnv && config.dbFromEnvComplete() ? config.dbSettings() : dbFrom(b);
      if (!s.host || !s.user || !s.database) return json(res, 400, { error: 'missing_fields' });
      try { return json(res, 200, { ok: true, ...(await db.probe(s)) }); } catch (e) { return json(res, 200, { ok: false, error: dbError(e) }); }
    }
    if (route === 'setup/complete' && method === 'POST') {
      const b = await readBody(req, 32768);
      const s = b.useEnv && config.dbFromEnvComplete() ? config.dbSettings() : dbFrom(b.db);
      let info;
      try { info = await db.probe(s); } catch (e) { return json(res, 400, { error: 'db_failed', detail: dbError(e) }); }
      const carId = Number(b.carId);
      if (info.cars.length && !info.cars.some((c) => c.id === carId)) return json(res, 400, { error: 'bad_car' });
      const prev = config.get();
      const username = str(b.admin?.username, 64);
      const pw = typeof b.admin?.password === 'string' ? b.admin.password : '';
      const keepAdmin = configured && !pw;
      if (!keepAdmin && (!username || pw.length < 10 || pw.length > 200)) return json(res, 400, { error: 'weak_password' });
      const tiles = b.ui?.tiles?.mode === 'custom' && /^https:\/\/[^\s]+\{z\}[^\s]*\{x\}[^\s]*\{y\}[^\s]*$/.test(str(b.ui.tiles.url, 300))
        ? { mode: 'custom', url: str(b.ui.tiles.url, 300) } : { mode: b.ui?.tiles?.mode === 'none' ? 'none' : 'osm' };
      const next = {
        ...prev,
        secret: prev.secret || config.newSecret(),
        db: config.dbFromEnvComplete() && b.useEnv ? undefined : s,
        carId: carId || null,
        admin: keepAdmin ? prev.admin : { username, hash: auth.hashPassword(pw) },
        ui: { currency: str(b.ui?.currency, 4) || '€', lang: ['auto', 'en', 'de'].includes(b.ui?.lang) ? b.ui.lang : 'auto', theme: ['auto', 'light', 'dark'].includes(b.ui?.theme) ? b.ui.theme : 'auto',
          units: b.ui?.units && ['km', 'mi'].includes(b.ui.units.length) ? { length: b.ui.units.length, temp: b.ui.units.temp === 'F' ? 'F' : 'C', pressure: b.ui.units.pressure === 'psi' ? 'psi' : 'bar' } : null,
          range: b.ui?.range === 'ideal' ? 'ideal' : 'rated', tz: str(b.ui?.tz, 64) || 'UTC', tiles },
      };
      config.save(next);
      db.connect(config.dbSettings());
      return json(res, 200, { ok: true }, { 'Set-Cookie': auth.sessionCookie(auth.makeSession(), isHttps(req), 14 * 86400) });
    }
    return json(res, 404, { error: 'not_found' });
  }

  if (!signedIn) return json(res, 401, { error: 'unauthorized' });

  if (route === 'auth/password' && method === 'POST') {
    const b = await readBody(req);
    const a = config.get().admin;
    if (!auth.checkPassword(String(b.current || ''), a.hash)) return json(res, 403, { error: 'invalid_credentials' });
    const pw = String(b.password || '');
    if (pw.length < 10 || pw.length > 200) return json(res, 400, { error: 'weak_password' });
    config.save({ ...config.get(), admin: { ...a, hash: auth.hashPassword(pw) } });
    return json(res, 200, { ok: true });
  }
  if (route === 'ui' && method === 'POST') { // display preferences only
    const b = await readBody(req);
    const cur = config.get().ui ?? {};
    const ui = { ...cur };
    if (['auto', 'en', 'de'].includes(b.lang)) ui.lang = b.lang;
    if (['auto', 'light', 'dark'].includes(b.theme)) ui.theme = b.theme;
    if (b.units === null || (b.units && ['km', 'mi'].includes(b.units.length))) ui.units = b.units ? { length: b.units.length, temp: b.units.temp === 'F' ? 'F' : 'C', pressure: b.units.pressure === 'psi' ? 'psi' : 'bar' } : null;
    if (typeof b.currency === 'string') ui.currency = str(b.currency, 4) || '€';
    if (['rated', 'ideal'].includes(b.range)) ui.range = b.range;
    config.save({ ...config.get(), ui });
    return json(res, 200, { ok: true, ui });
  }
  if (route.startsWith('q/') && method === 'GET') {
    const name = route.slice(2);
    const params = Object.fromEntries(url.searchParams);
    const cfg = { ...(config.get().ui ?? {}), carId: config.get().carId };
    try {
      const r = await queries.run(name, params, cfg);
      return r.status === 200 ? json(res, 200, r.data) : json(res, r.status, { error: r.status === 404 ? 'not_found' : 'bad_request' });
    } catch (e) {
      console.error(`[query ${name}]`, e.message);
      return json(res, 500, { error: 'query_failed' });
    }
  }
  return json(res, 404, { error: 'not_found' });
}

const etags = new Map();
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/' || !path.extname(p)) p = '/index.html'; // SPA fallback
  const file = path.normalize(path.join(WEB, p));
  if (!file.startsWith(WEB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(file);
    const tag = `"${st.size}-${st.mtimeMs.toString(36)}"`;
    etags.set(file, tag);
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', ETag: tag, 'Cache-Control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

export function createServer() {
  return http.createServer(async (req, res) => {
    secure(res);
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
      if (url.pathname.startsWith('/api/v1/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return serveStatic(req, res, url);
    } catch (e) {
      if (e.status) return json(res, e.status, { error: 'bad_request' });
      console.error('[server]', e);
      if (!res.headersSent) json(res, 500, { error: 'server_error' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  config.load();
  if (config.isConfigured()) db.connect(config.dbSettings());
  createServer().listen(PORT, HOST, () => {
    console.log(`Slipstream ${VERSION} listening on http://${HOST}:${PORT}`);
    if (!config.isConfigured()) {
      console.log('\n  First run: open the page and enter this one-time setup code in the wizard:\n');
      console.log(`      ${auth.setupToken}\n`);
    }
  });
}
