/** Risk register: the risks as a table, the content as a tree. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { State } from '../../../js/modules/risk-register/domain/model.js';
import { riskTable } from '../../../js/modules/risk-register/domain/tables.js';
import { toRows, toTree } from '../../../js/modules/risk-register/io/export.js';
import { FULL, withRisk } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : key);
/** @param {any} m @returns {any} */
const model = (m) => State.fromJSON(structuredClone(m));

suite('Risk register — exports', () => {
  test('a row per risk with its level; a missing rating stays empty', () => {
    assertDeepEqual(toRows(model(FULL), t), [
      ['risk', 'category', 'probability', 'impact', 'level', 'measure', 'owner', 'status'],
      ['New oven arrives late', 'category_implementation', 'rating_high', 'rating_high', 'level_showStopper', 'Order now', 'Kim', 'status_open'],
      ['Drivers reject the route planner', 'category_acceptance', 'rating_medium', 'rating_high', 'level_high', 'Pilot with two drivers', 'Alex', 'status_open'],
      ['Route planner fails', 'category_solution', 'rating_high', 'rating_medium', 'level_high', 'Paper map', '', 'status_closed'],
      ['Peak season', 'category_implementation', 'rating_low', '', '', '', '', 'status_open'],
    ]);
  });

  test('residual columns appear once a risk has a residual rating', () => {
    const table = riskTable(model(withRisk('oven', { residualProbability: 'low', residualImpact: 'medium' })), t);
    checkTableDescriptor(table);
    assertDeepEqual(table?.columns.map((c) => c.label), ['risk', 'category', 'probability', 'impact', 'level', 'measure',
      'residualProbability', 'residualImpact', 'residualLevel', 'owner', 'status']);
    assertDeepEqual(table?.rows[0].slice(6, 9), ['rating_low', 'rating_medium', 'level_low']);
    assertDeepEqual(table?.rows[1].slice(6, 9), ['', '', '']);
  });

  test('the descriptor is valid; an unnamed risk gets its placeholder', () => {
    const table = riskTable(model(withRisk('drivers', { name: ' ' })), t);
    checkTableDescriptor(table);
    assertEqual(table?.rows[1][0], 'unnamedRisk 2');
  });

  test('without risks there is no table', () => {
    assertEqual(riskTable(model({ risks: [] }), t), null);
    assertEqual(toRows(model({ risks: [] }), t), null);
  });

  test('the tree holds content and assessment', () => {
    const tree = /** @type {any} */ (toTree(model(FULL)));
    assertDeepEqual(Object.keys(tree), ['risks', 'assessment']);
    assertDeepEqual(tree.risks, FULL.risks);
    assertEqual(tree.assessment.unrated, 1);
  });
});
