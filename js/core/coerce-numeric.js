/**
 * D.Mike — Plain cell → number coercion (coerce-numeric.js)
 *
 * For readers that want "a number or nothing". Unlike `parseNumeric` of the
 * datagrid it does not accept a decimal comma; modules with type-aware
 * coercion (date, time) keep their own variant.
 */

/**
 * Plain, type-agnostic cell→number coercion.
 * empty / whitespace-only / null / non-finite → null; numeric strings are parsed.
 * @param {*} val
 * @returns {number|null}
 */
export function coerceNumeric(val) {
  if (val == null || val === '') return null;
  if (typeof val === 'number' && !isNaN(val)) return val;
  // Number(' ') is 0 — a blanked cell must not become a measurement.
  if (typeof val === 'string' && val.trim() === '') return null;
  const n = Number(val);
  return isFinite(n) ? n : null;
}
