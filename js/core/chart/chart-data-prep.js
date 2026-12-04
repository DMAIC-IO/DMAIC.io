/**
 * D.Mike — Shared Chart Data Prep (chart-data-prep.js)
 *
 * Reusable, byte-faithful building blocks shared by the chart models and
 * engines. Pure functions — NO view logic, NO i18n, NO chartManager / DOM
 * access:
 *
 *   - PALETTE        — the 12-color series palette (custom properties)
 *   - cleanCat       — category coercion (null/'' → '' else String)
 *   - toNum          — strict numeric coercion (NaN for empty/invalid)
 *   - columnRefFromJSON — strict {instanceId,sheetId,columnId} validator shared
 *                      by the scatter-style plot models (Probability-Plot, XY-Plot)
 */

import { coerceNumeric } from '../worksheet-columns.js';

/** Colours of bars, stacks and slices; the values per theme are in css/variables.css. */
export const PALETTE = [
  'var(--chart-palette-1)', 'var(--chart-palette-2)', 'var(--chart-palette-3)', 'var(--chart-palette-4)',
  'var(--chart-palette-5)', 'var(--chart-palette-6)', 'var(--chart-palette-7)', 'var(--chart-palette-8)',
  'var(--chart-palette-9)', 'var(--chart-palette-10)', 'var(--chart-palette-11)', 'var(--chart-palette-12)',
];

/** Mirror legacy `cleanCat`: null/'' → '' else String(v). */
export function cleanCat(v) {
  return v == null || v === '' ? '' : String(v);
}

/**
 * Strict cell-value coercion (via `coerceNumeric`): NaN for empty or invalid
 * input — a typo'd cell such as "20abc" is invalid, not 20.
 * @param {*} v
 * @returns {number}
 */
export function toNum(v) {
  const n = coerceNumeric(v);
  return n === null ? NaN : n;
}

/**
 * Validate and coerce a strict column reference object.
 * @param {*} d
 * @returns {{ instanceId: string, sheetId: string, columnId: string }|null}
 */
export function columnRefFromJSON(d) {
  if (!d || typeof d !== 'object') return null;
  if (d.instanceId == null || d.sheetId == null || d.columnId == null) return null;
  return {
    instanceId: String(d.instanceId),
    sheetId: String(d.sheetId),
    columnId: String(d.columnId),
  };
}
