// Reusable components: tiles, cards, chart cards, tables, range bar, loading / empty / error states.
import { h, icon, mount, clear } from './dom.js';
import { t } from './i18n.js';
import * as U from './units.js';
import { state, setRange, RANGE_KEYS, rangeLabel } from './state.js';

export const tile = ({ k, v, u, s, href, cls }) => {
  const el = h(href ? 'a' : 'div', { class: `tile ${href ? 'link' : ''} ${cls || ''}`, ...(href ? { href } : {}) },
    h('span', { class: 'k' }, k), h('span', { class: 'v' }, v, u ? h('small', null, u) : null), s ? h('span', { class: 's' }, s) : null);
  return el;
};
/** split "123 km" into value + unit for the big-number layout */
export const split = (str) => { const m = String(str).match(/^(.+?)\s(\S+)$/); return m ? { v: m[1], u: m[2] } : { v: str, u: '' }; };
export const statTile = (k, formatted, sub, href) => { const { v, u } = split(formatted); return tile({ k, v, u, s: sub, href }); };

export const sectionHead = (title, sub, ...tools) => h('div', { class: 'sec-h' }, h('div', null, h('h2', null, title), sub ? h('p', null, sub) : null), tools.length ? h('div', { class: 'card-tools' }, tools) : null);

export const skeleton = (hgt = 160) => h('div', { class: 'skel', style: { minHeight: `${hgt}px` }, 'aria-busy': 'true', 'aria-label': t('ui.loading') });
export const empty = (title, text) => h('div', { class: 'empty' }, h('b', null, title || t('ui.empty')), text || t('ui.empty_hint'));
export const errorBox = (err, retry) => h('div', { class: 'notice bad', role: 'alert' }, icon('warning'),
  h('div', { style: { flex: 1 } }, h('b', null, t('ui.error')), h('div', { class: 'hint' }, err?.status === 401 ? t('ui.session') : t('ui.error_hint'))),
  retry ? h('button', { class: 'btn sm sec2', onclick: retry }, t('ui.retry')) : null);

/** render into `slot` once `promise()` resolves; shows a skeleton first and an error box with retry on failure */
export function into(slot, promise, render, hgt) {
  const run = () => {
    mount(slot, skeleton(hgt));
    const gen = (slot._gen = (slot._gen || 0) + 1);
    Promise.resolve().then(promise).then((d) => { if (slot._gen === gen) mount(slot, render(d)); }, (e) => { if (slot._gen === gen) mount(slot, errorBox(e, run)); });
  };
  run();
  return run;
}

/** fill a chartCard from an async source: skeleton, then chart, or an error box with retry */
export function loadChart(c, source) {
  const run = () => {
    mount(c.body, skeleton(180));
    Promise.resolve().then(source).then((d) => { clear(c.body); c.draw(d); }, (e) => mount(c.body, errorBox(e, run)));
  };
  run();
  return run;
}

export function card({ title, sub, tools, cls }, ...body) {
  return h('section', { class: `card ${cls || ''}` }, title || tools ? h('div', { class: 'card-h' }, h('div', null, title ? h('h3', null, title) : null, sub ? h('p', null, sub) : null), tools ? h('div', { class: 'card-tools' }, tools) : null) : null, body);
}

/** a card around a chart with a "table" view toggle; `build(el)` draws the chart and returns {table} */
export function chartCard({ title, sub, cls, tools }, build) {
  const body = h('div'), tableBox = h('div', { class: 'datatable', hidden: true });
  let table = null, showTable = false;
  const btn = h('button', { class: 'btn sm ghost', hidden: true, 'aria-pressed': 'false', onclick: () => {
    showTable = !showTable; btn.setAttribute('aria-pressed', String(showTable)); body.hidden = showTable; tableBox.hidden = !showTable;
    if (showTable && table) mount(tableBox, dataTable(table));
  } }, t('ui.table'));
  const c = card({ title, sub, cls, tools: [tools, btn] }, body, tableBox);
  c.draw = (...a) => { const r = build(body, ...a); table = r?.table || null; btn.hidden = !table; return r; };
  c.body = body;
  return c;
}
const dataTable = (tb) => h('table', { class: 'tbl' }, h('thead', null, h('tr', null, tb.head.map((x) => h('th', null, x)))), h('tbody', null, tb.rows.map((r) => h('tr', null, r.map((c) => h('td', null, c))))));

