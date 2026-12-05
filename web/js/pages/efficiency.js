// Efficiency: net / gross consumption, by temperature, by speed, derived car efficiency.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, chartCard, loadChart, card, table, sectionHead, kv } from '../ui.js';
import { columnChart } from '../charts.js';

export function render() {
  const root = h('div', { class: 'page' }), body = h('div');
  const load = () => {
    const wrap = h('div');
    body.replaceChildren(wrap);
    const p = { car: state.carId, ...rangeParams() };
    const tiles = h('div', { class: 'sec' });
    const tempC = chartCard({ title: t('eff.by_temp'), sub: t('eff.by_temp_sub') }, (el, d) => columnChart(el, {
      series: [{ name: t('c.consumption'), color: 'var(--s1)', fmt: (v) => U.cons(v, 0) }],
      rows: [...d.byTemp].sort((a, b) => a.temp_c - b.temp_c).map((r) => ({ label: `${U.n(U.toTemp(r.temp_c))}°`, title: `≈ ${U.temp(r.temp_c)} · ${U.dist(r.km, 0)} · ${r.n}×`, values: [U.toWhDist(r.wh_km)] })), yFmt: (v) => U.n(v), height: 240 }));
    const speedC = chartCard({ title: t('eff.by_speed'), sub: t('eff.by_speed_sub') }, (el, d) => columnChart(el, {
      series: [{ name: t('c.consumption'), color: 'var(--s2)', fmt: (v) => U.cons(v, 0) }],
      rows: d.bySpeed.filter((r) => r.kmh < 190).map((r) => ({ label: `${U.n(U.toSpeed(r.kmh))}`, title: `${U.n(U.toSpeed(r.kmh))}–${U.n(U.toSpeed(r.kmh + 10))} ${U.unit.speed()} · ${U.dist(r.km, 0)}`, values: [U.toWhDist(r.wh_km)] })), yFmt: (v) => U.n(v), height: 240 }));
    wrap.append(tiles, h('div', { class: 'sec grid g2' }, tempC, speedC), h('div', { class: 'sec' }, h('div', { id: 'derived' })));
    into(tiles, () => query('efficiency', p), (d) => {
      tempC.draw(d); speedC.draw(d);
      const g = d.gross, nn = d.net;
      const derived = h('div', { class: 'grid g2' },
        card({ title: t('eff.derived'), sub: t('eff.derived_sub') }, kv([[t('eff.configured'), `${U.n(U.toWhDist(d.carEfficiency * 1000), 1)} ${U.unit.cons()}`],
          ...d.derived.map((r) => [`${r.kind === 'rated' ? t('eff.rated') : t('eff.ideal')} (${r.n}×)`, `${U.n(U.toWhDist(r.eff * 1000), 1)} ${U.unit.cons()}`])])),
        card({ title: t('eff.explain') }, h('p', { class: 'hint' }, t('eff.explain_text'))));
      wrap.querySelector('#derived').replaceWith(derived);
      return h('div', { class: 'grid g4' },
        statTile(t('eff.net'), U.cons(nn?.wh_km, 0), t('eff.net_sub')), statTile(t('eff.gross'), U.cons(g?.wh_km, 0), t('eff.gross_sub')),
        statTile(t('eff.logged'), U.dist(nn?.km, 0), U.kwh(nn?.kwh, 0)), statTile(t('eff.parked_loss'), g?.kwh && nn?.kwh ? U.kwh(Math.max(0, g.kwh - nn.kwh), 0) : U.DASH, t('eff.parked_loss_sub')));
    }, 120);
  };
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.efficiency')), h('p', null, t('eff.lead')))), rangeBar(load), body);
  load();
  return { el: root };
}
void loadChart; void sectionHead; void table;
