// Hand-rolled SVG charts: no chart library, no inline styles, no innerHTML. Colours come from CSS custom properties so
// light/dark switches without re-rendering. Every chart returns {table} so the card can offer a data-table view.
import { h, s, clear } from './dom.js';
import { U, n as fmtN, time as fmtTime, dateShort, month as fmtMonth, date as fmtDate, dateTime } from './units.js';
import { t } from './i18n.js';

const cv = (name) => `var(--${name})`;
export const SERIES = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'].map(cv);

// ---------- tooltip (single shared element) ----------
let tipEl = null;
export const tip = {
  show(lines, cx, cy) {
    if (!tipEl) { tipEl = h('div', { class: 'tip', role: 'status' }); document.body.append(tipEl); }
    clear(tipEl);
    for (const l of lines) {
      if (typeof l === 'string') tipEl.append(h('div', { class: 't' }, l));
      else tipEl.append(h('div', { class: 'row' }, l.color ? h('i', { style: { background: l.color } }) : null, h('div', null, l.name), h('span', null, h('b', null, l.value))));
    }
    tipEl.hidden = false;
    const r = tipEl.getBoundingClientRect();
    let x = cx + 14, y = cy - r.height - 10;
    if (x + r.width > innerWidth - 8) x = cx - r.width - 14;
    if (y < 8) y = cy + 18;
    tipEl.style.left = `${Math.max(8, x)}px`; tipEl.style.top = `${y}px`;
  },
  hide() { if (tipEl) tipEl.hidden = true; },
};

// ---------- scales and ticks ----------
export const linear = (d0, d1, r0, r1) => { const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0); return (v) => r0 + (v - d0) * k; };
function niceStep(span, count) {
  const raw = span / Math.max(1, count);
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}
export function niceTicks(min, max, count = 5) {
  if (!(max > min)) return [min];
  const step = niceStep(max - min, count);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toFixed(10));
  return out;
}
function niceBounds(min, max) {
  if (min === max) { const d = Math.abs(min) * 0.1 || 1; return [min - d, max + d]; }
  const step = niceStep(max - min, 5);
  return [Math.floor(min / step) * step, Math.ceil(max / step) * step];
}
const tzOffset = (ms) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: U.tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms));
  const g = (k) => Number(p.find((x) => x.type === k).value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(ms / 1000) * 1000;
};
const STEPS = [60e3, 5 * 60e3, 15 * 60e3, 30 * 60e3, 3600e3, 3 * 3600e3, 6 * 3600e3, 12 * 3600e3, 86400e3, 2 * 86400e3, 7 * 86400e3, 14 * 86400e3];
export function timeTicks(min, max, count) {
  const span = max - min;
  if (span > 100 * 86400e3) { // calendar months
    const stepM = span > 900 * 86400e3 ? 12 : span > 400 * 86400e3 ? 6 : span > 200 * 86400e3 ? 3 : 1;
    const out = [];
    const p = new Date(min + tzOffset(min));
    let y = p.getUTCFullYear(), m = p.getUTCMonth() + 1;
    m = Math.ceil(m / stepM) * stepM;
    for (let i = 0; i < 80; i++) {
      const yy = y + Math.floor(m / 12), mm = m % 12;
      const guess = Date.UTC(yy, mm, 1);
      const ms = guess - tzOffset(guess);
      if (ms > max) break;
      if (ms >= min) out.push(ms);
      m += stepM;
    }
    return { ticks: out, kind: 'month' };
  }
  const want = span / count;
  const step = STEPS.find((x) => x >= want) || STEPS[STEPS.length - 1];
  const off = tzOffset(min);
  const out = [];
  for (let v = Math.ceil((min + off) / step) * step - off; v <= max; v += step) out.push(v);
  return { ticks: out, kind: step >= 86400e3 ? 'day' : 'hour' };
}
export function timeLabel(ms, kind, i) {
  if (kind === 'month') return fmtMonth(ms);
  if (kind === 'day') return dateShort(ms);
  const lt = new Date(ms + tzOffset(ms));
  if (lt.getUTCHours() === 0 && lt.getUTCMinutes() === 0) return dateShort(ms);
  return i === 0 ? `${dateShort(ms)} ${fmtTime(ms)}` : fmtTime(ms);
}

