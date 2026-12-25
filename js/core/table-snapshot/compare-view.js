/**
 * D.Mike — Content of the comparison dialog (table-snapshot/compare-view.js)
 *
 * Today's table with the earlier value below each changed one. Texts are set
 * via textContent, never as HTML.
 */
import { cloneTemplate } from '../dom.js';
import { localeOf } from '../locale.js';
import { rowKeys, rowName } from '../table-pin/pins.js';
import { changeTexts, compareTables, numberText } from './compare.js';

/** Key of the inlined template. */
export const COMPARE_TEMPLATE = 'js/core/table-snapshot/compare.html';

/**
 * The date of a state in the language of the interface.
 * @param {string} date ISO time
 * @param {string} lang
 * @param {boolean} [time] with the time of day
 * @returns {string}
 */
export function dateText(date, lang, time = false) {
  return new Intl.DateTimeFormat(localeOf(lang), { dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}) }).format(new Date(date));
}

/**
 * @param {string} tag @param {string} className @param {string} text
 * @returns {HTMLElement}
 */
function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

/**
 * @param {{ snapshot: import('./snapshots.js').TableSnapshot, now: import('../table-export/descriptor.js').TableDescriptor,
 *   i18n: { t: (key: string, params?: object) => string, getLanguage: () => string } }} opts
 *   `now`: the table of today in the language of the state
 * @returns {HTMLElement}
 */
export function compareView({ snapshot, now, i18n }) {
  const lang = i18n.getLanguage();
  const t = (/** @type {string} */ key, /** @type {object} */ params) => i18n.t(`common.tableExport.snapshot.${key}`, params);
  const node = /** @type {HTMLElement} */ (cloneTemplate(COMPARE_TEMPLATE).find((n) => n.nodeType === 1));
  const ref = (/** @type {string} */ name) => /** @type {HTMLElement} */ (node.querySelector(`[data-ref="${name}"]`));
  const note = (/** @type {string} */ name, /** @type {string} */ text) => { ref(name).textContent = text; ref(name).hidden = false; };
  const text = (/** @type {any} */ v) => {
    if (v === null) return '–';
    if (typeof v === 'boolean') return i18n.t(`common.tableExport.${v ? 'yes' : 'no'}`);
    return typeof v === 'number' ? numberText(v, lang) : v;
  };

  const date = dateText(snapshot.date, lang, true);
  const out = compareTables(snapshot, { ...now, rowId: rowKeys(now) });
  if (!out) {
    ref('summary').textContent = t('otherRows', { date });
    ref('scroll').remove();
    return node;
  }

  const changes = Object.entries(out.counts).filter(([, n]) => n > 0).map(([what, n]) => t(`counts.${what}.${n === 1 ? 'one' : 'many'}`, { n }));
  // Left out rows may have changed, so "nothing" would claim too much.
  const nothing = out.ambiguous.length ? 'noneFound' : 'none';
  ref('summary').textContent = t('summary', { date, changes: changes.length ? changes.join(', ') : t(nothing) });
  if (snapshot.lang !== lang) note('language', t(`language.${snapshot.lang}`));
  if (out.ambiguous.length) {
    const names = out.ambiguous.map((name) => rowName(Object.fromEntries(name.map((v, i) => [`c${i}`, v])), text) || '–');
    note('ambiguous', t('ambiguous', { names: names.join(', ') }));
  }
  ref('scroll').setAttribute('aria-label', now.title);
  if (out.rows.length === 0) { ref('scroll').remove(); return node; }

  const state = (/** @type {string} */ s) => element('span', 'table-compare__state', t(`state.${s}`));
  const mark = (/** @type {string} */ s) => (s === 'removed' ? ' table-compare--removed' : '');
  const base = (/** @type {import('./compare.js').ComparedColumn} */ c) => (c.type === 'numeric' ? 'table-compare__num' : '') + mark(c.state);
  const head = /** @type {HTMLTableRowElement} */ (node.querySelector('thead tr'));
  for (const c of out.columns) {
    const th = element('th', base(c).trim(), c.label);
    th.setAttribute('scope', 'col');
    if (c.was !== null) th.append(element('span', 'table-compare__before', t('before', { value: c.was })));
    if (c.state !== 'same') th.append(state(c.state));
    head.append(th);
  }
  const body = /** @type {HTMLTableSectionElement} */ (node.querySelector('tbody'));
  for (const row of out.rows) {
    const tr = body.insertRow();
    tr.className = mark(row.state).trim();
    row.cells.forEach((cell, i) => {
      const column = out.columns[i];
      const gone = row.state === 'removed' || column.state === 'removed';
      const td = element('td', (base(column) + (cell.changed ? ' table-compare__cell--changed' : '')).trim(), text(gone ? cell.before : cell.after));
      if (cell.changed) {
        const { before, after } = cell;
        if (typeof before === 'number' && typeof after === 'number') {
          const texts = changeTexts(before, after, lang);
          td.textContent = texts.after;
          td.append(element('span', 'table-compare__before', t('beforeDiff', { value: texts.before, diff: texts.diff })));
        } else td.append(element('span', 'table-compare__before', t('before', { value: text(before) })));
      }
      if (i === 0 && row.state !== 'same') td.append(state(row.state));
      tr.append(td);
    });
  }
  return node;
}
