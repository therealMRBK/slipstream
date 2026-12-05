// Statistics: per day / week / month / year, mileage over time, drive statistics.
import { h, mount } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, table, seg, empty, chartCard, loadChart, barList, card } from '../ui.js';
import { columnChart, lineChart } from '../charts.js';

export function render(ctx) {
  let tab = ['periods', 'drives'].includes(ctx.query.get('tab')) ? ctx.query.get('tab') : 'periods';
  const root = h('div', { class: 'page' }), bar = h('div'), body = h('div');
  const draw = () => { mount(bar, rangeBar(draw)); mount(body, tab === 'periods' ? periods() : driveStats()); };
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.statistics')), h('p', null, t('stats.lead'))),
    seg([{ value: 'periods', label: t('stats.periods') }, { value: 'drives', label: t('stats.drive_stats') }], tab, (v) => { tab = v; history.replaceState(null, '', `#/stats?tab=${v}`); draw(); })), bar, body);
  draw();
  return { el: root };
}

const label = (unit, iso) => (unit === 'year' ? String(new Date(iso).getUTCFullYear()) : unit === 'month' ? U.month(iso) : unit === 'week' ? `${t('stats.week_of')} ${U.dateShort(iso)}` : U.date(iso));
const short = (unit, iso) => (unit === 'year' ? String(new Date(iso).getUTCFullYear()) : unit === 'month' ? new Intl.DateTimeFormat(document.documentElement.lang, { month: 'short', timeZone: 'UTC' }).format(new Date(iso)) : U.dateShort(iso));

function periods() {
  let unit = state.range.key === '24h' || state.range.key === '7d' ? 'day' : state.range.key === '30d' ? 'day' : state.range.key === '90d' ? 'week' : 'month';
  const wrap = h('div'), slot = h('div');
  const km = chartCard({ title: t('stats.distance') }, (el, d) => columnChart(el, { series: [{ name: t('c.distance'), color: 'var(--s1)', fmt: (v) => U.dist(v, 0) }], rows: [...d.rows].reverse().map((r) => ({ label: short(d.unit, r.period), title: label(d.unit, r.period), values: [U.toDist(r.km || 0)] })), yFmt: (v) => U.n(v), height: 220 }));
  const en = chartCard({ title: t('stats.energy') }, (el, d) => columnChart(el, { series: [{ name: t('overview.charged'), color: 'var(--s3)', fmt: (v) => U.kwh(v, 0) }], rows: [...d.rows].reverse().map((r) => ({ label: short(d.unit, r.period), title: label(d.unit, r.period), values: [r.kwh_added || 0] })), yFmt: (v) => U.n(v), height: 220 }));
  const cons = chartCard({ title: t('stats.consumption') }, (el, d) => lineChart(el, { time: false, series: [{ name: t('c.consumption'), color: 'var(--s2)', points: [...d.rows].reverse().map((r, i) => [i, r.wh_km != null ? U.toWhDist(r.wh_km) : null]), fmt: (v) => U.cons(v, 0) }],
    xFmt: (v) => { const r = [...d.rows].reverse()[Math.round(v)]; return r ? short(d.unit, r.period) : ''; }, yFmt: (v) => U.n(v), height: 220 }));
  const cost = chartCard({ title: t('stats.cost') }, (el, d) => columnChart(el, { series: [{ name: t('c.cost'), color: 'var(--s4)', fmt: (v) => U.money(v) }], rows: [...d.rows].reverse().map((r) => ({ label: short(d.unit, r.period), title: label(d.unit, r.period), values: [r.cost || 0] })), yFmt: (v) => U.n(v), height: 220 }));
  const load = () => into(slot, () => query('statistics', { car: state.carId, ...rangeParams(), period: unit }), (d) => {
    if (!d.rows.length) return empty(t('ui.no_data'), t('ui.no_data_hint'));
    for (const c of [km, en, cons, cost]) c.draw(d);
    return table([
      { label: t('stats.period'), cls: 'nw', fmt: (r) => label(d.unit, r.period) }, { label: t('c.distance'), align: 'r', cls: 'nw', fmt: (r) => U.dist(r.km, 0) }, { label: t('nav.drives'), align: 'r', fmt: (r) => U.n(r.drives) },
      { label: t('c.duration'), align: 'r', cls: 'nw', fmt: (r) => U.dur(r.minutes) }, { label: t('c.temp'), align: 'r', cls: 'nw', fmt: (r) => U.temp(r.temp, 0) },
      { label: t('c.consumption'), align: 'r', cls: 'nw', fmt: (r) => U.cons(r.wh_km, 0) }, { label: t('nav.charging'), align: 'r', fmt: (r) => U.n(r.charges) },
      { label: t('overview.charged'), align: 'r', cls: 'nw', fmt: (r) => U.kwh(r.kwh_added, 0) }, { label: t('c.cost'), align: 'r', cls: 'nw', fmt: (r) => (r.cost ? U.money(r.cost) : U.DASH) }], d.rows);
  }, 300);
  const mile = chartCard({ title: t('stats.mileage'), sub: t('stats.mileage_sub') }, (el, d) => lineChart(el, { series: [{ name: t('c.odometer'), color: 'var(--s1)', area: true, points: d.rows.map((r) => [r.t, U.toDist(r.km)]), fmt: (v) => `${U.n(v)} ${U.unit.dist()}` }], gap: 60 * 864e5, yFmt: (v) => U.n(v), height: 240 }));
  wrap.append(h('div', { class: 'toolbar' }, seg([{ value: 'day', label: t('stats.day') }, { value: 'week', label: t('stats.week') }, { value: 'month', label: t('stats.month') }, { value: 'year', label: t('stats.year') }], unit, (v) => { unit = v; load(); }, t('stats.group'))),
    h('div', { class: 'sec grid g2' }, km, en, cons, cost), h('div', { class: 'sec' }, slot), h('div', { class: 'sec' }, mile));
  load();
  loadChart(mile, () => query('mileage', { car: state.carId }));
  return wrap;
}

