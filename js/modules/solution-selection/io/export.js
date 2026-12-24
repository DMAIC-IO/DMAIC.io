/**
 * D.Mike — Solution selection: exports.
 *
 * The matrix of the active method as a table, the content with its results as a
 * tree. The matrix is not linkable: it is mostly input, and its headings change
 * with the reference; the weight sensitivity is in domain/tables.js. Numbers stay numbers, an open rating is
 * empty; the rank row says why a solution has no rank. Pure; `t` is the translator of the module.
 */
import { cellKey, pughKey } from '../domain/keys.js';
import { namesOf } from '../domain/names.js';
import { evaluate } from '../domain/results.js';
import { sensitivity } from '../domain/sensitivity.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../domain/results.js').Entry} Entry
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/** Result rows per method above the rank: text key and value of a solution. @type {Record<string, Array<[string, (e: Entry) => number|null]>>} */
const RESULT_ROWS = {
  pugh: [
    ['exportPlus', (e) => e.pugh?.plus ?? null],
    ['exportSame', (e) => e.pugh?.same ?? null],
    ['exportMinus', (e) => e.pugh?.minus ?? null],
    ['rowNet', (e) => e.pugh?.net ?? null],
    ['rowWeightedNet', (e) => e.pugh?.weightedNet ?? null],
  ],
  weighted: [
    ['rowSum', (e) => e.weighted?.sum ?? null],
    ['rowShare', (e) => e.weighted?.share ?? null],
  ],
};

/** Rows that do not exist for the reference: it is not compared with itself. */
const COUNT_ROWS = Object.freeze(['exportPlus', 'exportSame', 'exportMinus']);

/** The rank, or why there is none. @param {Entry} e @param {Translate} t @returns {string|number|null} */
function rankCell(e, t) {
  if (e.state === 'excluded') return t('excluded');
  return e.state === 'incomplete' ? t('missingRatings', { n: e.missing }) : e.rank;
}

/**
 * The visible matrix with its result rows; null without criteria or solutions.
 * @param {Model} m @param {Translate} t @returns {TableDescriptor|null}
 */
export function matrixTable(m, t) {
  if (m.criteria.length === 0 || m.alternatives.length === 0) return null;
  const names = namesOf(m, t);
  const { entries } = evaluate(m);
  const datumId = m.method === 'pugh' ? m.datumId : null;
  // Must checks and a missing rank are words, so their columns hold text beside the numbers.
  const hasMust = m.criteria.some((c) => c.kind === 'must');
  /** @param {Entry} e @returns {{ label: string, type: 'text'|'numeric' }} */
  const column = (e) => {
    const name = names.alternative(e.id);
    return { label: e.id === datumId ? t('datumColumn', { name }) : name, type: hasMust || e.state !== 'ranked' ? 'text' : 'numeric' };
  };
  /** @param {{ id: string, kind: string }} c @param {string} a */
  const cell = (c, a) => {
    if (c.kind === 'must') {
      const check = m.mustChecks[cellKey(a, c.id)];
      return check ? t(`check_${check}`) : null;
    }
    if (m.method === 'weighted') return m.scores[cellKey(a, c.id)] ?? null;
    return m.pughRatings[pughKey(m.datumId ?? '', a, c.id)] ?? null;
  };
  return {
    title: t(`method_${m.method}`),
    columns: [
      { label: t('criterion'), type: 'text' },
      { label: t('kind'), type: 'text' },
      { label: t('weight'), type: 'numeric' },
      ...entries.map(column),
    ],
    rows: [
      ...m.criteria.map((c) => [
        names.criterion(c.id), t(`kind_${c.kind}`), c.kind === 'must' ? null : c.weight,
        ...m.alternatives.map((a) => cell(c, a.id)),
      ]),
      ...RESULT_ROWS[m.method].map(([key, value]) => [
        t(key), null, null, ...entries.map((e) => (e.id === datumId && COUNT_ROWS.includes(key) ? null : value(e))),
      ]),
      [t('rowRank'), null, null, ...entries.map((e) => rankCell(e, t))],
    ],
  };
}

/**
 * The matrix as rows with a header for the file export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) {
  const table = matrixTable(m, t);
  return table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];
}

/**
 * Content and results for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { method, criteria, alternatives, datumId, mustChecks, pughRatings, scores, decision } = m;
  return JSON.parse(JSON.stringify({ method, criteria, alternatives, datumId, mustChecks, pughRatings, scores, decision, result: evaluate(m), sensitivity: sensitivity(m) }));
}
