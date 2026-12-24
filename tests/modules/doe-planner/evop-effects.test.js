/**
 * DoE Planner: cumulative EVOP effects (domain/analysis.js, domain/read.js) —
 * aliased terms left out by rank and named, one least-squares fit over all
 * phases. Reference values: statsmodels OLS, tools/fixture-generator/evop_reference.py.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { computeEVOPEffects } from '../../../js/modules/doe-planner/domain/analysis.js';
import { evopCycles } from '../../../js/modules/doe-planner/domain/read.js';

const fixtures = await (await fetch(new URL('../../fixtures/doe/evop.fixtures.json', import.meta.url))).json();

const HALF = [[-1, -1, 1], [1, -1, -1], [-1, 1, -1], [1, 1, 1]]; // C = AB
const FULL = [-1, 1].flatMap((c) => [-1, 1].flatMap((b) => [-1, 1].map((a) => [a, b, c])));
const ABC = ['A', 'B', 'C'];
/** One cycle whose response depends on A only: effect 10. */
const cycle = (codedMatrix, rest = {}) => ({
  cycleNumber: 1, codedMatrix, y: codedMatrix.map((r) => 50 + 5 * r[0]), factorNames: ABC, ...rest,
});
const terms = (r) => r.effects.map((e) => e.term);

suite('doe-planner evop effects: reference values', () => {
  for (const c of fixtures.test_cases) {
    test(`${c.id}: ${c.description}`, () => {
      const r = computeEVOPEffects(c.inputs.phases.map((p, i) => ({
        ...p, cycleNumber: i + 1, factorNames: p.codedMatrix[0].map((_v, j) => String.fromCharCode(65 + j)),
      })));
      assertDeepEqual(terms(r), c.expected.effects.map((e) => e.term));
      c.expected.effects.forEach((e, i) => {
        assertClose(r.effects[i].cumulativeEffect, e.effect, 1e-8, `${e.term} effect`);
        assertClose(r.effects[i].errorLimit, e.errorLimit, 1e-8, `${e.term} limit`);
      });
      assertEqual(r.aliasedTerms.length, c.expected.dropped);
    });
  }
});

suite('doe-planner evop effects: aliased designs', () => {
  test('a pure main effect of a 2^(3-1) is significant once; the aliases are named', () => {
    const r = computeEVOPEffects([cycle(HALF), cycle(HALF)]);
    assertDeepEqual(terms(r), ABC);
    assertDeepEqual(r.effects.filter((e) => e.significant).map((e) => e.term), ['A']);
    assertDeepEqual(r.aliasedTerms, [
      { term: 'A×B', with: ['C'] }, { term: 'A×C', with: ['B'] }, { term: 'B×C', with: ['A'] },
    ]);
  });

  test('a full factorial phase resolves the aliasing of an earlier fraction', () => {
    const r = computeEVOPEffects([cycle(HALF), cycle(FULL)]);
    assertEqual(r.effects.length, 6);
    assertDeepEqual(r.aliasedTerms, []);
    r.effects.forEach((e) => assertClose(e.cumulativeEffect, e.term === 'A' ? 10 : 0, 1e-9, e.term));
  });

  test('center points are no runs of a level: the limit is that of the factorial runs', () => {
    const y = [44, 56, 45, 55, 44, 56, 45, 55];
    const plain = computeEVOPEffects([cycle(FULL, { y })]);
    const centered = computeEVOPEffects([cycle([...FULL, [0, 0, 0]], { y: [...y, 50], terms: ['M0', 'M1', 'M2', 'Q0', 'Q1', 'Q2'] })]);
    assertDeepEqual(terms(centered), ABC);
    assertDeepEqual(centered.aliasedTerms, [], 'quadratic terms are not listed');
    // Same factorial part, one more degree of freedom for sigma.
    assertClose(centered.effects[0].errorLimit, plain.effects[0].errorLimit * Math.sqrt(7 / 8), 1e-9);
  });

  test('a phase with fewer factors and missing values do not break the fit', () => {
    const r = computeEVOPEffects([cycle(FULL), cycle([[-1, -1], [1, -1], [-1, 1], [1, 1]], { y: [45, 55, null, 55] })]);
    assertEqual(r.totalRuns, 11);
    assertTrue(r.effects.every((e) => Number.isFinite(e.cumulativeEffect)), 'finite');
    assertClose(r.effects[0].cumulativeEffect, 10, 1e-9);
  });

  test('a single value estimates nothing', () => {
    const r = computeEVOPEffects([cycle(FULL.slice(0, 1))]);
    assertDeepEqual(r.effects, []);
    assertDeepEqual(r.bestPointCoded, FULL[0]);
  });
});

suite('doe-planner evop effects: terms of the phase', () => {
  const phase = (designType, codedMatrix, options = {}) => ({
    cycleNumber: 1, designType, options, design: { codedMatrix },
    factors: ABC.map((name) => ({ name, kind: 'continuous' })), yValues: [codedMatrix.map((r) => 50 + 5 * r[0])],
  });
  const termsOf = (...phases) => evopCycles({ projectPhases: phases }).map((c) => c.terms);

  test('Plackett-Burman main effects only, other designs with interactions', () => {
    assertDeepEqual(termsOf(phase('pb', HALF), phase('frac', HALF)), [
      ['M0', 'M1', 'M2'], ['M0', 'M1', 'M2', 'I0_1', 'I0_2', 'I1_2'],
    ]);
  });

  test('an optimal design takes the terms chosen in its phase', () => {
    assertDeepEqual(termsOf(phase('dopt', FULL, { optimalActiveTerms: ['M0', 'M1', 'I0_1'] })), [['M0', 'M1', 'I0_1']]);
  });
});
