/**
 * D.Mike — Dot plot: migrations. Pure.
 */
import { keepIncludedTotals } from '../../../core/include-totals.js';

/**
 * '0→1.0': a state without a version has the form of 1.0 (stored by the chart
 * suggestion up to 2.15.0).
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export const from0 = (json) => json;

/**
 * '1.0→1.1': `includeTotals` is new; a chart with a chosen column goes on
 * counting the total rows of linked tables, so nothing in it changes.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export const from1_0 = (json) => keepIncludedTotals(json, (json.datasets ?? []).flatMap((/** @type {any} */ d) => [d?.value, d?.group, d?.group2, d?.group3]));
