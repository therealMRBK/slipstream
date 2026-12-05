// Trip report for the selected period: totals, route, battery, elevation, time split, drives and charges.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, chartCard, loadChart, table, card, barList, empty } from '../ui.js';
import { lineChart, donut } from '../charts.js';
import { makeMap, fit, colors } from '../map.js';
import { placeCell } from './drives.js';
import { kindChip } from './charges.js';

export function render() {
  const root = h('div', { class: 'page' }), body = h('div');
  const load = () => {
    const wrap = h('div');
    body.replaceChildren(wrap);
    into(wrap, () => query('trip', { car: state.carId, ...rangeParams() }), view, 400);
  };
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.trip')), h('p', null, t('trip.lead')))), rangeBar(load), body);
  load();
  return { el: root };
}

function view(d) {
  const ds = d.drives.sums, cs = d.charges.sums, sp = d.split;
  if (!ds.n && !cs.n) return empty(t('ui.no_data'), t('ui.no_data_hint'));
  const mp = makeMap({ tall: true, scroll: true });
  mp.ready.then(({ L, map }) => {
    const c = colors(), by = new Map();
    for (const r of d.track) { if (!by.has(r.id)) by.set(r.id, []); by.get(r.id).push([r.lat, r.lon]); }
    const all = [];
    for (const pts of by.values()) { L.polyline(pts, { color: c.line, weight: 3, opacity: 0.7 }).addTo(map); all.push(...pts); }
    for (const x of d.charges.rows) { /* charge pins need coordinates; the list query has none, so only tracks are drawn */ void x; }
    if (all.length) map.fitBounds(all, { padding: [24, 24] });
  });
  const parked = Math.max(0, sp.totalMin - sp.drivingMin - sp.chargingMin);
  const split = chartCard({ title: t('trip.time_split') }, (el) => donut(el, { items: [
    { name: t('state.driving'), value: sp.drivingMin, color: 'var(--s1)', fmt: (v) => U.dur(v) }, { name: t('state.charging'), value: sp.chargingMin, color: 'var(--good)', fmt: (v) => U.dur(v) },
    { name: t('trip.parked'), value: parked, color: 'var(--s4)', fmt: (v) => U.dur(v) }], label: t('trip.time_split') }));
  const soc = chartCard({ title: t('trip.battery') }, (el) => lineChart(el, { series: [{ name: t('c.battery'), color: 'var(--s1)', area: true, points: d.soc.rows.map((r) => [r.t, r.soc]), fmt: (v) => `${U.n(v)} %` }], yMin: 0, yMax: 100, yFmt: (v) => `${v} %`, gap: d.soc.bucket * 6000, height: 220 }));
  const el = chartCard({ title: t('drive.elevation') }, (e) => lineChart(e, { series: [{ name: t('drive.elevation'), color: 'var(--s6)', area: true, points: d.elevation.map((r) => [r.t, U.toSmallDist(r.m)]), fmt: (v) => `${U.n(v)} ${U.unit.elev()}` }], yFmt: (v) => U.n(v), gap: 6 * 3600e3, height: 220 }));
  queueMicrotask(() => { split.draw(); soc.draw(); el.draw(); });
  return h('div', null,
    h('div', { class: 'sec' }, h('div', { class: 'grid g4' }, statTile(t('overview.distance'), U.dist(ds.km, 0), `${U.n(ds.n)} ${t('n.drives')} · ${U.dur(ds.minutes)}`),
      statTile(t('overview.energy_used'), U.kwh(ds.kwh, 0), ds.km > 0 ? U.cons((ds.kwh * 1000) / ds.km, 0) : ''), statTile(t('overview.charged'), U.kwh(cs.kwh_added, 0), `${U.n(cs.n)} ${t('n.sessions')} · ${U.dur(cs.minutes)}`),
      statTile(t('overview.cost'), cs.cost ? U.money(cs.cost) : U.DASH, cs.cost && cs.kwh_added ? `${U.money(cs.cost / cs.kwh_added, 3)} / kWh` : ''))),
    h('div', { class: 'sec' }, mp.el),
    h('div', { class: 'sec grid g2' }, soc, el, split, card({ title: t('trip.top_places') }, d.topPlaces.length ? barList(d.topPlaces.map((r) => ({ name: r.place || U.DASH, value: r.visits })), (v) => `${U.n(v)} ×`) : empty(t('ui.no_data')))),
    h('div', { class: 'sec' }, h('div', { class: 'sec-h' }, h('h2', null, t('nav.drives'))), d.drives.rows.length ? table([
      { label: t('c.date'), cls: 'nw', fmt: (r) => `${U.dateShort(r.start_date)} ${U.time(r.start_date)}` }, { label: t('c.route'), cls: 'clip', fmt: (r) => placeCell(r.start_place, r.end_place) },
      { label: t('c.distance'), align: 'r', cls: 'nw', fmt: (r) => U.dist(r.distance, 1) }, { label: t('c.duration'), align: 'r', cls: 'nw', fmt: (r) => U.dur(r.duration_min) },
      { label: t('c.energy'), align: 'r', cls: 'nw', fmt: (r) => U.kwh(r.energy_kwh, 1) }], d.drives.rows.slice(0, 15), { onRow: (r) => { location.hash = `#/drives/${r.id}`; } }) : empty(t('drives.none')), d.drives.rows.length > 15 ? h('p', { class: 'hint', style: { marginTop: '12px' } }, t('trip.more', { n: d.drives.rows.length - 15 }), ' ', h('a', { href: '#/drives' }, t('nav.drives'))) : null),
    h('div', { class: 'sec' }, h('div', { class: 'sec-h' }, h('h2', null, t('nav.charging'))), d.charges.rows.length ? table([
      { label: t('c.date'), cls: 'nw', fmt: (r) => `${U.dateShort(r.start_date)} ${U.time(r.start_date)}` }, { label: t('c.place'), cls: 'clip', fmt: (r) => r.place || U.DASH }, { label: t('c.type'), fmt: (r) => kindChip(r.kind) },
      { label: t('c.energy'), align: 'r', cls: 'nw', fmt: (r) => U.kwh(r.charge_energy_added, 1) }, { label: t('c.cost'), align: 'r', cls: 'nw', fmt: (r) => (r.cost != null ? U.money(r.cost) : U.DASH) }],
    d.charges.rows.slice(0, 15), { onRow: (r) => { location.hash = `#/charges/${r.id}`; } }) : empty(t('charges.none')), d.charges.rows.length > 15 ? h('p', { class: 'hint', style: { marginTop: '12px' } }, t('trip.more', { n: d.charges.rows.length - 15 }), ' ', h('a', { href: '#/charges' }, t('nav.charging'))) : null));
}
void loadChart;
