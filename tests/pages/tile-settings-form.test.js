import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { buildSettingsForm } from '../../js/pages/dashboard/tile-settings-form.js';

let lang = 'de';
const i18n = { t: (k) => `T:${k}`, getLanguage: () => lang };
const SCHEMA = {
  topN: { type: 'number', min: 1, max: 10, step: 1, default: 5, label: 'l.topN' },
  view: { type: 'select', options: ['bar', 'list'], default: 'bar', label: 'l.view',
    optionLabels: { bar: 'l.bar' } },
  showLegend: { type: 'boolean', default: true, label: 'l.legend' },
};
const VALUES = { topN: 3, view: 'list', showLegend: false };

const input = (form, key) => form.el.querySelector(`[data-setting="${key}"]`);

suite('tile-settings-form', () => {
  test('decimal number field: inputmode decimal, value in app language', () => {
    const schema = { x: { type: 'number', min: 0, max: 10, default: 1, label: 'l.x' } };
    const form = buildSettingsForm(schema, { x: 2.5 }, i18n);
    assertEqual(input(form, 'x').getAttribute('inputmode'), 'decimal');
    assertEqual(input(form, 'x').value, '2,5');
    lang = 'en';
    try {
      assertEqual(input(buildSettingsForm(schema, { x: 2.5 }, i18n), 'x').value, '2.5');
    } finally { lang = 'de'; }
  });

  test('renders one labelled control per field', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    assertEqual(form.el.querySelectorAll('.tile-settings__row').length, 3);
    const top = input(form, 'topN');
    assertEqual(top.type, 'text');
    assertEqual(top.getAttribute('inputmode'), 'numeric');
    assertEqual(top.hasAttribute('min'), false);
    assertEqual(top.hasAttribute('max'), false);
    assertEqual(top.hasAttribute('step'), false);
    assertEqual(top.value, '3');
    const label = form.el.querySelector(`label[for="${top.id}"]`);
    assertEqual(label.textContent, 'T:l.topN');
  });

  test('select uses translated option labels, raw value as fallback', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    const sel = input(form, 'view');
    assertEqual(sel.tagName, 'SELECT');
    assertDeepEqual([...sel.options].map(o => o.textContent), ['T:l.bar', 'list']);
    assertEqual(sel.value, 'list');
  });

  test('boolean is a checkbox', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    const cb = input(form, 'showLegend');
    assertEqual(cb.type, 'checkbox');
    assertEqual(cb.checked, false);
  });

  test('number and select use the shared .field style, the checkbox does not', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    for (const key of ['topN', 'view']) {
      const el = input(form, key);
      assertEqual(el.classList.contains('field'), true, `${key} has .field`);
      assertEqual(el.classList.contains('field--inline'), true, `${key} has .field--inline`);
    }
    assertEqual(input(form, 'showLegend').classList.contains('field'), false);
  });

  test('read() returns the current values', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    assertDeepEqual(form.read(), VALUES);
  });

  test('read() clamps, rounds and falls back on empty input', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    input(form, 'topN').value = '99';
    assertEqual(form.read().topN, 10);
    input(form, 'topN').value = '0';
    assertEqual(form.read().topN, 1);
    input(form, 'topN').value = '2.7';
    assertEqual(form.read().topN, 3);
    input(form, 'topN').value = '';
    assertEqual(form.read().topN, 5);
  });

  test('onChange observes input, change and reset until unsubscribed', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    const received = [];
    const unsubscribe = form.onChange(() => received.push(form.read()));
    const top = input(form, 'topN');
    top.value = '4';
    top.dispatchEvent(new Event('input', { bubbles: true }));
    const view = input(form, 'view');
    view.value = 'bar';
    view.dispatchEvent(new Event('change', { bubbles: true }));
    form.reset.click();
    unsubscribe();
    top.dispatchEvent(new Event('input', { bubbles: true }));
    view.dispatchEvent(new Event('change', { bubbles: true }));
    form.reset.click();
    assertDeepEqual(received, [
      { topN: 4, view: 'list', showLegend: false },
      { topN: 4, view: 'bar', showLegend: false },
      { topN: 5, view: 'bar', showLegend: true },
    ]);
  });

  test('restore defaults resets every control', () => {
    const form = buildSettingsForm(SCHEMA, VALUES, i18n);
    const reset = form.reset;
    assertEqual(form.el.contains(reset), false, 'reset lives outside the body (dialog footer)');
    assertEqual(reset.classList.contains('tile-settings__reset'), true);
    assertEqual(reset.textContent, 'T:dashboard.tileSettings.restoreDefaults');
    assertEqual(reset.type, 'button');
    reset.click();
    assertDeepEqual(form.read(), { topN: 5, view: 'bar', showLegend: true });
  });
});

suite('tile settings form: literal option texts', () => {
  test('optionTexts label the options literally; values stay ids', () => {
    const schema = {
      _source: { type: 'select', label: 'l.src', options: ['i1', 'i2'],
        optionTexts: ['Line A (Analyze)', 'FMEA (Improve)'], default: 'i1' },
    };
    const form = buildSettingsForm(schema, { _source: 'i2' }, i18n);
    const options = [...form.el.querySelectorAll('[data-setting="_source"] option')];
    assertDeepEqual(options.map(o => o.textContent), ['Line A (Analyze)', 'FMEA (Improve)']);
    assertDeepEqual(options.map(o => o.value), ['i1', 'i2']);
    assertDeepEqual(form.read(), { _source: 'i2' });
  });
});

suite('tile settings form: Beschriftungsliste und helpKey', () => {
  const labelOf = (form, key) => form.el.querySelector(`label[for="${input(form, key).id}"]`).textContent;
  const field = { type: 'number', min: 1, max: 10, step: 1, default: 3, label: ['m.label', 'g.label'], helpKey: 'm.help' };

  test('erster vorhandener Schlüssel gewinnt', () => {
    const i18nX = { t: (k) => `T:${k}`, getLanguage: () => lang, exists: (k) => k === 'g.label' };
    assertEqual(labelOf(buildSettingsForm({ topN: field }, { topN: 3 }, i18nX), 'topN'), 'T:g.label');
    const both = { t: (k) => `T:${k}`, getLanguage: () => lang, exists: () => true };
    assertEqual(labelOf(buildSettingsForm({ topN: field }, { topN: 3 }, both), 'topN'), 'T:m.label');
  });

  test('ohne exists oder ohne Treffer: der letzte Kandidat', () => {
    assertEqual(labelOf(buildSettingsForm({ topN: field }, { topN: 3 }, i18n), 'topN'), 'T:g.label');
    const none = { t: (k) => `T:${k}`, getLanguage: () => lang, exists: () => false };
    assertEqual(labelOf(buildSettingsForm({ topN: field }, { topN: 3 }, none), 'topN'), 'T:g.label');
  });

  test('helpKey setzt data-help-key am Bedienelement', () => {
    const form = buildSettingsForm({ topN: field, plain: SCHEMA.topN }, { topN: 3, plain: 5 }, i18n);
    assertEqual(input(form, 'topN').dataset.helpKey, 'm.help');
    assertEqual(input(form, 'plain').dataset.helpKey, undefined);
  });
});
