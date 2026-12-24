/** Brainwriting: the timer of a round against a given clock. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { clockText, freshTimer, leftMs, pause, ROUND_MS, start } from '../../../js/modules/brainwriting/domain/timer.js';

suite('Brainwriting — timer', () => {
  test('a fresh timer stands at five minutes and does not run', () => {
    const t = freshTimer();
    assertDeepEqual([leftMs(t, 1000), leftMs(t, 9000), t.endsAt], [ROUND_MS, ROUND_MS, null]);
    assertEqual(ROUND_MS, 300000);
  });

  test('it counts against the clock, also over a gap, and stops at zero', () => {
    const t = start(freshTimer(), 1000);
    assertEqual(leftMs(t, 61000), ROUND_MS - 60000);
    assertEqual(leftMs(t, 1000 + ROUND_MS + 5000), 0);
  });

  test('a pause keeps the rest, a start goes on from there', () => {
    const paused = pause(start(freshTimer(), 0), 100000);
    assertDeepEqual([paused.endsAt, leftMs(paused, 999999)], [null, 200000]);
    assertEqual(leftMs(start(paused, 500000), 550000), 150000);
  });

  test('a start after the end begins with the full time', () => {
    const over = pause(start(freshTimer(), 0), ROUND_MS + 1);
    assertEqual(leftMs(start(over, 0), 0), ROUND_MS);
  });

  test('the text shows minutes and seconds and reaches 0:00 only at the end', () => {
    assertDeepEqual([ROUND_MS, 299001, 61000, 9000, 1, 0].map(clockText), ['5:00', '5:00', '1:01', '0:09', '0:01', '0:00']);
  });
});
