/**
 * Gate: every key of every chart widget's settings (`<Widget>.edits()`) has its
 * shared help sentence in German and English (modules.shared.chartSettings),
 * so `describe` explains every key an agent can write.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WIDGET_SCHEMAS } from '../../js/widgets/schemas.js';

const names = new Set();
const walk = (shape) => {
  for (const [k, s] of Object.entries(shape)) {
    names.add(k);
    const inner = s.kind === 'object' ? s : s.kind === 'list' && s.item?.kind === 'object' ? s.item : null;
    if (inner) walk(inner.shape);
  }
};
for (const w of Object.values(WIDGET_SCHEMAS)) if (typeof w.edits === 'function') walk(w.edits().shape);

for (const lang of ['de', 'en']) {
  test(`chart settings help (${lang}): field sentence and one sentence per key`, () => {
    const shared = JSON.parse(readFileSync(new URL(`../../i18n/${lang}.json`, import.meta.url), 'utf8')).modules.shared.chartSettings;
    assert.equal(typeof shared?.help, 'string');
    const missing = [...names].filter((k) => !(typeof shared.keys?.[k]?.help === 'string' && shared.keys[k].help.trim() !== ''));
    assert.deepEqual(missing, []);
  });
}
