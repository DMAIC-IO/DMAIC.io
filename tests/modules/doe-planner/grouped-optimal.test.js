/**
 * DoE planner: optimal designs with hard-to-change factors and in blocks —
 * rules, design, growing by new runs, signatures.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { configSignature } from '../../../js/modules/doe-planner/domain/signatures.js';
import { possibleSplits } from '../../../js/modules/doe-planner/domain/blocks.js';
import { settingsRange, addedGroups } from '../../../js/modules/doe-planner/domain/optimal-groups.js';
import { configCheckWith } from '../../../js/modules/doe-planner/domain/read.js';
import { augmentRows, designFor } from '../../../js/modules/doe-planner/domain/generate.js';
import { appendedRuns } from '../../../js/modules/doe-planner/domain/experiment.js';
import { augmentStack } from '../../../js/modules/doe-planner/domain/stacks.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { groupedCriteria, groupLayout } from '../../../js/engines/grouped-optimal-engine.js';

const base = () => /** @type {any} */ (new State().toJSON());
const MAINS = ['M0', 'M1', 'M2'];
const plan = ({ hard = [], runs = 12, terms = MAINS, levels = ['10', '20'], options = {}, ...over } = {}) => State.fromJSON({
  ...base(),
  factors: MAINS.map((_t, j) => ({ id: j + 1, name: `F${j + 1}`, unit: '', kind: 'continuous', levels: [...levels], ...(hard.includes(j) ? { hardToChange: true } : {}) })),
  responses: [{ name: 'Y', unit: '' }],
  designType: 'dopt',
  ...over,
  options: { ...base().options, optimalRuns: runs, optimalActiveTerms: terms, ...options },
});
const read = (m) => evaluateDerived(m, { sheet: () => null, values: () => null });
const reason = (o) => read(plan(o)).invalidReason;
const made = (o) => { const m = plan(o); m.regenerate(); return m; };
const groups = (ids) => [...new Set(ids)].map((g) => ids.flatMap((x, i) => (x === g ? [i] : [])));

suite('doe-planner grouped optimal — rules', () => {
  test('hard factors and blocks are valid, alone, together and with replicates', () => {
    for (const designType of ['dopt', 'aopt', 'gopt']) assertEqual(reason({ designType, hard: [0] }), null, designType);
    assertEqual(reason({ options: { blocksPerReplicate: 3 } }), null);
    assertEqual(reason({ hard: [0], options: { blocksPerReplicate: 2 } }), null);
    assertEqual(reason({ options: { replicates: 2, blockReplicates: true } }), null);
    assertEqual(reason({ hard: [0, 1, 2] }), 'allFactorsHard');
    assertEqual(reason({ options: { blockReplicates: true } }), 'blocksNeedReplicates');
  });
  test('the settings: least for the model and the blocks, most with two runs each, two more than the least suggested', () => {
    assertDeepEqual(settingsRange(plan({ hard: [0] })), { min: 2, max: 6, suggested: 4 });
    assertDeepEqual(settingsRange(plan({ hard: [0, 1], options: { blocksPerReplicate: 2 } })), { min: 4, max: 6, suggested: 6 });
    assertDeepEqual(settingsRange(plan({ hard: [0], runs: 6 })), { min: 2, max: 3, suggested: 3 });
    const quadratic = settingsRange(plan({ hard: [0], runs: 20, terms: ['M0', 'M1', 'M2', 'Q0', 'Q1', 'I0_1'] }));
    assertEqual(quadratic.min, 3, 'a square of the hard factor needs a third setting');
    assertEqual(settingsRange(plan({})), null);
  });
  test('settings outside the range and too few runs are named', () => {
    assertEqual(reason({ hard: [0, 1], options: { optimalWholePlots: 2 } }), 'wholePlotsTooFew');
    assertEqual(reason({ hard: [0], options: { optimalWholePlots: 7 } }), 'wholePlotsTooMany');
    assertEqual(reason({ hard: [0], options: { optimalWholePlots: 6 } }), null);
    assertEqual(reason({ hard: [0, 1], runs: 5 }), 'tooFewOptimalRuns');
    assertEqual(reason({ runs: 5, options: { blocksPerReplicate: 3 } }), 'tooFewOptimalRuns');
    assertEqual(reason({ options: { optimalWholePlots: 2 } }), null, 'without a hard factor the setting is not used');
  });
  test('only blocks with enough runs are offered', () => {
    assertDeepEqual(possibleSplits(plan({ runs: 7 })).map((s) => [s.blocks, s.minRuns, s.runs]), [[2, 3, 4], [3, 2, 3]]);
    assertDeepEqual(possibleSplits(plan({ hard: [0], runs: 8 })).map((s) => s.blocks), [2, 3]);
  });
  test('on a source worksheet: its rows are one block, hard factors are refused', () => {
    const source = { sourceWorksheet: { instanceId: 'w', sheetId: 's' } };
    const check = (o) => configCheckWith(plan({ ...source, ...o }), 8).reason;
    assertEqual(check({ runs: 4, options: { blocksPerReplicate: 2 } }), null);
    assertEqual(check({ runs: 1, options: { blocksPerReplicate: 2 } }), 'tooFewOptimalRuns');
    assertEqual(check({ runs: 4, hard: [0] }), 'splitPlotSource');
    assertEqual(check({ runs: 4, options: { replicates: 2, blockReplicates: true } }), 'blocksSource');
  });
});

