// Config lives in DATA_DIR/config.json (chmod 600). Env vars win over the file so Docker users can skip the wizard's DB step.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const FILE = path.join(DATA_DIR, 'config.json');

let cfg = null;

export function load() {
  try { cfg = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { cfg = {}; }
  return cfg;
}
export function get() { return cfg ?? load(); }

export function save(next) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
  cfg = next;
}

export function isConfigured() { const c = get(); return !!(c.admin && c.secret && (c.db || dbFromEnvComplete())); }

export function newSecret() { return crypto.randomBytes(32).toString('hex'); }

// DB settings: environment first (DATABASE_HOST ... are the names TeslaMate itself uses), then the file.
export function dbSettings() {
  const f = get().db || {};
  const e = process.env;
  return {
    host: e.DATABASE_HOST || f.host || 'database',
    port: Number(e.DATABASE_PORT || f.port || 5432),
    user: e.DATABASE_USER || f.user || 'teslamate',
    password: e.DATABASE_PASS ?? f.password ?? '',
    database: e.DATABASE_NAME || f.database || 'teslamate',
    ssl: e.DATABASE_SSL_MODE ? e.DATABASE_SSL_MODE !== 'disable' : !!f.ssl,
  };
}
export function dbFromEnvComplete() { return !!(process.env.DATABASE_HOST && process.env.DATABASE_PASS); }
