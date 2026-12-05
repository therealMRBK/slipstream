// Overview: live car status, the selected period at a glance, SOC curve and activity strip.
import { h, mount, icon } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, sectionHead, chartCard, loadChart, rangeBar, into, stateChip, empty, tile } from '../ui.js';
import { lineChart, strip } from '../charts.js';

const SEG = { driving: 'var(--s1)', charging: 'var(--good)', online: 'var(--s3)', asleep: 'var(--grid)', offline: 'var(--axis)', update: 'var(--s7)' };
let timer = null;

export function render() {
  const root = h('div', { class: 'page' });
  const hero = h('div');
  const main = h('div');
  const draw = () => { drawPeriod(); };
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.overview')), h('p', null, t('overview.lead')))), hero, rangeBar(draw), main);

  const live = () => query('overview', { car: state.carId }).then((o) => mount(hero, heroEl(o)), () => mount(hero, h('div', { class: 'notice bad' }, t('ui.error'))));
  live();
  timer = setInterval(() => { if (!document.hidden) { import('../api.js').then((a) => a.dropCache()); live(); } }, 30000);

  function drawPeriod() {
    const p = rangeParams();
    const wrap = h('div');
    mount(main, wrap);
    const sec1 = h('div', { class: 'sec' }), sec2 = h('div', { class: 'sec' }), sec3 = h('div', { class: 'sec' });
    wrap.append(sec1, sec2, sec3);
    const slot1 = h('div');
    sec1.append(sectionHead(t('overview.period'), `${U.date(state.range.from)} – ${U.date(state.range.to)}`), slot1);
    into(slot1, () => query('overview', { car: state.carId, ...p }), (o) => periodTiles(o), 120);

    const socCard = chartCard({ title: t('overview.soc'), sub: t('overview.soc_sub') }, (el, d) => lineChart(el, {
      series: [{ name: t('overview.soc'), color: 'var(--s1)', area: true, points: d.rows.map((r) => [r.t, r.soc]), fmt: (v) => U.pct(v, 0) }],
      yMin: 0, yMax: 100, yFmt: (v) => `${U.n(v)} %`, gap: d.bucket * 1000 * 6, bands: [{ from: 0, to: 10, color: 'var(--bad)' }], height: 240, label: t('overview.soc'),
    }));
    const stripCard = chartCard({ title: t('overview.activity'), sub: t('overview.activity_sub') }, (el, d) => {
      const segs = d.rows.map((r) => ({ kind: r.kind === 'state' ? r.v : r.kind, from: new Date(r.s).getTime(), to: new Date(r.e).getTime() }))
        .map((x) => ({ ...x, color: SEG[x.kind] || 'var(--grid)', name: t(`state.${x.kind}`), inset: x.kind === 'driving' || x.kind === 'charging' ? 0 : 14 }))
        .sort((a, b) => ['online', 'asleep', 'offline', 'update', 'charging', 'driving'].indexOf(a.kind) - ['online', 'asleep', 'offline', 'update', 'charging', 'driving'].indexOf(b.kind));
      el.append(h('div', { class: 'legend' }, ['driving', 'charging', 'asleep', 'offline', 'update'].map((k) => h('span', null, h('i', { style: { background: SEG[k] } }), t(`state.${k}`)))));
      const box = h('div'); el.append(box);
      strip(box, { segments: segs, from: state.range.from.getTime(), to: state.range.to.getTime(), label: t('overview.activity') });
      return { table: null };
    });
    sec2.append(h('div', { class: 'grid g2' }, socCard, stripCard));
    loadChart(socCard, () => query('soc', { car: state.carId, ...p }));
    loadChart(stripCard, () => query('states', { car: state.carId, ...p }));
    sec3.append(sectionHead(t('overview.lifetime')));
    renderLifetime(sec3);
  }
  drawPeriod();
  return { el: root, destroy() { clearInterval(timer); } };
}

