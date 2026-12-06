/**
 * D.Mike — Widget histogram-chart: the config schema for normalCurveColor.
 * DOM-free half of histogram-chart.test.js; the drawn SVG needs a document and
 * stays in the browser bridge.
 */
import { suite, test, assertDeepEqual, assertTrue } from '../test-utils.js';
import { checkValue } from '../../js/core/model.js';
import histogramChart from '../../js/widgets/histogram-chart/schema.js';

suite('histogram-chart: normalCurveColor', () => {
  test('Schema nimmt normalCurveColor an', () => {
    const cfg = { data: [1, 2, 3], showNormalCurve: true, normalCurveColor: 'var(--color-info)' };
    assertDeepEqual(checkValue(histogramChart.props.config, 'c', cfg), cfg);
  });

  test('normalCurveColor ist editierbar (der Diagramm-Editor schreibt ihn)', () => {
    assertTrue(histogramChart.editable.base.includes('normalCurveColor'));
    assertDeepEqual(checkValue(histogramChart.edits(), 'e', { normalCurveColor: '#654321' }), { normalCurveColor: '#654321' });
  });
});
