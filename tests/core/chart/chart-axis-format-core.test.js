/**
 * chart-core axis format helpers: scale factory (linear / log10), log ticks,
 * tick formatting with decimals and a power-of-ten exponent, ×10ⁿ marker.
 */
import { suite, test, assertEqual, assertClose, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { makeScale, generateLogTicks, formatAxisTick, exponentMarker } from '../../../js/core/chart/chart-core.js';

suite('chart-core axis format', () => {
  test('makeScale log10 maps powers of ten evenly, NaN for v <= 0', () => {
    const s = makeScale('log10', 1, 1000, 0, 300);
    assertClose(s.map(10), 100, 1e-9);
    assertClose(s.map(1000), 300, 1e-9);
    assertTrue(Number.isNaN(s.map(0)), 'map(0) is NaN');
    assertTrue(Number.isNaN(s.map(-5)), 'map(-5) is NaN');
    assertClose(s.invert(200), 100, 1e-9);
  });

  test('makeScale linear maps and inverts', () => {
    const s = makeScale('linear', 0, 10, 0, 100);
    assertClose(s.map(5), 50, 1e-12);
    assertClose(s.invert(50), 5, 1e-12);
  });

  test('generateLogTicks spans decades 1…1e6', () => {
    const t = generateLogTicks(1, 1e6);
    assertDeepEqual(t.ticks, [1, 10, 100, 1e3, 1e4, 1e5, 1e6]);
    assertEqual(t.min, 1);
    assertEqual(t.max, 1e6);
  });

  test('generateLogTicks adds 2 and 5 multiples below two decades', () => {
    const t = generateLogTicks(3, 40);
    assertDeepEqual(t.ticks, [1, 2, 5, 10, 20, 50, 100]);
    assertEqual(t.min, 1);
    assertEqual(t.max, 100);
  });

  test('generateLogTicks on a constant value spans one decade', () => {
    const t = generateLogTicks(5, 5);
    assertEqual(t.min, 1);
    assertEqual(t.max, 10);
  });

  test('formatAxisTick combines exponent and decimals per locale', () => {
    assertEqual(formatAxisTick(2.5e6, { dec: 2, exp: 6 }, 'de'), '2,50');
    assertEqual(formatAxisTick(2.5e6, { dec: 2, exp: 6 }, 'en'), '2.50');
  });

  test('formatAxisTick removes floating noise from a negative exponent', () => {
    assertEqual(formatAxisTick(3e-6, { dec: null, exp: -6 }, 'de'), '3');
  });

  test('formatAxisTick without exponent keeps the plain value', () => {
    assertEqual(formatAxisTick(1000, { dec: null, exp: null }, 'de'), '1.000');
  });

  test('exponentMarker uses Unicode superscripts', () => {
    assertEqual(exponentMarker(6), '×10⁶');
    assertEqual(exponentMarker(-6), '×10⁻⁶');
    assertEqual(exponentMarker(12), '×10¹²');
  });
});
