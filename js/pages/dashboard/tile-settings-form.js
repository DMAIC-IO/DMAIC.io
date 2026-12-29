/**
 * D.Mike — Dashboard tile settings form (tile-settings-form.js)
 *
 * Builds the settings dialog body from a validated settings schema. Knows
 * nothing about the dashboard or persistence; the caller reads the values
 * with read() after the dialog is confirmed.
 */

import { h } from '../../core/dom.js';
import { coerceValue } from './tile-settings.js';
import { formatNumber } from '../../core/number-format.js';

let formSeq = 0;

/**
 * Visible text of a select option: a literal host text, an i18n label, or
 * the raw value.
 * @param {object} field
 * @param {string} option
 * @param {number} index
 * @param {{t: function}} i18n
 * @returns {string}
 */
function optionText(field, option, index, i18n) {
  const literal = Array.isArray(field.optionTexts) ? field.optionTexts[index] : undefined;
  if (typeof literal === 'string') return literal;
  return field.optionLabels?.[option] ? i18n.t(field.optionLabels[option]) : option;
}

/**
 * The label key of a field: a single key, or the first key of a candidate
 * list that exists (else the last candidate).
 * @param {object} field
 * @param {{t: function, exists?: function}} i18n
 * @returns {string}
 */
function labelKey(field, i18n) {
  if (!Array.isArray(field.label)) return field.label;
  return field.label.find((k) => i18n.exists?.(k)) ?? field.label.at(-1);
}

/**
 * Create the control for one field.
 * @param {object} field
 * @param {object} i18n
 * @returns {HTMLElement}
 */
function createControl(field, i18n) {
  if (field.type === 'number') {
    return h('input', {
      type: 'text', class: 'field field--inline',
      inputmode: field.step === 1 ? 'numeric' : 'decimal',
    });
  }
  if (field.type === 'select') {
    return h('select', { class: 'field field--inline' },
      ...field.options.map((option, i) => h('option', { value: option }, optionText(field, option, i, i18n))));
  }
  return h('input', { type: 'checkbox' });
}

/**
 * @param {HTMLElement} control
 * @param {object} field
 * @param {*} value
 * @param {string} lang  app language
 */
function writeControl(control, field, value, lang) {
  if (field.type === 'boolean') control.checked = value === true;
  else if (field.type === 'number') control.value = formatNumber(value, lang, { profile: 'input' });
  else control.value = String(value);
}

/**
 * @param {HTMLElement} control
 * @param {object} field
 * @returns {*} raw value
 */
function readControl(control, field) {
  return field.type === 'boolean' ? control.checked : control.value;
}

/**
 * Build the settings form for a tile.
 * @param {object} schema  validated schema (see tile-settings.js)
 * @param {object} values  resolved current values (resolveSettings)
 * @param {{t: function, getLanguage: function}} i18n
 * @returns {{el: HTMLElement, reset: HTMLElement, read: () => object, onChange: (listener: () => void) => () => void}}
 *   `reset` restores the defaults; it is not part of `el` so the caller can
 *   place it in the dialog footer.
 */
export function buildSettingsForm(schema, values, i18n) {
  const prefix = `tile-setting-${++formSeq}`;
  const controls = new Map();
  const lang = i18n.getLanguage();

  const rows = Object.entries(schema).map(([key, field]) => {
    const control = createControl(field, i18n);
    control.id = `${prefix}-${key}`;
    control.classList.add('tile-settings__input');
    control.dataset.setting = key;
    if (field.helpKey) control.dataset.helpKey = field.helpKey;
    writeControl(control, field, values[key], lang);
    controls.set(key, control);
    return h('div', { class: `tile-settings__row tile-settings__row--${field.type}` },
      h('label', { class: 'tile-settings__label', for: control.id }, i18n.t(labelKey(field, i18n))),
      control);
  });

  const el = h('div', { class: 'tile-settings' }, ...rows);
  const reset = h('button', { type: 'button', class: 'btn btn--secondary tile-settings__reset' },
    i18n.t('dashboard.tileSettings.restoreDefaults'));
  reset.addEventListener('click', () => {
    for (const [key, field] of Object.entries(schema)) writeControl(controls.get(key), field, field.default, lang);
    el.dispatchEvent(new Event('change'));
  });

  return {
    el,
    reset,
    onChange(listener) {
      const events = ['input', 'change'];
      for (const event of events) el.addEventListener(event, listener);
      return () => {
        for (const event of events) el.removeEventListener(event, listener);
      };
    },
    read() {
      const out = {};
      for (const [key, field] of Object.entries(schema)) {
        out[key] = coerceValue(field, readControl(controls.get(key), field));
      }
      return out;
    },
  };
}
