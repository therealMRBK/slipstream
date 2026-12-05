// Drives list.
import { h, mount, icon } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, table, pager, searchBox, seg, empty, card } from '../ui.js';

const LIMIT = 25;

export function render() {
  const q = { sort: 'date', dir: 'desc', q: '', minDist: 0, offset: 0 };
  const root = h('div', { class: 'page' });
  const sums = h('div'), list = h('div'), inc = h('div');
  const reload = () => {
    into(list, () => query('drives', { car: state.carId, ...rangeParams(), ...q, limit: LIMIT }), (d) => {
      mount(sums, summary(d.sums));
      if (!d.rows.length) return empty(t('drives.none'), t('drives.none_hint'));
      return h('div', null, table(cols(), d.rows, { sort: { key: q.sort, dir: q.dir }, onSort: (k) => { q.dir = q.sort === k && q.dir === 'desc' ? 'asc' : 'desc'; q.sort = k; q.offset = 0; reload(); }, onRow: (r) => { location.hash = `#/drives/${r.id}`; } }),
        pager({ offset: q.offset, limit: LIMIT, total: d.sums.n, onPage: (o) => { q.offset = o; reload(); scrollTo({ top: 0 }); } }));
    }, 400);
  };
  root.append(
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.drives')), h('p', null, t('drives.lead')))),
    rangeBar(() => { q.offset = 0; reload(); }),
    h('div', { class: 'sec' }, sums),
    h('div', { class: 'toolbar' }, searchBox('', (v) => { q.q = v; q.offset = 0; reload(); }, t('drives.search')),
      seg([{ value: 0, label: t('drives.all') }, { value: 1, label: '> 1 km' }, { value: 5, label: '> 5 km' }, { value: 20, label: '> 20 km' }], 0, (v) => { q.minDist = v; q.offset = 0; reload(); }, t('drives.min_dist'))),
    list, h('div', { class: 'sec' }, inc));
  reload();
  into(inc, () => query('incompleteDrives', { car: state.carId }), (d) => (d.rows.length ? card({ title: t('drives.incomplete'), sub: t('drives.incomplete_hint', { n: d.rows.length }) },
    table([{ label: t('c.date'), fmt: (r) => U.dateTime(r.start_date) }, { label: t('c.from'), fmt: (r) => r.start_place || U.DASH, cls: 'clip' }], d.rows.slice(0, 8), { stack: false })) : h('span')), 10);
  return { el: root };
}

const summary = (s) => h('div', { class: 'grid g4' },
  statTile(t('drives.count'), U.n(s.n), U.dur(s.minutes)), statTile(t('overview.distance'), U.dist(s.km, 0)),
  statTile(t('overview.energy_used'), U.kwh(s.kwh, 0), s.km > 0 ? U.cons((s.kwh * 1000) / s.km, 0) : ''), statTile(t('drives.top_speed'), U.speed(s.max_speed, 0)));

export const placeCell = (a, b) => h('span', null, a || U.DASH, b != null ? [h('span', { class: 'mute' }, '  →  '), b || U.DASH] : null);

const cols = () => [
  { label: t('c.date'), sort: 'date', cls: 'nw', fmt: (r) => h('span', null, U.date(r.start_date), h('span', { class: 'mute' }, ` ${U.time(r.start_date)}`)) },
  { label: t('c.route'), cls: 'clip', fmt: (r) => placeCell(r.start_place, r.end_place) },
  { label: t('c.distance'), sort: 'distance', align: 'r', cls: 'nw', fmt: (r) => U.dist(r.distance, 1) },
  { label: t('c.duration'), sort: 'duration', align: 'r', cls: 'nw', fmt: (r) => U.dur(r.duration_min) },
  { label: t('c.avg_speed'), align: 'r', cls: 'nw', fmt: (r) => U.speed(r.avg_speed, 0) },
  { label: t('c.energy'), sort: 'energy', align: 'r', cls: 'nw', fmt: (r) => U.kwh(r.energy_kwh, 1) },
  { label: t('c.consumption'), sort: 'consumption', align: 'r', cls: 'nw', fmt: (r) => U.cons(r.consumption_wh_km, 0) },
  { label: t('c.battery'), align: 'r', cls: 'nw', fmt: (r) => (r.start_soc != null ? `${r.start_soc} → ${r.end_soc} %` : U.DASH) },
  { label: t('c.temp'), sort: 'temp', align: 'r', cls: 'nw', fmt: (r) => U.temp(r.outside_temp_avg, 0) },
];
void icon;
