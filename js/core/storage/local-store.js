/**
 * D.Mike — localStorage access that never takes the app down (local-store.js)
 *
 * Reading may throw (storage blocked by the browser), writing may throw
 * (storage full). Callers get a plain answer instead and decide what it means.
 */

/**
 * @param {string} key
 * @returns {string|null} null also when the storage cannot be read
 */
export function readItem(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/**
 * @param {string} key
 * @param {string} value
 * @returns {boolean} whether the value was stored
 */
export function writeItem(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

/** @param {string} key */
export function removeItem(key) {
  try { localStorage.removeItem(key); } catch { /* blocked storage holds nothing to remove */ }
}

/** @returns {string[]} all stored keys, [] when the storage cannot be read */
export function storageKeys() {
  try { return Object.keys(localStorage); } catch { return []; }
}

/**
 * Write several keys, all or none. A value of null removes the key.
 * @param {Array<[string, string|null]>} entries
 * @returns {() => void} puts back what the keys held before, except where
 *   another tab has written since
 * @throws the storage error, after everything written so far was put back
 */
export function writeAll(entries) {
  /** @type {Array<[string, string|null, string|null]>} key, old value, new value */
  const before = [];
  // Only keys that were really written are touched: if not even the first
  // write works, putting a value back would not work either.
  const undo = () => {
    const own = before.filter(([key, , value]) => localStorage.getItem(key) === value);
    for (const [key] of own) localStorage.removeItem(key); // free the space first
    for (const [key, old] of own) if (old !== null) localStorage.setItem(key, old);
  };
  try {
    for (const [key, value] of entries) {
      const old = localStorage.getItem(key);
      if (old === value) continue;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      before.push([key, old, value]);
    }
  } catch (err) {
    undo();
    throw err;
  }
  return undo;
}

/**
 * Construct the browser slot for project-scoped, non-exported metadata.
 * @param {string} prefix project storage prefix
 * @param {string} name
 * @returns {string|null}
 */
export function projectMetadataKey(prefix, name) {
  if (typeof name !== 'string' || name.trim().length === 0) return null;
  try { return `${prefix}localMeta:${encodeURIComponent(name)}`; } catch { return null; }
}

/**
 * Parse the saved route for a project, including routes from older builds.
 * @param {string} prefix project storage prefix
 * @returns {import('./storage-adapter.js').LastRoute|null}
 */
export function readProjectRoute(prefix) {
  let value;
  try { value = JSON.parse(readItem(`${prefix}lastRoute`) ?? 'null'); } catch { return null; }
  if (typeof value?.phaseId !== 'string') return null;
  if (value.kind === 'phase') return { kind: 'phase', phaseId: value.phaseId };
  if (value.kind === 'module' && typeof value.instanceId === 'string') {
    return { kind: 'module', instanceId: value.instanceId, phaseId: value.phaseId };
  }
  return null;
}

/**
 * Save the project's browser-local route.
 * @param {string} prefix project storage prefix
 * @param {import('./storage-adapter.js').LastRoute} route
 */
export function writeProjectRoute(prefix, route) {
  const { kind, phaseId } = route;
  const value = kind === 'module' ? { kind, phaseId, instanceId: route.instanceId } : { kind, phaseId };
  writeItem(`${prefix}lastRoute`, JSON.stringify(value));
}