/** column: {key,label,fmt(row)->node|string,cls,sort,align:'r'}; opts: {onRow, sort:{key,dir}, onSort(key), stack} */
export function table(cols, rows, o = {}) {
  const head = h('tr', null, cols.map((c) => {
    const cur = !!c.sort && o.sort?.key === c.sort;
    const th = h('th', { class: c.align === 'r' ? 'r' : '', 'aria-sort': cur ? (o.sort.dir === 'asc' ? 'ascending' : 'descending') : null },
      c.sort && o.onSort ? h('button', { onclick: () => o.onSort(c.sort) }, c.label, cur ? icon(o.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : null) : c.label);
    return th;
  }));
  const body = rows.map((r) => {
    const tr = h('tr', { class: o.onRow ? 'click' : '', ...(o.onRow ? { tabindex: 0, role: 'link' } : {}) },
      cols.map((c) => h('td', { class: `${c.align === 'r' ? 'r' : ''} ${c.cls || ''}`, 'data-l': c.label }, c.fmt ? c.fmt(r) : r[c.key])));
    if (o.onRow) { tr.addEventListener('click', () => o.onRow(r)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') o.onRow(r); }); }
    return tr;
  });
  return h('div', { class: 'tbl-wrap' }, h('table', { class: `tbl ${o.stack === false ? '' : 'stack-m'}` }, h('thead', null, head), h('tbody', null, body)));
}

export function pager({ offset, limit, total, onPage }) {
  const from = total ? offset + 1 : 0, to = Math.min(total, offset + limit);
  return h('div', { class: 'pager' }, h('span', null, t('ui.range_of', { from: U.n(from), to: U.n(to), total: U.n(total) })),
    h('div', { class: 'card-tools' },
      h('button', { class: 'btn sm sec2', disabled: offset <= 0, 'aria-label': t('ui.prev'), onclick: () => onPage(Math.max(0, offset - limit)) }, icon('caret-left')),
      h('button', { class: 'btn sm sec2', disabled: offset + limit >= total, 'aria-label': t('ui.next'), onclick: () => onPage(offset + limit) }, icon('caret-right'))));
}

export function seg(options, value, onChange, label) {
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': label || null });
  const draw = (v) => mount(el, options.map((o) => h('button', { type: 'button', 'aria-pressed': String(o.value === v), onclick: () => { draw(o.value); onChange(o.value); } }, o.label)));
  draw(value);
  return el;
}

export function barList(items, fmt) {
  const max = Math.max(...items.map((i) => i.value), 0) || 1;
  return h('div', { class: 'bars' }, items.map((i) => h('div', { class: 'bar-row' }, h('span', { class: 'name', title: i.name }, i.name),
    h('span', { class: 'track' }, h('i', { style: { width: `${(i.value / max) * 100}%`, ...(i.color ? { background: i.color } : {}) } })), h('span', { class: 'val' }, fmt ? fmt(i.value) : U.n(i.value)))));
}

export const debounce = (fn, ms = 300) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };

export function searchBox(value, onInput, ph) {
  const input = h('input', { class: 'in', type: 'search', value: value || '', placeholder: ph || t('ui.search'), 'aria-label': ph || t('ui.search'), autocomplete: 'off', enterkeyhint: 'search' });
  input.addEventListener('input', debounce(() => onInput(input.value.trim()), 350));
  return h('div', { class: 'search grow' }, icon('magnifying-glass'), input);
}

/** time-range selector shared by every page; changing it re-renders the current page */
export function rangeBar(onChange) {
  const bar = h('div', { class: 'range-bar' });
  const custom = h('div', { class: 'range-custom', hidden: state.range.key !== 'custom' });
  const dayStr = (d) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: U.U.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); return p; };
  const fromIn = h('input', { class: 'in sm', type: 'date', 'aria-label': t('range.from'), value: dayStr(state.range.from) });
  const toIn = h('input', { class: 'in sm', type: 'date', 'aria-label': t('range.to'), value: dayStr(state.range.to) });
  const label = h('span', { class: 'label' });
  const draw = () => {
    custom.hidden = state.range.key !== 'custom';
    label.textContent = `${U.date(state.range.from)} – ${U.date(state.range.to)}`;
    mount(sg, RANGE_KEYS.map((k) => h('button', { type: 'button', 'aria-pressed': String(state.range.key === k), onclick: () => { setRange(k); fromIn.value = dayStr(state.range.from); toIn.value = dayStr(state.range.to); draw(); if (k !== 'custom') onChange(); } }, rangeLabel(k))));
  };
  const sg = h('div', { class: 'seg', role: 'group', 'aria-label': t('range.label') });
  const apply = () => { if (fromIn.value && toIn.value) { setRange('custom', new Date(fromIn.value + 'T00:00:00Z'), new Date(toIn.value + 'T23:59:59Z')); draw(); onChange(); } };
  fromIn.addEventListener('change', apply); toIn.addEventListener('change', apply);
  custom.append(fromIn, h('span', null, '–'), toIn);
  mount(bar, sg, custom, label);
  draw();
  return bar;
}

export const kv = (pairs) => h('dl', { class: 'kv' }, pairs.filter(Boolean).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
export const stateChip = (st) => h('span', { class: `chip ${st}` }, h('i'), t(`state.${st}`));
export const placeLink = (label) => label || U.DASH;
export { clear };
