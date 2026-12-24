/**
 * Time limits that hold on a busy machine (helpers/time-budget.js)
 *
 * A limit in milliseconds fails when the machine is busy or slow, not only when
 * the code got worse. So the time is compared with a fixed piece of work that
 * runs in turn with it: load and a slow machine stretch both, a slower
 * implementation only one. The best time of each counts, because a disturbance
 * can only add time.
 */
import { assertTrue } from '../test-utils.js';

/** Keys of the reference work. */
const KEYS = Array.from({ length: 30000 }, (_, i) => (i * 7919) % 30000);
/** Reference runs before the first measurement: warm up and find the best time. */
const WARM_UP = 8;

/** Sorting, allocation and floating point math, a few milliseconds. @returns {number} */
function referenceWork() {
  const order = KEYS.map((_, i) => i).sort((a, b) => KEYS[a] - KEYS[b]);
  let sum = 0;
  for (const i of order) sum += Math.log(1 + KEYS[i]) * Math.sqrt(i);
  return sum;
}

/** @param {() => unknown} work @param {() => number} now @returns {number} milliseconds */
function timeOf(work, now) {
  const start = now();
  work();
  return now() - start;
}

/**
 * Measure `run` in units of the reference work.
 * @template T
 * @param {(input: T) => unknown} run the work to measure
 * @param {{ prepare?: () => T, limit?: number, rounds?: number, now?: () => number, reference?: () => unknown }} [opts]
 *   `prepare` makes the input of each round, outside the measured time; measuring stops once the ratio is
 *   within `limit`; `now` and `reference` are replaced only by the tests of this helper
 * @returns {{ ratio: number, ms: number, referenceMs: number }}
 */
export function relativeTime(run, { prepare, limit = 0, rounds = 15, now = () => performance.now(), reference = referenceWork } = {}) {
  let referenceMs = Infinity;
  let ms = Infinity;
  for (let i = 0; i < WARM_UP; i++) referenceMs = Math.min(referenceMs, timeOf(reference, now));
  for (let i = 0; i < rounds && !(ms / referenceMs <= limit); i++) {
    const input = /** @type {T} */ (prepare?.());
    ms = Math.min(ms, timeOf(() => run(input), now));
    referenceMs = Math.min(referenceMs, timeOf(reference, now));
  }
  return { ratio: ms / referenceMs, ms, referenceMs };
}

/**
 * Assert that `run` takes at most `limit` times as long as the reference work.
 * @template T
 * @param {string} name what is measured, for the message
 * @param {number} limit
 * @param {(input: T) => unknown} run
 * @param {Parameters<typeof relativeTime<T>>[1]} [opts]
 */
export function assertRelativeTime(name, limit, run, opts = {}) {
  const { ratio, ms, referenceMs } = relativeTime(run, { ...opts, limit });
  assertTrue(ratio <= limit,
    `${name} too slow: ${ratio.toFixed(1)} × the reference work, allowed ${limit} (${ms.toFixed(1)} ms, reference ${referenceMs.toFixed(1)} ms)`);
}
