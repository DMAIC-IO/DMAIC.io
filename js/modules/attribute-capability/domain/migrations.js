/**
 * D.Mike — Attribute capability: migrations. Pure.
 */
import { keepIncludedTotals } from '../../../core/include-totals.js';

/**
 * '0→1.0': a state without a version has the form of 1.0.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export const from0 = (json) => json;

/**
 * '1.0→1.1': `includeTotals` is new; an analysis with a chosen column goes on
 * counting the total rows of linked tables, so its results stay.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export const from1_0 = (json) => keepIncludedTotals(json, [json.countRef, json.sizeRef]);
