// Every translation key used in the UI must exist in every language, and the languages must have identical keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { en } from '../web/js/i18n-en.js';
import { de } from '../web/js/i18n-de.js';

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk('web/js').filter((f) => f.endsWith('.js') && !f.includes('i18n-') && !f.includes('icons'));
const used = new Set();
for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
// keys built from a variable
for (const k of ['overview', 'drives', 'charging', 'efficiency', 'battery', 'places', 'trip', 'timeline', 'statistics', 'system', 'settings']) used.add(`nav.${k}`);
for (const k of ['driving', 'charging', 'online', 'asleep', 'offline', 'update']) used.add(`state.${k}`);
for (const k of ['24h', '7d', '30d', '90d', '1y', 'all', 'custom']) used.add(`range.${k}`);
for (const k of ['drive', 'charge', 'park']) used.add(`tl.k_${k}`);

test('every used key exists in en and de', () => {
  for (const k of used) { assert.ok(k in en, `missing en: ${k}`); assert.ok(k in de, `missing de: ${k}`); }
});
test('en and de have the same keys', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(de).sort());
});
test('no unused keys pile up', () => {
  const unused = Object.keys(en).filter((k) => !used.has(k));
  assert.ok(unused.length < 40, `unused keys: ${unused.join(' ')}`);
});
