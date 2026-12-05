// Activity: unified timeline (drives, charges, parking), vehicle states, software updates.
import { h, mount } from '../dom.js';
import { t } from '../i18n.js';
import * as U from '../units.js';
import { query } from '../api.js';
import { state, rangeParams } from '../state.js';
import { statTile, rangeBar, into, table, pager, searchBox, seg, empty, chartCard, stateChip, card } from '../ui.js';
import { strip, donut } from '../charts.js';

const LIMIT = 30;
const KIND_COLOR = { drive: 'var(--s1)', charge: 'var(--good)', park: 'var(--s4)' };

export function render(ctx) {
  let tab = ['timeline', 'states', 'updates'].includes(ctx.query.get('tab')) ? ctx.query.get('tab') : 'timeline';
  const root = h('div', { class: 'page' }), bar = h('div'), body = h('div');
  const draw = () => { mount(bar, tab === 'updates' ? h('span') : rangeBar(draw)); mount(body, tab === 'timeline' ? timeline() : tab === 'states' ? states() : updates()); };
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.timeline')), h('p', null, t('tl.lead'))),
    seg([{ value: 'timeline', label: t('tl.timeline') }, { value: 'states', label: t('tl.states') }, { value: 'updates', label: t('tl.updates') }], tab, (v) => { tab = v; history.replaceState(null, '', `#/timeline?tab=${v}`); draw(); })), bar, body);
  draw();
  return { el: root };
}

function timeline() {
  const q = { kinds: new Set(['drive', 'charge', 'park']), q: '', offset: 0 }, wrap = h('div'), lst = h('div'), chips = h('div', { class: 'seg' });
  const drawChips = () => mount(chips, ['drive', 'charge', 'park'].map((k) => h('button', { type: 'button', 'aria-pressed': String(q.kinds.has(k)), onclick: () => { if (q.kinds.has(k) && q.kinds.size > 1) q.kinds.delete(k); else q.kinds.add(k); q.offset = 0; drawChips(); reload(); } }, t(`tl.k_${k}`))));
  const reload = () => into(lst, () => query('timeline', { car: state.carId, ...rangeParams(), kinds: [...q.kinds].join(','), q: q.q, limit: LIMIT, offset: q.offset }), (d) => {
    if (!d.rows.length) return empty(t('tl.none'));
    const more = d.rows.length === LIMIT;
    return h('div', null, table([
      { label: t('c.start'), cls: 'nw', fmt: (r) => h('span', null, U.date(r.start_date), h('span', { class: 'mute' }, ` ${U.time(r.start_date)}`)) },
      { label: t('c.type'), fmt: (r) => h('span', { class: 'chip', style: { color: KIND_COLOR[r.k] } }, h('i'), t(`tl.k_${r.k}`)) },
      { label: t('c.place'), cls: 'clip', fmt: (r) => (r.k === 'drive' ? h('span', null, r.from_place || U.DASH, h('span', { class: 'mute' }, '  →  '), r.to_place || U.DASH) : r.from_place || U.DASH) },
      { label: t('c.duration'), align: 'r', cls: 'nw', fmt: (r) => U.dur(r.dur) }, { label: t('c.distance'), align: 'r', cls: 'nw', fmt: (r) => (r.distance != null ? U.dist(r.distance, 1) : U.DASH) },
      { label: t('c.energy'), align: 'r', cls: 'nw', fmt: (r) => (r.kwh != null ? U.kwh(r.kwh, 1) : U.DASH) },
      { label: t('c.battery'), align: 'r', cls: 'nw', fmt: (r) => (r.soc_from != null && r.soc_to != null ? `${r.soc_from} → ${r.soc_to} %` : U.DASH) },
      { label: t('c.temp'), align: 'r', cls: 'nw', fmt: (r) => U.temp(r.temp, 0) }], d.rows, { onRow: (r) => { if (r.k === 'drive') location.hash = `#/drives/${r.id}`; else if (r.k === 'charge') location.hash = `#/charges/${r.id}`; } }),
    pager({ offset: q.offset, limit: LIMIT, total: q.offset + d.rows.length + (more ? 1 : 0), onPage: (o) => { q.offset = o; reload(); scrollTo({ top: 0 }); } }));
  }, 400);
  wrap.append(h('div', { class: 'toolbar' }, searchBox('', (v) => { q.q = v; q.offset = 0; reload(); }, t('tl.search')), chips), lst);
  drawChips(); reload();
  return wrap;
}

