/**
 * D.Mike — copy and compare a saved state (plain-state.js)
 *
 * Module states are plain data, and the ones of large worksheets hold millions
 * of cells. `cloneState` and `sameState` walk them directly, which costs a
 * fraction of `structuredClone` and of comparing two JSON texts.
 *
 * Pure: no DOM, no storage.
 */

/** Deeper than any state; a cycle gets here. */
const MAX_DEPTH = 200;

/** Thrown inside `copy` when a value needs `structuredClone`. */
const NOT_PLAIN = Symbol('not plain');

/** @param {any} v @returns {boolean} an ordinary array or object, or an object without a prototype */
function isPlain(v) {
  const proto = Object.getPrototypeOf(v);
  return Array.isArray(v) ? proto === Array.prototype : proto === Object.prototype || proto === null;
}

/** @param {unknown} v @returns {boolean} */
function isValue(v) {
  const t = typeof v;
  return v === null || (t !== 'object' && t !== 'function' && t !== 'symbol');
}

/** @param {any} v @param {number} depth @returns {any} */
function copy(v, depth) {
  if (isValue(v)) return v;
  if (typeof v !== 'object' || depth > MAX_DEPTH || !isPlain(v)) throw NOT_PLAIN;
  if (Array.isArray(v)) {
    // Every cell is looked at: one object far down makes `slice` share it.
    let i = 0;
    while (i < v.length && isValue(v[i])) i++;
    if (i === v.length) return v.slice();
    const out = new Array(v.length);
    for (let k = 0; k < v.length; k++) if (k in v) out[k] = copy(v[k], depth + 1);
    return out;
  }
  /** @type {Record<string, any>} */
  const out = {};
  for (const key of Object.keys(v)) {
    if (key === '__proto__') throw NOT_PLAIN;
    out[key] = copy(v[key], depth + 1);
  }
  return out;
}

/**
 * An independent copy of a state, like `structuredClone(state)`. Reactive
 * proxies around plain data are unwrapped; anything that is not plain data (Date,
 * Map, a class instance, a cycle, a function) goes to `structuredClone`, with
 * its result and its errors. An object that occurs twice is copied twice.
 * @template T
 * @param {T} state
 * @returns {T}
 * @throws {DOMException} `DataCloneError` as thrown by `structuredClone`
 */
export function cloneState(state) {
  try {
    return copy(state, 0);
  } catch (err) {
    if (err !== NOT_PLAIN) throw err;
    return structuredClone(state);
  }
}

/** What JSON writes for a value in a list. @param {any} v @returns {any} */
const asCell = (v) => (v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? null : v);

/** @param {any} v @returns {boolean} JSON writes the value itself, not what its `toJSON` returns or its class hides */
const isWalkable = (v) => isPlain(v) && typeof v.toJSON !== 'function';

/** @param {any} a @param {any} b @param {number} depth @returns {boolean} */
function same(a, b, depth) {
  const x = asCell(a);
  const y = asCell(b);
  if (isValue(x) && isValue(y)) {
    if (typeof x === 'bigint' || typeof y === 'bigint') throw NOT_PLAIN; // JSON cannot express it
    return x === y;
  }
  if (depth > MAX_DEPTH) throw NOT_PLAIN;
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null || !isWalkable(x) || !isWalkable(y)) {
    return JSON.stringify([x]) === JSON.stringify([y]);
  }
  if (Array.isArray(x) !== Array.isArray(y)) return false;
  if (Array.isArray(x)) {
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) {
      const p = x[i];
      const q = y[i];
      // Equal texts, numbers and booleans need no further look.
      if (p === q && typeof p !== 'object' && typeof p !== 'bigint') continue;
      if (!same(p, q, depth + 1)) return false;
    }
    return true;
  }
  const written = (/** @type {any} */ o) => Object.keys(o)
    .filter((k) => o[k] !== undefined && typeof o[k] !== 'function' && typeof o[k] !== 'symbol');
  const keys = written(x);
  const others = written(y);
  return keys.length === others.length && keys.every((k, i) => k === others[i] && same(x[k], y[k], depth + 1));
}

/**
 * Whether two states have the same JSON text, without writing it. So `NaN`,
 * `Infinity`, `undefined` and a hole in a list count as `null`, -0 as 0, a key
 * with the value `undefined` as absent, a Date as its text, and the same keys in
 * another order as a difference. States JSON cannot express (a cycle, a BigInt)
 * are never the same.
 * @param {any} a @param {any} b
 * @returns {boolean}
 */
export function sameState(a, b) {
  try { return same(a, b, 0); } catch { return false; }
}
