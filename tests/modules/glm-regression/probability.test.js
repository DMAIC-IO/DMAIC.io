/**
 * GLM regression: event probability per X (domain/probability.js) against
 * statsmodels, and the chart cells built from it (viewmodel/charts.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertAlmostEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/glm-regression/domain/model.js';
import { analyze } from '../../../js/modules/glm-regression/domain/analyze.js';
import { probabilityOf } from '../../../js/modules/glm-regression/domain/probability.js';
import { probabilityCells } from '../../../js/modules/glm-regression/viewmodel/charts.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { checkValue } from '../../../js/core/model.js';
import scatterChart from '../../../js/widgets/scatter-chart/schema.js';
import { storedSource } from '../../helpers/stored-source.js';

const { test_cases: CASES } = await (await fetch(new URL('../../fixtures/glm/glm-probability.fixtures.json', import.meta.url))).json();
const CTX = { cycle: 'dmaic', confidenceLevel: 95, power: 80 };
const t = (k, p) => (p ? `${k}:${JSON.stringify(p)}` : k);
const ref = (columnId) => ({ instanceId: 'ws', sheetId: 'sh', columnId });

/** The analysis of named columns. */
function fitted({ columns, y, weights = null, confLevel = 0.95 }, rest = {}) {
  const cols = Object.entries(columns).map(([name, values]) => ({ id: name, name, type: typeof values[0] === 'string' ? 'text' : 'numeric', values }));
  cols.push({ id: 'y', name: 'Defect', type: 'numeric', values: y });
  if (weights) cols.push({ id: 'n', name: 'Trials', type: 'numeric', values: weights });
  const src = storedSource({ ws: { sheets: [{ id: 'sh', name: 'S', state: { columns: cols } }] } });
  const m = State.fromJSON({
    _schema: { version: '1.0' }, colRefs: Object.keys(columns).map(ref), yRef: ref('y'), trialsRef: weights ? ref('n') : null,
    method: 'binomial', confLevel, alpha: 1 - confLevel, ...rest,
  }, { context: CTX });
  return { m, src, a: analyze(m, src) };
}
const byId = (id) => CASES.find((c) => c.id === id);
const close = (got, want, what) => assertAlmostEqual(got, want, 1e-6, what);

suite('glm-regression — event probability against statsmodels', () => {
  for (const c of CASES) {
    test(c.id, () => {
      const { a } = fitted(c.inputs);
      const result = probabilityOf(a, Object.fromEntries(c.expected.panels.map((p) => [p.name, p.rows.map((r) => r.at)])));
      close(result.eventRate, c.expected.eventRate, 'event rate');
      assertDeepEqual(result.panels.map((p) => p.name), c.expected.panels.map((p) => p.name));
      c.expected.panels.forEach((want, i) => {
        const got = result.panels[i];
        want.rows.forEach((row, k) => {
          assertEqual((got.levels ?? got.x)[k], row.at);
          close(got.p[k], row.p, `${want.name} ${row.at} p`);
          close(got.lower[k], row.lower, `${want.name} ${row.at} lower`);
          close(got.upper[k], row.upper, `${want.name} ${row.at} upper`);
        });
      });
    });
  }
});

suite('glm-regression — event probability', () => {
  test('grouped and expanded data give the same curve and points', () => {
    const { inputs } = byId('mixed-with-trials');
    const long = { columns: { Temp: [], Shift: [] }, y: [] };
    inputs.weights.forEach((n, i) => {
      const events = Math.round(inputs.y[i] * n);
      for (let k = 0; k < n; k++) {
        long.columns.Temp.push(inputs.columns.Temp[i]);
        long.columns.Shift.push(inputs.columns.Shift[i]);
        long.y.push(k < events ? 1 : 0);
      }
    });
    const grouped = probabilityOf(fitted(inputs).a);
    const expanded = probabilityOf(fitted(long).a);
    close(expanded.eventRate, grouped.eventRate, 'event rate');
    grouped.panels.forEach((p, i) => p.p.forEach((v, k) => close(expanded.panels[i].p[k], v, `${p.name} ${k}`)));
  });

  test('a curve covers the range of the data', () => {
    const [p] = probabilityOf(fitted(byId('grouped-single-x').inputs).a).panels;
    assertEqual(p.x.length, 101);
    assertDeepEqual([p.x[0], p.x[100]], [1, 8]);
  });

  test('observed proportions: one per distinct X, events over trials', () => {
    const a = fitted({ columns: { X: [1, 1, 2, 2, 3, 3, 3, 4] }, y: [0, 0, 0, 1, 1, 0, 1, 1] }).a;
    assertDeepEqual(probabilityOf(a).panels[0].observed, { x: [1, 2, 3, 4], p: [0, 0.5, 2 / 3, 1] });
    const w = fitted({ columns: { X: [1, 1, 2, 3] }, y: [0.1, 0.4, 0.5, 0.8], weights: [30, 10, 40, 40] }).a;
    close(probabilityOf(w).panels[0].observed.p[0], (0.1 * 30 + 0.4 * 10) / 40, 'pooled');
  });

  test('observed proportions only for a single continuous X', () => {
    assertDeepEqual(probabilityOf(fitted(byId('mixed-with-trials').inputs).a).panels.map((p) => p.observed), [null, null]);
    assertEqual(probabilityOf(fitted(byId('single-categorical').inputs).a).panels[0].observed, null);
  });

  test('the other success class mirrors the curve', () => {
    const inputs = { columns: { X: [1, 2, 3, 4, 5, 6] }, y: [0, 1, 0, 1, 0, 1] };
    const one = probabilityOf(fitted(inputs).a).panels[0];
    const other = probabilityOf(fitted(inputs, { successClass: 0 }).a).panels[0];
    one.p.forEach((v, k) => close(other.p[k], 1 - v, String(k)));
    assertDeepEqual(other.observed.p, [1, 0, 1, 0, 1, 0]);
  });

  test('no limits without a covariance', () => {
    const { a } = fitted(byId('grouped-single-x').inputs);
    const [p] = probabilityOf({ ...a, fit: { ...a.fit, invXtWX: null } }).panels;
    assertDeepEqual([p.lower, p.upper], [null, null]);
    assertTrue(p.p.every(Number.isFinite));
  });

  test('nothing without a binomial result', () => {
    const counts = fitted({ columns: { X: [1, 2, 3, 4, 5, 6] }, y: [0, 2, 1, 4, 3, 6] }, { method: 'poisson' });
    assertEqual(counts.a.fit.family.name, 'poisson');
    assertEqual(probabilityOf(counts.a), null);
    assertEqual(probabilityOf(analyze(new State(), counts.src)), null);
  });
});