function states() {
  const wrap = h('div'), top = h('div', { class: 'sec' });
  const SEG = { driving: 'var(--s1)', charging: 'var(--good)', online: 'var(--s3)', asleep: 'var(--grid)', offline: 'var(--axis)', update: 'var(--s7)' };
  const stripC = chartCard({ title: t('overview.activity') }, (el, d) => {
    const segs = d.rows.map((r) => { const k = r.kind === 'state' ? r.v : r.kind; return { kind: k, from: new Date(r.s).getTime(), to: new Date(r.e).getTime(), color: SEG[k] || 'var(--grid)', name: t(`state.${k}`), inset: k === 'driving' || k === 'charging' || k === 'update' ? 0 : 12 }; });
    el.append(h('div', { class: 'legend' }, Object.keys(SEG).map((k) => h('span', null, h('i', { style: { background: SEG[k] } }), t(`state.${k}`)))));
    const box = h('div'); el.append(box);
    strip(box, { segments: segs, from: state.range.from.getTime(), to: state.range.to.getTime(), label: t('overview.activity') });
    return { table: null };
  });
  const perC = chartCard({ title: t('tl.time_per_state') }, (el, d) => donut(el, { items: d.perState.map((r) => ({ name: t(`state.${r.v}`), value: r.seconds / 60, color: SEG[r.v] || 'var(--grid)', fmt: (v) => U.dur(v) })), label: t('tl.time_per_state') }));
  wrap.append(top, h('div', { class: 'sec' }, stripC), h('div', { class: 'sec' }, perC));
  into(top, () => query('states', { car: state.carId, ...rangeParams() }), (d) => {
    stripC.draw(d); perC.draw(d);
    return h('div', { class: 'grid g3' }, statTile(t('tl.current'), t(`state.${d.current?.state || 'offline'}`), d.current ? `${t('tl.since')} ${U.dateTime(d.current.start_date)}` : ''),
      statTile(t('tl.parked_share'), d.parkedShare != null ? `${U.n(d.parkedShare * 100, 1)} %` : U.DASH, t('tl.parked_share_sub')), statTile(t('tl.segments'), U.n(d.rows.length), t('tl.segments_sub')));
  }, 100);
  return wrap;
}

function updates() {
  const slot = h('div', { class: 'sec' });
  into(slot, () => query('updates', { car: state.carId, from: new Date(Date.now() - 3650 * 864e5).toISOString(), to: new Date().toISOString() }), (d) => h('div', null,
    h('div', { class: 'grid g3' }, statTile(t('tl.updates'), U.n(d.rows.length)), statTile(t('tl.median_gap'), d.medianSeconds != null ? U.dur(d.medianSeconds / 60) : U.DASH, t('tl.median_gap_sub')), statTile(t('tl.latest'), d.rows[0]?.version || U.DASH, d.rows[0] ? U.date(d.rows[0].start_date) : '')),
    h('div', { class: 'sec' }, d.rows.length ? table([{ label: t('c.date'), cls: 'nw', fmt: (r) => U.dateTime(r.start_date) }, { label: t('tl.version'), fmt: (r) => h('span', { class: 'mono' }, r.version) },
      { label: t('c.duration'), align: 'r', cls: 'nw', fmt: (r) => (r.seconds != null ? U.durS(r.seconds) : t('charge.running')) }, { label: t('tl.since_prev'), align: 'r', cls: 'nw', fmt: (r) => (r.since_last_days != null ? `${U.n(r.since_last_days, 0)} ${t('u.d')}` : U.DASH) }], d.rows) : empty(t('tl.no_updates')))), 200);
  return slot;
}
void stateChip; void card;
