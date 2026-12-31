/**
 * DoE planner: replicates as blocks — rules, order of the runs, signatures,
 * run table and datasheet, hand-over; designs without the option are unchanged.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { configSignature, designSignature } from '../../../js/modules/doe-planner/domain/signatures.js';
import { buildRunTable } from '../../../js/modules/doe-planner/domain/runtable.js';
import { designColumns } from '../../../js/modules/doe-planner/domain/columns.js';
import { experimentOf, snapshotOf } from '../../../js/modules/doe-planner/domain/experiment.js';
import { regressionHandoverStack } from '../../../js/modules/doe-planner/domain/stacks.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { NAMES } from './cases.js';

const NAMES_WP = { ...NAMES, wholePlot: 'Whole Plot' };
const base = () => /** @type {any} */ (new State().toJSON());
const plan = ({ hard = [], options = {}, blocks = true, ...over } = {}) => State.fromJSON({
  ...base(),
  factors: ['A', 'B', 'C'].map((name, j) => ({ id: j + 1, name, unit: '', kind: 'continuous', levels: ['10', '20'], ...(hard.includes(j) ? { hardToChange: true } : {}) })),
  responses: [{ name: 'Y', unit: '' }],
  designType: 'full',
  ...over,
  options: { ...base().options, replicates: 3, ...(blocks ? { blockReplicates: true } : {}), ...options },
});
const read = (m) => evaluateDerived(m, { sheet: () => null, values: () => null });
const made = (o) => { const m = plan(o); m.regenerate(); return m; };
const sorted = (a) => [...a].sort((x, y) => x - y);

suite('doe-planner blocks — rules', () => {
  const reason = (o) => read(plan(o)).invalidReason;
  test('replicated designs of every fixed type are valid, also with a hard factor', () => {
    for (const designType of ['full', 'ccd', 'bb', 'taguchi']) assertEqual(reason({ designType }), null, designType);
    assertEqual(reason({ hard: [0] }), null);
  });
  test('one replicate is refused, an optimal design with its replicates and a project are not', () => {
    assertEqual(reason({ options: { replicates: 1 } }), 'blocksNeedReplicates');
    assertEqual(reason({ designType: 'dopt', options: { optimalRuns: 12, replicates: 2, optimalActiveTerms: ['M0'] } }), null);
    assertEqual(reason({ projectMode: true }), null);
  });
});

suite('doe-planner blocks — design', () => {
  test('every block holds the whole design, in the order of the run numbers', () => {
    const { design } = made({ options: { randomize: true } });
    assertEqual(design.blockIds.length, 24);
    const byRun = design.runOrder.map((run, i) => ({ run, block: design.blockIds[i], std: design.codedMatrix[i].join() })).sort((a, b) => a.run - b.run);
    assertDeepEqual(byRun.map((r) => r.block), [1, 2, 3].flatMap((b) => new Array(8).fill(b)));
    for (const b of [1, 2, 3]) assertEqual(new Set(byRun.filter((r) => r.block === b).map((r) => r.std)).size, 8, `block ${b}`);
  });
  test('runs are shuffled within the blocks', () => {
    const { design } = made({ options: { randomize: true } });
    const order = (b) => design.codedMatrix.filter((_, i) => design.blockIds[i] === b).map((r) => r.join('')).join();
    assert(new Set([1, 2, 3].map(order)).size > 1);
  });
  test('with a hard factor every whole plot lies in one block', () => {
    const { design } = made({ hard: [0], options: { randomize: true } });
    const blocksOf = new Map();
    design.wholePlotIds.forEach((w, i) => blocksOf.set(w, (blocksOf.get(w) ?? new Set()).add(design.blockIds[i])));
    assertDeepEqual([...blocksOf.values()].map((s) => s.size), [1, 1, 1, 1, 1, 1]);
  });
  test('the design keeps its blocks through save and load', () => {
    const m = made();
    const again = State.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    assertDeepEqual([...again.design.blockIds], [...m.design.blockIds]);
    assertEqual(read(again).pending, false);
  });
  test('differences between blocks take degrees of freedom from the whole plot error', () => {
    // 6 whole plots: mean and A leave 4, three blocks take 2 of them.
    assertEqual(read(made({ hard: [0], blocks: false })).splitPlot.errorDf, 4);
    assertEqual(read(made({ hard: [0] })).splitPlot.errorDf, 2);
  });
});

suite('doe-planner blocks — plans without the option are unchanged', () => {
  test('no block field, signatures without a part for blocks', () => {
    const m = made({ blocks: false });
    assertEqual('blockIds' in m.toJSON().design, false);
    assertEqual('blockReplicates' in m.toJSON().options, false);
    assert(!/block/i.test(configSignature(m) + designSignature(m)));
    assert(configSignature(plan()) !== configSignature(plan({ blocks: false })));
    const off = plan({ options: { blockReplicates: false } });
    assertEqual(configSignature(off), configSignature(plan({ blocks: false })));
  });
  test('the block column still holds 1, the helper columns stay', () => {
    const m = made({ blocks: false });
    assertDeepEqual([...new Set(buildRunTable(m, (k) => k)[2].values)], [1]);
    const { columns, ids } = designColumns(m.design, m.factors, m.responses, { names: NAMES_WP, managedRef: 'doe:p' });
    assertDeepEqual([...new Set(columns[2].values)], [1]);
    assertEqual(ids.means.length, 1);
  });
});

suite('doe-planner blocks — run table, datasheet, hand-over', () => {
  test('both show the block of each run; no replicate aggregates', () => {
    const m = made();
    assertDeepEqual(buildRunTable(m, (k) => k)[2].values, [...m.design.blockIds]);
    const { columns, ids } = designColumns(m.design, m.factors, m.responses, { names: NAMES_WP, managedRef: 'doe:p' });
    assertDeepEqual(columns[2].values, [...m.design.blockIds]);
    assertDeepEqual([ids.means, ids.lnVars], [[], []]);
    assertDeepEqual(sorted(new Set(read(m).runs.map((r) => r.block))), [1, 2, 3]);
  });
  const experiment = (blocks, more = {}) => {
    const m = made({ blocks });
    return experimentOf({ instanceId: 'ws', sheetId: 's', factorColumnIds: ['a', 'b', 'c'], responseColumnIds: ['y'],
      runOrderColumnId: 'r', stdOrderColumnId: 'o', snapshot: snapshotOf(m, m.design), ...more });
  };
  test('the experiment names the block column only with blocks, the regression gets it', () => {
    const e = experiment(true, { blockColumnId: 'k' });
    assertEqual(e.runMatrix.columnTags.block, 'k');
    assertEqual('block' in experiment(false).runMatrix.columnTags, false);
    const args = (x) => regressionHandoverStack({ plannerId: 'p', phase: 'improve', experiment: x, response: 0 })[1].args[0];
    assertDeepEqual(args(e).blockRef, { instanceId: 'ws', sheetId: 's', columnId: 'k' });
    assertEqual('blockRef' in args(experiment(false)), false);
  });
});
