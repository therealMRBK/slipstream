// System: database health, data quality, size breakdown (the "Database Information" dashboard).
import { h } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state } from '../state.js';
import { statTile, into, table, card, barList, kv, empty } from '../ui.js';

const bytes = (b) => (b == null ? U.DASH : b > 1e9 ? `${U.n(b / 1e9, 2)} GB` : b > 1e6 ? `${U.n(b / 1e6, 1)} MB` : `${U.n(b / 1e3, 0)} kB`);

export function render() {
  const root = h('div', { class: 'page' }), slot = h('div', { class: 'sec' });
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.system')), h('p', null, t('sys.lead')))), slot);
  into(slot, () => query('system', { car: state.carId }), (d) => {
    const q = d.quality, v = d.version, bad = q.drives + q.charges;
    return h('div', null,
      h('div', { class: 'grid g4' }, statTile(t('sys.db_size'), bytes(d.size.bytes)), statTile(t('sys.positions_24h'), U.n(q.positions_24h), `${t('sys.last_sample')} ${U.ago(q.last_position)}`),
        statTile(t('sys.incomplete'), U.n(bad), `${U.n(q.drives)} ${t('n.drives')} · ${U.n(q.charges)} ${t('n.sessions')}`), statTile(t('sys.no_cost'), U.n(q.charges_without_cost), t('sys.no_cost_sub'))),
      h('div', { class: 'sec grid g2' },
        card({ title: t('sys.tables') }, barList(d.tables.map((r) => ({ name: `${r.name} · ~${U.n(r.est_rows)}`, value: r.bytes })), bytes)),
        card({ title: t('sys.indexes') }, barList(d.indexes.map((r) => ({ name: `${r.table} · ${r.name}`, value: r.bytes, color: 'var(--s2)' })).slice(0, 10), bytes))),
      h('div', { class: 'sec grid g2' },
        card({ title: t('sys.facts') }, kv([[t('sys.postgres'), v.v.split(' ').slice(0, 2).join(' ')], [t('sys.timezone'), v.tz], [t('sys.shared_buffers'), v.shared_buffers], [t('sys.schema'), String(q.migration)],
          [t('sys.first_sample'), U.date(q.first_position)], [t('sys.addresses'), U.n(q.addresses)], [t('sys.geofences'), U.n(q.geofences)], [t('sys.updates'), U.n(q.updates)]])),
        card({ title: t('sys.tm_settings') }, d.settings ? kv([[t('sys.unit_length'), d.settings.unit_of_length], [t('sys.unit_temp'), d.settings.unit_of_temperature], [t('sys.unit_pressure'), d.settings.unit_of_pressure],
          [t('sys.range_basis'), d.settings.preferred_range], [t('sys.language'), d.settings.language]]) : empty(t('ui.no_data')))),
      d.statements ? h('div', { class: 'sec' }, card({ title: t('sys.slow') }, table([{ label: t('sys.query'), cls: 'clip mono', fmt: (r) => r.query }, { label: t('sys.calls'), align: 'r', fmt: (r) => U.n(r.calls) }, { label: t('sys.mean_ms'), align: 'r', fmt: (r) => U.n(r.mean_ms, 1) }, { label: t('sys.total_ms'), align: 'r', fmt: (r) => U.n(r.total_ms) }], d.statements))) : null);
  }, 300);
  return { el: root };
}
