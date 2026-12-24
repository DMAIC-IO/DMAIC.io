/**
 * Outlier test: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { analyze } from '../../../js/modules/outlier-test/domain/analyze.js';
import { flaggedTable, esdStepsTable } from '../../../js/modules/outlier-test/domain/tables.js';
import { checkLinkable } from '../../helpers/row-names.js';

const t = (key) => key;
const PARAMS = {
  alpha: 0.05, side: 'two-sided', tukeyFactor: 1.5, hampelK: 3, zThreshold: 3, modZThreshold: 3.5, esdMaxOutliers: 3,
};
const VALUES = [10.02, 9.98, 10.01, 9.97, 10.03, 10, 9.99, 10.02, 10.01, 9.98, 10, 10.45];
const run = (enabled, values = VALUES) => analyze(values, { ...PARAMS, enabled });

suite('outlier-test linkable tables', () => {
  test('flagged: a column per method, keyed by its id', () => {
    const d = checkLinkable('outlier-test', 'flagged', flaggedTable(VALUES, run(['grubbs', 'tukey-iqr']), t));
    assertDeepEqual(d.columns.map((c) => c.key), ['point', 'value', 'grubbs', 'tukey-iqr', 'count']);
    assertDeepEqual(d.rows, [[12, 10.45, true, true, 2]]);
  });

  test('flagged: switching a method off keeps the keys of the others', () => {
    const d = flaggedTable(VALUES, run(['tukey-iqr']), t);
    assertDeepEqual(d.columns.map((c) => c.key), ['point', 'value', 'tukey-iqr', 'count']);
  });

  test('esdSteps: raw values per step', () => {
    const analysis = run(['generalized-esd']);
    const d = checkLinkable('outlier-test', 'esdSteps', esdStepsTable(analysis, t));
    assertDeepEqual(d.columns.map((c) => c.key), ['step', 'value', 'r', 'lambda', 'reject']);
    const [first] = analysis.results['generalized-esd'].steps;
    assertDeepEqual(d.rows[0], [first.i, first.value, first.R, first.lambda, first.R > first.lambda]);
  });

  test('no table without a result, a flagged point or the ESD method', () => {
    assertEqual(flaggedTable([], null, t), null);
    assertEqual(esdStepsTable(null, t), null);
    assertEqual(flaggedTable([1, 2, 3, 4], run(['tukey-iqr'], [1, 2, 3, 4]), t), null);
    assertEqual(esdStepsTable(run(['grubbs']), t), null);
  });
});
