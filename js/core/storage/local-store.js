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

/** @returns {string[]} all stored keys, [] when the storage cannot be read */
export function storageKeys() {
  try { return Object.keys(localStorage); } catch { return []; }
}

/**
 * Write several keys, all or none. A value of null removes the key.
 * @param {Array<[string, string|null]>} entries
 * @returns {() => void} puts back what the keys held before
 * @throws the storage error, after everything written so far was put back
 */
export function writeAll(entries) {
  /** @type {Array<[string, string|null]>} */
  const before = [];
  // Only keys that were really written are touched: if not even the first
  // write works, putting a value back would not work either.
  const undo = () => {
    for (const [key] of before) localStorage.removeItem(key); // free the space first
    for (const [key, value] of before) if (value !== null) localStorage.setItem(key, value);
  };
  try {
    for (const [key, value] of entries) {
      const old = localStorage.getItem(key);
      if (old === value) continue;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      before.push([key, old]);
    }
  } catch (err) {
    undo();
    throw err;
  }
  return undo;
}
