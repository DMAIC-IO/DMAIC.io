/**
 * D.Mike — deep freeze of a stored state (deep-freeze.js)
 *
 * Test aid for the invariant "nobody writes into the cached state"
 * (`StateManager.guardModuleCache`): after `deepFreeze`, an in-place write
 * into the value throws a TypeError at the writing line (ES modules run in
 * strict mode). Only plain objects and arrays are frozen; other objects
 * (Date, Map, typed arrays) are left as they are, structuredClone keeps them.
 */

/** Values already frozen to the leaves: a second call is O(1). @type {WeakSet<object>} */
const frozenDeep = new WeakSet();

/**
 * @param {unknown} v
 * @returns {v is object} true for a plain object or an array
 */
function isContainer(v) {
  if (Array.isArray(v)) return true;
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Freeze a plain object or array and every plain object or array inside it.
 * Other values come back unchanged. O(n) on the first call, O(1) after.
 * @template T
 * @param {T} value
 * @returns {T} the same value
 */
export function deepFreeze(value) {
  if (!isContainer(value) || frozenDeep.has(value)) return value;
  const stack = [value];
  while (stack.length > 0) {
    const node = /** @type {any} */ (stack.pop());
    if (frozenDeep.has(node)) continue;
    frozenDeep.add(node);
    for (const key of Object.keys(node)) {
      const child = node[key];
      if (isContainer(child) && !frozenDeep.has(child)) stack.push(child);
    }
    Object.freeze(node);
  }
  return value;
}
