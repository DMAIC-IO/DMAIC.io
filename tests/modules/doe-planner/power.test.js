/**
 * DoE planner: power with whole plots, blocks and runs in the middle — two
 * errors, the assumed variance ratio, the kinds of terms, and two-level plans
 * of 2.14.0 without any of these, whose values stay.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertDeepClose } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { configSignature, designSignature } from '../../../js/modules/doe-planner/domain/signatures.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { evaluateDesign, computePowerAnalysis } from '../../../js/modules/doe-planner/domain/analysis.js';
import { faultyPB } from '../doe-planner-designs/faulty-pb.js';

const { plans: PLANS, splitPlots: SPLIT_PLOTS } = await (await fetch(new URL('./fixtures/stored-evaluations-2.14.0.json', import.meta.url))).json();
const plain = (v) => JSON.parse(JSON.stringify(v));
const read = (m) => evaluateDerived(m, { sheet: () => null, values: () => null });
const load = (state) => State.fromJSON(plain(state));
const base = plain(new State().toJSON());

/** A made 2^3 design; `hard` are the hard-to-change factors. */
const made = ({ hard = [], options = {} } = {}) => {
  const m = State.fromJSON({
    ...plain(base),
    factors: ['A', 'B', 'C'].map((name, j) => ({ id: j + 1, name, unit: '', kind: 'continuous', levels: ['10', '20'], ...(hard.includes(j) ? { hardToChange: true } : {}) })),
    responses: [{ name: 'Y', unit: '' }],
    options: { ...base.options, ...options },
  });
  m.regenerate();
  return m;
};
/** Power in percent for effects of 1, 1.5 and 2 standard deviations. */
const percent = (rows) => rows.slice(1, 4).map((r) => Math.round(100 * r.power));
const hardGroup = (m) => (read(m).evaluation.powerGroups ?? []).find((g) => g.error === 'wholePlot');
const powers = (m) => {
  const hard = hardGroup(m);
  return [percent(read(m).evaluation.power), hard ? percent(hard.rows) : null];
};
/** The model name is there only while the module is loaded on the same page. */
const unnamed = ({ _schema: { version }, ...rest }) => ({ _schema: { version }, ...rest });
/** Without the last digits, in which Node and the browser differ for a power like det^(1/p). */
const rounded = (v) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' ? Number(x.toPrecision(12)) : x)));
/** Plans of 2.14.0 in which every factor is low or high in every run and all columns are orthogonal. */
const UNCHANGED = ['full', 'saturated', 'fraction', 'Plackett-Burman', 'Taguchi'];

suite('doe-planner power — two-level plans without whole plots, blocks and center points', () => {
  const same = PLANS.filter(({ state }) => UNCHANGED.includes(state.doeName));
  test('all are there', () => assertEqual(same.length, UNCHANGED.length));
  for (const { state, evaluation } of same) {
    // Relative 1e-12, not bit for bit: the power goes through Math.exp and Math.log, whose
    // last bits differ between Chromium 149 and 151 (measured: two power values, last digit).
    test(`${state.doeName}: the evaluation of 2.14.0`, () => assertDeepClose(plain(read(load(state)).evaluation), evaluation));
  }
});

