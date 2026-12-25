/** Risk register: the linkable risk list (domain/tables.js) — keys, row names and what a link leaves empty. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/risk-register/domain/tables.js';
import { State } from '../../../js/modules/risk-register/domain/model.js';
import { derivedReader } from '../../../js/core/derived.js';
import { rowKeys } from '../../../js/core/table-pin/pins.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { FULL, withRisk } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : key);
const SRC = sheetSource({});
/** @param {any} state */
function build(state) {
  const model = State.fromJSON(structuredClone(state));
  const table = tables.risks({ model, d: derivedReader(model, SRC, t), src: SRC, t, params: {} });
  return table && checkLinkable('risk-register', 'risks', table);
}

suite('Risk register — linkable risk list', () => {
  test('the residual columns are always there; what is missing is an empty cell', () => {
    const table = build(FULL);
    assertDeepEqual(table?.columns.map((c) => c.key), ['risk', 'category', 'probability', 'impact', 'level', 'measure',
      'residualProbability', 'residualImpact', 'residualLevel', 'owner', 'status']);
    assertDeepEqual([table?.rows[0], table?.rows[3]], [
      ['New oven arrives late', 'category_implementation', 'rating_high', 'rating_high', 'level_showStopper', 'Order now', null, null, null, 'Kim', 'status_open'],
      ['Peak season', 'category_implementation', 'rating_low', null, null, null, null, null, null, null, 'status_open'],
    ]);
  });

  test('the level after the measure', () => {
    assertDeepEqual(build(withRisk('oven', { residualProbability: 'low', residualImpact: 'medium' }))?.rows[0].slice(6, 9), ['rating_low', 'rating_medium', 'level_low']);
  });

  test('a risk is named by its text alone: a new level or status is the same row, a position is no name', () => {
    assertDeepEqual(rowKeys(/** @type {any} */ (build(FULL))), ['risk']);
    assertEqual(build(withRisk('drivers', { name: ' ' }))?.rows[1][0], null);
  });

  test('without risks there is no table', () => {
    assertEqual(build({ risks: [] }), null);
  });
});
