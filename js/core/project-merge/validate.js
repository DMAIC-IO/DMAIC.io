import { sameState } from '../plain-state.js';
import { requireForm } from '../validate.js';

/**
 * Compare actual saved values. Object key order carries no content meaning.
 * Own keys and array slots must still be present on both sides.
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
export function sameContentValue(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a === 'number' && (!Number.isFinite(a) || !Number.isFinite(b))) return Object.is(a, b);
  if (typeof a !== 'object') return sameState(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const present = Object.hasOwn(a, i);
      if (present !== Object.hasOwn(b, i) || (present && !sameContentValue(a[i], b[i]))) return false;
    }
    return true;
  }
  const proto = Object.getPrototypeOf(a);
  const otherProto = Object.getPrototypeOf(b);
  if (![null, Object.prototype].includes(proto) || ![null, Object.prototype].includes(otherProto)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && sameContentValue(a[key], b[key]));
}

/**
 * Check content with the Model loader and reject any default or conversion it
 * would introduce into the saved content.
 * @param {any} Model
 * @param {Record<string, any>} value
 * @param {any} [context]
 * @returns {{ok:true}|{ok:false, paths:string[][], invariant?:string, error:Error}}
 */
export function validateCandidate(Model, value, context) {
  const { fields, invariants } = Model.schema;
  const names = Object.keys(fields);
  let normalized;
  try {
    normalized = Model.fromJSON(value, { context, repair: false }).toJSON();
  } catch (thrown) {
    const error = thrown instanceof Error ? thrown : new Error(String(thrown));
    const { invariant, param } = /** @type {Error & {invariant?:string, param?:string}} */ (error);
    if (invariant && Object.hasOwn(invariants, invariant)) {
      const paths = invariants[invariant].fields.filter(name => Object.hasOwn(fields, name)).map(name => [name]);
      return { ok: false, paths, invariant, error };
    }
    const affected = param !== undefined && Object.hasOwn(fields, param) ? [param] : names;
    return { ok: false, paths: affected.map(name => [name]), error };
  }

  const changed = names.filter(name => !Object.hasOwn(value, name)
    || !Object.hasOwn(normalized, name) || !sameContentValue(value[name], normalized[name]));
  if (changed.length === 0) return { ok: true };
  try {
    requireForm(changed[0], value[changed[0]], false, 'the canonical saved model value');
  } catch (error) {
    return { ok: false, paths: changed.map(name => [name]), error };
  }
  throw new Error('unreachable');
}
