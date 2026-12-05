// One drive: map, speed / power / elevation / battery / temperature / tyre charts, summary.
import { h, mount, icon } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state } from '../state.js';
import { statTile, chartCard, loadChart, into, empty, card, kv } from '../ui.js';
import { lineChart, lineStack, columnChart } from '../charts.js';
import { makeMap, fit, pin, colors } from '../map.js';

export function render(ctx) {
  const id = Number(ctx.parts[1]);
  const root = h('div', { class: 'page' });
  const body = h('div');
  root.append(h('a', { class: 'crumb', href: '#/drives' }, icon('arrow-left'), t('nav.drives')), body);
  into(body, () => query('drive', { car: state.carId, id }), (d) => view(d), 400);
  return { el: root };
}

function view(d) {
  const hd = d.head, s = d.series;
  if (!hd) return empty(t('ui.not_found'));
  const cons = hd.distance > 0 && hd.energy_kwh > 0 ? (hd.energy_kwh * 1000) / hd.distance : null;
  const avg = hd.duration_min > 0 ? (hd.distance / hd.duration_min) * 60 : null;
  const pts = (k, f = (v) => v) => s.filter((r) => r[k] != null).map((r) => [r.t, f(r[k])]);
  const gap = 90000;

  const mapBox = makeMap({ tall: false });
  mapBox.ready.then(({ L, map }) => {
    const c = colors(), line = s.filter((r) => r.lat != null).map((r) => [r.lat, r.lon]);
    if (line.length) {
      L.polyline(line, { color: c.line, weight: 4, opacity: 0.9 }).addTo(map);
      pin(L, 'a', ...line[0], t('c.start')).addTo(map); pin(L, 'b', ...line[line.length - 1], t('c.end')).addTo(map);
      fit(L, map, d.bounds);
    }
  });

  const speedC = chartCard({ title: t('drive.speed_power'), sub: t('drive.speed_power_sub') }, (el) => lineStack(el, [
    { title: `${t('c.speed')} (${U.unit.speed()})`, series: [{ name: t('c.speed'), color: 'var(--s1)', points: pts('speed', U.toSpeed), fmt: (v) => `${U.n(v)} ${U.unit.speed()}`, area: true }], yFmt: (v) => U.n(v), zero: true },
    { title: `${t('c.power')} (kW)`, series: [{ name: t('c.power'), color: 'var(--s2)', points: pts('power'), fmt: (v) => `${U.n(v)} kW` }], yFmt: (v) => U.n(v) }], { gap }));
  const socC = chartCard({ title: t('drive.battery_range') }, (el) => lineStack(el, [
    { title: `${t('c.battery')} (%)`, series: [{ name: t('c.battery'), color: 'var(--s3)', points: pts('soc'), fmt: (v) => `${U.n(v)} %`, area: true }], yFmt: (v) => U.n(v) },
    { title: `${t('c.range')} (${U.unit.dist()})`, series: [{ name: t('c.range'), color: 'var(--s7)', points: pts('range', U.toDist), fmt: (v) => `${U.n(v)} ${U.unit.dist()}` }], yFmt: (v) => U.n(v) }], { gap }));
  const elevC = chartCard({ title: t('drive.elevation'), sub: `↑ ${U.elev(d.elevation?.up)}  ↓ ${U.elev(d.elevation?.down)}` }, (el) => lineChart(el, { series: [
    { name: t('drive.elevation'), color: 'var(--s6)', points: pts('elevation', U.toSmallDist), fmt: (v) => `${U.n(v)} ${U.unit.elev()}`, area: true }], gap, yFmt: (v) => U.n(v), height: 200 }));
  const tempC = chartCard({ title: t('drive.temps') }, (el) => lineChart(el, { series: [
    { name: t('overview.outside'), color: 'var(--s1)', points: pts('outside_temp', U.toTemp), fmt: (v) => `${U.n(v, 1)}${U.unit.temp()}` },
    { name: t('overview.inside'), color: 'var(--s2)', points: pts('inside_temp', U.toTemp), fmt: (v) => `${U.n(v, 1)}${U.unit.temp()}` }], gap, yFmt: (v) => U.n(v), height: 200 }));
  const tireC = chartCard({ title: t('drive.tires') }, (el) => lineChart(el, { series: [
    { name: 'FL', color: 'var(--s1)', points: pts('fl', U.toPress) }, { name: 'FR', color: 'var(--s2)', points: pts('fr', U.toPress) },
    { name: 'RL', color: 'var(--s3)', points: pts('rl', U.toPress) }, { name: 'RR', color: 'var(--s4)', points: pts('rr', U.toPress) }], gap, yFmt: (v) => U.n(v, U.U.pressure === 'psi' ? 0 : 2), height: 200 }));
  const histC = chartCard({ title: t('drive.speed_hist') }, (el) => {
    const total = d.speedHist.reduce((a, b) => a + b.seconds, 0) || 1;
    return columnChart(el, { series: [{ name: t('drive.time_share'), color: 'var(--s1)', fmt: (v) => `${U.n(v, 1)} %` }],
      rows: d.speedHist.map((r) => ({ label: U.n(U.toSpeed(r.kmh)), title: `${U.n(U.toSpeed(r.kmh))} ${U.unit.speed()}`, values: [(r.seconds / total) * 100] })), yFmt: (v) => `${U.n(v)} %`, height: 200 });
  });

  const out = h('div', null,
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, `${hd.start_place || U.DASH} → ${hd.end_place || U.DASH}`), h('p', null, `${U.dateTime(hd.start_date)} · ${U.dur(hd.duration_min)}`))),
    h('div', { class: 'sec' }, h('div', { class: 'grid g4' },
      statTile(t('c.distance'), U.dist(hd.distance, 1), `${U.dist(hd.start_km, 0)} → ${U.dist(hd.end_km, 0)}`),
      statTile(t('c.duration'), U.dur(hd.duration_min), avg ? `${t('c.avg_speed')} ${U.speed(avg, 0)}` : ''),
      statTile(t('drive.energy_net'), U.kwh(hd.energy_kwh, 2), cons ? U.cons(cons, 0) : ''),
      statTile(t('drive.regen'), U.kwh(d.regen?.kwh_regen, 2), d.regen?.kwh_drive ? `${t('drive.drawn')} ${U.kwh(d.regen.kwh_drive, 1)}` : ''),
      statTile(t('drives.top_speed'), U.speed(hd.speed_max, 0), `${t('drive.power_max')} ${U.kw(hd.power_max)}`),
      statTile(t('c.battery'), hd.start_soc != null ? `${hd.start_soc} → ${hd.end_soc} %` : U.DASH, hd.start_soc != null ? `${hd.end_soc - hd.start_soc} %` : ''),
      statTile(t('drive.elevation'), `↑ ${U.elev(hd.ascent)}`, `↓ ${U.elev(hd.descent)}`),
      statTile(t('c.temp'), U.temp(hd.outside_temp_avg, 1), hd.inside_temp_avg != null ? `${t('overview.inside')} ${U.temp(hd.inside_temp_avg, 1)}` : ''))),
    h('div', { class: 'sec' }, mapBox.el),
    h('div', { class: 'sec grid g2' }, speedC, socC, elevC, tempC, tireC, histC));
  queueMicrotask(() => { for (const c of [speedC, socC, elevC, tempC, tireC, histC]) c.draw(d); });
  return out;
}
void card; void kv; void mount; void loadChart;
