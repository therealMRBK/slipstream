// First-run setup wizard (also reachable from Settings by a signed-in admin to reconfigure).
import { h, mount, icon } from './dom.js';
import { t } from './i18n.js';
import { get, post } from './api.js';
import { applyTheme } from './theme.js';

const ROLE_SQL = `CREATE ROLE slipstream LOGIN PASSWORD 'choose-a-long-password';
GRANT CONNECT ON DATABASE teslamate TO slipstream;
GRANT USAGE ON SCHEMA public TO slipstream;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO slipstream;
ALTER ROLE slipstream SET default_transaction_read_only = on;`;

export function runWizard(root, { reconfig = false, current = {}, onDone }) {
  const W = {
    step: reconfig ? 1 : 0, token: '', probe: null, busy: false, error: '',
    db: { host: 'database', port: 5432, user: 'teslamate', password: '', database: 'teslamate', ssl: false }, useEnv: false, dbFromEnv: false,
    carId: null, units: { length: 'km', temp: 'C', pressure: 'bar' }, range: 'rated', currency: '€', tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    tiles: { mode: 'osm', url: '' }, admin: { username: 'admin', password: '', again: '' },
  };
  const hdr = () => (W.token ? { 'X-Setup-Token': W.token } : {});
  const STEPS = reconfig ? ['db', 'car', 'map', 'account'] : ['welcome', 'db', 'car', 'map', 'account'];
  const names = { welcome: t('wiz.s_welcome'), db: t('wiz.s_db'), car: t('wiz.s_car'), map: t('wiz.s_map'), account: t('wiz.s_account') };
  const cur = () => STEPS[reconfig ? W.step - 1 : W.step];
  const go = (d) => { W.error = ''; W.step += d; draw(); scrollTo({ top: 0 }); };

  const field = (label, input, hint) => h('div', { class: 'field' }, h('label', null, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
  const bind = (obj, key, props = {}) => { const i = h('input', { class: 'in', value: obj[key] ?? '', ...props }); i.addEventListener('input', () => { obj[key] = props.type === 'number' ? Number(i.value) : i.value; }); return i; };
  const actions = (back, next, nextLabel, disabled) => h('div', { class: 'wiz-actions' }, back ? h('button', { class: 'btn ghost', type: 'button', onclick: () => go(-1) }, icon('arrow-left'), t('wiz.back')) : h('span'),
    h('button', { class: 'btn', type: 'button', disabled: disabled || W.busy, onclick: next }, W.busy ? t('wiz.working') : nextLabel || t('wiz.next')));
  const err = () => (W.error ? h('div', { class: 'notice bad', role: 'alert' }, icon('warning'), W.error) : null);

  const steps = {
    welcome() {
      const i = bind(W, 'token', { autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'xxxxxxxxxxxx' });
      return [h('h1', null, t('wiz.welcome_h')), h('p', { class: 'hint' }, t('wiz.welcome_p')),
        field(t('wiz.code'), i, t('wiz.code_hint')), h('div', { class: 'code' }, 'docker logs slipstream'), err(),
        actions(false, async () => {
          W.busy = true; W.error = ''; draw();
          try { const r = await get2('setup/check'); W.dbFromEnv = r.dbFromEnv; if (r.dbFromEnv) { W.useEnv = true; Object.assign(W.db, r.db); } W.busy = false; go(1); }
          catch (e) { W.busy = false; W.error = e.status === 429 ? t('wiz.too_many') : t('wiz.bad_code'); draw(); }
        }, t('wiz.start'))];
    },
    db() {
      const test = async () => {
        W.busy = true; W.error = ''; W.probe = null; draw();
        try { const r = await post('setup/test-db', { ...W.db, useEnv: W.useEnv }, hdr()); W.probe = r.ok ? r : null; if (!r.ok) W.error = r.error; else { W.carId = r.cars[0]?.id ?? null; const s = r.settings; if (s) { W.units = { length: s.unit_of_length, temp: s.unit_of_temperature, pressure: s.unit_of_pressure }; W.range = s.preferred_range; } } }
        catch (e) { W.error = t('wiz.test_failed'); }
        W.busy = false; draw();
      };
      return [h('h1', null, t('wiz.db_h')), h('p', { class: 'hint' }, t('wiz.db_p')),
        W.dbFromEnv ? h('div', { class: 'notice' }, icon('info'), t('wiz.db_env')) : null,
        h('div', { class: 'grid g2' }, field(t('wiz.host'), bind(W.db, 'host', { autocapitalize: 'none', disabled: W.useEnv }), t('wiz.host_hint')), field(t('wiz.port'), bind(W.db, 'port', { type: 'number', inputmode: 'numeric', disabled: W.useEnv }))),
        h('div', { class: 'grid g2' }, field(t('wiz.user'), bind(W.db, 'user', { autocapitalize: 'none', disabled: W.useEnv })), field(t('wiz.password'), bind(W.db, 'password', { type: 'password', autocomplete: 'off', disabled: W.useEnv }))),
        field(t('wiz.dbname'), bind(W.db, 'database', { autocapitalize: 'none', disabled: W.useEnv })),
        h('details', null, h('summary', { class: 'hint', style: { cursor: 'pointer' } }, t('wiz.readonly_h')), h('p', { class: 'hint', style: { margin: '8px 0' } }, t('wiz.readonly_p')), h('div', { class: 'code' }, ROLE_SQL)),
        h('div', null, h('button', { class: 'btn sec2', type: 'button', onclick: test, disabled: W.busy }, W.busy ? t('wiz.working') : t('wiz.test'))),
        W.probe ? h('div', { class: 'notice' }, icon('check'), h('div', null, h('b', null, t('wiz.connected')), h('div', { class: 'hint' }, `${W.probe.version.split(' ').slice(0, 2).join(' ')} · ${W.probe.counts.drives} ${t('n.drives')} · ${W.probe.counts.charges} ${t('n.sessions')} · ${t('sys.schema')} ${W.probe.migration}`))) : null,
        err(), actions(!reconfig, () => (W.probe ? go(1) : test()), W.probe ? t('wiz.next') : t('wiz.test'))];
    },
    car() {
      const cars = W.probe?.cars || [];
      return [h('h1', null, t('wiz.car_h')), h('p', { class: 'hint' }, t('wiz.car_p')),
        cars.length ? h('div', { class: 'pick' }, cars.map((c) => h('button', { type: 'button', 'aria-pressed': String(W.carId === c.id), onclick: () => { W.carId = c.id; draw(); } },
          h('span', null, c.name || `Model ${c.model}`, h('small', null, [c.marketing_name || `Model ${c.model}`, c.trim_badging].filter(Boolean).join(' · '))), W.carId === c.id ? icon('check') : null)))
          : h('div', { class: 'notice warn' }, icon('warning'), t('wiz.no_cars')),
        h('div', { class: 'grid g3' },
          field(t('wiz.dist_unit'), sel(['km', 'mi'], W.units.length, (v) => { W.units.length = v; })), field(t('wiz.temp_unit'), sel(['C', 'F'], W.units.temp, (v) => { W.units.temp = v; })), field(t('wiz.press_unit'), sel(['bar', 'psi'], W.units.pressure, (v) => { W.units.pressure = v; }))),
        h('div', { class: 'grid g3' }, field(t('wiz.range_basis'), sel(['rated', 'ideal'], W.range, (v) => { W.range = v; }), t('wiz.range_hint')), field(t('wiz.currency'), bind(W, 'currency', { maxlength: 4 }), t('wiz.currency_hint')), field(t('wiz.tz'), bind(W, 'tz'), t('wiz.tz_hint'))),
        err(), actions(true, () => go(1))];
    },
    map() {
      const opts = [['osm', t('wiz.map_osm'), t('wiz.map_osm_p')], ['custom', t('wiz.map_custom'), t('wiz.map_custom_p')], ['none', t('wiz.map_none'), t('wiz.map_none_p')]];
      return [h('h1', null, t('wiz.map_h')), h('p', { class: 'hint' }, t('wiz.map_p')),
        h('div', { class: 'pick' }, opts.map(([k, a, b]) => h('button', { type: 'button', 'aria-pressed': String(W.tiles.mode === k), onclick: () => { W.tiles.mode = k; draw(); } }, h('span', null, a, h('small', null, b)), W.tiles.mode === k ? icon('check') : null))),
        W.tiles.mode === 'custom' ? field(t('wiz.tile_url'), bind(W.tiles, 'url', { placeholder: 'https://tiles.example.com/{z}/{x}/{y}.png', autocapitalize: 'none' }), t('wiz.tile_hint')) : null,
        err(), actions(true, () => { if (W.tiles.mode === 'custom' && !/^https:\/\/\S*\{z\}\S*\{x\}\S*\{y\}\S*$/.test(W.tiles.url)) { W.error = t('wiz.tile_invalid'); return draw(); } go(1); })];
    },
    account() {
      const finish = async () => {
        const a = W.admin;
        if (reconfig && !a.password) { /* keep the current password */ } else if (a.password.length < 10) { W.error = t('wiz.pw_short'); return draw(); } else if (a.password !== a.again) { W.error = t('wiz.pw_mismatch'); return draw(); }
        W.busy = true; W.error = ''; draw();
        try {
          await post('setup/complete', { useEnv: W.useEnv, db: W.db, carId: W.carId, admin: { username: a.username, password: a.password },
            ui: { currency: W.currency, units: W.units, range: W.range, tz: W.tz, tiles: W.tiles, lang: 'auto', theme: 'auto' } }, hdr());
          applyTheme(); onDone();
        } catch (e) { W.busy = false; W.error = e.status === 400 ? t('wiz.invalid') : t('wiz.save_failed'); draw(); }
      };
      return [h('h1', null, t('wiz.account_h')), h('p', { class: 'hint' }, reconfig ? t('wiz.account_re') : t('wiz.account_p')),
        field(t('wiz.username'), bind(W.admin, 'username', { autocomplete: 'username', autocapitalize: 'none' })),
        h('div', { class: 'grid g2' }, field(reconfig ? t('wiz.new_pw') : t('wiz.pw'), bind(W.admin, 'password', { type: 'password', autocomplete: 'new-password' }), t('wiz.pw_hint')), field(t('wiz.pw_again'), bind(W.admin, 'again', { type: 'password', autocomplete: 'new-password' }))),
        err(), actions(true, finish, t('wiz.finish'))];
    },
  };
  const get2 = (p) => fetch('/api/v1/' + p, { headers: hdr(), credentials: 'same-origin' }).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j; });
  function sel(values, value, on) {
    const s = h('select', { class: 'in' }, values.map((v) => h('option', { value: v, selected: v === value }, v)));
    s.addEventListener('change', () => on(s.value)); return s;
  }
  function draw() {
    const id = cur();
    const idx = STEPS.indexOf(id);
    mount(root, h('div', { class: 'wiz' },
      h('aside', { class: 'wiz-side' }, h('div', null, h('div', { class: 'brand' }, h('img', { class: 'brand-mark', src: '/favicon.svg', alt: '' }), 'Slipstream'), h('h2', { style: { marginTop: '28px' } }, reconfig ? t('wiz.reconfigure') : t('wiz.setup')), h('p', null, t('wiz.side_p'))),
        h('ol', { class: 'steps', 'aria-label': t('wiz.progress') }, STEPS.map((s, i) => h('li', { class: i === idx ? 'on' : i < idx ? 'done' : '', 'aria-current': i === idx ? 'step' : null }, h('b', null, i < idx ? icon('check') : String(i + 1)), h('span', null, names[s]))))),
      h('main', { class: 'wiz-main' }, ...steps[id]().filter(Boolean))));
  }
  draw();
}
