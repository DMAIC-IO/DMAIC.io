/**
 * chart-core `linearTicks`: tick step from the visible range and the axis
 * length in pixels, with an optional user step.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { linearTicks, formatAxisTicks, TICK_SPACING_PX, MAX_STEP_TICKS } from '../../../js/core/chart/chart-core.js';

const pinned = { pinLo: true, pinHi: true };

suite('linearTicks', () => {
  test('constants match the spec', () => {
    assertDeepEqual(TICK_SPACING_PX, { x: 70, y: 40 });
    assertEqual(MAX_STEP_TICKS, 50);
  });

  test('pinned −1.4…0.7 on 150 px gets step 0.5', () => {
    assertDeepEqual(linearTicks(-1.4, 0.7, { lengthPx: 150, spacingPx: 40, ...pinned }).ticks, [-1, -0.5, 0, 0.5]);
  });

  test('taller axis gets step 0.2', () => {
    assertDeepEqual(linearTicks(-1.4, 0.7, { lengthPx: 400, spacingPx: 40, ...pinned }).ticks,
      [-1.4, -1.2, -1, -0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]);
  });

  test('automatic ticks are never denser than 1.5 times the target', () => {
    // Raw step 0.299 rounds down to 0.2; with the ends moved outward 23 px were left.
    for (const [lo, hi] of [[0.01, 2.98], [0.05, 3.02], [1, 1.149], [-7, 62], [0.1, 14.8]]) {
      for (const lengthPx of [200, 300, 400, 600]) {
        const r = linearTicks(lo, hi, { lengthPx, spacingPx: 40 });
        const px = (r.step / (r.max - r.min)) * lengthPx;
        assertTrue(px >= 40 / 1.5 || r.ticks.length <= 4, `${lo}…${hi} on ${lengthPx} px: ${px.toFixed(1)} px, ${r.ticks.length} ticks`);
        assertTrue(r.ticks.length >= 4, `${lo}…${hi} on ${lengthPx} px: ${r.ticks.length} ticks`);
      }
    }
  });

  test('a short axis never goes below 20 px spacing', () => {
    assertDeepEqual(linearTicks(-1.4, 0.7, { lengthPx: 60, spacingPx: 40, ...pinned }).ticks, [-1, 0]);
  });

  test('unpinned sides extend outward to the step', () => {
    const u = linearTicks(3, 97, { lengthPx: 520, spacingPx: 70 });
    assertEqual(u.min, 0);
    assertEqual(u.max, 100);
    assertEqual(u.step, 10);
    assertEqual(u.stepIgnored, false);
  });

  test('user step on a pinned range', () => {
    assertDeepEqual(linearTicks(-1.4, 0.7, { lengthPx: 150, spacingPx: 40, ...pinned, step: 0.5 }).ticks, [-1, -0.5, 0, 0.5]);
  });

  test('user step not dividing the bounds stays inside', () => {
    assertDeepEqual(linearTicks(-1.4, 0.7, { lengthPx: 150, spacingPx: 40, ...pinned, step: 0.3 }).ticks,
      [-1.2, -0.9, -0.6, -0.3, 0, 0.3, 0.6]);
  });

  test('user step extends unpinned sides to multiples', () => {
    const s = linearTicks(-1.37, 0.65, { lengthPx: 150, spacingPx: 40, step: 0.5 });
    assertEqual(s.min, -1.5);
    assertEqual(s.max, 1);
    assertEqual(s.step, 0.5);
    assertEqual(s.stepIgnored, false);
  });

  test('a float step gives clean tick values', () => {
    const r = linearTicks(-1.4, 0.7, { lengthPx: 150, spacingPx: 40, ...pinned, step: 0.1 });
    assertEqual(r.ticks[0], -1.4);
    assertEqual(r.ticks[3], -1.1);
    assertEqual(r.ticks.at(-1), 0.7);
    assertEqual(r.ticks.length, 22);
  });

  test('a step giving more than 50 ticks falls back to automatic', () => {
    const t = linearTicks(-1.4, 0.7, { lengthPx: 150, spacingPx: 40, ...pinned, step: 0.001 });
    assertEqual(t.stepIgnored, 'tooSmall');
    assertDeepEqual(t.ticks, [-1, -0.5, 0, 0.5]);
  });

  test('a non-positive step is ignored silently', () => {
    const t = linearTicks(-1.4, 0.7, { lengthPx: 150, spacingPx: 40, ...pinned, step: 0 });
    assertEqual(t.stepIgnored, false);
    assertDeepEqual(t.ticks, [-1, -0.5, 0, 0.5]);
  });

  test('a step larger than the pinned range falls back to automatic', () => {
    const t = linearTicks(0.1, 0.7, { lengthPx: 300, spacingPx: 40, ...pinned, step: 1 });
    assertEqual(t.stepIgnored, 'tooLarge');
    assertTrue(t.ticks.length >= 2, t.ticks.join(','));
  });

  test('a step larger than the data does not stretch an unpinned axis', () => {
    const t = linearTicks(0, 7, { lengthPx: 300, spacingPx: 40, step: 1000 });
    assertEqual(t.stepIgnored, 'tooLarge');
    assertTrue(t.max < 100, `max ${t.max}`);
  });

  test('a tiny absolute range gets ticks and terminates', () => {
    const t = linearTicks(0, 1e-12, { lengthPx: 300, spacingPx: 40 });
    assertTrue(t.ticks.length >= 2 && t.ticks.length <= 20, t.ticks.join(','));
    assertTrue(t.min <= 0 && t.max >= 1e-12, `${t.min}…${t.max}`);
    assertTrue(new Set(t.ticks).size === t.ticks.length, 'distinct');
  });

  test('a float-noise range terminates with few ticks', () => {
    const t = linearTicks(0.29999999999999993, 0.30000000000000004, { lengthPx: 300, spacingPx: 40 });
    assertTrue(t.ticks.length >= 1 && t.ticks.length <= MAX_STEP_TICKS, String(t.ticks.length));
  });

  test('a pinned float-noise range does not throw', () => {
    const t = linearTicks(1, 1 + 4e-16, { lengthPx: 300, spacingPx: 40, ...pinned });
    assertTrue(Array.isArray(t.ticks), 'ticks');
  });

  test('a tiny user step on a tiny range', () => {
    const t = linearTicks(0, 1e-9, { lengthPx: 300, spacingPx: 40, ...pinned, step: 1e-10 });
    assertEqual(t.stepIgnored, false);
    assertEqual(t.ticks.length, 11);
    assertEqual(t.ticks.at(-1), 1e-9);
  });

  test('a degenerate range still gets ticks', () => {
    const r = linearTicks(5, 5, { lengthPx: 300, spacingPx: 40 });
    assertTrue(r.ticks.length >= 2, r.ticks.join(','));
    assertTrue(r.min < 5 && r.max > 5, `${r.min}…${r.max}`);
  });
});

suite('formatAxisTicks', () => {
  const auto = { dec: null, exp: null };

  test('labels that auto rounding keeps exact stay short', () => {
    assertDeepEqual(formatAxisTicks([-1, -0.5, 0, 0.5], auto, 'de', 0.5), ['-1', '-0,5', '0', '0,5']);
  });

  test('labels auto rounding would falsify get the step decimals on every tick', () => {
    assertDeepEqual(formatAxisTicks([999.5, 1000, 1000.5, 1001], auto, 'de', 0.5),
      ['999,5', '1.000,0', '1.000,5', '1.001,0']);
  });

  test('explicit decimals win', () => {
    assertDeepEqual(formatAxisTicks([1000, 1000.5], { dec: 2, exp: null }, 'de', 0.5), ['1.000,00', '1.000,50']);
  });

  test('without a step the auto labels stay', () => {
    assertDeepEqual(formatAxisTicks([1000.5], auto, 'en', undefined), ['1,001']);
  });
});
