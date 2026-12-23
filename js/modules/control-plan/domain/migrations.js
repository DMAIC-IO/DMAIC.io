/**
 * D.Mike — Control plan: migrations of the stored state.
 *
 * Pure functions; each describes a FIXED stored form and therefore imports
 * nothing from model.js (the schema may change, the migration may not).
 */

/**
 * '1.0→1.1': every reaction step gains its kind and the target of "no" — an
 * action leading to the next step, as the list meant until now.
 * @param {any} old state 1.0 @returns {any}
 */
export function from1(old) {
  if (!Array.isArray(old.rows)) return old;
  return {
    ...old,
    rows: old.rows.map((/** @type {any} */ row) => (Array.isArray(row?.steps)
      ? { ...row, steps: row.steps.map((/** @type {any} */ s) => ({ ...s, kind: 'action', noTo: null })) }
      : row)),
  };
}
