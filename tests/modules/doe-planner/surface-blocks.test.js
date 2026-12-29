/**
 * DoE planner: central composite and Box-Behnken designs in orthogonal blocks —
 * rules, what is said before the design exists, the design, and the hand-over
 * to the regression.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertClose } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { configSignature } from '../../../js/modules/doe-planner/domain/signatures.js';
import { possibleSplits, requiredAlpha } from '../../../js/modules/doe-planner/domain/blocks.js';
import { experimentOf, snapshotOf } from '../../../js/modules/doe-planner/domain/experiment.js';
import { regressionHandoverStack } from '../../../js/modules/doe-planner/domain/stacks.js';
import { designPreset } from '../../../js/modules/regression/domain/design-preset.js';
import { evaluateDerived } from '../../../js/core/derived.js';

const base = () => /** @type {any} */ (new State().toJSON());
const plan = ({ k = 3, split = 3, hard = [], levels = ['10', '20'], kind = 'continuous', options = {}, ...over } = {}) => State.fromJSON({
  ...base(),
  factors: Array.from({ length: k }, (_, j) => ({ id: j + 1, name: `F${j + 1}`, unit: '', kind: j === 0 ? kind : 'continuous', levels: [...levels], ...(hard.includes(j) ? { hardToChange: true } : {}) })),
  responses: [{ name: 'Y', unit: '' }],
  designType: 'ccd',
  ...over,
  options: { ...base().options, alphaType: 'orthogonal', ...(split ? { blocksPerReplicate: split } : {}), ...options },
});
const BB4 = { k: 4, designType: 'bb' };
const read = (m) => evaluateDerived(m, { sheet: () => null, values: () => null });
const made = (o) => { const m = plan(o); m.regenerate(); return m; };
const blocksOf = (d) => [...new Set(d.blockIds)].map((b) => d.codedMatrix.filter((_, i) => d.blockIds[i] === b));

suite('doe-planner surface blocks — rules', () => {
  const reason = (o) => read(plan(o)).invalidReason;
  test('possible blocks are valid', () => {
    for (const o of [{}, { split: 2 }, { k: 2, split: 2 }, { k: 5, split: 5 }, BB4, { k: 5, designType: 'bb', split: 2 }]) assertEqual(reason(o), null, JSON.stringify(o));
  });
  test('another axial distance is refused, unless it is the needed one', () => {
    for (const alphaType of ['rotatable', 'face-centered', 'spherical']) assertEqual(reason({ options: { alphaType } }), 'blocksNeedAlpha', alphaType);
    assertEqual(reason({ k: 4, options: { alphaType: 'rotatable', ccdCenterPoints: 2 } }), null);
    assertEqual(reason({ k: 4, split: 2, options: { alphaType: 'rotatable' } }), 'blocksNeedAlpha');
    assertEqual(reason({ k: 2, split: 2, options: { alphaType: 'rotatable' } }), null);
  });
  test('a refused plan makes no design and changes no option', () => {
    const m = plan({ options: { alphaType: 'rotatable' } });
    m.regenerate();
    assertEqual(m.design, null);
    assertDeepEqual([m.options.alphaType, m.options.ccdCenterPoints], ['rotatable', 3]);
  });
  test('the orthogonal distance needs blocks, in a central composite design only', () => {
    assertEqual(reason({ split: 0 }), 'alphaNeedsBlocks');
    assertEqual(reason({ split: 0, options: { blockReplicates: true, replicates: 2 } }), 'alphaNeedsBlocks');
    assertEqual(reason({ split: 0, designType: 'full' }), null);
  });
  test('every other plan is refused with its reason', () => {
    assertEqual(reason({ split: 4 }), 'blocksNoOrthogonal');
    assertEqual(reason({ k: 3, designType: 'bb' }), 'blocksNoOrthogonal');
    assertEqual(reason({ ...BB4, split: 2 }), 'blocksNoOrthogonal');
    assertEqual(reason({ hard: [0] }), 'blocksHardFactors');
    assertEqual(reason({ kind: 'categorical' }), 'blocksContinuousOnly');
    assertEqual(reason({ levels: ['1', '2', '3'] }), 'blocksContinuousOnly');
    assertEqual(reason({ projectMode: true }), 'blocksProject');
  });
  test('the choices name runs and axial distance', () => {
    const two = possibleSplits(plan({ options: { ccdCenterPoints: 2 } }));
    assertDeepEqual(two.map(({ blocks, runs, starRuns }) => [blocks, runs, starRuns]), [[2, 10, 8], [3, 6, 8]]);
    assertClose(two[1].alpha, 1.632993, 1e-6);
    assertClose(requiredAlpha(plan({ options: { ccdCenterPoints: 2 } })), 1.632993, 1e-6);
    assertDeepEqual(possibleSplits(plan(BB4)), [{ blocks: 3, runs: 11 }]);
    assertDeepEqual(possibleSplits(plan({ k: 3, designType: 'bb' })), []);
    assertEqual(possibleSplits(plan({ k: 9 })).length, 1, 'a large cube stays one block');
  });
});

