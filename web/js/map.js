// Leaflet wrapper. Leaflet is vendored and loaded on first use. Tiles are optional: with tiles set to "none" the map draws
// tracks on a plain surface and no request ever leaves the server (tile requests reveal the area you look at).
import { h } from './dom.js';
import { state } from './state.js';
import { t } from './i18n.js';

let loading = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return (loading ||= new Promise((resolve, reject) => {
    const css = h('link', { rel: 'stylesheet', href: '/vendor/leaflet.css' });
    const js = h('script', { src: '/vendor/leaflet.js' });
    js.onload = () => resolve(window.L); js.onerror = reject;
    document.head.append(css, js);
  }));
}
const isDark = () => { const th = document.documentElement.dataset.theme; return th ? th === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/** returns {el, ready: Promise<{L, map, layers}>}; callers add layers once ready */
export function makeMap(opts = {}) {
  const el = h('div', { class: `map ${opts.tall ? 'tall' : ''}` });
  const tiles = state.ui.tiles || { mode: 'osm' };
  const ready = loadLeaflet().then((L) => {
    const map = L.map(el, { zoomControl: true, attributionControl: tiles.mode !== 'none', preferCanvas: true, scrollWheelZoom: opts.scroll ?? false, worldCopyJump: false }).setView([51, 10], 5);
    if (tiles.mode !== 'none') {
      const url = tiles.mode === 'custom' ? tiles.url : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
      L.tileLayer(url, { maxZoom: 19, attribution: tiles.mode === 'custom' ? '' : '&copy; OpenStreetMap contributors', crossOrigin: false, referrerPolicy: 'origin' }).addTo(map);
      if (isDark()) el.classList.add('dark-tiles');
    } else {
      el.append(h('div', { class: 'map-none' }, t('map.no_tiles')));
      el.firstChild?.classList?.add?.('map-none-bg');
    }
    new ResizeObserver(() => map.invalidateSize()).observe(el);
    return { L, map };
  });
  return { el, ready };
}

export const colors = () => ({ line: css('--s1') || '#257de0', good: css('--good') || '#0a8a1f', ink: css('--ink') || '#171a20', warn: css('--s4') || '#f2a600', heat: css('--s2') || '#f47230' });

export function fit(L, map, bounds, pad = 24) {
  if (bounds && bounds.s != null && bounds.n != null) map.fitBounds([[bounds.s, bounds.w], [bounds.n, bounds.e]], { padding: [pad, pad], maxZoom: 16 });
}
export const pin = (L, kind, lat, lon, label) => L.marker([lat, lon], { icon: L.divIcon({ className: '', html: `<div class="pin ${kind}"></div>`, iconSize: [14, 14], iconAnchor: [7, 7] }), keyboard: false, title: label || '' });
