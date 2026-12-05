// Charging: session list and the statistics dashboard (cost, AC/DC, heat map, DC curve, top stations).
import { h, mount } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, table, pager, searchBox, seg, empty, card, chartCard, loadChart, sectionHead, barList } from '../ui.js';
import { columnChart, scatterChart, donut, heatGrid, lineChart, SERIES } from '../charts.js';

const LIMIT = 25;

export function render(ctx) {
  let tab = ctx.query.get('tab') === 'stats' ? 'stats' : 'list';
  const root = h('div', { class: 'page' });
  const body = h('div');
  const draw = () => mount(body, tab === 'stats' ? stats() : list());
  const tabs = seg([{ value: 'list', label: t('charges.sessions') }, { value: 'stats', label: t('charges.statistics') }], tab, (v) => { tab = v; history.replaceState(null, '', `#/charges${v === 'stats' ? '?tab=stats' : ''}`); draw(); });
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.charging')), h('p', null, t('charges.lead'))), tabs), rangeBar(draw), body);
  draw();
  return { el: root };
}

export const kindChip = (k) => h('span', { class: `chip ${k === 'DC' ? 'dc' : 'ac'}` }, h('i'), k);

function list() {
  const q = { sort: 'date', dir: 'desc', q: '', type: '', minDuration: 0, offset: 0 };
  const wrap = h('div'), sums = h('div'), lst = h('div'), inc = h('div');
  const reload = () => into(lst, () => query('charges', { car: state.carId, ...rangeParams(), ...q, limit: LIMIT }), (d) => {
    mount(sums, h('div', { class: 'grid g4' }, statTile(t('charges.count'), U.n(d.sums.n), U.dur(d.sums.minutes)), statTile(t('charges.added'), U.kwh(d.sums.kwh_added, 0), `${t('charges.used')} ${U.kwh(d.sums.kwh_used, 0)}`),
      d.sums.cost ? statTile(t('overview.cost'), U.money(d.sums.cost), d.sums.kwh_added ? `${U.money(d.sums.cost / d.sums.kwh_added, 3)} / kWh` : '') : statTile(t('overview.cost'), U.DASH, t('charges.no_cost')),
      statTile(t('charges.avg_session'), U.kwh(d.sums.n ? d.sums.kwh_added / d.sums.n : null, 1))));
    if (!d.rows.length) return empty(t('charges.none'), t('charges.none_hint'));
    return h('div', null, table(cols(), d.rows, { sort: { key: q.sort, dir: q.dir }, onSort: (k) => { q.dir = q.sort === k && q.dir === 'desc' ? 'asc' : 'desc'; q.sort = k; q.offset = 0; reload(); }, onRow: (r) => { location.hash = `#/charges/${r.id}`; } }),
      pager({ offset: q.offset, limit: LIMIT, total: d.sums.n, onPage: (o) => { q.offset = o; reload(); scrollTo({ top: 0 }); } }));
  }, 400);
  wrap.append(h('div', { class: 'sec' }, sums),
    h('div', { class: 'toolbar' }, searchBox('', (v) => { q.q = v; q.offset = 0; reload(); }, t('charges.search')),
      seg([{ value: '', label: t('drives.all') }, { value: 'AC', label: 'AC' }, { value: 'DC', label: 'DC' }], '', (v) => { q.type = v; q.offset = 0; reload(); }, t('charges.type')),
      seg([{ value: 0, label: t('drives.all') }, { value: 5, label: '> 5 min' }, { value: 20, label: '> 20 min' }], 0, (v) => { q.minDuration = v; q.offset = 0; reload(); }, t('charges.min_duration'))),
    lst, h('div', { class: 'sec' }, inc));
  reload();
  into(inc, () => query('incompleteCharges', { car: state.carId }), (d) => (d.rows.length ? card({ title: t('charges.incomplete'), sub: t('charges.incomplete_hint', { n: d.rows.length }) },
    table([{ label: t('c.date'), fmt: (r) => U.dateTime(r.start_date) }, { label: t('c.place'), fmt: (r) => r.place || U.DASH, cls: 'clip' }, { label: t('c.battery'), fmt: (r) => (r.start_battery_level != null ? `${r.start_battery_level} %` : U.DASH) }], d.rows.slice(0, 8), { stack: false })) : h('span')), 10);
  return wrap;
}

const cols = () => [
  { label: t('c.date'), sort: 'date', cls: 'nw', fmt: (r) => h('span', null, U.date(r.start_date), h('span', { class: 'mute' }, ` ${U.time(r.start_date)}`)) },
  { label: t('c.place'), cls: 'clip', fmt: (r) => r.place || U.DASH },
  { label: t('c.type'), fmt: (r) => kindChip(r.kind) },
  { label: t('c.energy'), sort: 'energy', align: 'r', cls: 'nw', fmt: (r) => U.kwh(r.charge_energy_added, 1) },
  { label: t('c.max_power'), sort: 'power', align: 'r', cls: 'nw', fmt: (r) => U.kw(r.max_power) },
  { label: t('c.battery'), sort: 'soc', align: 'r', cls: 'nw', fmt: (r) => (r.start_battery_level != null ? `${r.start_battery_level} → ${r.end_battery_level} %` : U.DASH) },
  { label: t('c.duration'), sort: 'duration', align: 'r', cls: 'nw', fmt: (r) => U.dur(r.duration_min) },
  { label: t('c.cost'), sort: 'cost', align: 'r', cls: 'nw', fmt: (r) => (r.cost != null ? U.money(r.cost) : U.DASH) },
  { label: t('c.temp'), sort: 'temp', align: 'r', cls: 'nw', fmt: (r) => U.temp(r.outside_temp_avg, 0) },
];

