// Password hashing (scrypt), stateless signed session cookie, login rate limit, one-time setup token.
import crypto from 'node:crypto';
import * as config from './config.js';

const SESSION_MS = 14 * 24 * 3600 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1 };

export const setupToken = process.env.SETUP_TOKEN || crypto.randomBytes(9).toString('base64url');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function checkPassword(pw, stored) {
  try {
    const [, s, k] = stored.split('$');
    const key = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 64, SCRYPT);
    return crypto.timingSafeEqual(key, Buffer.from(k, 'base64'));
  } catch { return false; }
}
export function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const sign = (v) => crypto.createHmac('sha256', config.get().secret).update(v).digest('base64url');
export function makeSession() {
  const v = `${Date.now() + SESSION_MS}.${crypto.randomBytes(8).toString('base64url')}`;
  return `${v}.${sign(v)}`;
}
export function validSession(cookie) {
  if (!cookie || !config.get().secret) return false;
  const i = cookie.lastIndexOf('.');
  if (i < 0) return false;
  const v = cookie.slice(0, i);
  return safeEq(sign(v), cookie.slice(i + 1)) && Number(v.split('.')[0]) > Date.now();
}
export function cookies(req) {
  const o = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { o[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore malformed */ } }
  }
  return o;
}
export function sessionCookie(value, secure, maxAgeSec) {
  return `vs=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}

// 5 failures per 10 min per client, then locked for the rest of the window.
// shortcut: in memory, resets on restart and does not span several instances.
const fails = new Map();
export function limited(ip) { const f = fails.get(ip); return !!f && f.n >= 5 && Date.now() - f.t < 600000; }
export function fail(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() - f.t >= 600000) fails.set(ip, { n: 1, t: Date.now() }); else f.n++;
  if (fails.size > 5000) fails.clear();
}
export function ok(ip) { fails.delete(ip); }