suite('doe-planner grouped optimal — design', () => {
  test('in blocks one replicate follows the other, with consecutive blocks and whole plots', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const d = made({ hard: [0], seed, options: { replicates: 2, blocksPerReplicate: 2 } }).design;
      for (const ids of [d.replicateIds, d.blockIds, d.wholePlotIds]) {
        assertDeepEqual(ids, [...ids].sort((a, b) => a - b), `seed ${seed}`);
      }
      assertEqual(new Set(d.blockIds).size, 4);
    }
  });
  test('hard factors stay set in every whole plot, also in every replicate and block', () => {
    for (const options of [{}, { replicates: 2 }, { replicates: 2, blockReplicates: true }, { blocksPerReplicate: 2 }, { replicates: 2, blocksPerReplicate: 2 }]) {
      const m = made({ hard: [0], options: { ...options, optimalWholePlots: 4 } });
      const d = m.design;
      const label = JSON.stringify(options);
      const replicates = options.replicates ?? 1;
      assertEqual(d.codedMatrix.length, 12 * replicates, label);
      const plots = groups(d.wholePlotIds);
      assertEqual(plots.length, 4 * replicates, label);
      for (const rows of plots) {
        assertEqual(new Set(rows.map((i) => d.codedMatrix[i][0])).size, 1, `hard factor, ${label}`);
        assertEqual(rows.at(-1) - rows[0], rows.length - 1, `one after the other, ${label}`);
        if (d.blockIds) assertEqual(new Set(rows.map((i) => d.blockIds[i])).size, 1, `within a block, ${label}`);
      }
      const blocks = d.blockIds ? groups(d.blockIds).length : 1;
      assertEqual(blocks, (options.blocksPerReplicate ?? 1) * (options.blockReplicates || options.blocksPerReplicate ? replicates : 1), label);
      const r = read(m);
      assertEqual(r.splitPlot.wholePlots, 4 * replicates, label);
      assert(r.evaluation.power.length > 0, `power, ${label}`);
    }
  });
  test('blocks alone: no whole plots, runs spread evenly', () => {
    const d = made({ runs: 11, options: { blocksPerReplicate: 3 } }).design;
    assertEqual(d.wholePlotIds, undefined);
    assertDeepEqual(groups(d.blockIds).map((g) => g.length).sort(), [3, 4, 4]);
    assertEqual(read(made({ options: { blocksPerReplicate: 3 } })).blocking.blocks, 3);
  });
  test('the levels of the plan only, and the same plan gives the same design', () => {
    const o = { hard: [0], runs: 16, levels: ['1', '2', '4'], terms: [...MAINS, 'Q0', 'Q1'] };
    const d = made(o).design;
    assert(d.actualMatrix.flat().every((v) => ['1', '2', '4'].includes(v)));
    assertDeepEqual(made(o).design, d);
  });
  test('forbidden combinations are kept out', () => {
    const d = made({ hard: [0], options: { forbiddenVertices: [[1, 1, null]] } }).design;
    assert(d.codedMatrix.every(([a, b]) => !(a === 1 && b === 1)));
  });
  test('without hard factors and blocks the design is the one of before', () => {
    const d = made({}).design;
    assertEqual(d.wholePlotIds, undefined);
    assertEqual(d.blockIds, undefined);
  });
});