function stats() {
  const wrap = h('div'), top = h('div', { class: 'sec' });
  const p = { car: state.carId, ...rangeParams() };
  const kindsC = chartCard({ title: t('charges.ac_dc'), sub: t('charges.ac_dc_sub') }, (el, d) => donut(el, { items: d.kinds.map((k) => ({ name: k.kind, value: k.kwh, color: k.kind === 'DC' ? 'var(--s2)' : 'var(--s1)', fmt: (v) => U.kwh(v, 0) })), center: U.kwh(d.total.kwh_used, 0), centerSub: t('charges.used'), label: t('charges.ac_dc') }));
  const heatC = chartCard({ title: t('charges.heat'), sub: t('charges.heat_sub') }, (el, d) => {
    const cells = new Map(d.heat.map((r) => [`${r.dow}-${r.hour}`, { v: r.n, label: `${U.n(r.n)} × · ${U.kwh(r.kwh, 0)}` }]));
    const days = [1, 2, 3, 4, 5, 6, 7].map((i) => new Intl.DateTimeFormat(document.documentElement.lang, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, i))));
    return heatGrid(el, { cells, rowLabels: days, name: t('charges.sessions'), label: t('charges.heat') });
  });
  const deltaC = chartCard({ title: t('charges.delta'), sub: t('charges.delta_sub') }, (el, d) => lineChart(el, { series: [
    { name: t('charges.start_soc'), color: 'var(--s2)', points: d.delta.map((r) => [r.t, r.start_soc]), fmt: (v) => `${U.n(v)} %` },
    { name: t('charges.end_soc'), color: 'var(--s1)', points: d.delta.map((r) => [r.t, r.end_soc]), fmt: (v) => `${U.n(v)} %` }], yMin: 0, yMax: 100, yFmt: (v) => `${v} %`, gap: 40 * 864e5, height: 240 }));
  const curveC = chartCard({ title: t('charges.curve'), sub: t('charges.curve_sub') }, (el, d) => {
    const byId = new Map();
    for (const r of d.perCurve) { if (!byId.has(r.id)) byId.set(r.id, []); byId.get(r.id).push([r.soc, r.power]); }
    const lines = [...byId.values()].slice(-40);
    if (!d.curve.length) { el.append(h('div', { class: 'hint' }, t('charges.no_dc'))); return { table: null }; }
    return lineChart(el, { time: false, series: [...lines.map((pts, i) => ({ name: '', color: 'var(--grid)', points: pts, width: 1 })),
      { name: t('charges.median'), color: 'var(--s2)', points: d.curve.map((r) => [r.soc, r.power]), fmt: (v) => U.kw(v) },
      { name: t('charges.p90'), color: 'var(--s1)', points: d.curve.map((r) => [r.soc, r.p90]), fmt: (v) => U.kw(v), dash: true }].filter((x) => x.name || true), xMin: 0, xMax: 100, xFmt: (v) => `${v} %`, yFmt: (v) => `${U.n(v)} kW`, zero: true, height: 260, legend: false });
  });
  const socC = chartCard({ title: t('charges.soc_habits'), sub: t('charges.soc_habits_sub') }, (el, d) => {
    const m = new Map(); for (const r of d.socEnds) { const k = r.soc; const o = m.get(k) || { s: 0, e: 0 }; o.s += r.starts; o.e += r.ends; m.set(k, o); }
    const keys = [...m.keys()].sort((a, b) => a - b);
    return columnChart(el, { series: [{ name: t('charges.start_soc'), color: 'var(--s2)' }, { name: t('charges.end_soc'), color: 'var(--s1)' }], rows: keys.map((k) => ({ label: `${k}`, title: `${k} %`, values: [m.get(k).s, m.get(k).e] })), yFmt: (v) => U.n(v), height: 220 });
  });
  const slot = h('div');
  const stations = card({ title: t('charges.top_places'), sub: t('charges.top_places_sub') }, slot);
  wrap.append(top, h('div', { class: 'sec grid g2' }, kindsC, heatC, deltaC, socC), h('div', { class: 'sec' }, curveC), h('div', { class: 'sec' }, stations));
  into(top, () => query('chargingStats', p), (d) => {
    const g = d.total, perKwh = g.per_kwh;
    const dcK = d.kinds.find((k) => k.kind === 'DC'), acK = d.kinds.find((k) => k.kind === 'AC');
    for (const c of [kindsC, heatC, deltaC, curveC, socC]) c.draw(d);
    mount(slot, d.top.length ? barList(d.top.map((r) => ({ name: r.place || U.DASH, value: r.kwh || 0 })), (v) => U.kwh(v, 0)) : empty(t('ui.no_data')));
    return h('div', { class: 'grid g5' },
      statTile(t('charges.count'), U.n(g.n), U.dur(g.minutes)), statTile(t('charges.added'), U.kwh(g.kwh_added, 0), `${t('charges.used')} ${U.kwh(g.kwh_used, 0)}`),
      statTile(t('overview.cost'), g.n_cost ? U.money(g.cost) : U.DASH, g.n_cost ? `${g.n_cost} ${t('charges.with_cost')}` : t('charges.no_cost')),
      statTile(t('charges.per_kwh'), perKwh != null ? U.money(perKwh, 3) : U.DASH, `${t('charges.ac')} ${acK?.per_kwh != null ? U.money(acK.per_kwh, 3) : U.DASH} · DC ${dcK?.per_kwh != null ? U.money(dcK.per_kwh, 3) : U.DASH}`),
      statTile(t('charges.efficiency'), g.kwh_used ? `${U.n((g.kwh_added / g.kwh_used) * 100, 1)} %` : U.DASH, t('charges.efficiency_sub')));
  }, 120);
  return wrap;
}
void scatterChart; void SERIES; void loadChart; void sectionHead;
