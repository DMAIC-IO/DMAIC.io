/**
 * D.Mike — Widget bar-chart: the config schema for `groups[].colors`.
 * DOM-free half of bar-chart.test.js; the drawn SVG needs a document and
 * stays in the browser bridge.
 */
import { suite, test, assertDeepEqual, assertThrows } from '../test-utils.js';
import { checkValue } from '../../js/core/model.js';
import barChart from '../../js/widgets/bar-chart/schema.js';

suite('bar-chart: colors je Balken', () => {
  const cfg = {
    categories: ['A', 'B', 'C'],
    groups: [{ name: 'SS', values: [3, 2, 1], colors: ['rgb(255, 0, 0)', 'rgb(0, 128, 0)', 'rgb(0, 0, 255)'] }],
    showLegend: false,
  };

  test('Schema nimmt eine Liste von Farbtexten an', () => {
    assertDeepEqual(checkValue(barChart.props.config, 'c', cfg), cfg);
  });

  test('Schema lehnt Nicht-Texte in colors ab', () => {
    assertThrows(() => checkValue(barChart.props.config, 'c', { groups: [{ name: 'g', values: [1], colors: [1] }] }), /colors/);
  });
});
