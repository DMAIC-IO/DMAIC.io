/**
 * DoE planner: a replicate in several blocks — rules, design, what is lost,
 * signatures, and the hand-over to the regression.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { configSignature } from '../../../js/modules/doe-planner/domain/signatures.js';
import { possibleSplits } from '../../../js/modules/doe-planner/domain/blocks.js';
import { snapshotOf } from '../../../js/modules/doe-planner/domain/experiment.js';
import { designPreset } from '../../../js/modules/regression/domain/design-preset.js';
import { evaluateDerived } from '../../../js/core/derived.js';

const base = () => /** @type {any} */ (new State().toJSON());
const plan = ({ k = 3, split = 2, hard = [], levels = ['10', '20'], options = {}, ...over } = {}) => State.fromJSON({
  ...base(),
  factors: Array.from({ length: k }, (_, j) => ({ id: j + 1, name: `F${j + 1}`, unit: '', kind: 'continuous', levels: [...levels], ...(hard.includes(j) ? { hardToChange: true } : {}) })),
  responses: [{ name: 'Y', unit: '' }],
  designType: 'full',
  ...over,
  options: { ...base().options, ...(split ? { blocksPerReplicate: split } : {}), ...options },
});
const FRAC_5_1 = { k: 5, designType: 'frac', selectedRes: { k: 5, runs: 16, res: 'V', p: 1 } };
const read = (m) => evaluateDerived(m, { sheet: () => null, values: () => null });
const made = (o) => { const m = plan(o); m.regenerate(); return m; };
const blocksOf = (d) => [...new Set(d.blockIds)].map((b) => d.codedMatrix.filter((_, i) => d.blockIds[i] === b));

suite('doe-planner split replicates — rules', () => {
  const reason = (o) => read(plan(o)).invalidReason;
  test('full and fractional factorials of two-level factors are valid', () => {
    assertEqual(reason({}), null);
    assertEqual(reason({ split: 4 }), null);
    assertEqual(reason({ ...FRAC_5_1, split: 4 }), null);
  });
  test('every other plan is refused with its reason', () => {
    for (const designType of ['ccd', 'bb', 'taguchi']) assertEqual(reason({ designType }), 'blocksTwoLevelOnly', designType);
    assertEqual(reason({ levels: ['1', '2', '3'] }), 'blocksTwoLevelOnly');
    assertEqual(reason({ hard: [0] }), 'blocksHardFactors');
    assertEqual(reason({ split: 3 }), 'blocksNotPossible');
    assertEqual(reason({ split: 8 }), 'blocksNotPossible');
    assertEqual(reason({ ...FRAC_5_1, split: 8 }), 'blocksNotPossible');
    assertEqual(reason({ designType: 'dopt', options: { optimalRuns: 12 } }), 'blocksDesignType');
    assertEqual(reason({ projectMode: true }), 'blocksProject');
  });
  test('only possible splits are offered, with the runs per block', () => {
    assertDeepEqual(possibleSplits(plan({})), [{ blocks: 2, runs: 4 }, { blocks: 4, runs: 2 }]);
    assertDeepEqual(possibleSplits(plan({ options: { centerPoints: true } })), [{ blocks: 2, runs: 7 }, { blocks: 4, runs: 5 }]);
    assertDeepEqual(possibleSplits(plan(FRAC_5_1)).map((s) => s.blocks), [2, 4]);
    assertDeepEqual(possibleSplits(plan({ hard: [0] })), []);
    assertDeepEqual(possibleSplits(plan({ designType: 'ccd' })), []);
  });
});

