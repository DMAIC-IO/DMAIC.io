/**
 * Tests for js/core/datagrid/datagrid-formula.js
 * The power operator `^`: binds tighter than * and /, also tighter than a
 * leading minus (-2^2 = -4), and groups from the right (2^3^2 = 2^9).
 */

import { suite, test, assertEqual, assertAlmostEqual } from '../test-utils.js';
import { evaluateFormula } from '../../js/core/datagrid/datagrid-formula.js';

/** Build a minimal grid mock with the surface the formula engine touches. */
function makeGrid(columns) {
  const rowCount = Math.max(0, ...columns.map(c => c.values.length));
  return {
    columns,
    rowCount,
    getColumnByIndex(i) { return columns[i] ?? null; },
  };
}

const grid = () => makeGrid([{ name: 'X', values: [70, 80] }]);

/** Evaluate and return the result, asserting no error. */
function value(formula) {
  const { result, error } = evaluateFormula(formula, grid());
  assertEqual(error, null, formula);
  return result;
}

suite('DataGrid Formula — power operator (^)', () => {
  test('parenthesized base', () => assertAlmostEqual(value('=(1024/1064)^2'), (1024 / 1064) ** 2, 1e-12));
  test('before * and /', () => assertEqual(value('=2*3^2/9'), 2));
  test('before a leading minus', () => assertEqual(value('=-2^2'), -4));
  test('groups from the right', () => assertEqual(value('=2^3^2'), 512));
  test('negative exponent', () => assertEqual(value('=2^-1'), 0.5));
  test('after + and -', () => assertEqual(value('=1+2^2-3'), 2));
  test('cell reference and function', () => assertEqual(value('=C1[2]^2-SQRT(4)^2'), 6396));
  test('user formula with decimal comma', () => {
    const expected = (1024 / 1064) ** 2 - 0.004 * (80 - 70) / 10;
    assertAlmostEqual(value('=(1024/1064)^2-0,004*(C1[2]-70)/10'), expected, 1e-12);
  });
  test('result that is not finite → #NUM!', () => {
    assertEqual(evaluateFormula('=0^-1', grid()).error, '#NUM!');
    assertEqual(evaluateFormula('=(-8)^0,5', grid()).error, '#NUM!');
  });
  test('missing operand → #SYNTAX', () => assertEqual(evaluateFormula('=2^', grid()).error, '#SYNTAX'));
});
