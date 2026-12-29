/**
 * D.Mike — Survey builder labels (domain/labels.js)
 *
 * Pure label and formatting helpers shared by the shell and the
 * sub-viewmodels of survey-builder. No state: everything a function needs
 * (a slice of the model, the translation function, the locale) comes in as
 * an argument.
 */

import { documentOrder } from './conditions.js';

const TYPE_LABELS = {
  single: 'typeSingle', multi: 'typeMulti', rating: 'typeRating',
  kano: 'typeKano', text: 'typeText', info: 'typeInfo',
};

/** Kano category codes, in the order of the kano module. */
export const KANO_CATEGORIES = ['M', 'O', 'A', 'I', 'R', 'Q'];

/**
 * @param {string} type question type
 * @param {function(string, object=): string} t translation function of the module
 * @returns {string} translated question type
 */
export function typeLabel(type, t) { return t(TYPE_LABELS[type] || 'typeText'); }

/**
 * Question text, or "Frage <n>" (position in document order) when empty.
 * @param {object} survey the questionnaire (State.survey)
 * @param {object} q question
 * @param {function(string, object=): string} t
 * @returns {string}
 */
export function questionLabel(survey, q, t) {
  if (q.text && q.text.trim()) return q.text.trim();
  const n = documentOrder(survey).findIndex((e) => e.question.id === q.id) + 1;
  return t('questionNumber', { n });
}

/**
 * @param {number} index 0-based
 * @param {function(string, object=): string} t
 * @returns {string} placeholder of an untitled section
 */
export function sectionPlaceholder(index, t) { return t('sectionUntitled', { n: index + 1 }); }

/**
 * @param {{text: string}} opt option
 * @param {function(string, object=): string} t
 * @returns {string} its text or a placeholder
 */
export function optionText(opt, t) { return opt.text || t('optionUntitled'); }

/**
 * @param {string|null} code Kano category code
 * @param {function(string): string} t translates `cat<code>` (e.g. `catM`) to the category label
 * @returns {string} its label, '—' without code
 */
export function catLabel(code, t) { return code ? t(`cat${code}`) : '—'; }

/**
 * @param {Array<{id: string, name: string}>} recipients
 * @param {string|null} id recipient id
 * @returns {string|null} trimmed name, null when unknown or unnamed
 */
export function recipientName(recipients, id) {
  const r = id ? recipients.find((x) => x.id === id) : null;
  return r && r.name.trim() ? r.name.trim() : null;
}

/**
 * @param {string|null} iso
 * @param {string} locale
 * @returns {string} local date and time, '–' when empty
 */
export function formatDateTime(iso, locale) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return d.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * @param {number|null} share 0..1
 * @returns {string} "42 %", '—' without a base
 */
export function fmtPct(share) {
  return share === null || share === undefined ? '—' : `${Math.round(share * 100)} %`;
}

/**
 * @param {number|null} value
 * @param {number} decimals
 * @param {string} locale
 * @returns {string} localised number, '—' when empty
 */
export function fmtNum(value, decimals, locale) {
  if (value === null || value === undefined) return '—';
  return Number(value).toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/**
 * @param {ReadonlyArray<number>|null|undefined} ci lower and upper bound of a share
 * @returns {string} "12–65 %", '' without an interval
 */
export function fmtShareInterval(ci) {
  return ci ? `${Math.round(ci[0] * 100)}–${fmtPct(ci[1])}` : '';
}

/**
 * @param {ReadonlyArray<number>|null|undefined} ci lower and upper bound of a mean
 * @param {string} locale
 * @returns {string} "2,33–3,85", '' without an interval
 */
export function fmtMeanInterval(ci, locale) {
  return ci ? `${fmtNum(ci[0], 2, locale)}–${fmtNum(ci[1], 2, locale)}` : '';
}

/**
 * @param {number|null} p @param {string} locale
 * @returns {string} three decimals, "< 0,001" below, '—' without a test
 */
export function fmtP(p, locale) {
  return p !== null && p < 0.001 ? `< ${fmtNum(0.001, 3, locale)}` : fmtNum(p, 3, locale);
}

/** Text key under `report.*` per test. @type {Record<string, string>} */
const METHOD_KEYS = { fisher: 'testFisher', 'chi-square': 'testChiSquare', 'kruskal-wallis': 'testKruskal' };

/**
 * What to know about one test: significance, tested n, groups left out,
 * doubt about the approximation; or why there is no test.
 * @param {import('./inference.js').GroupTest} test
 * @param {ReadonlyArray<{ id: string, text: string }>} groups
 * @param {(key: string, params?: object) => string} t texts of `report.*`
 * @returns {string}
 */
export function testNote(test, groups, t) {
  if (test.reason) return t(test.reason === 'groups' ? 'testFewGroups' : 'testConstant');
  const out = [];
  if (test.significant) out.push(t('testSignificant'));
  out.push(t('nResponses', { n: test.n }));
  if (test.leftOut.length) out.push(t('testLeftOut', { groups: groups.filter((g) => test.leftOut.includes(g.id)).map((g) => g.text).join(', ') }));
  if (test.approximate) out.push(t('testApproximate'));
  return out.join(' · ');
}

/**
 * The line under the table of one compared question: the test of a single
 * choice, or which tests the p-values of the rows come from.
 * @param {any} part question of the comparison
 * @param {ReadonlyArray<{ id: string, text: string }>} groups
 * @param {(key: string, params?: object) => string} t texts of `report.*`
 * @param {string} locale
 * @returns {string}
 */
export function testLine(part, groups, t, locale) {
  const tests = part.test ? [part.test] : (part.options ?? part.rows).map((/** @type {any} */ row) => row.test);
  const methods = [...new Set(tests.map((/** @type {any} */ x) => x.method).filter(Boolean))].map((m) => t(METHOD_KEYS[m])).join(' / ');
  if (!methods) return tests.length ? t(tests.some((/** @type {any} */ x) => x.reason === 'groups') ? 'testFewGroups' : 'testConstant') : '';
  return part.test
    ? t('testSingle', { method: methods, p: fmtP(part.test.pValue, locale), note: testNote(part.test, groups, t) })
    : t('testRows', { method: methods });
}

/**
 * Do the rows of a compared question carry p-values?
 * @param {any} part question of the comparison @returns {boolean} at least one row was tested
 */
export function hasRowTests(part) {
  return (part.options ?? part.rows).some((/** @type {any} */ row) => row.test?.method);
}

/**
 * What the shares of a choice question refer to.
 * @param {{ type: string, n: number, answered: number }} stats @param {(key: string, params?: object) => string} t texts of `report.*`
 * @returns {string} with the number of those who skipped it, if any
 */
export function shareBase(stats, t) {
  const skipped = stats.n - stats.answered;
  const key = stats.type === 'multi' ? 'shareBaseMulti' : 'shareBase';
  return skipped > 0 ? t(`${key}Skipped`, { skipped }) : t(key);
}
