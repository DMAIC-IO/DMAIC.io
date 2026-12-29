import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertThrows } from '../test-utils.js';
import { State } from '../../js/modules/attribute-control-chart/domain/model.js';
import {
  analyzeState, uniqueViolations, signalIndices, baselineEndOf, resultOf, pointsOf, historicalOf,
} from '../../js/modules/attribute-control-chart/domain/analyze.js';

const D_REF = { instanceId: 'w', sheetId: 's', columnId: 'd' };
const N_REF = { instanceId: 'w', sheetId: 's', columnId: 'n' };
const reader = (cols) => (ref) => cols[ref.columnId] || [];

suite('Attribute CC analysis — analyzeState', () => {
  test('no defects column → null', () => {
    assertEqual(analyzeState(State.fromJSON({ chartTypeId: 'c' }), reader({})), null);
  });

  test('p: pairs drop missing defects and missing or zero sizes', () => {
    const a = analyzeState(State.fromJSON({ chartTypeId: 'p', defectsRef: D_REF, sizeRef: N_REF }),
      reader({ d: [2, 'x', 1, 4, 3], n: [50, 50, 0, 50, null] }));
    assertEqual(a.valid, 2);
    assertEqual(JSON.stringify(a.n), JSON.stringify([50, 50]));
    assertEqual(a.ct.id, 'p');
  });

  test('p without a size column → null', () => {
    assertEqual(analyzeState(State.fromJSON({ chartTypeId: 'p', defectsRef: D_REF }), reader({ d: [1, 2, 3] })), null);
  });

  test('np: nulls filtered, n is the constant n', () => {
    const a = analyzeState(State.fromJSON({ chartTypeId: 'np', defectsRef: D_REF, constantN: 40 }),
      reader({ d: [1, null, 2, 3] }));
    assertEqual(a.valid, 3);
    assertEqual(JSON.stringify(a.n), JSON.stringify([40, 40, 40])); // engine returns n per point
  });

  test('c: n is null; fewer than two points → null', () => {
    const a = analyzeState(State.fromJSON({ chartTypeId: 'c', defectsRef: D_REF }), reader({ d: [3, 5, 4] }));
    assertEqual(a.valid, 3);
    assertEqual(a.n, null);
    assertEqual(analyzeState(State.fromJSON({ chartTypeId: 'c', defectsRef: D_REF }), reader({ d: [3] })), null);
  });

  test('an unexpected error is not "nothing to calculate": it is thrown', () => {
    // n = 0 cannot be stored (schema); reaching the engine with it is a bug.
    assertThrows(() => analyzeState({ ...base, chartTypeId: 'np', constantN: 0 }, reader({ d: [1, 2, 3] })), /n \(constant subgroup size\)/);
  });

  test('a point beyond the limits is a violation (rule 1)', () => {
    const a = analyzeState(State.fromJSON({ chartTypeId: 'c', defectsRef: D_REF }),
      reader({ d: [2, 2, 2, 2, 2, 2, 2, 2, 2, 30] }));
    assertTrue(a.violations.some(v => v.index === 9));
  });
});

const base = { chartTypeId: 'c', defectsRef: D_REF, sizeRef: null, constantN: 50, baselineCount: null, enabledRules: [1] };
const spike = [2, 2, 2, 2, 2, 2, 2, 2, 2, 30];

suite('attribute-control-chart: Lesefläche als Zahlen', () => {
  test('uniqueViolations entdoppelt und sortiert', () => {
    assertDeepEqual(uniqueViolations([{ index: 3, ruleId: 2 }, { index: 1, ruleId: 1 }, { index: 3, ruleId: 2 }]),
      [{ index: 1, ruleId: 1 }, { index: 3, ruleId: 2 }]);
  });

  test('signalIndices: eindeutig und aufsteigend', () => {
    assertDeepEqual(signalIndices([{ index: 5 }, { index: 2 }, { index: 5 }, { index: 10 }]), [2, 5, 10]);
    assertDeepEqual(signalIndices([]), []);
  });

  test('baselineEndOf: nur, wenn kleiner als die Punktzahl', () => {
    assertEqual(baselineEndOf(4, 10), 4);
    assertEqual(baselineEndOf(10, 10), null);
    assertEqual(baselineEndOf(12, 10), null);
    assertEqual(baselineEndOf(null, 10), null);
    assertEqual(baselineEndOf(0, 10), null);
  });

  test('resultOf: c-Karte mit einem Signal', () => {
    const a = analyzeState(base, reader({ d: spike }));
    const r = resultOf(a, 'c');
    assertEqual(r.chartType, 'c');
    assertEqual(r.statistic, 'count');
    assertEqual(r.valid, 10);
    assertEqual(r.variableLimits, false);
    assertDeepEqual(r.signals, [9]);
    assertDeepEqual(r.violations, [{ index: 9, ruleId: 1 }]);
    assertTrue(Number.isFinite(r.ucl) && Number.isFinite(r.sigma));
    assertEqual(resultOf(null, 'c'), null);
  });

  test('resultOf: variable Grenzen → ucl/lcl/sigma null', () => {
    const a = analyzeState({ ...base, chartTypeId: 'p', sizeRef: N_REF }, reader({ d: [2, 3, 1, 4], n: [50, 60, 40, 55] }));
    const r = resultOf(a, 'p');
    assertEqual(r.variableLimits, true);
    assertEqual(r.ucl, null);
    assertEqual(r.lcl, null);
    assertEqual(r.sigma, null);
  });

  test('pointsOf: eine Zeile je Punkt, n null bei c', () => {
    const a = analyzeState(base, reader({ d: spike }));
    const rows = pointsOf(a);
    assertEqual(rows.length, 10);
    assertDeepEqual(Object.keys(rows[0]), ['value', 'n', 'cl', 'ucl', 'lcl', 'signal', 'row']);
    assertEqual(rows[0].n, null);
    assertEqual(rows[9].signal, true);
    assertDeepEqual(pointsOf(null), []);
  });
});

