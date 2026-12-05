// One charging session: power / SOC curve, voltage and current, summary, location.
import { h, icon } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state } from '../state.js';
import { statTile, chartCard, into, empty } from '../ui.js';
import { lineChart, lineStack } from '../charts.js';
import { makeMap, pin } from '../map.js';
import { kindChip } from './charges.js';

export function render(ctx) {
  const id = Number(ctx.parts[1]);
  const root = h('div', { class: 'page' }), body = h('div');
  root.append(h('a', { class: 'crumb', href: '#/charges' }, icon('arrow-left'), t('nav.charging')), body);
  into(body, () => query('charge', { car: state.carId, id }), view, 400);
  return { el: root };
}

function view(d) {
  const hd = d.head, a = d.agg || {}, s = d.series;
  if (!hd) return empty(t('ui.not_found'));
  const pts = (k, f = (v) => v) => s.filter((r) => r[k] != null).map((r) => [r.t, f(r[k])]);
  const gap = 15 * 60000;
  const rangeAdded = hd.end_rated_range_km != null && hd.start_rated_range_km != null ? hd.end_rated_range_km - hd.start_rated_range_km : null;
  const eff = hd.charge_energy_used > 0 ? (hd.charge_energy_added / hd.charge_energy_used) * 100 : null;

  const powerC = chartCard({ title: t('charge.curve'), sub: t('charge.curve_sub') }, (el) => lineStack(el, [
    { title: `${t('c.power')} (kW)`, series: [{ name: t('c.power'), color: 'var(--s2)', points: pts('power'), fmt: (v) => U.kw(v, 1), area: true }], zero: true, yFmt: (v) => U.n(v) },
    { title: `${t('c.battery')} (%)`, series: [{ name: t('c.battery'), color: 'var(--s1)', points: pts('soc'), fmt: (v) => `${U.n(v)} %` }], yFmt: (v) => U.n(v) }], { gap }));
  const elC = chartCard({ title: t('charge.electrical') }, (el) => lineStack(el, [
    { title: `${t('c.voltage')} (V)`, series: [{ name: t('c.voltage'), color: 'var(--s3)', points: pts('voltage'), fmt: (v) => U.volt(v) }], yFmt: (v) => U.n(v) },
    { title: `${t('c.current')} (A)`, series: [{ name: t('c.current'), color: 'var(--s7)', points: pts('current'), fmt: (v) => U.amp(v) }], yFmt: (v) => U.n(v) }], { gap }));
  const enC = chartCard({ title: t('charge.energy_curve') }, (el) => lineChart(el, { series: [
    { name: t('charge.added'), color: 'var(--s6)', points: pts('energy'), fmt: (v) => U.kwh(v, 2), area: true }], zero: true, gap, yFmt: (v) => U.n(v, 0), height: 220 }));
  const rngC = chartCard({ title: t('c.range') }, (el) => lineStack(el, [
    { title: `${t('c.range')} (${U.unit.dist()})`, series: [{ name: t('c.range'), color: 'var(--s7)', points: pts('range', U.toDist), fmt: (v) => `${U.n(v)} ${U.unit.dist()}` }], yFmt: (v) => U.n(v) },
    { title: `${t('c.temp')} (${U.unit.temp()})`, series: [{ name: t('c.temp'), color: 'var(--s4)', points: pts('outside_temp', U.toTemp), fmt: (v) => `${U.n(v, 1)}${U.unit.temp()}` }], yFmt: (v) => U.n(v) }], { gap }));

  const mapBox = hd.lat != null ? makeMap({}) : null;
  mapBox?.ready.then(({ L, map }) => { pin(L, 'c', hd.lat, hd.lon, hd.place).addTo(map); map.setView([hd.lat, hd.lon], 15); });

  const out = h('div', null,
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, hd.place || U.DASH), h('p', null, `${U.dateTime(hd.start_date)} · ${U.dur(hd.duration_min)} `, kindChip(hd.kind)))),
    h('div', { class: 'sec' }, h('div', { class: 'grid g4' },
      statTile(t('charge.added'), U.kwh(hd.charge_energy_added, 2), hd.charge_energy_used != null ? `${t('charges.used')} ${U.kwh(hd.charge_energy_used, 2)}` : ''),
      statTile(t('c.cost'), hd.cost != null ? U.money(hd.cost) : U.DASH, hd.cost != null && hd.charge_energy_added > 0 ? `${U.money(hd.cost / hd.charge_energy_added, 3)} / kWh` : t('charges.no_cost')),
      statTile(t('c.battery'), hd.start_battery_level != null ? `${hd.start_battery_level} → ${hd.end_battery_level} %` : U.DASH, rangeAdded != null ? `+${U.dist(rangeAdded, 0)}` : ''),
      statTile(t('c.duration'), U.dur(hd.duration_min), hd.end_date ? U.time(hd.end_date) : t('charge.running')),
      statTile(t('charge.avg_power'), U.kw(a.avg_power, 1), `${t('c.max_power')} ${U.kw(a.max_power, 1)}`),
      statTile(t('charge.max_electrical'), a.max_voltage > 10 ? U.volt(a.max_voltage) : U.DASH, a.max_voltage > 10 && a.max_current ? U.amp(a.max_current) : t('charge.dc_no_electrical')),
      statTile(t('c.temp'), U.temp(hd.outside_temp_avg ?? a.avg_temp, 1)),
      statTile(t('charge.efficiency'), eff != null ? `${U.n(eff, 1)} %` : U.DASH, [...new Set([a.brand, a.connector, a.cable].filter((x) => x && !x.includes('<')))].join(' · ')))),
    h('div', { class: 'sec grid g2' }, powerC, enC, a.max_voltage > 10 ? elC : null, rngC),
    mapBox ? h('div', { class: 'sec' }, mapBox.el) : null);
  queueMicrotask(() => { for (const c of [powerC, elC, enC, rngC]) c.draw(d); });
  return out;
}
