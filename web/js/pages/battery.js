// Battery: health and degradation, projected range, vampire drain, charge-level habits.
import { h, mount } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, chartCard, card, table, seg, empty, kv, loadChart, tile } from '../ui.js';
import { lineChart, scatterChart, donut, columnChart } from '../charts.js';

export function render(ctx) {
  let tab = ['health', 'range', 'vampire', 'level'].includes(ctx.query.get('tab')) ? ctx.query.get('tab') : 'health';
  const root = h('div', { class: 'page' }), body = h('div'), bar = h('div');
  const draw = () => {
    mount(bar, tab === 'health' ? h('span') : rangeBar(draw));
    mount(body, tab === 'health' ? health() : tab === 'range' ? range() : tab === 'vampire' ? vampire() : level());
  };
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.battery')), h('p', null, t('bat.lead'))),
    seg([{ value: 'health', label: t('bat.health') }, { value: 'range', label: t('bat.range') }, { value: 'vampire', label: t('bat.vampire') }, { value: 'level', label: t('bat.level') }], tab, (v) => { tab = v; history.replaceState(null, '', `#/battery?tab=${v}`); draw(); })), bar, body);
  draw();
  return { el: root };
}

function health() {
  const wrap = h('div');
  const mil = chartCard({ title: t('bat.by_mileage'), sub: t('bat.by_mileage_sub') }, (el, d) => scatterChart(el, {
    series: [{ name: t('bat.capacity'), color: 'var(--s1)', points: d.byMileage.filter((r) => r.kwh > 20 && r.kwh < 150).map((r) => [U.toDist(r.km), r.kwh, r.day]) }], xFmt: (v) => `${U.n(v)} ${U.unit.dist()}`, yFmt: (v) => `${U.n(v, 1)} kWh`,
    xName: t('c.odometer'), yName: t('bat.capacity'), height: 300, leftPad: 56 }));
  const acdc = chartCard({ title: t('bat.energy_split'), sub: t('bat.energy_split_sub') }, (el, d) => donut(el, { items: d.acdc.map((k) => ({ name: k.kind, value: k.kwh, color: k.kind === 'DC' ? 'var(--s2)' : 'var(--s1)', fmt: (v) => U.kwh(v, 0) })), label: t('bat.energy_split') }));
  const top = h('div', { class: 'sec' });
  wrap.append(top, h('div', { class: 'sec grid g2' }, mil, acdc));
  into(top, () => query('batteryHealth', { car: state.carId }), (d) => {
    mil.draw(d); acdc.draw(d);
    const a = d.aux || {}, now = a.capacity_now, nw = a.capacity_new;
    const health = now && nw ? Math.min(100, (now / nw) * 100) : null;
    const lost = now && nw ? Math.max(0, nw - now) : null;
    const notes = !nw ? h('div', { class: 'notice warn' }, t('bat.not_enough')) : null;
    return h('div', null, notes,
      h('div', { class: 'grid g4', style: { marginTop: notes ? '16px' : 0 } },
        statTile(t('bat.health_pct'), health != null ? `${U.n(health, 1)} %` : U.DASH, health != null ? `${t('bat.degradation')} ${U.n(100 - health, 1)} %` : ''),
        statTile(t('bat.capacity_now'), U.kwh(now, 1), nw ? `${t('bat.new')} ${U.kwh(nw, 1)}` : ''),
        statTile(t('bat.lost'), U.kwh(lost, 1), a.range_max && a.range_now ? `${U.dist(Math.max(0, a.range_max - a.range_now), 0)} ${t('overview.range')}` : ''),
        statTile(t('bat.range_100'), U.dist(a.range_now, 0), a.range_max ? `${t('bat.new')} ${U.dist(a.range_max, 0)}` : ''),
        statTile(t('bat.cycles'), U.n(nw && d.cycles.kwh_added ? Math.floor(d.cycles.kwh_added / nw) : null), `${U.n(d.cycles.n)} ${t('n.sessions')}`),
        statTile(t('bat.total_added'), U.kwh(d.cycles.kwh_added, 0), `${t('charges.used')} ${U.kwh(d.cycles.kwh_used, 0)}`),
        statTile(t('charges.efficiency'), d.cycles.kwh_used ? `${U.n((d.cycles.kwh_added / d.cycles.kwh_used) * 100, 1)} %` : U.DASH, t('charges.efficiency_sub')),
        statTile(t('bat.stored'), now && d.usableSoc != null ? U.kwh((now * d.usableSoc) / 100, 1) : U.DASH, d.usableSoc != null ? `${d.usableSoc} % ${t('overview.usable').toLowerCase()}` : '')));
  }, 120);
  return wrap;
}

