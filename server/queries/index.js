// Query registry. The browser can only ask for these names; it never sends SQL.
import * as core from './core.js';
import * as drives from './drives.js';
import * as charges from './charges.js';
import * as battery from './battery.js';
import * as places from './places.js';
import * as activity from './activity.js';
import * as system from './system.js';
import { RANGES } from './util.js';

const all = { ...core, ...drives, ...charges, ...battery, ...places, ...activity, ...system };
export const NAMES = new Set(Object.keys(all).filter((k) => typeof all[k] === 'function'));
const NEEDS_ID = new Set(['drive', 'charge']);
const TIMEZONES = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);

const int = (v, d, min, max) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : d; };
const date = (v, d) => {
  if (v == null || v === '') return d;
  const x = /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(String(v));
  return Number.isNaN(x.getTime()) ? d : x;
};

/** turn the query string into the validated context every query function receives */
export function context(params, cfg) {
  const now = new Date();
  let to = date(params.to, now);
  let from = date(params.from, new Date(to.getTime() - 30 * 86400000));
  if (from > to) [from, to] = [to, from];
  const floor = new Date('2010-01-01T00:00:00Z');
  if (from < floor) from = floor;
  const range = RANGES[params.range] || RANGES[cfg.range] || 'rated';
  const tz = TIMEZONES.has(params.tz) ? params.tz : TIMEZONES.has(cfg.tz) ? cfg.tz : 'UTC';
  return {
    car: int(params.car, cfg.carId ?? 1, 1, 32767), from, to, range, tz,
    limit: int(params.limit, 50, 1, 500), offset: int(params.offset, 0, 0, 1_000_000),
    id: int(params.id, 0, 0, 2_147_483_647), p: params,
  };
}

export async function run(name, params, cfg) {
  if (!NAMES.has(name)) return { status: 404 };
  const c = context(params, cfg);
  if (NEEDS_ID.has(name) && !c.id) return { status: 400 };
  const data = await all[name](c);
  return data === null ? { status: 404 } : { status: 200, data };
}