suite('glm-regression — probability tab', () => {
  test('falls back to the model without a binomial result', () => {
    const tab = (x) => evaluateDerived(x.m, x.src, ['effectiveTab'], t).effectiveTab;
    assertEqual(tab(fitted(byId('grouped-single-x').inputs, { activeTab: 'probability' })), 'probability');
    assertEqual(tab(fitted({ columns: { X: [1, 2, 3, 4, 5, 6] }, y: [0, 2, 1, 4, 3, 6] }, { method: 'poisson', activeTab: 'probability' })), 'model');
  });
});

suite('glm-regression charts — event probability', () => {
  const cellsOf = (inputs, rest) => probabilityCells(fitted(inputs, rest).a, ['kx', 'ky'], t, 'en');

  test('single continuous X: curve, limits and observed proportions with role keys', () => {
    const [cell] = cellsOf(byId('grouped-single-x').inputs);
    assertEqual(cell.key, 'kx');
    assertDeepEqual(cell.config.series.map((s) => s.key), ['observed', 'fit', 'ci', 'ci#2']);
    assertEqual(cell.config.showLegend, true);
    assertEqual(cell.config.yLabel, 'probability (Defect)');
  });

  test('categorical X: one point per level with limits, joined, and the event rate', () => {
    const [cell] = cellsOf(byId('single-categorical').inputs);
    const [s] = cell.config.series;
    assertDeepEqual([cell.config.xTicks, cell.config.xTickLabels], [[0, 1, 2], ['A', 'B', 'C']]);
    assertDeepEqual([s.key, s.x, s.connectLine.show, s.errorBars.yMode], ['levels', [0, 1, 2], true, 'absolute']);
    assertDeepEqual(cell.config.moduleRefLines.map((l) => [l.key, l.value]), [['l:rate', 14 / 30]]);
    assertEqual(cell.config.yLabel, 'probability (Defect = 1)');
  });

  test('several X share one axis within 0 and 1 that holds every limit', () => {
    const cells = cellsOf(byId('mixed-with-trials').inputs);
    assertDeepEqual(cells.map((c) => c.key), ['kx', 'ky']);
    const [{ config: a }, { config: b }] = cells;
    assertDeepEqual([a.yMin, a.yMax], [b.yMin, b.yMax]);
    const bars = b.series[0].errorBars;
    assertTrue(a.yMin >= 0 && a.yMax <= 1 && a.yMin <= Math.min(...bars.yMinus) && a.yMax >= Math.max(...bars.yPlus));
  });

  test('a single categorical X stays within 0 and 1 even with a level at 1', () => {
    const [cell] = cellsOf({ columns: { S: ['A', 'A', 'A', 'B', 'B', 'B', 'B'] }, y: [0, 1, 0, 1, 1, 0, 1] });
    assertTrue(cell.config.yMin >= 0 && cell.config.yMax <= 1);
  });

  test('without limits the charts carry neither lines nor bars for them', () => {
    const { a } = fitted(byId('single-categorical').inputs);
    const [cell] = probabilityCells({ ...a, fit: { ...a.fit, invXtWX: null } }, ['kx'], t, 'en');
    assertEqual('errorBars' in cell.config.series[0], false);
  });

  test('every config passes the scatter-chart widget check', () => {
    for (const c of CASES) {
      for (const cell of cellsOf(c.inputs)) checkValue(scatterChart.props.config, 'config', JSON.parse(JSON.stringify(cell.config)));
    }
  });
});
