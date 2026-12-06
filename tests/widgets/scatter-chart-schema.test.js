/**
 * D.Mike — Widget scatter-chart: the config schema for xDec/yDec and connectLine.foreground.
 * DOM-free half of scatter-chart.test.js; the drawn SVG needs a document and
 * stays in the browser bridge.
 */
import { suite, test, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { checkValue } from '../../js/core/model.js';
import scatterChart from '../../js/widgets/scatter-chart/schema.js';

suite('scatter-chart: xDec/yDec', () => {
  test('Schema nimmt ganze Zahlen ab 0 und null an', () => {
    for (const cfg of [{ xDec: 0, yDec: 0 }, { xDec: 2, yDec: null }, {}]) {
      assertDeepEqual(checkValue(scatterChart.props.config, 'c', cfg), cfg);
    }
  });

  test('Schema lehnt negative und gebrochene Stellenzahlen ab', () => {
    assertThrows(() => checkValue(scatterChart.props.config, 'c', { yDec: -1 }), /yDec/);
    assertThrows(() => checkValue(scatterChart.props.config, 'c', { xDec: 1.5 }), /xDec/);
  });

  test('xDec/yDec sind nicht editierbar (die Altform speicherte sie nicht)', () => {
    assertTrue(!scatterChart.editable.base.includes('xDec'));
    assertTrue(!scatterChart.editable.base.includes('yDec'));
    assertThrows(() => checkValue(scatterChart.edits(), 'e', { yDec: 0 }), /yDec/);
  });
});

suite('scatter-chart: connectLine.foreground', () => {
  const cfg = {
    series: [
      { name: 'P', x: [1, 2, 3, 4], y: [1, 3, 2, 4], markerSize: 4 },
      { name: 'L', x: [1, 4], y: [1, 4], markerSize: 0, connectLine: { show: true, dash: 'solid', width: 2, color: 'red', foreground: true } },
    ],
  };

  test('Schema nimmt foreground: true an', () => {
    assertDeepEqual(checkValue(scatterChart.props.config, 'c', cfg), cfg);
  });

  test('Schema lehnt foreground als Nicht-Wahrheitswert ab', () => {
    const bad = { series: [{ name: 'L', x: [1], y: [1], connectLine: { show: true, foreground: 'ja' } }] };
    assertThrows(() => checkValue(scatterChart.props.config, 'c', bad), /foreground/);
  });
});
