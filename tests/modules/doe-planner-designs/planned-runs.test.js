/**
 * D.Mike — doe-planner: the announced run count is the one of the generated plan,
 * for every design type with its options.
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { checkConfig, plannedRuns } from '../../../js/modules/doe-planner/domain/designs/registry.js';
import { designFor } from '../../../js/modules/doe-planner/domain/generate.js';
import { stateWith, NO_SOURCE } from './state.js';

const NAMES = 'ABCDEFGHJK';

/**
 * @param {number} continuous number of two-level continuous factors
 * @param {number[]} [categorical] level count per categorical factor
 * @returns {Array<[string, string[], string?]>}
 */
const factors = (continuous, categorical = []) => [
  ...Array.from({ length: continuous }, () => 2).map((n) => ({ n, kind: undefined })),
  ...categorical.map((n) => ({ n, kind: 'categorical' })),
].map(({ n, kind }, i) => [NAMES[i], Array.from({ length: n }, (_, l) => String(l + 1)), kind]);

/** Generates the plan and compares its length with the announcement. */
function assertAnnounced(label, spec) {
  const m = stateWith({ seed: 7, ...spec });
  const check = checkConfig(m, NO_SOURCE);
  assertEqual(check.ok, true, `${label}: valid (${check.reason})`);
  assertEqual(plannedRuns(m), designFor(m, null).codedMatrix.length, label);
}

suite('doe-planner designs — announced runs equal the generated plan', () => {
  for (const replicates of [1, 3]) {
    const of = (/** @type {object} */ options = {}) => ({ ...options, replicates });
    const suffix = `, ${replicates} replicate(s)`;

    test(`central composite with categorical factors${suffix}`, () => {
      for (const [n, cat] of /** @type {Array<[number, number[]]>} */ ([[2, []], [2, [2]], [2, [3]], [2, [2, 3]], [3, [4]], [4, [2]]])) {
        for (const ccdCenterPoints of [0, 3, 5]) {
          assertAnnounced(`ccd ${n}+[${cat}], ${ccdCenterPoints} center`, { designType: 'ccd', factors: factors(n, cat), options: of({ ccdCenterPoints }) });
        }
      }
    });

    test(`Box-Behnken with categorical factors${suffix}`, () => {
      for (const [n, cat] of /** @type {Array<[number, number[]]>} */ ([[3, []], [3, [2]], [3, [3]], [3, [2, 3]], [4, [2]], [6, [2]], [7, [2]]])) {
        for (const bbCenterPoints of [0, 3, 5]) {
          assertAnnounced(`bb ${n}+[${cat}], ${bbCenterPoints} center`, { designType: 'bb', factors: factors(n, cat), options: of({ bbCenterPoints }) });
        }
      }
    });

    test(`full, fractional, Plackett-Burman and Taguchi${suffix}`, () => {
      for (const centerPoints of [false, true]) {
        const options = of({ centerPoints });
        assertAnnounced('full 2^3', { designType: 'full', factors: factors(3), options });
        assertAnnounced('full 2·2·3·4', { designType: 'full', factors: factors(2, [3, 4]), options });
        assertAnnounced('frac 2^(4-1)', { designType: 'frac', factors: factors(3, [2]), options, selectedRes: { k: 4, runs: 8, res: 'IV', p: 1 } });
        for (const k of [2, 3, 4, 7, 8]) assertAnnounced(`pb ${k}`, { designType: 'pb', factors: factors(k), options, selectedPBIdx: 0 });
        assertAnnounced('taguchi', { designType: 'taguchi', factors: factors(3), options });
        assertAnnounced('taguchi mixed', { designType: 'taguchi', factors: factors(1, [3, 3]), options });
      }
    });

    test(`optimal designs${suffix}`, () => {
      for (const designType of ['dopt', 'aopt', 'gopt']) {
        assertAnnounced(designType, { designType, factors: factors(2, [3]), options: of({ optimalRuns: 12, centerPoints: true }) });
      }
    });

    test(`designs in blocks${suffix}`, () => {
      for (const centerPoints of [false, true]) {
        assertAnnounced('full in 2 blocks', { designType: 'full', factors: factors(3), options: of({ centerPoints, blocksPerReplicate: 2 }) });
      }
      assertAnnounced('ccd in 2 blocks', { designType: 'ccd', factors: factors(3), options: of({ alphaType: 'orthogonal', blocksPerReplicate: 2 }) });
      assertAnnounced('bb in 3 blocks', { designType: 'bb', factors: factors(4), options: of({ blocksPerReplicate: 3 }) });
    });
  }

  test('replicates as blocks, with a categorical factor', () => {
    const options = { replicates: 2, blockReplicates: true };
    assertAnnounced('ccd', { designType: 'ccd', factors: factors(2, [3]), options });
    assertAnnounced('bb', { designType: 'bb', factors: factors(3, [2]), options });
  });

  test('hard-to-change factors do not change the number', () => {
    for (const [designType, n] of /** @type {Array<[string, number]>} */ ([['ccd', 2], ['bb', 3]])) {
      const m = stateWith({ designType, seed: 7, factors: factors(n, [2]) });
      m.factors[n].hardToChange = true;
      assertEqual(plannedRuns(m), designFor(m, null).codedMatrix.length, designType);
    }
  });

  test('no number where the plan cannot be made: too few continuous factors', () => {
    for (const [designType, n, reason] of /** @type {Array<[string, number, string]>} */ ([['ccd', 1, 'ccdTooFewContinuous'], ['bb', 2, 'bbUnavailable']])) {
      const m = stateWith({ designType, factors: factors(n, [2]) });
      assertEqual(plannedRuns(m), null);
      assertEqual(checkConfig(m, NO_SOURCE).reason, reason);
    }
  });
});