suite('doe-planner grouped optimal — new runs', () => {
  test('new runs of a design in blocks form their own block, those of a split-plot design new whole plots', () => {
    const blocked = made({ options: { blocksPerReplicate: 2 } });
    assertDeepEqual(addedGroups(blocked, 3), { blockIds: [3, 3, 3] });
    const split = made({ hard: [0], options: { optimalWholePlots: 4 } });
    assertDeepEqual(addedGroups(split, 6), { wholePlotIds: [5, 5, 5, 6, 6, 6] });
    const rows = augmentRows(split, 6);
    assertEqual(new Set(rows.slice(0, 3).map((r) => r[0])).size, 1);
    assertEqual(new Set(rows.slice(3).map((r) => r[0])).size, 1);
    assertDeepEqual(addedGroups(made({}), 3), {});
  });
  test('the evaluation of the grown design counts its new whole plots and blocks', () => {
    const ref = { instanceId: 'w', sheetId: 's', factorColumnIds: [], responseColumnIds: [], meanColumnIds: [], lnVarColumnIds: [], runOrderColumnId: 'r', stdOrderColumnId: 'o' };
    const grow = (/** @type {any} */ m, /** @type {number} */ n) => {
      const grown = appendedRuns({ ...m.toJSON(), worksheetRef: ref }, augmentRows(m, n));
      return read(State.fromJSON({ ...m.toJSON(), design: grown.design }));
    };
    // 6 whole plots: 5 df between them less the effect of F1; 18 runs - 6 whole plots - 2 easy effects within.
    const split = grow(made({ hard: [0], options: { optimalWholePlots: 4 } }), 6);
    assertEqual(split.splitPlot.wholePlots, 6);
    assertEqual(split.splitPlot.errorDf, 4);
    const df = Object.fromEntries(split.evaluation.powerGroups.map((/** @type {any} */ g) => [g.error, g.rows[0].dfError]));
    assertDeepEqual(df, { wholePlot: 4, run: 10 });
    // 15 runs - mean - 3 effects - 2 further blocks.
    const blocked = grow(made({ options: { blocksPerReplicate: 2 } }), 3);
    assertEqual(blocked.blocking.blocks, 3);
    assertEqual(blocked.evaluation.power[0].dfError, 9);
  });
  test('the datasheet gets their block and whole plot', () => {
    const ref = { instanceId: 'w', sheetId: 's', factorColumnIds: ['a'], responseColumnIds: [], meanColumnIds: [], lnVarColumnIds: [], runOrderColumnId: 'r', stdOrderColumnId: 'o' };
    const columns = [{ id: 'b', name: 'Block', meta: { reason: 'block-column' } }, { id: 'p', name: 'Whole Plot', meta: { reason: 'whole-plot-id' } }, { id: 'a', name: 'A' }];
    const values = (added) => Object.fromEntries(augmentStack(ref, columns, [[1], [2]], 8, added)
      .filter((c) => c.method === 'setCells').map((c) => [c.args[0].columnId, c.args[0].values]));
    const grouped = values({ blockIds: [3, 3], wholePlotIds: [5, 5] });
    assertDeepEqual([grouped.b, grouped.p], [[3, 3], [5, 5]]);
    assertDeepEqual(values({}).b, [1, 1]);
  });
  test('on a source worksheet its rows are block 1, the new runs the blocks after it', () => {
    const coded = [[-1, -1, -1], [1, -1, 1], [-1, 1, 1], [1, 1, -1], [-1, -1, 1], [1, 1, 1]];
    const source = { codedMatrix: coded, actualRows: coded.map((r) => r.map(String)), responseValues: [coded.map(() => 1)], rowCount: 6 };
    const d = designFor(plan({ runs: 5, sourceWorksheet: { instanceId: 'w', sheetId: 's' }, options: { blocksPerReplicate: 3 } }), source);
    assertDeepEqual(d.blockIds, [1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3]);
    assertDeepEqual(d.codedMatrix.slice(0, 6), coded);
  });
});