function range() {
  const p = { car: state.carId, ...rangeParams() };
  const proj = chartCard({ title: t('bat.projected'), sub: t('bat.projected_sub') }, (el, d) => lineChart(el, { series: [
    { name: t('bat.proj_usable'), color: 'var(--s1)', points: d.rows.filter((r) => r.range_usable != null).map((r) => [r.t, U.toDist(r.range_usable)]), fmt: (v) => `${U.n(v)} ${U.unit.dist()}` },
    { name: t('bat.proj_level'), color: 'var(--s2)', points: d.rows.filter((r) => r.range_level != null).map((r) => [r.t, U.toDist(r.range_level)]), fmt: (v) => `${U.n(v)} ${U.unit.dist()}` }], gap: d.bucket * 6000, yFmt: (v) => U.n(v), height: 280 }));
  const tmp = chartCard({ title: t('bat.range_temp'), sub: t('bat.range_temp_sub') }, (el, d) => scatterChart(el, {
    series: [{ name: t('overview.range'), color: 'var(--s3)', points: d.rows.filter((r) => r.range_usable != null && r.temp != null).map((r) => [U.toTemp(r.temp), U.toDist(r.range_usable)]) }],
    xFmt: (v) => `${U.n(v)}${U.unit.temp()}`, yFmt: (v) => `${U.n(v)} ${U.unit.dist()}`, xName: t('c.temp'), yName: t('bat.proj_usable'), height: 280, r: 2.6 }));
  const mile = chartCard({ title: t('bat.range_mileage') }, (el, d) => {
    const odo = d.odo, find = (x) => { let lo = 0, hi = odo.length - 1; if (!odo.length) return null; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (odo[m].t < x) lo = m; else hi = m; } return Math.abs(odo[lo].t - x) < Math.abs(odo[hi].t - x) ? odo[lo] : odo[hi]; };
    const pts = d.rows.filter((r) => r.range_usable != null).map((r) => { const o = find(r.t); return o ? [U.toDist(o.km), U.toDist(r.range_usable)] : null; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    return lineChart(el, { time: false, series: [{ name: t('bat.proj_usable'), color: 'var(--s7)', points: pts, fmt: (v) => `${U.n(v)} ${U.unit.dist()}` }], xFmt: (v) => `${U.n(v)} ${U.unit.dist()}`, yFmt: (v) => U.n(v), height: 240 });
  });
  const wrap = h('div', { class: 'sec grid g2' }, h('div', { class: 'span2' }, proj), tmp, mile);
  loadAll([proj, tmp, mile], () => query('projectedRange', p));
  return wrap;
}
function loadAll(cards, src) {
  const state0 = { p: null };
  const get = () => (state0.p ||= src());
  for (const c of cards) loadChart(c, () => get().catch((e) => { state0.p = null; throw e; }));
}

function vampire() {
  const p = { car: state.carId, ...rangeParams() };
  const wrap = h('div'), slot = h('div', { class: 'sec' });
  let minHours = 6;
  const load = () => into(slot, () => query('vampire', { ...p, minHours }), (d) => {
    const s = d.summary, avgW = s.h > 0 ? (s.kwh * 1000) / s.h : null;
    if (!d.rows.length) return empty(t('bat.no_vampire'), t('bat.no_vampire_hint'));
    return h('div', null,
      h('div', { class: 'grid g4' }, statTile(t('bat.vampire_avg'), avgW != null ? `${U.n(avgW, 0)} W` : U.DASH, t('bat.vampire_avg_sub')), statTile(t('bat.vampire_total'), U.kwh(s.kwh, 1), `${U.n(s.n)} ${t('bat.periods')}`),
        statTile(t('bat.vampire_per_day'), avgW != null ? U.kwh((avgW * 24) / 1000, 1) : U.DASH, t('bat.vampire_per_day_sub')), statTile(t('bat.parked_time'), U.dur(s.h * 60))),
      h('div', { class: 'sec' }, table([
        { label: t('c.start'), cls: 'nw', fmt: (r) => U.dateTime(r.start_date) }, { label: t('c.duration'), align: 'r', cls: 'nw', fmt: (r) => U.durS(r.seconds) },
        { label: t('bat.standby'), align: 'r', cls: 'nw', fmt: (r) => (r.standby != null ? `${U.n(Math.min(1, r.standby) * 100, 0)} %` : U.DASH) },
        { label: t('c.battery'), align: 'r', cls: 'nw', fmt: (r) => (r.soc_start != null ? `${r.soc_start} → ${r.soc_end} %` : U.DASH) },
        { label: t('bat.range_lost'), align: 'r', cls: 'nw', fmt: (r) => (r.range_lost_km != null ? U.dist(r.range_lost_km, 1) : U.DASH) },
        { label: t('c.energy'), align: 'r', cls: 'nw', fmt: (r) => (r.kwh != null ? U.kwh(r.kwh, 2) : U.DASH) },
        { label: t('bat.avg_power'), align: 'r', cls: 'nw', fmt: (r) => (r.avg_w != null ? `${U.n(r.avg_w, 0)} W` : U.DASH) }], d.rows.slice(0, 100))));
  }, 200);
  wrap.append(h('div', { class: 'toolbar' }, seg([{ value: 3, label: '> 3 h' }, { value: 6, label: '> 6 h' }, { value: 12, label: '> 12 h' }, { value: 24, label: '> 24 h' }], 6, (v) => { minHours = v; load(); }, t('bat.min_idle')), h('span', { class: 'hint' }, t('bat.vampire_note'))), slot);
  load();
  return wrap;
}

function level() {
  const p = { car: state.carId, ...rangeParams() };
  const band = chartCard({ title: t('bat.daily_soc'), sub: t('bat.daily_soc_sub') }, (el, d) => {
    const at = (r) => new Date(r.day).getTime() + 12 * 3600e3;
    return lineChart(el, { series: [
      { name: t('bat.max'), color: 'var(--s2)', points: d.daily.map((r) => [at(r), r.hi]), fmt: (v) => `${U.n(v)} %`, width: 1.4 },
      { name: t('bat.avg'), color: 'var(--s1)', points: d.daily.map((r) => [at(r), r.avg]), fmt: (v) => `${U.n(v, 1)} %`, area: true },
      { name: t('bat.min'), color: 'var(--s3)', points: d.daily.map((r) => [at(r), r.lo]), fmt: (v) => `${U.n(v)} %`, width: 1.4 }], yMin: 0, yMax: 100, yFmt: (v) => `${v} %`, gap: 3 * 864e5, height: 260,
      bands: [{ from: 0, to: 10, color: 'var(--bad)' }, { from: 90, to: 100, color: 'var(--warn)' }] });
  });
  const dist = chartCard({ title: t('bat.time_at_soc'), sub: t('bat.time_at_soc_sub') }, (el, d) => {
    const total = d.distribution.reduce((a, b) => a + b.seconds, 0) || 1;
    return columnChart(el, { series: [{ name: t('drive.time_share'), color: 'var(--s1)', fmt: (v) => `${U.n(v, 1)} %` }],
      rows: d.distribution.map((r) => ({ label: `${r.soc}`, title: `${r.soc}–${r.soc + 5} %`, values: [(r.seconds / total) * 100] })), yFmt: (v) => `${U.n(v)} %`, height: 240 });
  });
  loadAll([band, dist], () => query('chargeLevel', p));
  return h('div', { class: 'sec grid g2' }, h('div', { class: 'span2' }, band), h('div', { class: 'span2' }, dist));
}
void card; void kv; void tile;
