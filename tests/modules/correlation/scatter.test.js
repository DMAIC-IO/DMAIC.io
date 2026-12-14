/**
 * Correlation: the pair scatter carries role keys on its points and its
 * regression line (viewmodel/present.js).
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { scatterConfig } from '../../../js/modules/correlation/viewmodel/present.js';
import scatterChart from '../../../js/widgets/scatter-chart/schema.js';
import { checkValue } from '../../../js/core/model.js';

suite('correlation scatter — role keys', () => {
  test('points and regression line keyed by role, not by their names', () => {
    const c = scatterConfig([1, 2, 3, 4], [2, 4, 5, 8], { xLabel: 'A', yLabel: 'B', showLegend: true, dataName: 'Data', lineName: 'Line' });
    assertDeepEqual(c.series.map((s) => s.key), ['values', 'fit']);
    checkValue(scatterChart.props.config, 'config', JSON.parse(JSON.stringify(c)));
  });
});