suite('doe-planner power — runs in the middle and correlated columns', () => {
  // Power in percent for an effect of 2 standard deviations: 2.14.0, then per group of kinds.
  const expected = {
    'full, two replicates, center points': [99, { 'main interaction': 96, quadratic: 49 }],
    'full, three levels': [100, { main: 98, interaction: 90, quadratic: 64 }],
    'central composite': [94, { main: 88, interaction: 68, quadratic: 82 }],
    'Box-Behnken': [87, { main: 62, interaction: 37, quadratic: 35 }],
  };
  const changed = PLANS.filter(({ state }) => !UNCHANGED.includes(state.doeName));
  for (const { state, evaluation } of changed) {
    test(`${state.doeName}: only the power changes, the plan stays`, () => {
      const m = load(state);
      assertDeepEqual(unnamed(plain(m.toJSON())), unnamed(state));
      const { power, powerGroups: _groups, ...rest } = plain(read(m).evaluation);
      const { power: old, ...stored } = evaluation;
      assertDeepEqual(rounded(rest), rounded(stored));
      power.forEach((row, i) => {
        assertEqual(row.dfError, old[i].dfError);
        assert(row.power < old[i].power, `${row.power} is less than ${old[i].power}`);
      });
    });
  }
  for (const [name, [before, now]] of Object.entries(expected)) {
    test(`${name}: before and after per kind of terms`, () => {
      const { state, evaluation } = PLANS.find((p) => p.state.doeName === name);
      const { power, powerGroups } = read(load(state)).evaluation;
      assertEqual(Math.round(100 * evaluation.power[3].power), before);
      assertDeepEqual(Object.fromEntries(powerGroups.map((g) => [g.kinds.join(' '), Math.round(100 * g.rows[3].power)])), now);
      assertDeepEqual(plain(power), plain(powerGroups[0].rows));
    });
  }
  test('D-optimal: before and after', () => {
    const { state, evaluation } = PLANS.find((p) => p.state.doeName === 'D-optimal');
    assertDeepEqual([percent(evaluation.power), percent(read(load(state)).evaluation.power)], [[29, 55, 79], [27, 51, 74]]);
  });
  test('Plackett-Burman of 2.11.0 with correlated columns: before and after', () => {
    const terms = ['M0', 'M1', 'M2', 'M3'];
    const old = computePowerAnalysis(8, 4, [0.5, 1, 1.5, 2, 3], 0.05, { terms });
    assertDeepEqual([percent(old), percent(evaluateDesign(faultyPB(4), 4, 0, 'pb', 0.05, { terms }).power)], [[17, 32, 49], [11, 19, 29]]);
  });
  test('the groups name their terms and the error', () => {
    const { powerGroups } = read(load(PLANS.find((p) => p.state.doeName === 'Box-Behnken').state)).evaluation;
    assertDeepEqual(powerGroups.map((g) => [g.error, g.terms, 'varianceRatio' in g]), [
      ['run', ['A', 'B', 'C'], false], ['run', ['AB', 'AC', 'BC'], false], ['run', ['A²', 'B²', 'C²'], false]]);
  });
});

suite('doe-planner power — hard-to-change factors', () => {
  test('before and after: 2^3 with A hard to change', () => {
    assertDeepEqual(powers(made({ hard: [0], options: { replicates: 3 } })), [[62, 92, 99], [14, 25, 39]]);
    assertDeepEqual(powers(made({ hard: [0], options: { replicates: 2 } })), [[41, 73, 93], [9, 13, 19]]);
  });
  test('the variance ratio moves only the hard factors', () => {
    const at = (options) => powers(made({ hard: [0], options: { replicates: 3, ...options } }));
    assertDeepEqual(at({ wholePlotVarianceRatio: 0.25 }), [[62, 92, 99], [27, 51, 74]]);
    assertDeepEqual(at({ wholePlotVarianceRatio: 2 }), [[62, 92, 99], [10, 16, 24]]);
    assertDeepEqual(at({ wholePlotVarianceRatio: 1 }), at({}));
  });
  test('the terms are named: hard factors and their interaction', () => {
    const { terms, varianceRatio } = hardGroup(made({ hard: [0, 1], options: { replicates: 2 } }));
    assertDeepEqual([terms, varianceRatio], [['A', 'B', 'AB'], 1]);
  });
  test('without degrees of freedom of the whole plot error there is no power', () => {
    const { rows } = hardGroup(made({ hard: [0] }));
    assertDeepEqual(rows.map((r) => [r.power, r.dfError]), rows.map(() => [null, 0]));
  });
  test('a central composite design has main effect and quadratic term of its own', () => {
    const { powerGroups } = read(load(SPLIT_PLOTS[1].state)).evaluation;
    assertDeepEqual(powerGroups.map((g) => [g.error, g.kinds.join(' '), g.terms.join(' ')]), [
      ['wholePlot', 'main', 'A'], ['wholePlot', 'quadratic', 'A²'],
      ['run', 'main', 'B C'], ['run', 'interaction', 'AB AC BC'], ['run', 'quadratic', 'B² C²']]);
    for (const g of powerGroups) assert(g.rows[1].power < SPLIT_PLOTS[1].evaluation.power[1].power, 'less than 2.14.0 stated');
  });
});

