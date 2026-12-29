import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { analyzeState } from '../../js/modules/attribute-control-chart/domain/analyze.js';
import { kpisOf, badgeOf, violationRowsOf, controlChartOf, meanOf } from '../../js/modules/attribute-control-chart/viewmodel/present.js';
import { checkValue } from '../../js/core/model.js';
import controlChart from '../../js/widgets/control-chart/schema.js';

const D = { instanceId: 'w', sheetId: 's', columnId: 'd' };
const model = { chartTypeId: 'c', defectsRef: D, sizeRef: null, constantN: 50, baselineCount: null, enabledRules: [1] };
const t = (k, p) => (p ? `${k}|${JSON.stringify(p)}` : k);
const unstable = analyzeState(model, () => [2, 2, 2, 2, 2, 2, 2, 2, 2, 30]);
const stable = analyzeState(model, () => [3, 4, 2, 5, 3, 4, 3, 2, 4, 3]);

suite('attribute-control-chart: Anzeige', () => {
  test('meanOf: Mittel einer Liste, Einzelwert unverändert, nicht-endlich bleibt nicht-endlich', () => {
    assertEqual(meanOf([1, 2, 3]), 2);
    assertEqual(meanOf(4), 4);
    assertEqual(meanOf([]), 0);
    assertTrue(Number.isNaN(meanOf([1, NaN])));
    assertEqual(meanOf(Infinity), Infinity);
  });

  test('kpisOf wie die alte Kennzahlenleiste', () => {
    const k = kpisOf(unstable, 'en');
    assertEqual(k.cl, unstable.result.cl.toFixed(4));
    assertEqual(k.uclMean, unstable.result.ucl.toFixed(3));
    assertEqual(k.limitsLabel, 'UCL / LCL');
    assertEqual(k.violationCount, 1);
    assertEqual(k.valid, 10);
    assertEqual(kpisOf(null), null);
  });

  test('kpisOf: Zahlen nach App-Sprache', () => {
    const k = kpisOf(unstable, 'de');
    assertEqual(k.cl, unstable.result.cl.toFixed(4).replace('.', ','));
    assertEqual(kpisOf(unstable, 'en').cl, unstable.result.cl.toFixed(4));
  });

  test('badgeOf: rohe Verletzungen zählen', () => {
    assertDeepEqual(badgeOf(stable, t), { stable: true, text: 'stable', icon: 'status.ok', cls: 'attr-cc__badge--stable' });
    assertDeepEqual(badgeOf(unstable, t), { stable: false, text: 'unstable|{"count":1}', icon: 'status.warning', cls: 'attr-cc__badge--unstable' });
  });

  test('violationRowsOf mit globalen Texten', () => {
    assertDeepEqual(violationRowsOf(unstable, t), [{ key: '9-1', index: 9, idx: 'common.pointLabel|{"n":10}', rule: 'common.ruleLabel|{"n":1}', desc: 'common.nelsonAttr.1.short', hasAnn: false, annText: '', annMeta: '' }]);
    const ann = { 9: { comment: 'Charge gesperrt', excluded: false, date: '2026-12-14', user: 'Anna' } };
    const [row] = violationRowsOf(unstable, t, ann, 'de');
    assertEqual(row.hasAnn, true);
    assertEqual(row.annText, 'Charge gesperrt');
    assertEqual(row.annMeta, '14.12.2026 · Anna');
    assertEqual(violationRowsOf(unstable, t, ann, 'en')[0].annMeta, '12/14/2026 · Anna');
    assertEqual(violationRowsOf(unstable, t, { 9: { comment: '', excluded: false, date: '', user: 'Bo' } })[0].annMeta, 'Bo');
    assertDeepEqual(violationRowsOf(null, t), []);
  });

  test('controlChartOf: Konfiguration des Widgets, Listen statt Set und Zahl, ohne editKey', () => {
    const c = controlChartOf(unstable, model, t);
    assertEqual(c.type, undefined);
    assertEqual(c.editKey, undefined);
    assertEqual(c.yLabel, 'yLabel_c');
    assertTrue(Array.isArray(c.violationIndices));
    assertTrue(c.violationIndices.includes(9));
    assertTrue(Array.isArray(c.cl) && Array.isArray(c.ucl) && Array.isArray(c.lcl));
    assertEqual(c.baselineEnd, null);
    assertEqual(c.showZones, true);
    checkValue(controlChart.props.config, 'controlChart', c);
    assertEqual(controlChartOf({ ...unstable }, { ...model, baselineCount: 4 }, t).baselineEnd, 4);
    assertEqual(controlChartOf(null, model, t), null);
  });

  test('stages: key figures of the last stage, hint, boundaries without baseline and zones', () => {
    const m = { ...model, stagesText: '4', baselineCount: 2 };
    const a = analyzeState(m, () => [8, 12, 10, 10, 3, 5, 4, 4]);
    const k = kpisOf(a, 'en');
    assertEqual(k.cl, '4.0000');
    assertEqual(k.uclMean, '10.000');
    assertEqual(k.stage, 2);
    assertEqual(k.fixed, false);
    const c = controlChartOf(a, m, t);
    assertDeepEqual(c.stageBoundaries, [4]);
    assertEqual(c.baselineEnd, null);
    assertEqual(c.showZones, false);
    assertEqual(c.cl.length, 8);
    checkValue(controlChart.props.config, 'controlChart', c);
  });

  test('historical value: marked as given, no baseline line, zones stay', () => {
    const m = { ...model, historicalC: 3, baselineCount: 4 };
    const a = analyzeState(m, () => [3, 4, 2, 5, 3, 4]);
    assertEqual(kpisOf(a, 'en').fixed, true);
    assertEqual(kpisOf(a, 'en').stage, 0);
    const c = controlChartOf(a, m, t);
    assertEqual(c.baselineEnd, null);
    assertEqual(c.showZones, true);
    assertDeepEqual([c.stageBoundaries, c.stageNames, c.labels], [[], [], []], 'always named: chart.update merges');
  });

  test('stage names and axis labels reach the chart, the key figures name the last stage', () => {
    const m = { ...model, stageRef: { ...D, columnId: 's' } };
    const cols = { d: [8, 12, 3, 5], s: ['2026-01-05', '2026-01-05', '2026-02-01', '2026-02-01'] };
    const a = analyzeState(m, (ref) => cols[ref.columnId]);
    assertEqual(kpisOf(a, 'de').stageName, '01.02.2026');
    const c = controlChartOf(a, m, t, 'de', { name: 'Day', labels: ['a', 'b', 'c', 'd'] });
    assertDeepEqual([c.stageBoundaries, c.stageNames], [[2], ['05.01.2026', '01.02.2026']]);
    assertDeepEqual([c.xLabel, c.labels], ['Day', ['a', 'b', 'c', 'd']]);
    checkValue(controlChart.props.config, 'controlChart', c);
  });
});
