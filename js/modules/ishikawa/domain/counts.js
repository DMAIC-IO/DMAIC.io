/**
 * D.Mike — Ishikawa: number of causes per category and per status.
 *
 * Pure functions over the cause rows; the model's derived `categoryCounts`
 * and `statusCounts` return them, the tile shows them. No DOM, no i18n.
 */
import { CAT_KEYS, STATUS_KEYS } from './constants.js';
import { effCat } from './tree.js';

/**
 * Causes per effective category (6M); a sub-cause counts in the category of
 * its main cause.
 *
 * @typedef {object} CategoryCounts
 * @property {number} man  causes in category man
 * @property {number} machine  causes in category machine
 * @property {number} environment  causes in category environment
 * @property {number} material  causes in category material
 * @property {number} measurement  causes in category measurement
 * @property {number} method  causes in category method
 * @property {number} none  causes without an effective category (orphans, cycles)
 */

/**
 * Causes per status.
 *
 * @typedef {object} CauseStatusCounts
 * @property {number} open  causes with status open
 * @property {number} testing  causes with status testing
 * @property {number} confirmed  causes with status confirmed
 * @property {number} rejected  causes with status rejected
 */

/**
 * Count the causes per effective category; without one under `none`.
 * @param {ReadonlyArray<{ id: number, parentId: number|null, category: string }>} rows
 * @returns {CategoryCounts}
 */
export function categoryCounts(rows) {
  /** @type {Record<string, number>} */
  const out = Object.fromEntries([...CAT_KEYS, 'none'].map((k) => [k, 0]));
  const all = /** @type {any[]} */ (rows);
  for (const r of rows) {
    const cat = effCat(all, r);
    out[CAT_KEYS.includes(cat) ? cat : 'none'] += 1;
  }
  return /** @type {CategoryCounts} */ (/** @type {unknown} */ (out));
}

/**
 * Count the causes per status.
 * @param {ReadonlyArray<{ status: string }>} rows
 * @returns {CauseStatusCounts}
 */
export function statusCounts(rows) {
  /** @type {Record<string, number>} */
  const out = Object.fromEntries(STATUS_KEYS.map((k) => [k, 0]));
  for (const r of rows) if (Object.hasOwn(out, r.status)) out[r.status] += 1;
  return /** @type {CauseStatusCounts} */ (/** @type {unknown} */ (out));
}
