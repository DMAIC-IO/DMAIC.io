/**
 * What the detected type of a column costs, in words: the texts that become
 * empty and those that become another value. For every place that reads
 * foreign data and shows it before it is taken over.
 *
 * The caller's texts need the keys `lossText` ({text}, {n}), `lossChange`
 * ({text}, {value}, {n}) and `lossMore` ({list}, {n}).
 */
import { formatGridNumber, isNumericType } from '../datagrid/datagrid-utils.js';

/** Different texts named in one line; the others are counted. */
const TEXTS_SHOWN = 5;

/** @typedef {import('./column-types.js').TypedColumn} TypedColumn */

/**
 * Cells of these columns that become empty or another value. Columns taken as text cost nothing.
 * @param {ReadonlyArray<{ detected?: string, lost?: { count: number }, changed?: { count: number } }>} columns
 * @returns {{ lost: number, changed: number }}
 */
export function lossTotals(columns) {
  let lost = 0;
  let changed = 0;
  for (const c of columns) {
    if (c.detected !== undefined) continue;
    lost += c.lost?.count ?? 0;
    changed += c.changed?.count ?? 0;
  }
  return { lost, changed };
}

/**
 * Only the numbers that are not zero, for a result that says nothing where nothing is lost.
 * @param {{ lost: number, changed: number }} totals
 * @returns {{ lost?: number, changed?: number }}
 */
export const nonZero = ({ lost, changed }) => ({ ...(lost > 0 ? { lost } : {}), ...(changed > 0 ? { changed } : {}) });

/**
 * The texts of a column as two lines, `''` where there is nothing to say.
 * @param {Pick<TypedColumn, 'type'|'detected'|'lost'|'changed'>} column
 * @param {(key: string, params?: object) => string} t
 * @param {string} lang language of the app
 * @returns {{ lost: string, changed: string }}
 */
export function lossLists({ type, detected, lost, changed }, t, lang) {
  /** @param {{ texts: any[], more: number }|undefined} report @param {(x: any) => string} say */
  const line = (report, say) => {
    if (!report) return '';
    const list = report.texts.slice(0, TEXTS_SHOWN).map(say).join(', ');
    const n = report.more + Math.max(0, report.texts.length - TEXTS_SHOWN);
    return n > 0 ? t('lossMore', { list, n }) : list;
  };
  const shown = (/** @type {string} */ v) => (isNumericType(detected ?? type) ? formatGridNumber(Number(v), null, lang) : v);
  return {
    lost: line(lost, (x) => t('lossText', { text: x.text, n: x.count })),
    changed: line(changed, (x) => t('lossChange', { text: x.text, value: shown(x.value), n: x.count })),
  };
}