function heroEl(o) {
  const pos = o.pos, soc = pos?.battery_level;
  const range = pos?.[`${state.ui.range === 'ideal' ? 'ideal' : 'rated'}_battery_range_km`];
  const charging = o.mode === 'charging' && o.charge;
  const car = state.car;
  const specs = h('div', { class: 'specs' },
    spec(U.dist(pos?.odometer ?? o.totals?.odometer_drives, 0), t('overview.odometer')),
    spec(U.temp(pos?.outside_temp, 0), t('overview.outside')),
    spec(U.temp(pos?.inside_temp, 0), t('overview.inside')),
    spec(o.firmware?.version || U.DASH, t('overview.firmware')));
  return h('section', null,
    h('div', { class: 'hero' },
      h('div', null,
        h('div', { class: 'hero-name' }, h('b', { style: { color: 'var(--ink)', fontWeight: 500 } }, car?.name || t('overview.my_car')), car ? h('span', null, [car.marketing_name || `Model ${car.model}`].join(' ')) : null,
          stateChip(['driving', 'charging', 'online', 'asleep', 'offline'].includes(o.mode) ? o.mode : 'online'), o.since ? h('span', null, U.ago(o.since)) : null),
        h('div', { class: 'hero-soc', 'aria-label': `${t('overview.battery')} ${soc ?? ''} %` }, soc != null ? String(soc) : U.DASH, h('small', null, '%')),
        h('div', { class: 'hero-range' }, range != null ? `${U.dist(range, 0)} ${t('overview.range')}` : t('overview.no_range')),
        h('div', { class: `hero-bar ${charging ? 'charging' : ''}`, role: 'progressbar', 'aria-valuenow': soc ?? 0, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: `${soc ?? 0}%` } })),
        o.where ? h('div', { class: 'hero-where' }, icon('map-pin'), o.where.label || t('overview.unknown_place'), h('span', { class: 'hint' }, `· ${U.ago(o.where.at)}`)) : null),
      specs),
    charging ? chargingCard(o.charge) : null,
    pos ? h('div', { class: 'grid g4', style: { marginTop: '24px' } },
      tile({ k: t('overview.tires'), v: tires(pos), s: t('overview.tires_sub'), cls: 'sm' }),
      tile({ k: t('overview.climate'), v: pos.is_climate_on ? t('ui.on') : t('ui.off'), s: pos.driver_temp_setting != null ? `${t('overview.set_to')} ${U.temp(pos.driver_temp_setting, 1)}` : '' }),
      tile({ k: t('overview.usable'), v: pos.usable_battery_level != null ? `${pos.usable_battery_level}` : U.DASH, u: '%', s: soc != null && pos.usable_battery_level != null && soc > pos.usable_battery_level ? t('overview.reduced') : t('overview.full_usable') }),
      tile({ k: t('overview.last_data'), v: U.time(pos.date), s: U.ago(pos.date) })) : null);
}
const spec = (v, k) => h('div', { class: 'spec' }, h('b', null, ...(() => { const m = String(v).match(/^(.+?)\s(\S+)$/); return m ? [m[1], h('small', null, m[2])] : [v]; })()), h('span', null, k));
const tires = (p) => [p.tpms_pressure_fl, p.tpms_pressure_fr, p.tpms_pressure_rl, p.tpms_pressure_rr].every((v) => v == null) ? U.DASH
  : `${U.n(U.toPress(p.tpms_pressure_fl), U.U.pressure === 'psi' ? 0 : 1)} · ${U.n(U.toPress(p.tpms_pressure_fr), U.U.pressure === 'psi' ? 0 : 1)} · ${U.n(U.toPress(p.tpms_pressure_rl), U.U.pressure === 'psi' ? 0 : 1)} · ${U.n(U.toPress(p.tpms_pressure_rr), U.U.pressure === 'psi' ? 0 : 1)}`;

function chargingCard(c) {
  return h('div', { class: 'grid g4', style: { marginTop: '24px' } },
    tile({ k: t('overview.charging_power'), v: U.n(c.charger_power, 0), u: 'kW', s: c.fast_charger_present ? 'DC' : 'AC' }),
    tile({ k: t('overview.charging_voltage'), v: U.n(c.charger_voltage, 0), u: 'V', s: `${U.n(c.charger_actual_current, 0)} A${c.charger_phases ? ` · ${c.charger_phases}ph` : ''}` }),
    tile({ k: t('overview.added'), v: U.n(c.charge_energy_added, 1), u: 'kWh' }),
    tile({ k: t('overview.charge_soc'), v: U.n(c.battery_level, 0), u: '%' }));
}

function periodTiles(o) {
  const p = o.period, cons = p.km_valid > 0 ? (p.kwh_valid * 1000) / p.km_valid : null;
  if (!p.drives && !p.charges) return empty(t('ui.no_data'), t('ui.no_data_hint'));
  return h('div', { class: 'grid g5' },
    statTile(t('overview.distance'), U.dist(p.km, 0), `${U.n(p.drives)} ${t('n.drives')} · ${U.dur(p.minutes)}`, '#/drives'),
    statTile(t('overview.consumption'), U.cons(cons, 0), t('overview.net'), '#/efficiency'),
    statTile(t('overview.energy_used'), U.kwh(p.kwh_net, 0), t('overview.net_drive')),
    statTile(t('overview.charged'), U.kwh(p.kwh_charged, 0), `${U.n(p.charges)} ${t('n.sessions')}`, '#/charges'),
    p.cost ? statTile(t('overview.cost'), U.money(p.cost), p.kwh_charged ? `${U.money(p.cost / p.kwh_charged, 3)} / kWh` : '', '#/charges?tab=stats') : null);
}

function renderLifetime(sec) {
  const slot = h('div');
  sec.append(slot);
  into(slot, () => query('overview', { car: state.carId }), (o) => h('div', { class: 'grid g4' },
    statTile(t('overview.logged'), U.dist(o.totals.logged_km, 0), `${U.n(o.totals.drives)} ${t('n.drives')}`),
    statTile(t('overview.charged_total'), U.kwh(o.totals.kwh_added, 0), `${U.n(o.totals.charges)} ${t('n.sessions')}`),
    statTile(t('overview.efficiency_car'), U.cons(o.totals.efficiency * 1000, 0), t('overview.configured')),
    statTile(t('overview.odometer'), U.dist(o.pos?.odometer ?? o.totals.odometer_drives, 0))), 100);
}
