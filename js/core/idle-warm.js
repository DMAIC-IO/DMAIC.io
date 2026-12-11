/**
 * D.Mike — Idle warm-up helpers (idle-warm.js)
 *
 * Shared by the prefetches that run after boot (ModuleResources,
 * ExamplesRegistry): start on idle, then load a list with a concurrency cap,
 * ignoring failures — the consumer loads a failed item again on demand.
 */

/**
 * Run `fn` when the browser is idle (at the latest after 2 s); without
 * requestIdleCallback on the next task.
 * @param {() => void} fn
 */
export function onIdle(fn) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 2000 });
  else setTimeout(fn, 0);
}

/**
 * Run `load` for every item, at most `concurrency` at once; failures ignored.
 * @template T
 * @param {T[]} items
 * @param {(item: T) => Promise<unknown>} load
 * @param {number} concurrency
 * @returns {Promise<void>} settles when every item settled
 */
export async function warmEach(items, load, concurrency) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) {
      try { await load(queue.shift()); } catch { /* the consumer retries */ }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
}
