import { h, mount } from './dom.js';
import { t } from './i18n.js';
import { post } from './api.js';

export function showLogin(root, onDone) {
  const err = h('div', { class: 'err', role: 'alert', 'aria-live': 'polite' });
  const user = h('input', { class: 'in', name: 'username', autocomplete: 'username', autocapitalize: 'none', required: true });
  const pw = h('input', { class: 'in', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn', type: 'submit' }, t('login.submit'));
  const form = h('form', { class: 'form' }, h('div', { class: 'field' }, h('label', null, t('wiz.username')), user), h('div', { class: 'field' }, h('label', null, t('wiz.password')), pw), err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); btn.disabled = true; err.textContent = '';
    try { await post('auth/login', { username: user.value, password: pw.value }); onDone(); }
    catch (x) { btn.disabled = false; pw.value = ''; err.textContent = x.status === 429 ? t('login.locked') : t('login.bad'); pw.focus(); }
  });
  mount(root, h('div', { class: 'auth' }, h('div', { class: 'auth-card' }, h('div', { class: 'brand' }, h('img', { class: 'brand-mark', src: '/favicon.svg', alt: '' }), 'Slipstream'), h('h1', null, t('login.h')), h('p', { class: 'lead' }, t('login.p')), form)));
  user.focus();
}
