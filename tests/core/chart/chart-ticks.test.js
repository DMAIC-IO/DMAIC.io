/**
 * chart-core `linearTicks`: tick step from the visible range and the axis
 * length in pixels, with an optional user step.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { linearTicks, TICK_SPACING_PX, MAX_STEP_TICKS } from '../../../js/core/chart/chart-core.js';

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
    assertEqual(t.stepIgnored, true);
    assertDeepEqual(t.ticks, [-1, -0.5, 0, 0.5]);
  });

  test('a non-positive step is ignored silently', () => {
    const t = linearTicks(-1.4, 0.7, { lengthPx: 150, spacingPx: 40, ...pinned, step: 0 });
    assertEqual(t.stepIgnored, false);
    assertDeepEqual(t.ticks, [-1, -0.5, 0, 0.5]);
  });

  test('a degenerate range still gets ticks', () => {
    const r = linearTicks(5, 5, { lengthPx: 300, spacingPx: 40 });
    assertTrue(r.ticks.length >= 2, r.ticks.join(','));
    assertTrue(r.min < 5 && r.max > 5, `${r.min}…${r.max}`);
  });
});
