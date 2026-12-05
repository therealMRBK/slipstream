// Minimal i18n: flat keys, {name} placeholders, English fallback. Add a language by adding a file next to en.js / de.js.
import { en } from './i18n-en.js';
import { de } from './i18n-de.js';

const DICTS = { en, de };
let lang = 'en';

export function pickLang(pref) {
  const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
  lang = pref && pref !== 'auto' ? pref : DICTS[nav] ? nav : 'en';
  document.documentElement.lang = lang;
  return lang;
}
export const getLang = () => lang;
export const locale = () => (lang === 'de' ? 'de-DE' : 'en-GB');
export const LANGS = Object.keys(DICTS);

export function t(key, vars) {
  let s = DICTS[lang]?.[key] ?? en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}
export const DICT_KEYS = { en: Object.keys(en), de: Object.keys(de) };
