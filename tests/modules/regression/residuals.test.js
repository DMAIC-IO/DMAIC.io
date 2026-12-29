/**
 * Regression: standardized residuals with leverage — against statsmodels, in
 * the four residual charts, and where they do not apply.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze, activeResultOf } from '../../../js/modules/regression/domain/analyze.js';
import { standardizedResiduals, canStandardize } from '../../../js/modules/regression/domain/residuals.js';
import { residualsConfig, orderConfig, qqConfig, histogramConfig } from '../../../js/modules/regression/viewmodel/charts.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const fixtures = await (await fetch(new URL('../../fixtures/regression/standardized-residuals.fixtures.json', import.meta.url))).json();
const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (/** @type {string} */ k) => k;
const fitOf = (/** @type {any} */ c, more = {}, sheet = {}) => {
  const m = /** @type {any} */ (State.fromJSON({ _schema: { version: '1.0' }, colRefs: Object.keys(c.inputs.columns).map(ref), yRef: ref('y'), ...c.inputs.settings, ...more }));
  return activeResultOf(analyze(m, sheetSource({ ...c.inputs.columns, y: c.inputs.y, ...sheet }, { types: { g: 'text' } })), null);
};
const QUADRATIC = fixtures.test_cases[0];

suite('regression standardized residuals', () => {
  for (const c of fixtures.test_cases) {
    test(`${c.id}: as statsmodels`, () => {
      const own = /** @type {number[]} */ (standardizedResiduals(fitOf(c)));
      assertEqual(own.length, c.expected.standardized.length);
      own.forEach((v, i) => assertClose(v, c.expected.standardized[i], 1e-6, `row ${i + 1}`));
    });
  }

  test('all four charts use them on request, otherwise the plain residuals', () => {
    const r = fitOf(QUADRATIC);
    const std = c => c.map((/** @type {number} */ v) => Number(v.toFixed(6)));
    const expected = std(QUADRATIC.expected.standardized);
    const [res, order, qq] = /** @type {any[]} */ ([residualsConfig, orderConfig, qqConfig].map((f) => f(r, t, 'standardized')));
    const hist = /** @type {any} */ (histogramConfig(r, t, 'standardized'));
    assertDeepEqual(std(res.series[0].y), expected);
    assertDeepEqual(res.series[0].x, r.yHat);
    assertDeepEqual(std(order.series[0].y), expected);
    assertDeepEqual(std(hist.data), expected);
    assertDeepEqual(std(qq.series[1].y), [...expected].sort((a, b) => a - b));
    assertDeepEqual([res.yLabel, order.yLabel, qq.yLabel, hist.xLabel], Array(4).fill('standardizedResiduals'));
    assertDeepEqual(/** @type {any} */ (residualsConfig(r, t)).series[0].y, r.residuals);
    assertEqual(/** @type {any} */ (residualsConfig(r, t)).yLabel, 'residuals');
  });

  test('a row with leverage 1 has none and is left out, the row numbers stay', () => {
    const c = { inputs: { settings: { polyDegree: 1 }, columns: { x: [0, 0, 1, 0, 0] }, y: [1, 2, 9, 3, 1.5] } };
    const r = fitOf(c);
    assertEqual(/** @type {any[]} */ (standardizedResiduals(r))[2], null);
    assertDeepEqual(/** @type {any} */ (orderConfig(r, t, 'standardized')).series[0].x, [1, 2, 4, 5]);
    assertEqual(/** @type {any} */ (qqConfig(r, t, 'standardized')).series[1].y.length, 4);
  });

  test('not for split-plot models (two errors) nor without an error', () => {
    const wp = fitOf(QUADRATIC, { wholePlotRef: ref('wp') }, { wp: QUADRATIC.inputs.y.map((/** @type {any} */ _, /** @type {number} */ i) => i % 3) });
    assertTrue(!canStandardize(wp));
    assertDeepEqual(/** @type {any} */ (residualsConfig(wp, t, 'standardized')).series[0].y, wp.residuals);
    const exact = fitOf({ inputs: { settings: { polyDegree: 1 }, columns: { x: [1, 2, 3, 4] }, y: [2, 4, 6, 8] } });
    assertTrue(!canStandardize({ ...exact, SSE: 0, dfRes: 2 }));
    assertTrue(!canStandardize(null));
  });
});
