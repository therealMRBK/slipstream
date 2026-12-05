// Places: where the car has been (map), addresses, cities, geofences.
import { h, mount } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, table, pager, searchBox, seg, empty, barList, card, sectionHead } from '../ui.js';
import { makeMap, fit, colors } from '../map.js';

const LIMIT = 20;

export function render(ctx) {
  let tab = ['map', 'places', 'geofences'].includes(ctx.query.get('tab')) ? ctx.query.get('tab') : 'map';
  const root = h('div', { class: 'page' }), bar = h('div'), body = h('div');
  const draw = () => { mount(bar, tab === 'map' ? rangeBar(draw) : h('span')); mount(body, tab === 'map' ? visitedMap() : tab === 'places' ? places() : geofences()); };
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.places')), h('p', null, t('places.lead'))),
    seg([{ value: 'map', label: t('places.map') }, { value: 'places', label: t('places.addresses') }, { value: 'geofences', label: t('places.geofences') }], tab, (v) => { tab = v; history.replaceState(null, '', `#/places?tab=${v}`); draw(); })), bar, body);
  draw();
  return { el: root };
}

function visitedMap() {
  const wrap = h('div'), tiles = h('div', { class: 'sec' }), mp = makeMap({ tall: true, scroll: true });
  wrap.append(tiles, h('div', { class: 'sec' }, mp.el));
  const data = query('visited', { car: state.carId, ...rangeParams() });
  Promise.all([data, mp.ready]).then(([d, { L, map }]) => {
    const c = colors(), max = Math.max(...d.cells.map((x) => x.n), 1);
    const r = L.canvas({ padding: 0.3 });
    for (const x of d.cells) L.circleMarker([x.lat, x.lon], { renderer: r, radius: 3 + 5 * Math.sqrt(x.n / max), stroke: false, fillColor: c.heat, fillOpacity: 0.28 + 0.5 * (x.n / max) }).addTo(map);
    for (const x of d.charging) L.circleMarker([x.lat, x.lon], { renderer: r, radius: 6, color: c.good, weight: 2, fillColor: c.good, fillOpacity: 0.35 }).bindTooltip(`${U.n(x.n)} × · ${U.kwh(x.kwh, 0)}`).addTo(map);
    fit(L, map, d.bounds);
  }).catch(() => {});
  into(tiles, () => data, (d) => h('div', { class: 'grid g4' }, statTile(t('overview.distance'), U.dist(d.total.km, 0), `${U.n(d.total.drives)} ${t('n.drives')}`),
    statTile(t('overview.charged'), U.kwh(d.total.kwh, 0), `${U.n(d.total.charges)} ${t('n.sessions')}`), statTile(t('overview.cost'), d.total.cost ? U.money(d.total.cost) : U.DASH),
    statTile(t('places.visited_cells'), U.n(d.cells.length), t('places.visited_cells_sub'))), 100);
  return wrap;
}

function places() {
  const q = { q: '', offset: 0 }, wrap = h('div'), top = h('div', { class: 'sec' }), lst = h('div');
  const reload = () => into(lst, () => query('locations', { car: state.carId, q: q.q, limit: LIMIT, offset: q.offset }), (d) => {
    if (!d.rows.length) return empty(t('places.none'));
    return h('div', null, table([
      { label: t('c.place'), cls: 'clip', fmt: (r) => r.label || U.DASH }, { label: t('places.city'), cls: 'clip', fmt: (r) => r.city || U.DASH },
      { label: t('places.visits'), align: 'r', cls: 'nw', fmt: (r) => U.n(r.visits) }, { label: t('nav.charging'), align: 'r', cls: 'nw', fmt: (r) => U.n(r.charges) },
      { label: t('places.last'), align: 'r', cls: 'nw', fmt: (r) => U.date(r.last_visit) }, { label: t('places.first'), align: 'r', cls: 'nw', fmt: (r) => U.date(r.first_visit) }], d.rows),
    pager({ offset: q.offset, limit: LIMIT, total: q.offset + d.rows.length + (d.rows.length === LIMIT ? 1 : 0), onPage: (o) => { q.offset = o; reload(); } }));
  }, 300);
  wrap.append(top, h('div', { class: 'toolbar' }, searchBox('', (v) => { q.q = v; q.offset = 0; reload(); }, t('places.search'))), lst);
  into(top, () => query('locations', { car: state.carId, limit: 1 }), (d) => h('div', null,
    h('div', { class: 'grid g4' }, statTile(t('places.n_addresses'), U.n(d.counts.addresses)), statTile(t('places.n_cities'), U.n(d.counts.cities)), statTile(t('places.n_states'), U.n(d.counts.states)), statTile(t('places.n_countries'), U.n(d.counts.countries))),
    h('div', { class: 'grid g2', style: { marginTop: '16px' } },
      card({ title: t('places.top_cities') }, d.cities.length ? barList(d.cities.map((c) => ({ name: c.name, value: c.visits })), (v) => U.n(v)) : empty(t('ui.no_data'))),
      card({ title: t('places.top_regions') }, d.regions.length ? barList(d.regions.map((c) => ({ name: c.name, value: c.visits, color: 'var(--s2)' })), (v) => U.n(v)) : empty(t('ui.no_data'))))), 160);
  reload();
  return wrap;
}

function geofences() {
  const slot = h('div');
  into(slot, () => query('locations', { car: state.carId, limit: 1 }), (d) => (d.geofences.length ? table([
    { label: t('c.name'), fmt: (r) => r.name }, { label: t('places.radius'), align: 'r', fmt: (r) => `${U.n(U.toSmallDist(r.radius))} ${U.unit.elev()}` },
    { label: t('places.cost_unit'), align: 'r', fmt: (r) => (r.cost_per_unit != null ? `${U.money(r.cost_per_unit, 3)} / ${r.billing_type === 'per_minute' ? 'min' : 'kWh'}` : U.DASH) },
    { label: t('places.session_fee'), align: 'r', fmt: (r) => (r.session_fee != null ? U.money(r.session_fee) : U.DASH) }], d.geofences) : empty(t('places.no_geofences'), t('places.no_geofences_hint'))), 120);
  return h('div', { class: 'sec' }, slot);
}
void sectionHead;
