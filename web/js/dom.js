// Tiny DOM helpers. Text always goes in as text nodes, never as HTML, so API data cannot inject markup.
import { ICONS } from './icons.js';

const SVGNS = 'http://www.w3.org/2000/svg';

function apply(el, props) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v); // CSSOM, allowed by the strict CSP
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
}
function add(el, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const h = (tag, props, ...kids) => { const el = document.createElement(tag); apply(el, props); return add(el, kids); };
export const s = (tag, props, ...kids) => { const el = document.createElementNS(SVGNS, tag); apply(el, props); return add(el, kids); };

export function icon(name, cls = '') {
  const el = s('svg', { viewBox: '0 0 256 256', class: ('i ' + cls).trim(), 'aria-hidden': 'true', focusable: 'false' });
  const tpl = document.createElementNS(SVGNS, 'svg');
  tpl.innerHTML = ICONS[name] || ''; // trusted: static icon markup bundled with the app
  while (tpl.firstChild) el.append(tpl.firstChild);
  return el;
}
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const mount = (el, ...kids) => add(clear(el), kids);
