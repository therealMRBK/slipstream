// Settings: per-device (language, theme) and per-instance (units, currency) preferences, password, reconfigure, sign out.
import { h, icon } from '../dom.js';
import { t, getLang, LANGS, pickLang } from '../i18n.js';
import { post } from '../api.js';
import { getTheme, setTheme } from '../theme.js';
import { state } from '../state.js';
import { card, seg } from '../ui.js';
import * as U from '../units.js';

const LKEY = 'slipstream.lang';
export const storedLang = () => { try { return localStorage.getItem(LKEY) || 'auto'; } catch { return 'auto'; } };

export function render(ctx) {
  const root = h('div', { class: 'page' });
  const ui = state.ui;
  const msg = h('div', { class: 'hint', role: 'status', 'aria-live': 'polite' });
  const flash = (s) => { msg.textContent = s; setTimeout(() => { msg.textContent = ''; }, 3000); };
  const saveUi = async (patch) => { try { const r = await post('ui', patch); Object.assign(state.ui, r.ui); applyUnits(); flash(t('set.saved')); } catch { flash(t('wiz.save_failed')); } };
  const sel = (values, value, on, labels = {}) => { const s = h('select', { class: 'in' }, values.map((v) => h('option', { value: v, selected: v === value }, labels[v] || v))); s.addEventListener('change', () => on(s.value)); return s; };
  const field = (l, c, hint) => h('div', { class: 'field' }, h('label', null, l), c, hint ? h('span', { class: 'hint' }, hint) : null);

  const tm = state.meta?.settings;
  const units = ui.units || { length: tm?.unit_of_length || 'km', temp: tm?.unit_of_temperature || 'C', pressure: tm?.unit_of_pressure || 'bar' };
  const cur = h('input', { class: 'in', value: ui.currency || '€', maxlength: 4, 'aria-label': t('wiz.currency') });
  cur.addEventListener('change', () => saveUi({ currency: cur.value }));
  const un = { ...units };
  const setUnit = (k, v) => { un[k] = v; saveUi({ units: un }); };

  const pw = { current: '', next: '' };
  const pwIn = (k, auto) => { const i = h('input', { class: 'in', type: 'password', autocomplete: auto }); i.addEventListener('input', () => { pw[k] = i.value; }); return i; };
  const pwMsg = h('div', { class: 'hint', role: 'status' });
  const changePw = async () => { try { await post('auth/password', { current: pw.current, password: pw.next }); pwMsg.textContent = t('set.pw_changed'); } catch (e) { pwMsg.textContent = e.status === 403 ? t('login.bad') : t('wiz.pw_short'); } };

  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, t('nav.settings')), h('p', null, t('set.lead')))),
    h('div', { class: 'sec grid g2' },
      card({ title: t('set.device'), sub: t('set.device_sub') }, h('div', { class: 'form' },
        field(t('set.language'), sel(['auto', ...LANGS], storedLang(), (v) => { try { if (v === 'auto') localStorage.removeItem(LKEY); else localStorage.setItem(LKEY, v); } catch { /* blocked */ } pickLang(v === 'auto' ? ui.lang : v); location.reload(); }, { auto: t('set.auto'), en: 'English', de: 'Deutsch' })),
        field(t('set.theme'), seg([{ value: 'auto', label: t('set.auto') }, { value: 'light', label: t('set.light') }, { value: 'dark', label: t('set.dark') }], getTheme(), setTheme)))),
      card({ title: t('set.instance'), sub: t('set.instance_sub') }, h('div', { class: 'form' },
        h('div', { class: 'grid g3' }, field(t('wiz.dist_unit'), sel(['km', 'mi'], units.length, (v) => setUnit('length', v))), field(t('wiz.temp_unit'), sel(['C', 'F'], units.temp, (v) => setUnit('temp', v))), field(t('wiz.press_unit'), sel(['bar', 'psi'], units.pressure, (v) => setUnit('pressure', v)))),
        h('div', { class: 'grid g2' }, field(t('wiz.range_basis'), sel(['rated', 'ideal'], ui.range || 'rated', (v) => saveUi({ range: v }), { rated: t('set.rated'), ideal: t('set.ideal') }), t('wiz.range_hint')), field(t('wiz.currency'), cur)),
        h('button', { class: 'btn sm ghost', type: 'button', style: { alignSelf: 'flex-start' }, onclick: () => saveUi({ units: null }) }, t('set.units_from_tm')))),
      card({ title: t('set.security') }, h('div', { class: 'form' }, field(t('set.pw_current'), pwIn('current', 'current-password')), field(t('wiz.new_pw'), pwIn('next', 'new-password'), t('wiz.pw_hint')),
        h('button', { class: 'btn sm', type: 'button', style: { alignSelf: 'flex-start' }, onclick: changePw }, t('set.pw_change')), pwMsg)),
      card({ title: t('set.connection'), sub: t('set.connection_sub') }, h('div', { class: 'form' },
        h('a', { class: 'btn sm sec2', href: '#/setup', style: { alignSelf: 'flex-start' } }, icon('wrench'), t('set.reconfigure')),
        h('button', { class: 'btn sm ghost', type: 'button', style: { alignSelf: 'flex-start' }, onclick: async () => { await post('auth/logout'); location.hash = '#/'; location.reload(); } }, icon('sign-out'), t('set.logout')))),
    ), msg);
  return { el: root };
}

export function applyUnits() {
  const ui = state.ui, tm = state.meta?.settings;
  const u = ui.units || { length: tm?.unit_of_length || 'km', temp: tm?.unit_of_temperature || 'C', pressure: tm?.unit_of_pressure || 'bar' };
  U.setUnits({ length: u.length === 'mi' ? 'mi' : 'km', temp: u.temp === 'F' ? 'F' : 'C', pressure: u.pressure === 'psi' ? 'psi' : 'bar', currency: ui.currency || '€', tz: ui.tz || 'UTC', range: ui.range || 'rated' });
}