suite('doe-planner split replicates — design', () => {
  test('blocks are numbered through the replicates in run order, each replicate is complete', () => {
    const { design } = made({ options: { replicates: 2 } });
    assertDeepEqual([...design.blockIds], [1, 2, 3, 4].flatMap((b) => [b, b, b, b]));
    assertDeepEqual([...design.replicateIds], [1, 2].flatMap((r) => new Array(8).fill(r)));
    for (const r of [1, 2]) assertEqual(new Set(design.codedMatrix.filter((_, i) => design.replicateIds[i] === r).map((x) => x.join())).size, 8);
    for (const own of blocksOf(design)) assertEqual(new Set(own.map((r) => r[0] * r[1] * r[2])).size, 1);
  });
  test('center points: 3 in every block, and the planned runs say so', () => {
    const m = made({ options: { centerPoints: true, replicates: 2 } });
    assertEqual(read(m).summary.runs, 28);
    assertEqual(m.design.codedMatrix.length, 28);
    for (const own of blocksOf(m.design)) assertEqual(own.filter((r) => r.every((v) => v === 0)).length, 3);
  });
  test('it wins over whole replicates and survives save and load', () => {
    const m = made({ options: { replicates: 2, blockReplicates: true } });
    assertEqual(new Set(m.design.blockIds).size, 4);
    const again = State.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    assertDeepEqual([...again.design.blockIds], [...m.design.blockIds]);
    assertEqual(read(again).pending, false);
  });
  test('signatures name the split only when set', () => {
    assert(configSignature(plan({})) !== configSignature(plan({ split: 4 })));
    assert(!/block/.test(configSignature(plan({ split: 0 }))));
  });
});

suite('doe-planner split replicates — what is lost', () => {
  test('the lost interactions are named and left out of the planned model', () => {
    const m = made({ split: 4 });
    assertDeepEqual(read(m).blocking, { blocks: 4, runsPerBlock: 2, twoFactor: ['AB', 'AC', 'BC'], higher: [] });
    assertDeepEqual(snapshotOf(m, m.design).plannedTerms.terms, ['M0', 'M1', 'M2']);
  });
  test('only a three-factor interaction: the planned model stays whole', () => {
    const m = made({});
    assertDeepEqual(read(m).blocking, { blocks: 2, runsPerBlock: 4, twoFactor: [], higher: ['ABC'] });
    assertEqual(snapshotOf(m, m.design).plannedTerms.terms.length, 6);
  });
  test('center points do not hide a lost interaction', () => {
    const { terms } = snapshotOf(...((m) => [m, m.design])(made({ split: 4, options: { centerPoints: true } }))).plannedTerms;
    assertEqual(terms.some((id) => id.startsWith('I')), false);
  });
  test('whole replicates lose nothing, without blocks there is no entry', () => {
    const whole = made({ split: 0, options: { replicates: 2, blockReplicates: true } });
    assertDeepEqual(read(whole).blocking, { blocks: 2, runsPerBlock: 8, twoFactor: [], higher: [] });
    assertEqual(read(made({ split: 0 })).blocking, null);
  });
});

suite('doe-planner split replicates — model in the regression', () => {
  const preset = (o) => {
    const m = made(o);
    const d = m.design;
    const names = m.factors.map((_, j) => `X${j + 1}`);
    const y = d.codedMatrix.map((r, i) => 50 + 5 * r[0] - 3 * r[1] + r[2] + ((i * 7) % 5) * 0.3 + d.blockIds[i] * 2);
    const columns = Object.fromEntries(names.map((n, j) => [n, d.codedMatrix.map((r) => r[j])]));
    return designPreset(snapshotOf(m, d).plannedTerms.terms, names.map((id) => ({ id, kind: 'continuous' })), { columns, y }, null, [...d.blockIds]);
  };
  test('2^3 in two blocks: Lenth judges the planned model, ABC is not added', () => {
    const p = preset({});
    assertEqual(p.fullModel, true);
    assertDeepEqual([p.polyDegree, p.excludedTerms, p.notice.saturated], [2, ['X1²', 'X2²', 'X3²'], []]);
  });
  test('2^4 in two blocks leaves an error: no saturated model', () => {
    assertEqual(preset({ k: 4 }).fullModel, false);
  });
});
