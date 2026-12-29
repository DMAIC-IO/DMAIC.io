/**
 * Unit tests — plain cell → number coercion (js/core/coerce-numeric.js)
 */
import { suite, test, assertEqual } from '../test-utils.js';
import { coerceNumeric } from '../../js/core/coerce-numeric.js';

suite('coerceNumeric', () => {
  test('finite numbers pass through', () => {
    assertEqual(coerceNumeric(7), 7);
    assertEqual(coerceNumeric(0), 0);
    assertEqual(coerceNumeric(-3.5), -3.5);
  });

  test('numeric strings are parsed', () => {
    assertEqual(coerceNumeric('3.5'), 3.5);
    assertEqual(coerceNumeric('42'), 42);
    assertEqual(coerceNumeric('  10  '), 10); // Number() trims
  });

  test('empty / null / undefined → null', () => {
    assertEqual(coerceNumeric(''), null);
    assertEqual(coerceNumeric(null), null);
    assertEqual(coerceNumeric(undefined), null);
  });

  test('whitespace-only strings → null, not 0', () => {
    assertEqual(coerceNumeric(' '), null);
    assertEqual(coerceNumeric('\t'), null);
    assertEqual(coerceNumeric(' \n '), null);
  });

  test('non-numeric strings → null', () => {
    assertEqual(coerceNumeric('abc'), null);
    assertEqual(coerceNumeric('1,5'), null); // comma decimals NOT parsed
  });

  test('NaN number → null', () => {
    assertEqual(coerceNumeric(NaN), null);
  });

  test('±Infinity passes through (number, not NaN) — matches legacy toNumeric', () => {
    // A genuine Infinity value is `typeof number` and not NaN, so it falls
    // through the fast-path unchanged. This pins the byte-identical behaviour
    // of the original glm/correlation coercion (no consumer feeds Infinity in
    // practice, but the contract must not silently change).
    assertEqual(coerceNumeric(Infinity), Infinity);
    assertEqual(coerceNumeric(-Infinity), -Infinity);
  });

  test('the string "Infinity" → null (Number() yields a non-finite)', () => {
    assertEqual(coerceNumeric('Infinity'), null);
  });
});
