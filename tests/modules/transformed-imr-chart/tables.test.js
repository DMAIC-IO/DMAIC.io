/**
 * Transformed I-MR chart: the linkable table (domain/tables.js) — keys, raw values, no table
 * without a result.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/transformed-imr-chart/domain/tables.js';
import { State } from '../../../js/modules/transformed-imr-chart/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { setFields } from '../../../js/core/model.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({ value: [1, 2, 4, 8, 4, 2, 1, 3], few: [1, 2, 3], negative: [1, 2, 3, 4, -5, 6] });

const t = (key) => key;
/** @param {any} model @param {any} [src] */
const build = (model, src = SRC) => {
  const table = tables.limits({ model, d: derivedReader(model, src, t), src, t, params: {} });
  return table && checkLinkable('transformed-imr-chart', 'limits', table);
};
const keys = (table) => table.columns.map((c) => c.key);
const model = (column, over = {}) => { const m = new State(); setFields(m, { columnRef: column && ref(column), ...over }); return m; };

suite('transformed-imr-chart linkable tables', () => {
  test('the limits on both scales; λ = 0 is the logarithm', () => {
    const table = build(model('value', { lambdaMode: 'manual', lambdaManual: 0 }));
    assertDeepEqual(keys(table), ['limit', 'transformed', 'original']);
    assertDeepEqual(table.rows.map((r) => r[0]), ['limitUcl', 'limitCl', 'limitLcl']);
    const mean = [1, 2, 4, 8, 4, 2, 1, 3].reduce((s, v) => s + Math.log(v), 0) / 8;
    assertEqual(Math.abs(table.rows[1][1] - mean) < 1e-12, true, `mean of the logarithms: ${table.rows[1][1]}`);
    for (const [, transformed, original] of table.rows) assertEqual(Math.abs(Math.exp(transformed) - original) < 1e-9, true, `${transformed} → ${original}`);
  });

  test('the estimated λ gives limits as well', () => {
    assertEqual(build(model('value')).rows.length, 3);
  });

  test('no column, a removed one, too few or negative values give no table', () => {
    for (const c of [null, 'gone', 'few', 'negative']) assertEqual(build(model(c)), null, String(c));
  });
});