suite('attribute-control-chart: stages and historical value', () => {
  const steps = [8, 12, 10, 10, 3, 5, 4, 4];
  const staged = (values = {}) => analyzeState({ ...base, stagesText: '4', ...values }, reader({ d: steps }));

  test('the result describes the last stage, the points carry their own limits', () => {
    const a = staged();
    const r = resultOf(a, 'c');
    assertEqual(r.cl, 4);
    assertEqual(r.ucl, 10);
    assertDeepEqual(r.stages, [4]);
    assertEqual(r.fixed, false);
    const pts = pointsOf(a);
    assertEqual(pts[0].cl, 10);
    assertEqual(pts[7].cl, 4);
    assertTrue(Math.abs(pts[0].ucl - 19.486832980505138) < 1e-12);
  });

  test('stages count usable points; boundaries outside the points are dropped', () => {
    const a = analyzeState({ ...base, stagesText: '2; 9 0' }, reader({ d: [8, null, 12, 3, 5] }));
    assertDeepEqual(resultOf(a, 'c').stages, [2]);
    assertDeepEqual(pointsOf(a).map((p) => p.cl), [10, 10, 4, 4]);
  });

  test('without stages: an empty list, the same center line at every point', () => {
    const a = analyzeState(base, reader({ d: steps }));
    assertDeepEqual(resultOf(a, 'c').stages, []);
    assertTrue(pointsOf(a).every((p) => p.cl === 7));
  });

  test('each chart type reads its own historical value', () => {
    const given = { historicalP: 0.1, historicalC: 2, historicalU: 1.5, sizeRef: N_REF, stagesText: '' };
    const cl = (chartTypeId) => {
      const a = analyzeState({ ...base, ...given, chartTypeId }, reader({ d: [4, 6, 5], n: [50, 50, 50] }));
      return [resultOf(a, chartTypeId).cl, resultOf(a, chartTypeId).fixed];
    };
    assertDeepEqual(cl('p'), [0.1, true]);
    assertDeepEqual(cl('np'), [5, true]);
    assertDeepEqual(cl('c'), [2, true]);
    assertDeepEqual(cl('u'), [1.5, true]);
  });

  test('historicalOf: the value to freeze — for np the fraction, rounded to 10 digits', () => {
    assertEqual(historicalOf(staged(), 'c'), 4);
    const np = analyzeState({ ...base, chartTypeId: 'np' }, reader({ d: [5, 7, 6] }));
    assertEqual(historicalOf(np, 'np'), 0.12);
    const p = analyzeState({ ...base, chartTypeId: 'p', sizeRef: N_REF }, reader({ d: [1, 1], n: [3, 3] }));
    assertEqual(historicalOf(p, 'p'), 0.3333333333);
  });
});

suite('attribute-control-chart: stage column', () => {
  const S_REF = { instanceId: 'w', sheetId: 's', columnId: 's' };
  const d = [8, 12, 10, 10, 3, 5, 4, 4];
  const s = ['before', 'before', null, 'before', 'after', 'after', 'after', 'after'];

  test('same limits as the typed boundaries, plus the names; the column wins', () => {
    const typed = resultOf(analyzeState({ ...base, stagesText: '4' }, reader({ d })), 'c');
    const a = analyzeState({ ...base, stagesText: '2', stageRef: S_REF }, reader({ d, s }));
    assertDeepEqual(resultOf(a, 'c'), { ...typed, stageNames: ['before', 'after'] });
    assertDeepEqual(typed.stageNames, []);
    assertEqual(a.stageColumn, true);
  });

  test('p: names follow the plotted rows; a missing defect or size drops the stage cell too', () => {
    const cols = { d: [4, 5, null, 6, 7, 2, 1], n: [50, 0, 50, 50, 50, 50, 50], s: ['a', 'x', 'y', 'a', 'b', 'b', 'b'] };
    const a = analyzeState({ ...base, chartTypeId: 'p', sizeRef: N_REF, stageRef: S_REF }, reader(cols));
    assertDeepEqual([a.stages, a.stageNames, a.positions], [[2], ['a', 'b'], [0, 3, 4, 5, 6]]);
  });

  test('one value only: no stages, no names', () => {
    const a = analyzeState({ ...base, stagesText: '4', stageRef: S_REF }, reader({ d, s: d.map(() => 'same') }));
    assertDeepEqual([a.stages, a.stageNames, a.stageColumn], [[], [], true]);
  });
});
