/**
 * Split-plot designs in the DoE planner's model: the factor flag, the rules
 * with their reasons, signatures, whole plots in run table and datasheet,
 * and what the plan says about its whole plot error.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { configSignature, designSignature } from '../../../js/modules/doe-planner/domain/signatures.js';
import { designColumns } from '../../../js/modules/doe-planner/domain/columns.js';
import { previewColumns, buildRunTable, captureEdits } from '../../../js/modules/doe-planner/domain/runtable.js';
import { experimentOf, snapshotOf } from '../../../js/modules/doe-planner/domain/experiment.js';
import { NAMES } from './cases.js';

const LEVELS = [['180', '220'], ['10', '20'], ['3', '5'], ['1', '2']];

/** A plan with `k` factors, those in `hard` hard to change. */
function plan({ k = 3, hard = [0], options = {}, ...over } = {}) {
  const base = new State().toJSON();
  return State.fromJSON({
    ...base,
    _schema: { version: '1.0' },
    factors: LEVELS.slice(0, k).map((levels, i) => ({
      id: i + 1, name: 'ABCD'[i], unit: '', kind: 'continuous', levels, ...(hard.includes(i) ? { hardToChange: true } : {}),
    })),
    responses: [{ name: 'Y', unit: '' }],
    options: { ...base.options, ...options },
    ...over,
  });
}
const read = (m) => evaluateDerived(m, { sheet: () => null, values: () => null });
const made = (o) => { const m = plan(o); m.regenerate(); return m; };
const NAMES_WP = { ...NAMES, wholePlot: 'Whole Plot' };

suite('doe-planner split-plot — rules', () => {
  const reason = (o) => read(plan(o)).invalidReason;

  test('a full factorial with one hard factor is valid', () => assertEqual(reason(), null));
  test('all factors hard to change', () => assertEqual(reason({ hard: [0, 1, 2] }), 'allFactorsHard'));
  test('another design type', () => assertEqual(reason({ designType: 'taguchi' }), 'splitPlotDesignType'));
  test('center points, central composite and Box-Behnken designs are valid', () => {
    assertEqual(reason({ options: { centerPoints: true } }), null);
    assertEqual(reason({ designType: 'ccd' }), null);
    assertEqual(reason({ designType: 'ccd', k: 2 }), null);
    assertEqual(reason({ designType: 'bb', hard: [0, 1] }), null);
  });
  test('a fraction that leaves one run per whole plot', () => {
    const half = { designType: 'frac', selectedRes: { k: 3, runs: 4, res: 'III', p: 1 } };
    assertEqual(reason({ ...half, hard: [0, 1] }), 'splitPlotSmallPlots');
    assertEqual(reason({ ...half, hard: [0, 1], options: { centerPoints: true } }), 'splitPlotSmallPlots');
    assertEqual(reason({ ...half, hard: [0] }), null);
  });
  test('the reason of the design type itself comes first', () =>
    assertEqual(reason({ designType: 'frac' }), 'noResolution'));
  test('an invalid split-plot has no design', () => assertEqual(made({ hard: [0, 1, 2] }).design, null));
});

suite('doe-planner split-plot — design', () => {
  test('the design carries its whole plots through save and load', () => {
    const m = made({ options: { replicates: 2 } });
    assertEqual(m.design.wholePlotIds.length, 16);
    const again = State.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    assertDeepEqual([...again.design.wholePlotIds], [...m.design.wholePlotIds]);
    assertEqual(again.factors[0].hardToChange, true);
    assertEqual(read(again).pending, false);
  });

  test('without the flag a design has no whole plots', () =>
    assertEqual('wholePlotIds' in made({ hard: [] }).toJSON().design, false));

  test('signatures change with the flag, and only then', () => {
    const none = made({ hard: [] });
    const off = made({ hard: [] });
    off.factors = off.factors.map((f) => ({ ...f, hardToChange: false }));
    assertEqual(configSignature(off), configSignature(none));
    assertEqual(designSignature(off), designSignature(none));
    assert(!configSignature(none).includes('hard'), 'stored signatures stay valid');
    assert(configSignature(plan()) !== configSignature(none));
    const other = made();
    const before = designSignature(other);
    other.design = { ...other.design, wholePlotIds: other.design.wholePlotIds.map(() => 1) };
    assert(designSignature(other) !== before);
  });
});