suite('doe-planner power — blocks', () => {
  test('blocks cost degrees of freedom', () => {
    assertDeepEqual(powers(made({ options: { replicates: 3, blockReplicates: true } })), [[63, 93, 100], null]);
    assertDeepEqual(powers(made({ options: { replicates: 2, blocksPerReplicate: 2 } })), [[39, 71, 91], null]);
    assertDeepEqual(powers(made({ options: { blocksPerReplicate: 4 } })), [[9, 13, 18], null]);
  });
});

suite('doe-planner power — orthogonal blocks of response surface designs', () => {
  // Expected: R, pf(qf(.95, 1, df), 1, df, delta^2 / 4 / variance) with df and variances of lm with blocks.
  const surface = (designType, k, options) => {
    const m = State.fromJSON({
      ...plain(base), designType,
      factors: Array.from({ length: k }, (_, j) => ({ id: j + 1, name: `F${j + 1}`, unit: '', kind: 'continuous', levels: ['10', '20'] })),
      responses: [{ name: 'Y', unit: '' }],
      options: { ...base.options, alphaType: 'orthogonal', ...options },
    });
    m.regenerate();
    const { power, powerGroups } = read(m).evaluation;
    return { df: power[0].dfError, groups: (powerGroups ?? []).map((g) => [g.kinds.join('+'), percent(g.rows)]) };
  };
  test('central composite in 6, 6 and 8 runs: blocks take 2 of 10 degrees of freedom', () => {
    assertDeepEqual(surface('ccd', 3, { blocksPerReplicate: 3, ccdCenterPoints: 2 }),
      { df: 8, groups: [['main', [36, 67, 89]], ['interaction', [24, 46, 70]], ['quadratic', [36, 67, 89]]] });
  });
  test('Box-Behnken in three blocks of 11 runs', () => {
    assertDeepEqual(surface('bb', 4, { blocksPerReplicate: 3, bbCenterPoints: 3 }),
      { df: 16, groups: [['main', [37, 68, 90]], ['interaction', [16, 29, 47]], ['quadratic', [25, 49, 73]]] });
  });
});

suite('doe-planner power — stored split-plot designs of 2.14.0', () => {
  for (const { state, evaluation } of SPLIT_PLOTS) {
    test(`${state.doeName}: only the power changes`, () => {
      const m = load(state);
      assertDeepEqual(unnamed(plain(m.toJSON())), unnamed(state));
      const { power: _now, powerGroups, ...rest } = plain(read(m).evaluation);
      const { power: _then, ...stored } = evaluation;
      assertDeepEqual(rounded(rest), rounded(stored));
      assertEqual(powerGroups[0].error, 'wholePlot');
    });
  }
  test('the variance ratio changes neither plan nor binding', () => {
    const m = made({ hard: [0], options: { replicates: 2 } });
    const before = [configSignature(m), designSignature(m)];
    m.options = { ...plain(m.options), wholePlotVarianceRatio: 3 };
    assertDeepEqual([configSignature(m), designSignature(m)], before);
    assertEqual(read(m).pending, false);
    assertEqual(load(m.toJSON()).options.wholePlotVarianceRatio, 3);
  });
});
