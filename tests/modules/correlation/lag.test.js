/**
 * Correlation: time lag of two columns — fields, derived value, sentence, chart.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/correlation/domain/model.js';
import { ccfConfig, lagSentence } from '../../../js/modules/correlation/viewmodel/present.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { setFields } from '../../../js/core/model.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const X = [1, 5, 2, 8, 3, 9, 4, 1, 7, 2, 6, 3];
const SHEET = { x: X, y: [4, ...X.slice(0, -1)], z: X.map((v) => -v), gap: X.map((v, i) => (i === 4 ? null : v)), konst: X.map(() => 1) };
const SRC = sheetSource(SHEET, { names: { x: 'Temp', y: 'Yield' } });
const T = (k, p) => (p ? `${k}${JSON.stringify(p)}` : k);
/** @param {string[]} cols @param {object} [rest] */
const make = (cols, rest = {}) => State.fromJSON({
  _schema: { version: '1.0' }, colRefs: cols.map((c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c })), ...rest,
});
/** @param {any} m */
const derived = (m) => evaluateDerived(m, SRC, undefined, T);

suite('correlation: time lag', () => {
  test('off by default, also for a stored project; then nothing is calculated', () => {
    const m = make(['x', 'y']);
    assertEqual(m.lagAnalysis, false);
    assertEqual(m.maxLag, null);
    assertEqual(derived(m).crossCorrelation, null);
    assertDeepEqual(derived(m).activeParams, ['confidenceLevel', 'lagAnalysis']);
  });

  test('on: Y follows X one row later', () => {
    const m = make(['x', 'y'], { lagAnalysis: true });
    const d = derived(m);
    assertDeepEqual(d.activeParams, ['confidenceLevel', 'lagAnalysis', 'maxLag']);
    assertEqual(d.crossCorrelation.strongest.lag, 1);
    assertEqual(d.crossCorrelation.maxLag, 7);
    assertEqual(derived(make(['y', 'x'], { lagAnalysis: true })).crossCorrelation.strongest.lag, -1);
  });

  test('all fields in the form of 2.12.0: accepted, the time lag keeps its defaults and survives a reload', () => {
    const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
    const m = new State();
    setFields(m, { colRefs: [ref('x'), ref('y')], confidenceLevel: 0.9, matrixMethod: 'kendall', pairEdits: {}, matrixEdits: {} });
    assertDeepEqual([m.lagAnalysis, m.maxLag], [false, null]);
    assertEqual(derived(m).mode, 'pairwise');
    assertEqual(derived(m).crossCorrelation, null);
    const saved = JSON.parse(JSON.stringify(m.toJSON()));
    assertDeepEqual(JSON.parse(JSON.stringify(State.fromJSON(saved).toJSON())), saved);
    assertEqual(saved.confidenceLevel, 0.9);
  });

  test('exactly two usable columns only', () => {
    for (const cols of [[], ['x'], ['x', 'y', 'z'], ['x', 'konst'], ['x', 'gone']]) {
      assertEqual(derived(make(cols, { lagAnalysis: true })).crossCorrelation, null, cols.join());
    }
  });

  test('a gap keeps the rows in place', () => {
    const cc = derived(make(['gap', 'y'], { lagAnalysis: true })).crossCorrelation;
    assertEqual(cc.n, 11);
    assertEqual(cc.strongest.lag, 1);
  });

  test('largest lag: integer from 1; more than the data allow is calculated with fewer and stays stored', () => {
    const m = make(['x', 'y'], { lagAnalysis: true });
    assertThrows(() => setFields(m, { maxLag: 0 }), /maxLag/);
    assertThrows(() => setFields(m, { maxLag: 2.5 }), /maxLag/);
    setFields(m, { maxLag: 50 });
    assertEqual(derived(m).crossCorrelation.maxLag, 11);
    assertEqual(m.maxLag, 50);
  });

  test('sentence: which column to shift down', () => {
    /** @param {number} lag @param {boolean} [beyondLimit] */
    const cc = (lag, beyondLimit = true) => /** @type {any} */ ({ strongest: { lag, r: -0.651, beyondLimit } });
    const names = { x: 'Temp', y: 'Yield' };
assertEqual(lagSentence(cc(2), names, T, 'de'), 'lagShift{"lag":"2","r":"-0,651","first":"Temp","second":"Yield","rows":"2"}');
    assertTrue(lagSentence(cc(-3), names, T, 'en').includes('"first":"Yield","second":"Temp","rows":"3"'));
    assertTrue(lagSentence(cc(0), names, T, 'de').startsWith('lagNone{'));
    assertEqual(lagSentence(cc(4, false), names, T, 'de'), 'lagNothing');
  });

  test('chart: one stem per lag, both limits dashed', () => {
    const cfg = ccfConfig({ n: 9, maxLag: 1, limit: 0.6, lags: [-1, 0, 1], r: [0.1, null, 0.9], strongest: { lag: 1, r: 0.9, beyondLimit: true } }, T);
    const [stems, upper, lower, values] = cfg.series;
    assertDeepEqual(stems.x, [-1, -1, -1, 1, 1, 1]);
    // Back to zero instead of a gap: the widget turns null into NaN, and one NaN empties the y axis.
    assertDeepEqual(stems.y, [0, 0.1, 0, 0, 0.9, 0]);
    assertTrue(cfg.series.every((s) => s.y.every(Number.isFinite)), 'only finite values');
    assertDeepEqual([cfg.yMin, cfg.yMax], [-1.05, 1.05], 'room for a marker at r = 1');
    assertDeepEqual(upper.y, [0.6, 0.6]);
    assertDeepEqual(lower.y, [-0.6, -0.6]);
    assertEqual(upper.connectLine.dash, 'dash');
    assertDeepEqual(values.x, [-1, 1]);
    assertDeepEqual(values.y, [0.1, 0.9]);
  });
});
