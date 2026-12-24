/**
 * D.Mike — Widget interval-stack-chart: schema, registry and editor keys.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { checkValue } from '../../js/core/model.js';
import intervalStackChart from '../../js/widgets/interval-stack-chart/schema.js';
import { WIDGET_SCHEMAS } from '../../js/widgets/schemas.js';

suite('interval-stack-chart: schema', () => {
  test('is registered in WIDGET_SCHEMAS for the interval-stack type', () => {
    assertEqual(WIDGET_SCHEMAS['interval-stack-chart'], intervalStackChart);
    assertEqual(intervalStackChart.chartType, 'interval-stack');
  });

  test('config accepts rows, band, reference and mark; rejects unknown keys', () => {
    const cfg = {
      xDomain: [-3, 3], reference: { value: 0, label: '0' }, band: { lo: -1, hi: null },
      rows: [{ label: 'Oven 1', segments: [{ lo: -0.5, hi: 0.5, hit: true, mark: 0.1, kind: 't' }] }],
      legend: [{ kind: 't', label: 'CI' }], xLabel: 'Δ',
    };
    assertDeepEqual(checkValue(intervalStackChart.props.config, 'c', cfg), cfg);
    assertThrows(() => checkValue(intervalStackChart.props.config, 'c', { nope: 1 }), /unknown c key "nope"/);
  });

  test('xLabel is an editable key', () => {
    assertTrue(intervalStackChart.editable.base.includes('xLabel'));
  });
});
