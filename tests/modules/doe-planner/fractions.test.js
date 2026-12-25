/**
 * DoE planner: the resolution of every fraction against its runs and the
 * catalogue of FrF2, and fractions stored by 2.14.0 with a resolution stated
 * too high: same runs and numbers, right aliases, a notice, and the same
 * regression of their measurements.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { FRAC, GENERATORS } from '../../../js/modules/doe-planner/domain/tables.js';
import { fractionGenerators, overstatedResolution, shortestWords } from '../../../js/modules/doe-planner/domain/designs/fraction.js';
import { fractionalFactorial } from '../../../js/engines/doe-planner-engine.js';
import { snapshotOf } from '../../../js/modules/doe-planner/domain/experiment.js';
import { State as Regression } from '../../../js/modules/regression/domain/model.js';
import { pendingPresetFields } from '../../../js/modules/regression/domain/design-preset.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { storedSource } from '../../helpers/stored-source.js';

const json = async (path) => (await fetch(new URL(path, import.meta.url))).json();
const { test_cases: CATALOGUE } = await json('../../fixtures/doe/fraction-catalogue.fixtures.json');
const { projects: STORED } = await json('./fixtures/stored-fractions-2.14.0.json');
const { cases: REGRESSIONS } = await json('./fixtures/stored-fraction-regressions-2.14.0.json');
const ROMAN = ['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const read = (m) => evaluateDerived(m, { sheet: () => null, values: () => null });

/** Shortest set of factors whose product is constant over the runs, by trying them all. */
function shortestWord(coded) {
  const k = coded[0].length;
  const constant = (from, left, product) => {
    if (left === 0) return product.every((v) => v === product[0]);
    for (let f = from; f <= k - left; f++) if (constant(f + 1, left - 1, product.map((v, i) => v * coded[i][f]))) return true;
    return false;
  };
  for (let length = 1; length <= k; length++) if (constant(0, length, coded.map(() => 1))) return length;
  return 0;
}

/** Correct plans that keep their runs although the catalogue has a higher resolution. */
const BELOW_CATALOGUE = ['8/128', '9/128', '10/128', '11/128'];

suite('doe-planner fractions — resolution', () => {
  for (const { k, runs, p, res } of FRAC.filter((f) => f.p > 0)) {
    test(`${k} factors in ${runs} runs: ${res}`, () => {
      const coded = fractionalFactorial(k, p);
      assertEqual(coded.length, runs);
      assertEqual(ROMAN[shortestWord(coded)], res, 'stated against the runs');
      assertEqual(GENERATORS[`${k}-${p}`].length, p, 'one generator per generated factor');
      assertDeepEqual(fractionGenerators(coded, p), GENERATORS[`${k}-${p}`]);
      assertEqual(ROMAN[shortestWords(GENERATORS[`${k}-${p}`], k)[0].length], res);
      const best = ROMAN[CATALOGUE.find((c) => c.inputs.k === k && c.inputs.runs === runs).expected.resolution];
      assertEqual(res !== best, BELOW_CATALOGUE.includes(`${k}/${runs}`), `catalogue: ${best}`);
    });
  }
});

