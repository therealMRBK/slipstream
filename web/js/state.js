// App-wide state: server-side config, TeslaMate meta, the selected time range.
import { t } from './i18n.js';

export const state = {
  ui: {}, meta: null, carId: 1, car: null,
  range: { key: '30d', from: new Date(Date.now() - 30 * 864e5), to: new Date() },
};
export const RANGE_KEYS = ['24h', '7d', '30d', '90d', '1y', 'all', 'custom'];
export const rangeLabel = (k) => t(`range.${k}`);

const KEY = 'slipstream.range';
function save() { try { localStorage.setItem(KEY, JSON.stringify({ key: state.range.key, from: state.range.from, to: state.range.to })); } catch { /* storage may be blocked */ } }
export function restoreRange() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (r && RANGE_KEYS.includes(r.key)) { if (r.key === 'custom') { state.range = { key: 'custom', from: new Date(r.from), to: new Date(r.to) }; } else setRange(r.key); }
  } catch { /* ignore */ }
}
export function setRange(key, from, to) {
  const now = new Date();
  const d = (n) => new Date(now.getTime() - n * 864e5);
  let f, e = now;
  if (key === '24h') f = d(1); else if (key === '7d') f = d(7); else if (key === '30d') f = d(30); else if (key === '90d') f = d(90); else if (key === '1y') f = d(365);
  else if (key === 'all') f = new Date(state.meta?.span?.first || d(365 * 3)); else { f = from; e = to; }
  state.range = { key, from: f, to: e };
  save();
}
/** query params for the current time range, snapped to the minute so repeated renders hit the cache */
export const rangeParams = () => {
  const snap = (d) => new Date(Math.floor(d.getTime() / 60000) * 60000).toISOString();
  return { from: snap(state.range.from), to: snap(state.range.to) };
};
