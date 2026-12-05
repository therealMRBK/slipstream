// Unit conversion and number/date formatting. The database is always metric; everything is converted here, so switching units is instant.
import { t, locale } from './i18n.js';

export const U = { length: 'km', temp: 'C', pressure: 'bar', currency: '€', tz: 'UTC', range: 'rated' };
export const setUnits = (u) => Object.assign(U, u);

const KM_MI = 0.621371192;
const fmtCache = new Map();
function nf(d, opts) {
  const key = locale() + d + JSON.stringify(opts || {});
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.NumberFormat(locale(), { minimumFractionDigits: d, maximumFractionDigits: d, ...opts }));
  return fmtCache.get(key);
}
const ok = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
export const DASH = '–';

export const n = (v, d = 0) => (ok(v) ? nf(d).format(Number(v)) : DASH);

// ---- conversions (return numbers) ----
export const toDist = (km) => (U.length === 'mi' ? km * KM_MI : km);
export const toTemp = (c) => (U.temp === 'F' ? c * 1.8 + 32 : c);
export const toPress = (b) => (U.pressure === 'psi' ? b * 14.5037738 : b);
export const toSpeed = toDist;
export const toWhDist = (whkm) => (U.length === 'mi' ? whkm / KM_MI : whkm); // Wh per km -> Wh per mile
export const toSmallDist = (m) => (U.length === 'mi' ? m * 3.28084 : m); // elevation: m or ft
export const unit = {
  dist: () => U.length, speed: () => (U.length === 'mi' ? 'mph' : 'km/h'), temp: () => '°' + U.temp, press: () => (U.pressure === 'psi' ? 'psi' : 'bar'),
  cons: () => (U.length === 'mi' ? 'Wh/mi' : 'Wh/km'), elev: () => (U.length === 'mi' ? 'ft' : 'm'),
};

// ---- formatters (return strings with unit) ----
export const dist = (km, d = 0) => (ok(km) ? `${n(toDist(km), d)} ${U.length}` : DASH);
export const speed = (kmh, d = 0) => (ok(kmh) ? `${n(toDist(kmh), d)} ${unit.speed()}` : DASH);
export const cons = (whkm, d = 0) => (ok(whkm) ? `${n(toWhDist(whkm), d)} ${unit.cons()}` : DASH);
export const kwh = (v, d = 1) => (ok(v) ? `${n(v, d)} kWh` : DASH);
export const kw = (v, d = 0) => (ok(v) ? `${n(v, d)} kW` : DASH);
export const w = (v) => (ok(v) ? (Math.abs(v) >= 1000 ? `${n(v / 1000, 2)} kW` : `${n(v, 0)} W`) : DASH);
export const temp = (c, d = 0) => (ok(c) ? `${n(toTemp(c), d)}${unit.temp()}` : DASH);
export const press = (b, d = 1) => (ok(b) ? `${n(toPress(b), U.pressure === 'psi' ? 0 : d)} ${unit.press()}` : DASH);
export const elev = (m) => (ok(m) ? `${n(toSmallDist(m), 0)} ${unit.elev()}` : DASH);
export const pct = (v, d = 0) => (ok(v) ? `${n(v, d)} %` : DASH);
export const money = (v, d = 2) => (ok(v) ? `${n(v, d)} ${U.currency}` : DASH);
export const volt = (v) => (ok(v) ? `${n(v, 0)} V` : DASH);
export const amp = (v) => (ok(v) ? `${n(v, 0)} A` : DASH);

/** minutes -> "2 h 05 min" / "3 d 4 h" */
export function dur(min) {
  if (!ok(min)) return DASH;
  const m = Math.round(Number(min));
  if (m < 1) return '< 1 min';
  const d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d) return `${d} ${t('u.d')} ${hh} ${t('u.h')}`;
  if (hh) return `${hh} ${t('u.h')} ${String(mm).padStart(2, '0')} ${t('u.min')}`;
  return `${mm} ${t('u.min')}`;
}
export const durS = (sec) => (ok(sec) ? dur(Number(sec) / 60) : DASH);

// ---- dates (shown in the configured time zone) ----
const dfCache = new Map();
function df(key, opts) {
  const k = key + locale() + U.tz;
  if (!dfCache.has(k)) dfCache.set(k, new Intl.DateTimeFormat(locale(), { timeZone: U.tz, ...opts }));
  return dfCache.get(k);
}
const D = (v) => (v instanceof Date ? v : new Date(v));
export const date = (v) => (v ? df('d', { year: 'numeric', month: 'short', day: 'numeric' }).format(D(v)) : DASH);
export const dateShort = (v) => (v ? df('ds', { month: 'short', day: 'numeric' }).format(D(v)) : DASH);
export const time = (v) => (v ? df('t', { hour: '2-digit', minute: '2-digit' }).format(D(v)) : DASH);
export const dateTime = (v) => (v ? `${date(v)}, ${time(v)}` : DASH);
export const weekday = (v) => df('w', { weekday: 'short' }).format(D(v));
export const month = (v) => df('m', { month: 'short', year: 'numeric' }).format(D(v));
export const monthLong = (v) => df('ml', { month: 'long', year: 'numeric' }).format(D(v));
/** "3 hours ago" */
export function ago(v) {
  if (!v) return DASH;
  const s = (Date.now() - D(v).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const a = Math.abs(s);
  if (a < 90) return rtf.format(0, 'second') && t('u.now');
  if (a < 5400) return rtf.format(-Math.round(s / 60), 'minute');
  if (a < 129600) return rtf.format(-Math.round(s / 3600), 'hour');
  return rtf.format(-Math.round(s / 86400), 'day');
}
/** local-zone parts of an instant, for day grouping on the client */
export function ymd(v) { return df('ymd', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(D(v)); }
