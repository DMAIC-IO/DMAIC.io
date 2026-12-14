/**
 * GLM regression: chart configs carry role keys on computed series and lines,
 * so legend settings survive recalculated values (viewmodel/charts.js).
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { residualsConfig, qqConfig, cooksConfig, rocConfig } from '../../../js/modules/glm-regression/viewmodel/charts.js';
import scatterChart from '../../../js/widgets/scatter-chart/schema.js';
import { checkValue } from '../../../js/core/model.js';

const t = (k) => k;
const R = {
  n: 4,
  fittedValues: [0.2, 0.4, 0.6, 0.8],
  devianceResiduals: [-1.1, 0.3, 0.5, -0.2],
  _cooks: [0.1, 0.9, 0.2, 0.05],
  _roc: { fpr: [0, 0.5, 1], tpr: [0, 0.75, 1], auc: 0.8 },
};
const seriesKeys = (c) => c.series.map((s) => s.key);
const lineKeys = (c) => (c.moduleRefLines || []).map((l) => l.key);

suite('glm-regression charts — role keys', () => {
  test('residuals: residual series and zero line', () => {
    const c = residualsConfig(R, t);
    assertDeepEqual([seriesKeys(c), lineKeys(c)], [['residuals'], ['l:zero']]);
  });

  test('Q-Q: residual series and reference diagonal', () => {
    assertDeepEqual(seriesKeys(qqConfig(R, t)), ['residuals', 'ref']);
  });

  test('Cook: distance series and the 4/n line, keyed apart from its value', () => {
    const c = cooksConfig(R, t, 'en');
    const other = cooksConfig({ ...R, n: 8 }, t, 'en');
    assertDeepEqual([seriesKeys(c), lineKeys(c), lineKeys(other)], [['cooks'], ['l:cooks'], ['l:cooks']]);
  });

  test('ROC: curve and random classifier', () => {
    assertDeepEqual(seriesKeys(rocConfig(R, t, 'en')), ['roc', 'ref']);
  });

  test('every config passes the scatter-chart widget check', () => {
    for (const c of [residualsConfig(R, t), qqConfig(R, t), cooksConfig(R, t, 'en'), rocConfig(R, t, 'en')]) {
      checkValue(scatterChart.props.config, 'config', JSON.parse(JSON.stringify(c)));
    }
  });
});
