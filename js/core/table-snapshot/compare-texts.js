/**
 * D.Mike — Texts of a comparison (table-snapshot/compare-texts.js)
 *
 * What the comparison dialog and the dashboard tile show: today's table with
 * the earlier value of each changed cell, as finished texts. Pure, no DOM.
 */
import { localeOf } from '../locale.js';
import { filled, rowKeys, rowName } from '../table-pin/pins.js';
import { changeTexts, compareTables, numberText } from './compare.js';

/**
 * @typedef {import('./snapshots.js').TableSnapshot} TableSnapshot
 * @typedef {import('../table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {{ t: (key: string, params?: object) => string, getLanguage: () => string }} I18n
 * @typedef {{ id: number, text: string, before: string|null, state: string|null, modifier: string }} ComparisonCell
 *   `before`: line with the earlier value or heading; `state`: "new" or "gone"
 * @typedef {{ summary: string, notes: string[], columns: ComparisonCell[],
 *   rows: { id: number, modifier: string, cells: ComparisonCell[] }[] }} ComparisonTexts
 *   no columns and rows when nothing can be compared
 */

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
 * How a state is called in a sentence: its date, and its name in brackets.
 * @param {{ date: string, name?: string }} snapshot
 * @param {string} lang
 * @returns {string}
 */
export function stateText({ date, name }, lang) {
  const when = dateText(date, lang, true);
  return name ? `${when} (${name})` : when;
}

/**
 * How a state is called in a list to choose from.
 * @param {{ date: string, name?: string }} snapshot
 * @param {string} lang
 * @returns {string}
 */
export function stateLabel({ date, name }, lang) {
  return [dateText(date, lang, true), name].filter(Boolean).join(' – ');
}

/**
 * @param {{ snapshot: TableSnapshot, now: TableDescriptor, i18n: I18n }} opts
 *   `now`: the table of today in the language of the state
 * @returns {ComparisonTexts}
 */
export function comparisonTexts({ snapshot, now, i18n }) {
  const lang = i18n.getLanguage();
  const t = (/** @type {string} */ key, /** @type {object} */ params) => i18n.t(`common.tableExport.snapshot.${key}`, params);
  const text = (/** @type {any} */ v) => {
    if (v === null) return '–';
    if (typeof v === 'boolean') return i18n.t(`common.tableExport.${v ? 'yes' : 'no'}`);
    return typeof v === 'number' ? numberText(v, lang) : v;
  };

  const date = stateText(snapshot, lang);
  const out = compareTables(snapshot, { ...now, rowId: rowKeys(now) });
  if (!out) return { summary: t('otherRows', { date }), notes: [], columns: [], rows: [] };

  const changes = Object.entries(out.counts).filter(([, n]) => n > 0).map(([what, n]) => t(`counts.${what}.${n === 1 ? 'one' : 'many'}`, { n }));
  // Left out rows may have changed, so "nothing" would claim too much.
  const nothing = out.ambiguous.length ? 'noneFound' : 'none';
  const summary = t('summary', { date, changes: changes.length ? changes.join(', ') : t(nothing) });
  const notes = [];
  if (snapshot.lang !== lang) notes.push(t(`language.${snapshot.lang}`));
  const shared = out.ambiguous.filter((name) => name.length === 0 || name.some(filled));
  if (shared.length) {
    const names = shared.map((name) => rowName(Object.fromEntries(name.map((v, i) => [`c${i}`, v])), text) || '–');
    notes.push(t('ambiguous', { names: names.join(', ') }));
  }
  if (shared.length < out.ambiguous.length) notes.push(t('unnamed'));
  if (out.rows.length === 0) return { summary, notes, columns: [], rows: [] };

  const stateOf = (/** @type {string} */ s) => (s === 'same' ? null : t(`state.${s}`));
  const mark = (/** @type {string} */ s) => (s === 'removed' ? ' table-compare--removed' : '');
  const base = (/** @type {import('./compare.js').ComparedColumn} */ c) => (c.type === 'numeric' ? 'table-compare__num' : '') + mark(c.state);
  /** @param {import('./compare.js').ComparedCell} cell @param {boolean} gone @returns {{ text: string, before: string|null }} */
  const cellTexts = ({ before, after, changed }, gone) => {
    if (!changed) return { text: text(gone ? before : after), before: null };
    if (typeof before !== 'number' || typeof after !== 'number') return { text: text(after), before: t('before', { value: text(before) }) };
    const texts = changeTexts(before, after, lang);
    return { text: texts.after, before: t('beforeDiff', { value: texts.before, diff: texts.diff }) };
  };
  return {
    summary, notes,
    columns: out.columns.map((c, id) => ({
      id, text: c.label, before: c.was === null ? null : t('before', { value: c.was }), state: stateOf(c.state), modifier: base(c).trim(),
    })),
    rows: out.rows.map((row, id) => ({
      id, modifier: mark(row.state).trim(),
      cells: row.cells.map((cell, i) => ({
        id: i,
        ...cellTexts(cell, row.state === 'removed' || out.columns[i].state === 'removed'),
        state: i === 0 ? stateOf(row.state) : null,
        modifier: (base(out.columns[i]) + (cell.changed ? ' table-compare__cell--changed' : '')).trim(),
      })),
    })),
  };
}
