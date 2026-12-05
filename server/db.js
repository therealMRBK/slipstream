// Read-only Postgres access. Every connection is forced into a read-only transaction mode and a statement timeout,
// so even a bug in a query can never write to the TeslaMate database.
import pg from 'pg';

// numeric / int8 arrive as strings by default; timestamps in TeslaMate are UTC without zone.
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(1114, (v) => (v === null ? null : v.replace(' ', 'T') + 'Z'));

export function makePool(s) {
  return new pg.Pool({
    host: s.host, port: s.port, user: s.user, password: s.password, database: s.database,
    // shortcut: self-signed certs accepted (TeslaMate's own DB setup uses them); add a CA option when someone needs verification
    ssl: s.ssl ? { rejectUnauthorized: false } : false,
    max: 4, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000,
    statement_timeout: 20000, query_timeout: 25000,
    options: '-c default_transaction_read_only=on',
  });
}

let pool = null;
export function connect(settings) { if (pool) pool.end().catch(() => {}); pool = makePool(settings); return pool; }
export function q(sql, params = []) {
  if (!pool) throw Object.assign(new Error('Database not configured'), { status: 503 });
  return pool.query(sql, params).then((r) => r.rows);
}
export async function one(sql, params) { return (await q(sql, params))[0] ?? null; }

// Used by the wizard with throw-away settings.
export async function probe(settings) {
  const p = makePool(settings);
  try {
    const v = (await p.query('select version() as v')).rows[0].v;
    const migr = (await p.query('select max(version) as m from schema_migrations')).rows[0].m;
    const cars = (await p.query('select id, name, model, trim_badging, marketing_name from cars order by display_priority, id')).rows;
    const s = (await p.query('select unit_of_length, unit_of_temperature, unit_of_pressure, preferred_range, language from settings limit 1')).rows[0] || null;
    const counts = (await p.query('select (select count(*) from drives) as drives, (select count(*) from charging_processes) as charges')).rows[0];
    return { version: v, migration: String(migr), cars, settings: s, counts };
  } finally { p.end().catch(() => {}); }
}