suite('doe-planner split-plot — what the plan says', () => {
  test('one replicate leaves no whole plot error', () =>
    assertDeepEqual(read(made()).splitPlot, { wholePlots: 2, runsPerPlot: 4, minRuns: 4, maxRuns: 4, errorDf: 0 }));
  test('two replicates give 4 whole plots and 2 degrees of freedom', () =>
    assertDeepEqual(read(made({ options: { replicates: 2 } })).splitPlot, { wholePlots: 4, runsPerPlot: 4, minRuns: 4, maxRuns: 4, errorDf: 2 }));
  test('center runs are a whole plot of their own; the curvature term takes its degree of freedom', () => {
    const plots = (/** @type {number} */ replicates) => read(made({ options: { centerPoints: true, replicates } })).splitPlot;
    assertDeepEqual(plots(1), { wholePlots: 3, runsPerPlot: 11 / 3, minRuns: 3, maxRuns: 4, errorDf: 0 });
    assertDeepEqual(plots(2), { wholePlots: 6, runsPerPlot: 11 / 3, minRuns: 3, maxRuns: 4, errorDf: 3 });
  });
  test('a central composite design has whole plots of different size', () => {
    // A at ±1 with 4 runs, at ±α with one, at 0 with 4 axial and 3 center runs; A and A² leave 5 − 3 plots.
    const m = made({ designType: 'ccd' });
    assertDeepEqual(read(m).splitPlot, { wholePlots: 5, runsPerPlot: 17 / 5, minRuns: 1, maxRuns: 7, errorDf: 2 });
    assertEqual(read(m).summary.generatedRuns, 17);
  });
  test('null without a hard factor and while pending', () => {
    assertEqual(read(made({ hard: [] })).splitPlot, null);
    assertEqual(read(plan()).splitPlot, null);
  });
});

suite('doe-planner split-plot — run table and datasheet', () => {
  test('the preview has a locked whole plot column before the factors', () => {
    const m = made({ options: { replicates: 2 } });
    assertDeepEqual(previewColumns(m).slice(0, 6), ['run', 'std', 'block', 'rep', 'wp', 'f:1']);
    const cols = buildRunTable(m, (k) => k);
    assertEqual(cols.length, previewColumns(m).length);
    assertDeepEqual(cols[4].values, [...m.design.wholePlotIds]);
    assertEqual(cols[4].meta.lock, 'hard');
    assertEqual(captureEdits(m, cols).dirty, false);
    m.setPreviewCell({ row: 0, column: 'r:0', value: 7 });
    const [first] = read(m).runs;
    assertEqual(first.wholePlot, m.design.wholePlotIds[0]);
    assertEqual(first.responses.Y, 7);
    assertEqual('wholePlot' in read(made({ hard: [] })).runs[0], false);
  });

  test('the datasheet has the column and no replicate aggregates', () => {
    const m = made({ options: { replicates: 2 } });
    const { columns, ids } = designColumns(m.design, m.factors, m.responses, { names: NAMES_WP, managedRef: 'doe:p' });
    assertEqual(ids.wholePlot, 4);
    assertDeepEqual(ids.factors, [5, 6, 7]);
    assertDeepEqual([ids.means, ids.lnVars], [[], []]);
    assertEqual(columns[4].name, 'Whole Plot');
    assertDeepEqual(columns[4].values, [...m.design.wholePlotIds]);
    assertEqual(columns[4].meta.reason, 'whole-plot-id');
    assertEqual(columns[4].role, columns[3].role);
  });

  test('the experiment names the whole plot column', () => {
    const m = made();
    const ref = { instanceId: 'ws', sheetId: 's', factorColumnIds: ['a', 'b', 'c'], responseColumnIds: ['y'],
      runOrderColumnId: 'r', stdOrderColumnId: 'o', snapshot: snapshotOf(m, m.design) };
    assertEqual(experimentOf({ ...ref, wholePlotColumnId: 'w' }).runMatrix.columnTags.wholePlot, 'w');
    assertEqual('wholePlot' in experimentOf(ref).runMatrix.columnTags, false);
  });

  test('no dispersion analysis: runs of a whole plot are no replicates', () => {
    const m = made({ options: { replicates: 2 } });
    m.worksheetRef = { instanceId: 'ws', sheetId: 's', factorColumnIds: ['a', 'b', 'c'], responseColumnIds: ['y'],
      meanColumnIds: [], lnVarColumnIds: [], runOrderColumnId: 'r', stdOrderColumnId: 'o', wholePlotColumnId: 'w',
      designSignature: designSignature(m), snapshot: snapshotOf(m, m.design) };
    assertEqual(read(m).dispersion, null);
  });
});
