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
    assertEqual(reason({ projectMode: true }), null);
    assertEqual(reason({ ...FRAC_5_1, split: 4 }), null);
  });
  test('every other plan is refused with its reason', () => {
    assertEqual(reason({ designType: 'taguchi' }), 'blocksTwoLevelOnly');
    assertEqual(reason({ levels: ['1', '2', '3'] }), 'blocksTwoLevelOnly');
    assertEqual(reason({ hard: [0], split: 4 }), 'blocksNotPossible');
    assertEqual(reason({ hard: [0, 1, 2] }), 'allFactorsHard');
    assertEqual(reason({ split: 3 }), 'blocksNotPossible');
    assertEqual(reason({ split: 8 }), 'blocksNotPossible');
    assertEqual(reason({ ...FRAC_5_1, split: 8 }), 'blocksNotPossible');
    assertEqual(reason({ designType: 'dopt', options: { optimalRuns: 12, optimalActiveTerms: ['M0', 'M1', 'M2'] } }), null);
  });
  test('only possible splits are offered, with the runs per block', () => {
    assertDeepEqual(possibleSplits(plan({})), [{ blocks: 2, runs: 4 }, { blocks: 4, runs: 2 }]);
    assertDeepEqual(possibleSplits(plan({ options: { centerPoints: true } })), [{ blocks: 2, runs: 7 }, { blocks: 4, runs: 5 }]);
    assertDeepEqual(possibleSplits(plan(FRAC_5_1)).map((s) => s.blocks), [2, 4]);
    assertDeepEqual(possibleSplits(plan({ hard: [0] })), [{ blocks: 2, runs: 4 }]);
    assertDeepEqual(possibleSplits(plan({ designType: 'taguchi' })), []);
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

suite('doe-planner split replicates — different interactions per replicate', () => {
  const partial = { replicates: 2, partialConfounding: true };
  test('nothing is lost for good, what only one replicate estimates is named', () => {
    const m = made({ options: partial });
    const { blocks, twoFactor, higher, partial: some, coarse } = read(m).blocking;
    assertDeepEqual([blocks, twoFactor, higher, coarse], [4, [], [], undefined]);
    assertEqual(some.length, 2);
    assertDeepEqual(some[1], { term: 'ABC', replicates: 1 });
    assertEqual(some[0].term.length, 2);
    assertEqual(snapshotOf(m, m.design).plannedTerms.terms.length, 6);
  });
  test('2^4 in 4 blocks: the same split loses a two-factor interaction, different ones do not', () => {
    const same = made({ k: 4, split: 4, options: { replicates: 2 } });
    const varied = made({ k: 4, split: 4, options: partial });
    assertEqual(read(same).blocking.twoFactor.length, 1);
    assertDeepEqual(read(varied).blocking.twoFactor, []);
    assertEqual(snapshotOf(varied, varied.design).plannedTerms.terms.length, 10);
  });
  test('2^3 in 4 blocks has one split only: the interactions stay lost', () => {
    assertDeepEqual(read(made({ split: 4, options: partial })).blocking.twoFactor, ['AB', 'AC', 'BC']);
  });
  test('the option counts only where it can work', () => {
    const at = (options, more = {}) => configSignature(plan({ options, ...more }));
    assert(at({ replicates: 2 }) !== at(partial));
    assertEqual(at({ replicates: 1 }), at({ replicates: 1, partialConfounding: true }));
    assertEqual(at({ replicates: 2 }, { split: 0 }), at(partial, { split: 0 }));
  });
  test('the power of interactions falls, that of main effects does not', () => {
    const powerOf = (options) => {
      const { power, powerGroups } = read(made({ options })).evaluation;
      const at = (kind) => (powerGroups?.find((g) => g.kinds.includes(kind))?.rows ?? power)[2].power;
      return { main: at('main'), two: at('interaction') };
    };
    const [same, varied] = [powerOf({ replicates: 2 }), powerOf(partial)];
    assert(same.two === same.main, JSON.stringify(same));
    assert(varied.two < varied.main - 0.05, JSON.stringify(varied));
  });
});

suite('doe-planner split replicates — whole plots within the blocks', () => {
  test('2^3, A hard: BC moves to the error between whole plots and is named', () => {
    const m = made({ hard: [0], options: { replicates: 2 } });
    const { blocking, splitPlot } = read(m);
    assertDeepEqual(blocking, { blocks: 4, runsPerBlock: 4, twoFactor: [], higher: ['ABC'], coarse: ['BC'] });
    assertDeepEqual([splitPlot.wholePlots, splitPlot.runsPerPlot], [8, 2]);
    // 8 whole plots: 4 blocks, A and BC leave 2.
    assertEqual(splitPlot.errorDf, 2);
    assertEqual(read(m).pending, false);
  });
  test('2^4 with two hard factors and center points: runs of a whole plot stand together in one block', () => {
    const { design } = made({ k: 4, hard: [0, 1], options: { centerPoints: true } });
    const plots = new Map();
    design.wholePlotIds.forEach((w, i) => plots.set(w, [...(plots.get(w) ?? []), i]));
    for (const at of plots.values()) {
      assertEqual(at[at.length - 1] - at[0] + 1, at.length);
      assertEqual(new Set(at.map((i) => `${design.blockIds[i]}|${design.codedMatrix[i].slice(0, 2)}`)).size, 1);
    }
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
