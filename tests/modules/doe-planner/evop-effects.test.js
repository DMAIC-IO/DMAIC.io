/**
 * DoE Planner: cumulative EVOP effects (domain/analysis.js, domain/read.js) —
 * aliased terms left out by rank and named, one least-squares fit over all
 * phases. Reference values: statsmodels OLS, tools/fixture-generator/evop_reference.py.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { computeEVOPEffects, evopSetting } from '../../../js/modules/doe-planner/domain/analysis.js';
import { evopCycles, evopOf } from '../../../js/modules/doe-planner/domain/read.js';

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
        if (e.errorLimit === null) {
          assertEqual(r.effects[i].errorLimit, null, `${e.term} limit`);
          assertEqual(r.effects[i].significant, null, `${e.term} verdict`);
        } else {
          assertClose(r.effects[i].errorLimit, e.errorLimit, 1e-8, `${e.term} limit`);
          assertEqual(r.effects[i].significant, Math.abs(e.effect) > e.errorLimit, `${e.term} verdict`);
        }
      });
      assertEqual(r.residualDf, c.expected.residualDf);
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
      { term: 'A×B', with: ['C'], withPhases: false }, { term: 'A×C', with: ['B'], withPhases: false },
      { term: 'B×C', with: ['A'], withPhases: false },
    ]);
  });

  test('a full factorial phase resolves the aliasing of an earlier fraction', () => {
    const r = computeEVOPEffects([cycle(HALF), cycle(FULL)]);
    assertEqual(r.effects.length, 6);
    assertDeepEqual(r.aliasedTerms, []);
    r.effects.forEach((e) => assertClose(e.cumulativeEffect, e.term === 'A' ? 10 : 0, 1e-9, e.term));
  });

  test('a center point is no run of a level: with its curvature in the model the limit is that of the factorial runs', () => {
    const y = [44, 56, 45, 55, 44, 56, 45, 55];
    const plain = computeEVOPEffects([cycle(FULL, { y, terms: ['M0', 'M1', 'M2'] })]);
    const centered = computeEVOPEffects([cycle([...FULL, [0, 0, 0]], { y: [...y, 50], terms: ['M0', 'M1', 'M2', 'Q0', 'Q1', 'Q2'] })]);
    assertDeepEqual(terms(centered), ABC);
    assertDeepEqual(centered.aliasedTerms, [], 'quadratic terms are not listed');
    assertEqual(centered.residualDf, plain.residualDf);
    assertClose(centered.effects[0].errorLimit, plain.effects[0].errorLimit, 1e-9);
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

suite('doe-planner evop effects: phases and error', () => {
  const SQUARE = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const sq = (y, rest = {}) => ({ cycleNumber: 1, codedMatrix: SQUARE, y, factorNames: ['A', 'B'], ...rest });

  test('a level shift between the phases enters neither the effects nor the limit', () => {
    const same = computeEVOPEffects([sq([50, 54, 51, 56]), sq([51, 54, 52, 55])]);
    const shifted = computeEVOPEffects([sq([50, 54, 51, 56]), sq([151, 154, 152, 155])]);
    same.effects.forEach((e, i) => {
      assertClose(shifted.effects[i].cumulativeEffect, e.cumulativeEffect, 1e-9, e.term);
      assertClose(shifted.effects[i].errorLimit, e.errorLimit, 1e-9, e.term);
    });
  });

  test('without a degree of freedom there is no verdict, and the advice is to repeat', () => {
    const r = computeEVOPEffects([sq([10, 20, 15, 26])]);
    assertEqual(r.residualDf, 0);
    assertDeepEqual(r.effects.map((e) => [e.errorLimit, e.significant]), [[null, null], [null, null], [null, null]]);
    assertEqual(r.overallRecommendation, 'repeat');
    // Three phases of single runs: still nothing to stop on.
    const single = [0, 1, 2].map((i) => sq([50 + i], { codedMatrix: [SQUARE[i]] }));
    assertEqual(computeEVOPEffects(single).residualDf, 0);
    assertEqual(computeEVOPEffects(single).overallRecommendation, 'repeat');
  });

  test('a factor that moves only with the phase is named, not dropped silently', () => {
    const held = (c, y) => ({ ...sq(y), codedMatrix: SQUARE.map((r) => [...r, c]), factorNames: ABC, terms: ['M0', 'M1', 'M2'] });
    const r = computeEVOPEffects([held(-1, [50, 54, 51, 56]), held(1, [60, 64, 62, 65])]);
    assertDeepEqual(terms(r), ['A', 'B']);
    assertDeepEqual(r.aliasedTerms, [{ term: 'C', with: [], withPhases: true }]);
  });

  test('a phase without any value adds no phase term', () => {
    const r = computeEVOPEffects([sq([50, 54, 51, 56]), sq([null, null, null, null]), sq([51, 54, 52, 55])]);
    assertEqual(r.residualDf, 3);
  });

  test('a response without spread: no effect counts, rounding noise neither', () => {
    const flat = computeEVOPEffects([sq([10.1, 10.1, 10.1, 10.1]), sq([10.3, 10.3, 10.3, 10.3])]);
    assertDeepEqual(flat.effects.map((e) => e.significant), [false, false, false]);
    const exact = computeEVOPEffects([sq([1000000.1, 1000004.1, 1000000.1, 1000004.1]), sq([1000001.7, 1000005.7, 1000001.7, 1000005.7])]);
    assertDeepEqual(exact.effects.map((e) => e.significant), [true, false, false]);
  });

  test('the summary stays when every effect is aliased with the phases', () => {
    const phase = (row, y) => ({ cycleNumber: 1, designType: 'full', options: {}, decision: 'repeat', design: { codedMatrix: [row] }, factors: ['A', 'B'].map((name) => ({ name, kind: 'continuous' })), yValues: [[y]] });
    const { summary } = evopOf({ projectMode: true, projectName: '', activePhaseIdx: 0, projectPhases: [phase([-1, -1], 5), phase([1, 1], 7)] });
    assertDeepEqual(summary.effects, []);
    // A×B is 1 in both runs and so goes with the mean, not with the phases.
    assertDeepEqual(summary.aliasedTerms.map((a) => [a.term, a.withPhases]), [['A', true], ['B', true], ['A×B', false]]);
  });
});

suite('doe-planner evop effects: blocks', () => {
  const AB = FULL.map((r) => (r[0] * r[1] < 0 ? 1 : 2));
  test('an interaction given up to the blocks in every phase is named with them, whatever block comes first', () => {
    const swapped = AB.map((b) => 3 - b);
    const r = computeEVOPEffects([cycle(FULL, { blocks: AB }), cycle(FULL, { blocks: swapped })]);
    assertDeepEqual(r.aliasedTerms, [{ term: 'A×B', with: [], withPhases: false, withBlocks: true }]);
  });

  test('the level of a block does not decide on the best point', () => {
    // The higher block has values only for runs with A low.
    const y = FULL.map((r, i) => (AB[i] === 1 ? (r[0] > 0 ? null : 145) : 50 + 5 * r[0]));
    const r = computeEVOPEffects([cycle(FULL, { y, blocks: AB, terms: ['M0'] })]);
    assertDeepEqual(r.bestPointCoded, FULL[3], 'the first run with A high');
  });

  test('a phase in blocks hands over its blocks and the interactions they take', () => {
    const phase = {
      cycleNumber: 1, designType: 'full', factors: ABC.map((name) => ({ name, levels: ['1', '2'], kind: 'continuous' })),
      options: { blocksPerReplicate: 2 }, design: { codedMatrix: FULL, blockIds: AB }, yValues: [FULL.map((r) => r[0])],
    };
    const [c] = evopCycles({ projectPhases: [phase] });
    assertDeepEqual(c.blocks, AB);
    assertTrue(c.terms.includes('I0_1'), 'AB is asked for, so that it can be named');
  });
});

suite('doe-planner evop effects: best operating point', () => {
  const SQUARE = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const at = (setting, y) => ({ cycleNumber: 1, codedMatrix: SQUARE, y, factorNames: ['A', 'B'], setting });
  const best = (cycles, setting) => computeEVOPEffects(cycles, setting).bestPointCoded;

  test('the level of a phase does not decide', () => {
    // Phase 2 lies 10 higher: 63 is its highest value, but 56 lies further above its phase.
    const cycles = [at('s', [50, 51, 50, 56]), at('s', [61, 63, 61, 62])];
    assertDeepEqual(best(cycles), [1, 1]);
    assertEqual(computeEVOPEffects(cycles).bestPointDescription, 'A=+, B=+');
  });

  test('a missing value does not shift the level of its phase', () => {
    // True effects A = 4, B = 2, phase 2 lies 10 higher and lacks its best run.
    assertDeepEqual(best([at('s', [47, 51, 49, 53]), at('s', [57, 61, 59, null])]), [1, 1]);
  });

  test('one phase: the run with the highest value', () => {
    assertDeepEqual(best([at('s', [50, 58, 51, 56])]), [1, -1]);
  });

  test('smaller is better: the lowest run after the level of its phase is taken out', () => {
    assertDeepEqual(computeEVOPEffects([at('s', [50, 58, 45, 56])], undefined, 'min').bestPointCoded, [-1, 1]);
    // Phase 1 lies 10 lower: 50 is the lowest value, but 57 lies further below its phase.
    const cycles = [at('s', [51, 50, 51, 50]), at('s', [61, 60, 57, 60])];
    assertDeepEqual(computeEVOPEffects(cycles, undefined, 'min').bestPointCoded, [-1, 1]);
  });

  test('smaller is better on y is larger is better on -y; the effects do not depend on the direction', () => {
    const cycles = [at('s', [50, 53, 48, 56]), at('s', [61, 63, 60, null])];
    const mirrored = cycles.map((c) => ({ ...c, y: c.y.map((v) => (v === null ? null : -v)) }));
    const min = computeEVOPEffects(cycles, undefined, 'min');
    assertDeepEqual(min.bestPointCoded, computeEVOPEffects(mirrored).bestPointCoded);
    const { effects, overallRecommendation } = computeEVOPEffects(cycles);
    assertDeepEqual([min.effects, min.overallRecommendation], [effects, overallRecommendation]);
  });

  test('without a direction the highest run wins; equal runs: the first one, in both directions', () => {
    const cycles = [at('s', [50, 58, 51, 56])];
    assertDeepEqual(computeEVOPEffects(cycles), computeEVOPEffects(cycles, undefined, 'max'));
    const flat = [at('s', [5, 5, 5, 5])];
    for (const goal of ['max', 'min']) assertDeepEqual(computeEVOPEffects(flat, undefined, goal).bestPointCoded, [-1, -1], goal);
  });

  test('phases at other levels do not compete', () => {
    const cycles = [at('old', [50, 90, 50, 90]), at('new', [90, 91, 92, 91])];
    assertDeepEqual(best(cycles), [-1, 1], 'the last phase');
    assertDeepEqual(best(cycles, 'old'), [1, -1], 'the setting asked for');
    assertDeepEqual(best(cycles, 'none'), [], 'no run at these levels');
  });

  test('no best point when the runs cannot be told from the phases', () => {
    const single = (row, y) => ({ ...at('s', [y]), codedMatrix: [row] });
    const r = computeEVOPEffects([single([-1, -1], 5), single([1, 1], 7)]);
    assertDeepEqual([r.bestPointCoded, r.bestPointDescription], [[], '']);
  });

  test('the setting compares levels as numbers', () => {
    const f = (...levels) => [{ name: 'A', levels }];
    assertEqual(evopSetting(f('95', '105')), evopSetting(f('95.0', '105')));
    assertTrue(evopSetting(f('95', '105')) !== evopSetting(f('100', '110')), 'other levels');
    assertTrue(evopSetting(f('x', 'y')) !== evopSetting(f('x', 'z')), 'categorical levels');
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
