// Bootstrap and router.
import { h, mount, icon, clear } from './dom.js';
import { t, pickLang } from './i18n.js';
import { get, query, setUnauthorizedHandler } from './api.js';
import { state, restoreRange, setRange } from './state.js';
import { applyTheme, getTheme, setTheme, effective } from './theme.js';
import { showLogin } from './login.js';
import { runWizard } from './wizard.js';
import { applyUnits, storedLang } from './pages/settings.js';
import { tip } from './charts.js';

const root = document.getElementById('app');
const NAV = [['', 'overview'], ['drives', 'drives'], ['charges', 'charging'], ['efficiency', 'efficiency'], ['battery', 'battery'], ['places', 'places'], ['trip', 'trip'], ['timeline', 'timeline'], ['stats', 'statistics']];
const PAGES = { '': 'overview', overview: 'overview', drives: 'drives', charges: 'charges', efficiency: 'efficiency', battery: 'battery', places: 'places', trip: 'trip', timeline: 'timeline', stats: 'stats', system: 'system', settings: 'settings' };
const TITLE = { overview: 'overview', drives: 'drives', drive: 'drives', charges: 'charging', charge: 'charging', efficiency: 'efficiency', battery: 'battery', places: 'places', trip: 'trip', timeline: 'timeline', stats: 'statistics', system: 'system', settings: 'settings' };
const DETAIL = { drives: 'drive', charges: 'charge' };

let current = null;
applyTheme();
setUnauthorizedHandler(() => boot());
boot();

async function boot() {
  let st;
  try { st = await get('auth/state'); } catch { mount(root, h('div', { class: 'auth' }, h('div', { class: 'notice bad' }, 'Server unreachable'))); return; }
  pickLang(storedLang() !== 'auto' ? storedLang() : st.ui?.lang);
  if (!st.configured) return runWizard(root, { onDone: boot });
  if (!st.authenticated) return showLogin(root, boot);
  state.ui = st.ui || {};
  state.meta = await query('meta').catch(() => null);
  state.carId = Number(state.ui.carId) || state.meta?.cars?.[0]?.id || 1;
  state.car = state.meta?.cars?.find((c) => c.id === state.carId) || state.meta?.cars?.[0] || null;
  if (state.car) state.carId = state.car.id;
  state.ui.tiles = state.ui.tiles || { mode: 'osm' };
  applyUnits();
  restoreRange();
  shell();
  addEventListener('hashchange', route);
  route();
}

function shell() {
  const links = h('nav', { class: 'nav-links', 'aria-label': t('nav.main') }, NAV.map(([p, k]) => h('a', { href: `#/${p}`, 'data-p': p }, t(`nav.${k}`))));
  const drawer = h('div', { class: 'drawer', hidden: true }, NAV.map(([p, k]) => h('a', { href: `#/${p}` }, t(`nav.${k}`))), h('a', { href: '#/system' }, t('nav.system')), h('a', { href: '#/settings' }, t('nav.settings')));
  const menuBtn = h('button', { class: 'icon-btn nav-menu-btn', 'aria-label': t('nav.menu'), 'aria-expanded': 'false', onclick: () => { const o = drawer.hidden; drawer.hidden = !o; menuBtn.setAttribute('aria-expanded', String(o)); document.body.style.overflow = o ? 'hidden' : ''; } }, icon('list'));
  const themeBtn = h('button', { class: 'icon-btn', 'aria-label': t('nav.theme'), onclick: () => { setTheme(effective() === 'dark' ? 'light' : 'dark'); drawTheme(); } });
  const drawTheme = () => mount(themeBtn, icon(effective() === 'dark' ? 'sun' : 'moon'));
  drawTheme();
  drawer.addEventListener('click', (e) => { if (e.target.closest('a')) { drawer.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; } });
  const nav = h('header', { class: 'nav' }, h('div', { class: 'nav-in' }, h('a', { class: 'brand', href: '#/' }, h('img', { class: 'brand-mark', src: '/favicon.svg', alt: '' }), 'Slipstream'), links,
    h('div', { class: 'nav-end' }, h('a', { class: 'icon-btn', href: '#/system', 'aria-label': t('nav.system'), title: t('nav.system') }, icon('database')), h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': t('nav.settings'), title: t('nav.settings') }, icon('gear')), themeBtn, menuBtn)));
  addEventListener('scroll', () => nav.classList.toggle('scrolled', scrollY > 4), { passive: true });
  mount(root, nav, drawer, h('main', { id: 'view', tabindex: '-1' }));
}

async function route() {
  const view = document.getElementById('view');
  if (!view) return;
  const [path, qs = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const first = parts[0] || '';
  tip.hide();
  current?.destroy?.();
  current = null;
  document.querySelectorAll('.nav-links a').forEach((a) => a.setAttribute('aria-current', a.dataset.p === first ? 'page' : 'false'));
  let name = PAGES[first];
  if (first === 'setup') { // reconfigure: only for a signed-in admin (the server enforces it)
    runWizard(root, { reconfig: true, onDone: () => { location.hash = '#/'; location.reload(); } });
    return;
  }
  if (DETAIL[first] && parts[1]) name = DETAIL[first];
  if (!name) { view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty' }, h('b', null, t('ui.not_found')), h('a', { href: '#/' }, t('nav.overview'))))); return; }
  document.title = `${t(`nav.${TITLE[name] || 'overview'}`)} · Slipstream`;
  try {
    const mod = await import(`./pages/${name}.js`);
    const r = await mod.render({ parts, query: new URLSearchParams(qs) });
    clear(view);
    view.append(r.el);
    current = r;
    scrollTo({ top: 0 });
  } catch (e) {
    console.error(e);
    view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'notice bad' }, t('ui.error'))));
  }
}
void setRange;