suite('doe-planner grouped optimal — signatures', () => {
  test('the settings count with a hard factor only; older signatures stay', () => {
    const sig = (o) => configSignature(plan(o));
    assertEqual(sig({ options: { optimalWholePlots: 4 } }), sig({}));
    assertEqual(sig({ hard: [0], options: { optimalWholePlots: null } }), sig({ hard: [0] }));
    assert(sig({ hard: [0], options: { optimalWholePlots: 4 } }) !== sig({ hard: [0] }));
    assertEqual(sig({ hard: [0], options: { wholePlotVarianceRatio: 5 } }), sig({ hard: [0] }), 'the assumed ratio changes the power only');
  });
});

suite('doe-planner G-optimal — without groups', () => {
  const INNER = [-1, -0.5, 0, 0.5, 1];
  const QUADRATIC = ['M0', 'M1', 'Q0', 'Q1', 'I0_1'];
  const factors = ['A', 'B'].map((name, i) => ({ id: i + 1, name, unit: '', kind: 'continuous', levels: ['10', '20'] }));
  const surface = (/** @type {any} */ over = {}) => made({ factors, terms: QUADRATIC, designType: 'gopt', seed: 1, ...over });
  const largest = (/** @type {number[][]} */ coded) => groupedCriteria(coded, { terms: QUADRATIC, levels: [INNER, INNER], ...groupLayout(coded.length, {}) }).maxVariance;

  test('the largest variance in the design space is lower than that of the D-optimal design', () => {
    const [g, d] = [largest(surface().design.codedMatrix), largest(surface({ designType: 'dopt' }).design.codedMatrix)];
    assert(g < d * 0.9, `${g} against ${d}`);
  });
  test('new runs for a design are judged over the design space too', () => {
    const m = surface({ runs: 8 });
    const start = m.design.codedMatrix;
    const grown = (/** @type {string} */ designType) => { m.designType = designType; return largest([...start, ...augmentRows(m, 4)]); };
    assert(grown('gopt') <= grown('dopt') * 1.001);
  });
  test('on a source worksheet the measured runs stay and the new ones are judged over the design space', () => {
    const rows = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]];
    const source = { codedMatrix: rows, actualRows: rows.map((r) => r.map((v) => String(15 + 5 * v))), responseValues: [rows.map(() => 1)], rowCount: 5, sheetRowCount: 5 };
    const on = (/** @type {string} */ designType) => designFor(plan({ factors, terms: QUADRATIC, designType, seed: 1, runs: 5, sourceWorksheet: { instanceId: 'w', sheetId: 's' } }), source);
    const g = on('gopt');
    assertDeepEqual(g.codedMatrix.slice(0, 5), rows);
    assertEqual(g.codedMatrix.length, 10);
    assertEqual(g.blockIds, undefined);
    assert(largest(g.codedMatrix) <= largest(on('dopt').codedMatrix) * 1.001);
  });
  test('replicates and runs keep their order columns, no groups are named', () => {
    const d = surface({ options: { replicates: 2 } }).design;
    assertEqual(d.codedMatrix.length, 24);
    assertDeepEqual([...d.runOrder], Array.from({ length: 24 }, (_v, i) => i + 1));
    assertEqual(d.replicateIds.filter((/** @type {number} */ r) => r === 2).length, 12);
    assertEqual(d.wholePlotIds, undefined);
    assertEqual(d.blockIds, undefined);
  });
  test('a design says that it was judged over the design space; others do not', () => {
    assertEqual(surface().design.designSpaceSearch, true);
    assertEqual(surface({ designType: 'dopt' }).design.designSpaceSearch, undefined);
    assertEqual(made({ designType: 'gopt', hard: [0] }).design.designSpaceSearch, true);
  });
});