function driveStats() {
  const wrap = h('div'), top = h('div', { class: 'sec' }), p = { car: state.carId, ...rangeParams() };
  const days = chartCard({ title: t('stats.per_day') }, (el, d) => columnChart(el, { series: [{ name: t('c.distance'), color: 'var(--s1)', fmt: (v) => U.dist(v, 0) }], rows: d.byDay.map((r) => ({ label: U.dateShort(r.day), title: U.date(r.day), values: [U.toDist(r.km)] })), yFmt: (v) => U.n(v), height: 220 }));
  const hist = chartCard({ title: t('drive.speed_hist'), sub: t('stats.slow_note') }, (el, d) => {
    const total = d.rows.reduce((a, b) => a + b.seconds, 0) || 1;
    return columnChart(el, { series: [{ name: t('drive.time_share'), color: 'var(--s2)', fmt: (v) => `${U.n(v, 1)} %` }], rows: d.rows.map((r) => ({ label: U.n(U.toSpeed(r.kmh)), title: `${U.n(U.toSpeed(r.kmh))} ${U.unit.speed()}`, values: [(r.seconds / total) * 100] })), yFmt: (v) => `${U.n(v)} %`, height: 220 });
  });
  const places = card({ title: t('stats.top_destinations') }, h('div', { id: 'dest' }));
  wrap.append(top, h('div', { class: 'sec grid g2' }, days, hist), h('div', { class: 'sec' }, places));
  loadChart(hist, () => query('speedHistogram', p));
  into(top, () => query('driveStats', p), (d) => {
    days.draw(d);
    const spanDays = Math.max(1, (state.range.to - state.range.from) / 864e5), tot = d.total;
    wrap.querySelector('#dest').replaceWith(d.topPlaces.length ? barList(d.topPlaces.map((r) => ({ name: r.place || U.DASH, value: r.visits })), (v) => `${U.n(v)} ×`) : empty(t('ui.no_data')));
    return h('div', { class: 'grid g4' },
      statTile(t('drives.count'), U.n(tot.n), U.dur(tot.minutes)), statTile(t('stats.logged'), U.dist(tot.km, 0), `Ø ${U.dist(tot.km / spanDays, 1)} / ${t('u.d')}`),
      statTile(t('overview.energy_used'), U.kwh(tot.kwh, 0), `Ø ${U.kwh(tot.kwh / spanDays, 1)} / ${t('u.d')}`), statTile(t('stats.median'), U.dist(d.median?.median_km, 1), `Ø ${U.dist(d.median?.mean_km, 1)}`),
      statTile(t('drives.top_speed'), U.speed(tot.max_speed, 0), d.fastest[0] ? U.date(d.fastest[0].start_date) : ''),
      statTile(t('stats.per_day_avg'), U.n(tot.n / spanDays, 1), t('stats.drives_per_day')), statTile(t('stats.per_month'), U.dist((tot.km / spanDays) * 30.44, 0), t('stats.extrapolated')), statTile(t('stats.per_year'), U.dist((tot.km / spanDays) * 365, 0), t('stats.extrapolated')));
  }, 120);
  return wrap;
}
