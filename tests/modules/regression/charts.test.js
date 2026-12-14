/**
 * Regression: chart configs carry role keys on computed series and lines;
 * main-effects series are keyed by the factor's column id
 * (viewmodel/charts.js).
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { runRegression } from '../../../js/engines/regression-engine.js';
import {
  scatterConfig, residualsConfig, orderConfig, qqConfig, mainEffectsCells, interactionCells,
} from '../../../js/modules/regression/viewmodel/charts.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze, activeResultOf } from '../../../js/modules/regression/domain/analyze.js';
import { setModelName } from '../../../js/core/model.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import scatterChart from '../../../js/widgets/scatter-chart/schema.js';
import { checkValue } from '../../../js/core/model.js';

setModelName(State, 'regression');

const t = (k) => k;
const X = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const Y = [2.1, 3.0, 4.4, 6.2, 9.5, 13.1, 19.8, 27.5, 41.0, 58.3];
const X2 = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3];
const single = runRegression(X, Y, 'exponential', 0.95);
const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({ x1: X, x2: X2, y: Y });
const poly = (degree) => activeResultOf(analyze(State.fromJSON({
  _schema: { version: '1.0' }, colRefs: [ref('x1'), ref('x2')], yRef: ref('y'), regType: 'polynomial', polyDegree: degree,
}), SRC), null);
const keys = (list) => (list || []).map((s) => s.key);
const valid = (c) => checkValue(scatterChart.props.config, 'config', JSON.parse(JSON.stringify(c)));

suite('regression charts — role keys', () => {
  test('scatter: points, fit and the band edges', () => {
    const c = scatterConfig(single, { showCI: true, showPI: true, t, lang: 'en' });
    assertDeepEqual(keys(c.series), ['values', 'fit', 'ci', 'ci#2', 'pi', 'pi#2']);
    valid(c);
  });

  test('actual vs. fitted: diagonal and points', () => {
    const c = scatterConfig(poly(1), { showCI: false, showPI: false, t, lang: 'en' });
    assertDeepEqual(keys(c.series), ['ref', 'values']);
    valid(c);
  });

  test('residual plots: residual series, zero line; Q-Q with diagonal', () => {
    const res = residualsConfig(single, t);
    const order = orderConfig(single, t);
    assertDeepEqual([keys(res.series), keys(res.moduleRefLines), keys(order.series), keys(order.moduleRefLines)],
      [['residuals'], ['l:zero'], ['residuals'], ['l:zero']]);
    assertDeepEqual(keys(qqConfig(single, t).series), ['ref', 'residuals']);
    for (const c of [res, order, qqConfig(single, t)]) valid(c);
  });

  test('main effects: factor column id on the series, mean line keyed by role', () => {
    const cells = mainEffectsCells(poly(1), t);
    assertDeepEqual(cells.map((c) => keys(c.config.series)), [['x1'], ['x2']]);
    assertDeepEqual(cells.map((c) => keys(c.config.moduleRefLines)), [['l:mean'], ['l:mean']]);
    for (const c of cells) valid(c.config);
  });

  test('interactions: one key per level of the second factor', () => {
    const cells = interactionCells(poly(2), t);
    assertDeepEqual(cells.map((c) => keys(c.config.series)), cells.map(() => ['level-low', 'level-mid', 'level-high']));
    for (const c of cells) valid(c.config);
  });
});
