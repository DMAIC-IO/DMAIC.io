/** Risk register: level per cell, numbers of open risks and the module for the closer look. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { assess } from '../../../js/modules/risk-register/domain/assessment.js';
import { FULL, withRisk } from './fixtures.js';

/** @param {string} probability @param {string} impact @param {object} [more] @returns {any} */
const risk = (probability, impact, more = {}) => ({ ...FULL.risks[0], probability, impact, ...more });
const lineOf = (/** @type {any} */ state, /** @type {string} */ id) => assess(state.risks).lines.find((l) => l.id === id);

suite('Risk register — assessment', () => {
  test('every cell of the matrix has its level', () => {
    const expected = [
      ['high', 'low', 'medium'], ['high', 'medium', 'high'], ['high', 'high', 'showStopper'],
      ['medium', 'low', 'low'], ['medium', 'medium', 'medium'], ['medium', 'high', 'high'],
      ['low', 'low', 'low'], ['low', 'medium', 'low'], ['low', 'high', 'medium'],
    ];
    assertDeepEqual(assess([]).cells, expected.map(([probability, impact, level]) => ({ probability, impact, level, count: 0 })));
    for (const [probability, impact, level] of expected) {
      const { lines, cells } = assess([risk(probability, impact)]);
      assertEqual(lines[0].level, level, `${probability}/${impact}`);
      assertDeepEqual(cells.filter((c) => c.count > 0), [{ probability, impact, level, count: 1 }]);
    }
  });

  test('without risks every number is 0', () => {
    const { lines, open, high, showStopper, unrated } = assess([]);
    assertDeepEqual([lines, open, high, showStopper, unrated], [[], 0, 0, 0, 0]);
  });

  test('the numbers count open risks; a show-stopper is not counted as high as well', () => {
    const { open, high, showStopper, unrated } = assess(FULL.risks);
    assertDeepEqual({ open, high, showStopper, unrated }, { open: 3, high: 1, showStopper: 1, unrated: 1 });
  });

  test('a half-rated risk is unrated, not low, and is in no cell', () => {
    for (const r of [risk('low', ''), risk('', 'low'), risk('', '')]) {
      const { lines, unrated, cells } = assess([r]);
      assertDeepEqual([lines[0].level, unrated, cells.some((c) => c.count > 0)], [null, 1, false]);
    }
  });

  test('a closed risk keeps its level but is in no number and needs no closer look', () => {
    const { lines, open, showStopper, unrated, cells } = assess([risk('high', 'high', { status: 'closed' }), risk('', '', { id: 'x', status: 'closed' })]);
    assertDeepEqual(lines[0], { id: 'oven', level: 'showStopper', residual: null, deepen: null });
    assertDeepEqual([open, showStopper, unrated, cells.some((c) => c.count > 0)], [0, 0, 0, false]);
  });

  test('from high on, the category decides where to look closer', () => {
    assertEqual(lineOf(FULL, 'oven')?.deepen, 'fmea');
    assertEqual(lineOf(FULL, 'drivers')?.deepen, 'stakeholder-analysis');
    assertEqual(lineOf(withRisk('drivers', { category: 'solution' }), 'drivers')?.deepen, 'fmea');
    assertEqual(lineOf(withRisk('drivers', { probability: 'low' }), 'drivers')?.deepen, null);
    assertEqual(lineOf(FULL, 'season')?.deepen, null);
  });

  test('the residual level uses the same cells; missing or half rated it is null', () => {
    const residual = (/** @type {object} */ more) => assess([risk('high', 'high', more)]).lines[0].residual;
    assertEqual(residual({}), null);
    assertEqual(residual({ residualProbability: 'low' }), null);
    assertEqual(residual({ residualProbability: '', residualImpact: 'low' }), null);
    for (const { probability, impact, level } of assess([]).cells) {
      assertEqual(residual({ residualProbability: probability, residualImpact: impact }), level, `${probability}/${impact}`);
    }
  });

  test('the residual rating changes no level, number, cell or hint', () => {
    const plain = (/** @type {any} */ a) => ({ ...a, lines: a.lines.map((/** @type {any} */ l) => ({ ...l, residual: null })) });
    const rated = withRisk('oven', { residualProbability: 'low', residualImpact: 'low' });
    assertDeepEqual(plain(assess(rated.risks)), assess(FULL.risks));
  });
});
