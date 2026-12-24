/**
 * D.Mike — Datentransformation: Anzeige.
 *
 * Reine Funktionen für Kennwert-Tabelle und Normalitätszeilen in der
 * App-Sprache, die abbrechbare Pause des auto-Laufs und die Konstanten des
 * Zielwählers. Keine Rechnung (die liegt in domain/), kein DOM.
 */
import { formatNumber } from '../../../core/number-format.js';
import { ALPHA } from '../domain/analyze.js';

/** Pause vor der Rechnung nach einer Änderung (wie die Altform). */
export const RERUN_DELAY = 80;

/** Frist, in der `toWorksheet` auf das Ende der Rechnung wartet. */
export const SETTLE_MS = 20000;

/** Wert der Option „neues Arbeitsblatt“ im Zielwähler. */
export const NEW_WORKSHEET = '__create_worksheet__';

/**
 * Abbrechbare Pause.
 * @param {number} ms @param {AbortSignal} signal @returns {Promise<void>}
 */
export function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    function onAbort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Eine Kennzahl mit vier Nachkommastellen; ohne Wert ein Strich.
 * @param {number|null} v @param {string} lang @returns {string}
 */
export function fmt4(v, lang) {
  return v === null || !Number.isFinite(v) ? '—' : formatNumber(v, lang, { decimals: 4 });
}

/**
 * The message of a failed calculation in the app language.
 * @param {Error & { params?: Record<string, number> }} err message is a text key, `params` its numbers
 * @param {string} lang @param {(key: string, params?: Record<string, string>) => string} t @returns {string}
 */
export function failureText(err, lang, t) {
  const params = Object.entries(err.params ?? {}).map(([k, v]) => [k, formatNumber(v, lang)]);
  return t(err.message, Object.fromEntries(params));
}

/** @typedef {import('../domain/analyze.js').Result} Result */
/** @typedef {import('../domain/analyze.js').Descriptives} Descriptives */

/** Zeilen der Kennwert-Tabelle: Beschriftungsschlüssel und Kennzahl. */
const STAT_ROWS = Object.freeze([
  ['statMean', 'mean'], ['statStd', 'std'], ['statMedian', 'median'], ['statSkewness', 'skewness'],
  ['statKurtosis', 'kurtosis'], ['common.sym.min', 'min'], ['common.sym.max', 'max'],
]);

/**
 * Die Kennwert-Tabelle: n, dann sieben Kennzahlen je Reihe.
 * @param {Result|null} result @param {string} lang @param {(key: string) => string} t
 * @returns {{ label: string, orig: string, trans: string }[]}
 */
export function statRows(result, lang, t) {
  if (!result) return [];
  const n = formatNumber(result.n, lang);
  return [
    { label: t('common.sym.n'), orig: n, trans: n },
    ...STAT_ROWS.map(([labelKey, k]) => ({
      label: t(labelKey),
      orig: fmt4(/** @type {any} */ (result.original)[k], lang),
      trans: fmt4(/** @type {any} */ (result.transformed)[k], lang),
    })),
  ];
}

/**
 * Raw rows of the descriptive statistics table for the table export: n, then
 * the seven statistics per series, unformatted; non-finite values become null.
 * @param {Result|null} result @param {(key: string) => string} t
 * @returns {(string|number|null)[][]}
 */
export function statExportRows(result, t) {
  if (!result) return [];
  /** @param {unknown} v @returns {number|null} */
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return [
    [t('common.sym.n'), num(result.n), num(result.n)],
    ...STAT_ROWS.map(([labelKey, k]) => [
      t(labelKey),
      num(/** @type {any} */ (result.original)[k]),
      num(/** @type {any} */ (result.transformed)[k]),
    ]),
  ];
}

/**
 * Eine Zeile des Normalitätstests: `A² = …, p ≈ …`, Urteil und Klasse.
 * @param {Descriptives} d @param {string} lang @param {(key: string) => string} t
 * @returns {{ stat: string, badge: boolean, badgeClass: string, badgeIcon: string, badgeText: string }}
 */
export function normRow(d, lang, t) {
  const has = d.normal !== null;
  return {
    stat: has ? `A² = ${fmt4(d.adStatAdj, lang)}, p ≈ ${fmt4(d.adPValue, lang)}` : '—',
    badge: has,
    badgeClass: has ? (d.normal ? 'dt-badge dt-badge--pass' : 'dt-badge dt-badge--fail') : 'dt-badge',
    badgeIcon: d.normal ? 'status.ok' : 'status.error',
    badgeText: has ? t(d.normal ? 'normal' : 'notNormal') : '',
  };
}

/**
 * Die Zeile unter dem Normalitätstest: `α = 0.05 | H₀: …`.
 * @param {string} lang @param {(key: string) => string} t @returns {string}
 */
export function alphaLine(lang, t) {
  return `α = ${formatNumber(ALPHA, lang)} | H₀: ${t('h0Normal')}`;
}

/** Rows of the preview of a shift. */
const PREVIEW_ROWS = 10;

/**
 * What a shift did: a sentence with the dropped values and the first rows
 * before and after.
 * @param {{ original: ReadonlyArray<number|null>, transformed: ReadonlyArray<number|null> }} series
 * @param {number} rows @param {string} lang @param {(key: string, params?: Record<string, string>) => string} t
 * @returns {{ text: string, rows: { row: number, orig: string, shifted: string }[] }}
 */
export function shiftView(series, rows, lang, t) {
  /** @param {ReadonlyArray<number|null>} cells @returns {number} */
  const count = (cells) => cells.filter((v) => v !== null).length;
  /** @param {number|null} v @returns {string} */
  const cell = (v) => (v === null ? '' : formatNumber(v, lang, { profile: 'input' }));
  const params = {
    rows: formatNumber(Math.abs(rows), lang),
    dropped: formatNumber(count(series.original) - count(series.transformed), lang),
  };
  return {
    text: rows === 0 ? t('shiftedNone') : t(rows > 0 ? 'shiftedDown' : 'shiftedUp', params),
    rows: series.original.slice(0, PREVIEW_ROWS).map((v, i) => ({ row: i + 1, orig: cell(v), shifted: cell(series.transformed[i]) })),
  };
}

/**
 * Raw rows of a shifted column for the table export: every row, not only the preview.
 * @param {{ original: ReadonlyArray<number|null>, transformed: ReadonlyArray<number|null> }} series
 * @returns {(number|null)[][]}
 */
export function shiftExportRows(series) {
  return series.original.map((v, i) => [i + 1, v, series.transformed[i]]);
}