suite('doe-planner surface blocks — design', () => {
  test('center points in every block, star points last, planned runs as made', () => {
    const m = made({ options: { ccdCenterPoints: 2, replicates: 2 } });
    assertEqual(m.design.codedMatrix.length, 40);
    assertEqual(read(m).summary.runs, 40);
    const parts = blocksOf(m.design);
    assertDeepEqual(parts.map((r) => r.length), [6, 6, 8, 6, 6, 8]);
    parts.forEach((own, b) => {
      assertEqual(own.filter((r) => r.every((v) => v === 0)).length, 2);
      assertEqual(own.some((r) => r.filter((v) => v !== 0).length === 1), b % 3 === 2);
    });
    assertClose(Math.max(...m.design.codedMatrix.flat()), 1.632993, 1e-6);
  });
  test('Box-Behnken: equal blocks, planned runs as made', () => {
    const m = made({ ...BB4, options: { bbCenterPoints: 3 } });
    assertDeepEqual(blocksOf(m.design).map((r) => r.length), [11, 11, 11]);
    assertEqual(read(m).summary.runs, 33);
    assertDeepEqual(read(m).blocking, { blocks: 3, runsPerBlock: 11, twoFactor: [], higher: [] });
  });
  test('blocks of different size say so, and what the cube gives up', () => {
    const b = read(made({ options: { ccdCenterPoints: 2 } })).blocking;
    assertDeepEqual([b.blocks, b.minRuns, b.maxRuns, b.twoFactor, b.higher], [3, 6, 8, [], ['ABC']]);
    assertDeepEqual(read(made({ split: 2 })).blocking.higher, []);
  });
  test('blocks survive save and load; the signature names the split', () => {
    const m = made({});
    const again = State.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    assertDeepEqual([...again.design.blockIds], [...m.design.blockIds]);
    assertEqual(read(again).pending, false);
    assert(configSignature(plan({})) !== configSignature(plan({ split: 2 })));
  });
  test('without blocks nothing changes: 20 and 27 runs, no block', () => {
    const ccd = made({ split: 0, options: { alphaType: 'rotatable', ccdCenterPoints: 6 } });
    assertEqual(ccd.design.codedMatrix.length, 20);
    const bb = made({ ...BB4, split: 0 });
    assertEqual(bb.design.codedMatrix.length, 27);
    for (const m of [ccd, bb]) assertEqual(m.design.blockIds ?? null, null);
  });
});

suite('doe-planner surface blocks — model in the regression', () => {
  for (const [name, o] of [['central composite', {}], ['Box-Behnken', BB4]]) {
    test(`${name}: the quadratic model stays whole`, () => {
      const m = made(o);
      const d = m.design;
      const k = m.factors.length;
      const { terms } = snapshotOf(m, d).plannedTerms;
      assertEqual(terms.length, 2 * k + (k * (k - 1)) / 2);
      const names = m.factors.map((_, j) => `X${j + 1}`);
      const y = d.codedMatrix.map((r, i) => 50 + 5 * r[0] - 3 * r[1] ** 2 + ((i * 7) % 5) * 0.3 + d.blockIds[i] * 2);
      const columns = Object.fromEntries(names.map((n, j) => [n, d.codedMatrix.map((r) => r[j])]));
      const p = designPreset(terms, names.map((id) => ({ id, kind: 'continuous' })), { columns, y }, null, [...d.blockIds]);
      assertEqual(p.fullModel, false);
      assertDeepEqual([p.polyDegree, p.excludedTerms], [2, []]);
    });
  }
  test('the regression gets the block column', () => {
    const m = made({});
    const experiment = experimentOf({ instanceId: 'ws', sheetId: 's', factorColumnIds: ['a', 'b', 'c'], responseColumnIds: ['y'],
      runOrderColumnId: 'r', stdOrderColumnId: 'o', blockColumnId: 'k', snapshot: snapshotOf(m, m.design) });
    const [args] = regressionHandoverStack({ plannerId: 'p', phase: 'improve', experiment, response: 0 })[1].args;
    assertDeepEqual(args.blockRef, { instanceId: 'ws', sheetId: 's', columnId: 'k' });
  });
});