suite('doe-planner fractions — stored by 2.14.0', () => {
  const expected = {
    '2^(8-2)': { stated: 'V', actual: 'IV', words: ['ABCG', 'ABDH', 'CDGH'] },
    '2^(8-4)': { stated: 'IV', actual: 'III', words: ['ABE', 'ACF', 'AGH', 'BCG', 'BFH', 'CEH', 'EFG'] },
    '2^(6-2)': null,
  };
  for (const { state, evaluation } of STORED) {
    const load = () => State.fromJSON(JSON.parse(JSON.stringify(state)));
    test(`${state.doeName}: design and numbers unchanged`, () => {
      const m = load();
      assertDeepEqual(JSON.parse(JSON.stringify(m.toJSON().design)), state.design);
      const d = read(m);
      assertEqual(d.pending, false);
      for (const key of ['efficiency', 'vif', 'power']) assertDeepEqual(JSON.parse(JSON.stringify(d.evaluation[key])), evaluation[key], key);
    });
    test(`${state.doeName}: every listed alias is one in the runs`, () => {
      const m = load();
      const { alias } = read(m).evaluation;
      const column = (term) => m.design.codedMatrix.map((r) => [...term].reduce((v, l) => v * r[l.charCodeAt(0) - 65], 1));
      const same = (a, b) => { const x = column(a); const y = column(b); return Math.abs(x.reduce((s, v, i) => s + v * y[i], 0)) === x.length; };
      assert(alias.aliases.length > 0);
      for (const { term, aliasedWith } of alias.aliases) for (const other of aliasedWith) assert(same(term, other), `${term} = ${other}`);
      for (const g of alias.generators) assert(same(...g.split(' = ')), g);
      if (expected[state.doeName] === null) assertDeepEqual(JSON.parse(JSON.stringify(alias)), evaluation.alias);
    });
    test(`${state.doeName}: resolution stated too high`, () => {
      const { design } = load();
      const flaw = overstatedResolution(design);
      const named = flaw && { ...flaw, words: flaw.words.map((w) => w.map((f) => String.fromCharCode(65 + f)).join('')) };
      assertDeepEqual(named, expected[state.doeName]);
      for (const w of flaw?.words ?? []) {
        const product = design.codedMatrix.map((r) => w.reduce((v, f) => v * r[f], 1));
        assert(product.every((v) => v === product[0]), `constant in the runs: ${w}`);
      }
    });
  }
  test('made anew, the plan has the stated resolution', () => {
    for (const { state } of STORED) {
      const m = State.fromJSON({ ...JSON.parse(JSON.stringify(state)), seed: 5 });
      m.regenerate();
      assertEqual(overstatedResolution(m.design), null, state.doeName);
    }
  });
  test('replicates, center points and other designs', () => {
    const { state } = STORED[1];
    const m = State.fromJSON({ ...JSON.parse(JSON.stringify(state)), options: { ...state.options, replicates: 2, centerPoints: true } });
    m.regenerate();
    assertDeepEqual(fractionGenerators(m.design.codedMatrix, 4), GENERATORS['8-4']);
    assertEqual(overstatedResolution(null), null);
    assertEqual(fractionGenerators([[1, 0], [0, 1]], 1), null);
  });
});

suite('doe-planner fractions — regression of measured plans of 2.14.0', () => {
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const at = (columnId) => ({ instanceId: 'ws', sheetId: 'sh', columnId });
  /** Equal but for the last digits of a number; the path of the first difference, or null. */
  const difference = (a, b, path = '') => {
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-9 * Math.max(1e-3, Math.abs(b)) ? null : `${path}: ${a} instead of ${b}`;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b ? null : `${path}: ${a} instead of ${b}`;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = difference(a[key], b[key], `${path}.${key}`);
      if (found) return found;
    }
    return null;
  };
  for (const { name, plan, y, terms, regression, result, effects } of REGRESSIONS) {
    const setup = () => {
      const m = State.fromJSON(plain(plan));
      const columns = [
        ...m.factors.map((f, j) => ({ id: f.name, name: f.name, type: 'numeric', values: m.design.actualMatrix.map((r) => Number(r[j])) })),
        { id: 'y', name: 'Y', type: 'numeric', values: y },
      ];
      return { m, src: storedSource({ ws: { sheets: [{ id: 'sh', name: 'S', state: { columns } }] } }) };
    };
    const same = (reg, src) => {
      const d = evaluateDerived(reg, src, undefined, (k) => k);
      assertEqual(difference(plain(d.result), result), null, 'coefficients, p-values, ANOVA');
      assertEqual(difference(plain(d.effects), effects), null, 'effects');
    };
    test(`${name}: a stored regression keeps its result`, () => {
      const { src } = setup();
      assert(result.coefficients.length > 8);
      assertEqual(result.coefficients.every((c) => c.pval === null), result.saturated === true, 'p-values unless saturated');
      same(Regression.fromJSON(plain(regression)), src);
    });
    test(`${name}: taken over anew, model and result are the same`, () => {
      const { m, src } = setup();
      assertDeepEqual(plain(snapshotOf(m, m.design).plannedTerms.terms), terms);
      const reg = new Regression();
      reg.importExperiment({ colRefs: m.factors.map((f) => at(f.name)), yRef: at('y'), designTerms: terms, source: { experimentId: 'doe', sourceColumn: 'y', transform: 'identity' } });
      Object.assign(reg, pendingPresetFields(reg, src).fields);
      assertDeepEqual(plain([reg.polyDegree, reg.excludedTerms, reg.designNotice]), plain([regression.polyDegree, regression.excludedTerms, regression.designNotice]));
      same(reg, src);
    });
  }
});
