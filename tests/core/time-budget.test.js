/**
 * The relative time limit (helpers/time-budget.js), on a clock that the work
 * itself moves: no real time is measured here.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import { assertRelativeTime, relativeTime } from '../helpers/time-budget.js';

/**
 * Work and reference with given times in ms, one per run; the last one repeats.
 * @param {number[]} work @param {number[]} reference
 */
function machine(work, reference) {
  let time = 0;
  const step = (times) => { let i = 0; return () => { time += times[Math.min(i++, times.length - 1)]; }; };
  return { run: step(work), opts: { now: () => time, reference: step(reference) } };
}

suite('time budget relative to a reference work', () => {
  test('a slow or busy machine stretches both, the ratio stays', () => {
    for (const factor of [1, 4, 20]) {
      const { run, opts } = machine([40 * factor], [5 * factor]);
      assertEqual(relativeTime(run, opts).ratio, 8);
    }
  });

  test('a slower implementation fails, on an idle and on a busy machine', () => {
    for (const factor of [1, 4]) {
      const { run, opts } = machine([80 * factor], [5 * factor]);
      assertThrows(() => assertRelativeTime('sort', 10, run, opts), /^sort too slow: 16\.0 × the reference work, allowed 10/);
    }
  });

  test('a disturbed run of the work does not fail a fast one', () => {
    const { run, opts } = machine([400, 300, 40], [5]);
    assertRelativeTime('sort', 10, run, opts);
  });

  test('disturbed runs of the reference do not excuse a slow one', () => {
    const { run, opts } = machine([80], [50, 5, 50]);
    assertThrows(() => assertRelativeTime('sort', 10, run, opts), /too slow/);
  });

  test('stops at the first round within the limit; every round gets a new input', () => {
    const { run, opts } = machine([400, 40], [5]);
    const inputs = [];
    let made = 0;
    assertRelativeTime('sort', 10, (input) => { inputs.push(input); run(); }, { ...opts, prepare: () => ++made });
    assertDeepEqual(inputs, [1, 2]);
  });
});