const gapPath = (pts, X, Y, gap) => {
  let d = '', prev = null;
  for (const [x, y] of pts) {
    if (y == null) { prev = null; continue; }
    d += prev == null || (gap && x - prev > gap) ? `M${X(x).toFixed(1)},${Y(y).toFixed(1)}` : `L${X(x).toFixed(1)},${Y(y).toFixed(1)}`;
    prev = x;
  }
  return d;
};

function watchSize(el, draw) {
  let last = 0, raf = 0;
  const run = () => { const w = Math.floor(el.clientWidth); if (w > 0 && w !== last) { last = w; draw(w); } };
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(run); });
  ro.observe(el);
  run();
  return () => ro.disconnect();
}
const legendEl = (series) => h('div', { class: 'legend' }, series.map((x) => h('span', null, h('i', { style: { background: x.color } }), x.name)));

// ---------- line / area chart ----------
/** opts: series[{name,color,points:[[x,y]],fmt,area,dash}], height, time(true), yFmt, xFmt, yMin, yMax, zero, gap, step, legend, bands:[{from,to,color}] */
export function lineChart(el, o) {
  const series = o.series.filter((x) => x.points && x.points.length);
  clear(el);
  if (!series.length) { el.append(h('div', { class: 'hint' }, t('ui.no_data'))); return { table: null }; }
  if (o.legend !== false && series.length > 1) el.append(legendEl(series));
  const box = h('div', { class: 'chart' });
  el.append(box);
  const H = o.height || 240, m = { t: 10, r: 12, b: 26, l: o.leftPad || 48 };
  const all = series.flatMap((x) => x.points);
  const xs = all.map((p) => p[0]), x0 = o.xMin ?? Math.min(...xs), x1 = o.xMax ?? Math.max(...xs);
  const ys = all.map((p) => p[1]).filter((v) => v != null);
  let y0 = o.yMin ?? Math.min(...ys, o.zero ? 0 : Infinity), y1 = o.yMax ?? Math.max(...ys, o.zero ? 0 : -Infinity);
  if (o.yMin == null || o.yMax == null) { const [a, b] = niceBounds(y0, y1); if (o.yMin == null) y0 = a; if (o.yMax == null) y1 = b; }
  const yFmt = o.yFmt || ((v) => fmtN(v, 0));
  const isTime = o.time !== false;
  const stop = watchSize(box, (W) => {
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const X = linear(x0, x1 === x0 ? x0 + 1 : x1, m.l, m.l + iw), Y = linear(y0, y1, m.t + ih, m.t);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': o.label || series.map((x) => x.name).join(', ') });
    const grid = s('g', { class: 'grid' }), axis = s('g', { class: 'axis' });
    for (const v of niceTicks(y0, y1, Math.max(2, Math.floor(ih / 44)))) {
      grid.append(s('line', { x1: m.l, x2: m.l + iw, y1: Y(v), y2: Y(v) }));
      svg.append(s('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, yFmt(v)));
    }
    if (isTime) {
      const { ticks, kind } = timeTicks(x0, x1, Math.max(2, Math.floor(iw / 90)));
      ticks.forEach((v, i) => { grid.append(s('line', { x1: X(v), x2: X(v), y1: m.t, y2: m.t + ih, style: { opacity: '.5' } })); svg.append(s('text', { x: X(v), y: H - 6, 'text-anchor': i === 0 && X(v) < m.l + 20 ? 'start' : 'middle' }, timeLabel(v, kind, i))); });
    } else {
      for (const v of niceTicks(x0, x1, Math.max(2, Math.floor(iw / 80)))) svg.append(s('text', { x: X(v), y: H - 6, 'text-anchor': 'middle' }, (o.xFmt || ((q) => fmtN(q, 0)))(v)));
    }
    axis.append(s('line', { x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih }));
    svg.prepend(grid); svg.append(axis);
    for (const b of o.bands || []) svg.insertBefore(s('rect', { x: m.l, width: iw, y: Y(b.to), height: Math.max(0, Y(b.from) - Y(b.to)), style: { fill: b.color, opacity: '.12' } }), grid.nextSibling);
    series.forEach((x) => {
      const col = x.color;
      let d = gapPath(x.step ? stepPts(x.points) : x.points, X, Y, o.gap);
      if (x.area && d) {
        const base = Y(y0 < 0 && y1 > 0 ? 0 : y0);
        svg.append(s('path', { d: areaOf(x.step ? stepPts(x.points) : x.points, X, Y, o.gap, base), style: { fill: col, opacity: '.14' } }));
      }
      svg.append(s('path', { d, fill: 'none', 'stroke-width': x.width || 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', style: { stroke: col }, ...(x.dash ? { 'stroke-dasharray': '5 4' } : {}) }));
    });
    const cross = s('line', { class: 'cross', y1: m.t, y2: m.t + ih, hidden: true });
    const dots = series.map((x) => s('circle', { r: 4, 'stroke-width': 2, hidden: true, style: { fill: x.color, stroke: 'var(--bg)' } }));
    svg.append(cross, ...dots);
    const hit = s('rect', { class: 'hit', x: m.l, y: m.t, width: iw, height: ih });
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ((ev.clientX ?? ev.touches?.[0]?.clientX) - r.left) * (W / r.width);
      const xv = x0 + ((px - m.l) / iw) * (x1 - x0);
      const lines = []; let anchor = null;
      series.forEach((sr, i) => {
        const p = nearest(sr.points, xv);
        if (!p || p[1] == null || Math.abs(p[0] - xv) > (o.gap || (x1 - x0)) ) { dots[i].setAttribute('hidden', ''); return; }
        dots[i].removeAttribute('hidden'); dots[i].setAttribute('cx', X(p[0])); dots[i].setAttribute('cy', Y(p[1]));
        anchor = anchor ?? p[0];
        lines.push({ color: sr.color, name: sr.name, value: (sr.fmt || yFmt)(p[1]) });
      });
      if (anchor == null) return tip.hide();
      cross.removeAttribute('hidden'); cross.setAttribute('x1', X(anchor)); cross.setAttribute('x2', X(anchor));
      tip.show([isTime ? dateTime(anchor) : (o.xFmt || fmtN)(anchor), ...lines], ev.clientX ?? ev.touches[0].clientX, ev.clientY ?? ev.touches[0].clientY);
    };
    const leave = () => { tip.hide(); cross.setAttribute('hidden', ''); dots.forEach((d) => d.setAttribute('hidden', '')); };
    hit.addEventListener('pointermove', move); hit.addEventListener('pointerleave', leave); hit.addEventListener('pointerdown', move);
    svg.append(hit);
    box.replaceChildren(svg);
  });
  box._stop = stop;
  return { table: tableOf(series, isTime, o.xFmt, yFmt) };
}
/** closed area under each continuous run of points (a gap in the data ends a run) */
function areaOf(pts, X, Y, gap, base) {
  let d = '', run = [];
  const flush = () => { if (run.length > 1) d += `M${X(run[0][0]).toFixed(1)},${base}` + run.map(([x, y]) => `L${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('') + `L${X(run[run.length - 1][0]).toFixed(1)},${base}Z`; run = []; };
  let prev = null;
  for (const p of pts) { if (p[1] == null || (prev != null && gap && p[0] - prev > gap)) flush(); if (p[1] != null) { run.push(p); prev = p[0]; } }
  flush();
  return d;
}
const stepPts = (pts) => pts.flatMap((p, i) => (i ? [[p[0], pts[i - 1][1]], p] : [p]));
function nearest(pts, x) {
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] < x) lo = mid; else hi = mid; }
  return Math.abs(pts[lo][0] - x) <= Math.abs(pts[hi][0] - x) ? pts[lo] : pts[hi];
}
function tableOf(series, isTime, xFmt, yFmt) {
  const base = series[0].points, step = Math.max(1, Math.ceil(base.length / 300));
  return {
    head: [t('c.time'), ...series.map((x) => x.name)],
    rows: base.filter((_, i) => i % step === 0).map((p) => [isTime ? dateTime(p[0]) : (xFmt || fmtN)(p[0]), ...series.map((x) => { const q = nearest(x.points, p[0]); return q && q[1] != null ? (x.fmt || yFmt)(q[1]) : '–'; })]),
  };
}

/** several line charts on a shared time axis, one per unit (a chart never gets two y-scales) */
export function lineStack(el, panels, shared = {}) {
  clear(el);
  const live = panels.filter((p) => p.series.some((x) => x.points?.length));
  if (!live.length) { el.append(h('div', { class: 'hint' }, t('ui.no_data'))); return { table: null }; }
  const xs = live.flatMap((p) => p.series.flatMap((x) => x.points.map((q) => q[0])));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const tables = [];
  for (const p of live) {
    const box = h('div', { class: 'stack' }, h('div', { class: 'stack-h' }, p.title, p.series.length > 1 ? legendEl(p.series.filter((x) => x.points?.length)) : null));
    el.append(box);
    const body = h('div'); box.append(body);
    const r = lineChart(body, { height: 160, ...shared, ...p, xMin: x0, xMax: x1, legend: false });
    if (r.table) tables.push({ title: p.title, ...r.table });
  }
  return { table: tables[0] ? { head: [t('c.time'), ...tables.flatMap((x) => x.head.slice(1))], rows: tables[0].rows.map((r, i) => [r[0], ...tables.flatMap((x) => (x.rows[i] || []).slice(1))]) } : null };
}

// ---------- column chart (single or stacked) ----------
/** opts: rows[{label,values:[v,...],at?}], series[{name,color}], height, yFmt, stacked, labelEvery */
export function columnChart(el, o) {
  clear(el);
  if (!o.rows.length) { el.append(h('div', { class: 'hint' }, t('ui.no_data'))); return { table: null }; }
  if (o.series.length > 1) el.append(legendEl(o.series));
  const box = h('div', { class: 'chart' });
  el.append(box);
  const H = o.height || 220, m = { t: 10, r: 8, b: 28, l: o.leftPad || 44 };
  const yFmt = o.yFmt || ((v) => fmtN(v, 0));
  const tot = (r) => (o.stacked ? r.values.reduce((a, b) => a + (b || 0), 0) : Math.max(...r.values.map((v) => v || 0)));
  const max = Math.max(...o.rows.map(tot), 0) || 1;
  const [, y1] = niceBounds(0, max);
  const stop = watchSize(box, (W) => {
    const iw = W - m.l - m.r, ih = H - m.t - m.b, Y = linear(0, y1, m.t + ih, m.t);
    const band = iw / o.rows.length, bw = Math.max(2, Math.min(40, band * 0.72)) / (o.stacked ? 1 : o.series.length);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': o.label || '' });
    const grid = s('g', { class: 'grid' });
    for (const v of niceTicks(0, y1, Math.max(2, Math.floor(ih / 44)))) { grid.append(s('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) })); svg.append(s('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, yFmt(v))); }
    svg.prepend(grid);
    const every = o.labelEvery || Math.max(1, Math.ceil(o.rows.length / Math.max(2, Math.floor(iw / 56))));
    o.rows.forEach((r, i) => {
      const cx = m.l + band * (i + 0.5);
      let acc = 0;
      r.values.forEach((v, k) => {
        if (!v) return;
        const col = r.color || o.series[k].color;
        const x = o.stacked ? cx - bw / 2 : cx - (bw * o.series.length) / 2 + bw * k;
        const top = o.stacked ? Y(acc + v) : Y(v), bottom = o.stacked ? Y(acc) - (k > 0 ? 2 : 0) : Y(0);
        svg.append(s('rect', { x, y: top, width: Math.max(1, bw - (o.stacked ? 0 : 1)), height: Math.max(1, bottom - top), rx: 2, style: { fill: col } }));
        acc += v;
      });
      if (i % every === 0) svg.append(s('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, r.label));
      const hit = s('rect', { class: 'hit', x: m.l + band * i, y: m.t, width: band, height: ih });
      const show = (ev) => tip.show([r.title || r.label, ...r.values.map((v, k) => ({ color: r.color || o.series[k].color, name: o.series[k].name, value: (o.series[k].fmt || yFmt)(v || 0) }))], ev.clientX, ev.clientY);
      hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show); hit.addEventListener('pointerleave', () => tip.hide());
      svg.append(hit);
    });
    svg.append(s('g', { class: 'axis' }, s('line', { x1: m.l, x2: W - m.r, y1: m.t + ih, y2: m.t + ih })));
    box.replaceChildren(svg);
  });
  box._stop = stop;
  return { table: { head: [t('c.label'), ...o.series.map((x) => x.name)], rows: o.rows.map((r) => [r.title || r.label, ...r.values.map((v, k) => (o.series[k].fmt || yFmt)(v || 0))]) } };
}

// ---------- scatter ----------
/** opts: series[{name,color,points:[[x,y,label?]]}], xFmt,yFmt,xLabel,yLabel,height,xMin.. */
export function scatterChart(el, o) {
  clear(el);
  const series = o.series.filter((x) => x.points.length);
  if (!series.length) { el.append(h('div', { class: 'hint' }, t('ui.no_data'))); return { table: null }; }
  if (series.length > 1) el.append(legendEl(series));
  const box = h('div', { class: 'chart' });
  el.append(box);
  const H = o.height || 280, m = { t: 10, r: 26, b: 36, l: o.leftPad || 48 };
  const all = series.flatMap((x) => x.points);
  const [x0, x1] = niceBounds(o.xMin ?? Math.min(...all.map((p) => p[0])), o.xMax ?? Math.max(...all.map((p) => p[0])));
  const [y0, y1] = niceBounds(o.yMin ?? Math.min(...all.map((p) => p[1])), o.yMax ?? Math.max(...all.map((p) => p[1])));
  const xFmt = o.xFmt || ((v) => fmtN(v, 0)), yFmt = o.yFmt || ((v) => fmtN(v, 0));
  const stop = watchSize(box, (W) => {
    const iw = W - m.l - m.r, ih = H - m.t - m.b, X = linear(x0, x1, m.l, m.l + iw), Y = linear(y0, y1, m.t + ih, m.t);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': o.label || '' });
    const grid = s('g', { class: 'grid' });
    for (const v of niceTicks(y0, y1, Math.max(2, Math.floor(ih / 44)))) { grid.append(s('line', { x1: m.l, x2: m.l + iw, y1: Y(v), y2: Y(v) })); svg.append(s('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, yFmt(v))); }
    for (const v of niceTicks(x0, x1, Math.max(2, Math.floor(iw / 80)))) svg.append(s('text', { x: X(v), y: H - 18, 'text-anchor': 'middle' }, xFmt(v)));
    if (o.xLabel) svg.append(s('text', { x: m.l + iw / 2, y: H - 2, 'text-anchor': 'middle' }, o.xLabel));
    svg.prepend(grid);
    svg.append(s('g', { class: 'axis' }, s('line', { x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih })));
    for (const sr of series) for (const p of sr.points) {
      const c = s('circle', { cx: X(p[0]), cy: Y(p[1]), r: o.r || 3.5, style: { fill: sr.color, opacity: '.78', stroke: 'var(--bg)', 'stroke-width': '1' } });
      const show = (ev) => tip.show([p[2] || sr.name, { color: sr.color, name: o.xName || 'x', value: xFmt(p[0]) }, { color: sr.color, name: o.yName || 'y', value: yFmt(p[1]) }], ev.clientX, ev.clientY);
      c.addEventListener('pointerenter', show); c.addEventListener('pointerdown', show); c.addEventListener('pointerleave', () => tip.hide());
      svg.append(c);
    }
    if (o.line) svg.append(s('path', { d: gapPath(o.line, X, Y), fill: 'none', 'stroke-width': 2, style: { stroke: o.lineColor || 'var(--ink)' } }));
    box.replaceChildren(svg);
  });
  box._stop = stop;
  const rows = series.flatMap((sr) => sr.points.slice(0, 300).map((p) => [sr.name, p[2] || '', xFmt(p[0]), yFmt(p[1])]));
  return { table: { head: [t('c.series'), t('c.label'), o.xName || 'x', o.yName || 'y'], rows } };
}

// ---------- donut ----------
export function donut(el, o) {
  clear(el);
  const items = o.items.filter((x) => x.value > 0);
  const total = items.reduce((a, b) => a + b.value, 0);
  if (!total) return { table: null };
  const size = o.size || 180, R = size / 2, r0 = R * 0.66;
  const svg = s('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: 'img', 'aria-label': o.label || '' });
  let a = -Math.PI / 2;
  for (const it of items) {
    const ang = (it.value / total) * Math.PI * 2, a1 = a + ang, gap = items.length > 1 ? 0.02 : 0;
    const pt = (rad, th) => [R + rad * Math.cos(th), R + rad * Math.sin(th)];
    const [x0, y0] = pt(R, a + gap), [x1, y1] = pt(R, a1 - gap), [x2, y2] = pt(r0, a1 - gap), [x3, y3] = pt(r0, a + gap);
    const big = ang > Math.PI ? 1 : 0;
    const path = s('path', { d: items.length === 1 ? ring(R, r0) : `M${x0},${y0}A${R},${R} 0 ${big} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${big} 0 ${x3},${y3}Z`, style: { fill: it.color }, 'fill-rule': 'evenodd' });
    const show = (ev) => tip.show([it.name, { color: it.color, name: o.valueLabel || '', value: `${it.fmt(it.value)} (${fmtN((it.value / total) * 100, 0)} %)` }], ev.clientX, ev.clientY);
    path.addEventListener('pointermove', show); path.addEventListener('pointerleave', () => tip.hide());
    svg.append(path); a = a1;
  }
  if (o.center) svg.append(s('text', { x: R, y: R + 2, 'text-anchor': 'middle', style: { font: '300 24px var(--font)', fill: 'var(--ink)' } }, o.center), s('text', { x: R, y: R + 20, 'text-anchor': 'middle' }, o.centerSub || ''));
  const wrap = h('div', { class: 'donut', style: { display: 'flex', gap: '24px', alignItems: 'center', flexWrap: 'wrap' } }, svg,
    h('div', { class: 'legend', style: { flexDirection: 'column', gap: '8px', margin: 0 } }, items.map((it) => h('span', null, h('i', { style: { background: it.color } }), `${it.name} · ${it.fmt(it.value)}`))));
  el.append(wrap);
  return { table: { head: [t('c.label'), t('c.value'), '%'], rows: items.map((it) => [it.name, it.fmt(it.value), fmtN((it.value / total) * 100, 1)]) } };
}
const ring = (R, r) => `M${R * 2},${R}A${R},${R} 0 1 1 0,${R}A${R},${R} 0 1 1 ${R * 2},${R}ZM${R + r},${R}A${r},${r} 0 1 0 ${R - r},${R}A${r},${r} 0 1 0 ${R + r},${R}Z`;

// ---------- heat grid (weekday x hour) ----------
export function heatGrid(el, o) { // o.cells: Map key "dow-hour" -> {v,label}; rows 1..7, cols 0..23
  clear(el);
  const vals = [...o.cells.values()].map((c) => c.v);
  if (!vals.length) return { table: null };
  const max = Math.max(...vals);
  const box = h('div', { class: 'chart' });
  el.append(box);
  const labels = o.rowLabels, H = 7 * 26 + 30, m = { l: 40, t: 4, r: 4, b: 22 };
  const stop = watchSize(box, (W) => {
    const cw = (W - m.l - m.r) / 24, ch = 24;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': o.label || '' });
    for (let r = 1; r <= 7; r++) {
      svg.append(s('text', { x: m.l - 8, y: m.t + (r - 1) * (ch + 2) + ch / 2 + 4, 'text-anchor': 'end' }, labels[r - 1]));
      for (let c = 0; c < 24; c++) {
        const cell = o.cells.get(`${r}-${c}`);
        const lvl = cell ? Math.min(5, Math.max(1, Math.ceil((cell.v / max) * 6) - 1 + 1)) : 0;
        const rect = s('rect', { x: m.l + c * cw + 1, y: m.t + (r - 1) * (ch + 2), width: Math.max(2, cw - 2), height: ch, rx: 2, style: { fill: cell ? `var(--seq-${Math.min(6, lvl + 1)})` : 'var(--surface-2)', opacity: cell ? '1' : '.6' } });
        if (cell) { const show = (ev) => tip.show([`${labels[r - 1]} ${String(c).padStart(2, '0')}:00`, { name: o.name, value: cell.label }], ev.clientX, ev.clientY); rect.addEventListener('pointermove', show); rect.addEventListener('pointerdown', show); rect.addEventListener('pointerleave', () => tip.hide()); }
        svg.append(rect);
      }
    }
    for (let c = 0; c < 24; c += 3) svg.append(s('text', { x: m.l + c * cw + cw / 2, y: H - 6, 'text-anchor': 'middle' }, String(c).padStart(2, '0')));
    box.replaceChildren(svg);
  });
  box._stop = stop;
  return { table: { head: [t('c.label'), o.name], rows: [...o.cells.entries()].map(([k, c]) => { const [r, hh] = k.split('-'); return [`${labels[r - 1]} ${String(hh).padStart(2, '0')}:00`, c.label]; }) } };
}

// ---------- state timeline strip ----------
/** o: segments[{kind,from,to,color,name}], from, to, height */
export function strip(el, o) {
  clear(el);
  const box = h('div', { class: 'chart' });
  el.append(box);
  const H = o.height || 56;
  const stop = watchSize(box, (W) => {
    const m = { l: 6, r: 6 }, iw = W - m.l - m.r, X = linear(o.from, o.to, m.l, m.l + iw);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H + 24}`, width: W, height: H + 24, role: 'img', 'aria-label': o.label || '' });
    svg.append(s('rect', { x: m.l, y: 0, width: iw, height: H, rx: 4, style: { fill: 'var(--surface-2)' } }));
    for (const sg of o.segments) {
      const a = Math.max(o.from, sg.from), b = Math.min(o.to, sg.to);
      if (b <= a) continue;
      const r = s('rect', { x: X(a), y: sg.inset || 0, width: Math.max(1.5, X(b) - X(a)), height: H - (sg.inset || 0) * 2, style: { fill: sg.color } });
      const show = (ev) => tip.show([sg.name, `${dateTime(sg.from)} → ${dateTime(sg.to)}`], ev.clientX, ev.clientY);
      r.addEventListener('pointermove', show); r.addEventListener('pointerdown', show); r.addEventListener('pointerleave', () => tip.hide());
      svg.append(r);
    }
    const { ticks, kind } = timeTicks(o.from, o.to, Math.max(2, Math.floor(iw / 100)));
    ticks.forEach((v, i) => svg.append(s('text', { x: X(v), y: H + 16, 'text-anchor': 'middle' }, timeLabel(v, kind, i))));
    box.replaceChildren(svg);
  });
  box._stop = stop;
  return { table: null };
}

// ---------- sparkline ----------
export function spark(points, color = 'var(--s1)', w = 120, hgt = 32) {
  if (points.length < 2) return h('span');
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const X = linear(Math.min(...xs), Math.max(...xs), 1, w - 1), [a, b] = [Math.min(...ys), Math.max(...ys)], Y = linear(a, b === a ? a + 1 : b, hgt - 2, 2);
  return s('svg', { viewBox: `0 0 ${w} ${hgt}`, width: w, height: hgt, 'aria-hidden': 'true' }, s('path', { d: gapPath(points, X, Y), fill: 'none', 'stroke-width': 1.6, style: { stroke: color } }));
}

export { fmtDate };
