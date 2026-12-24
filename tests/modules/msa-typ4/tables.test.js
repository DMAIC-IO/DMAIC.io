/**
 * MSA type 4: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tables from '../../../js/modules/msa-typ4/domain/tables.js';
import descriptor from '../../../js/modules/msa-typ4/module.js';
import { State } from '../../../js/modules/msa-typ4/domain/model.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { storedSource } from '../../helpers/stored-source.js';

const t = (key) => key;
const EMPTY = storedSource({});
/** Evaluates a table like the core does, on a stand-in for the analysis. */
const build = (name, result, params = {}) => {
  const d = tables[name]({ model: new State(), d: () => result, src: EMPTY, t, params });
  return d && checkTableDescriptor(d);
};
/** Keys of a table, all of them set. */
const keys = (d) => d.columns.map((c) => c.key);

suite('msa-typ4 linkable tables', () => {
  test('the module offers the tables; no result, a refusal or a failure gives none', async () => {
    assertEqual((await descriptor.tables()).default, tables);
    assertDeepEqual(Object.keys(tables), ['results']);
    for (const name of Object.keys(tables)) {
      for (const r of [null, { invalid: { key: 'x' } }, { error: 'x' }]) assertEqual(build(name, r), null, name);
      assertEqual(tables[name]({ model: new State(), d: derivedReader(new State(), EMPTY, t), src: EMPTY, t, params: {} }), null, name);
    }
  });

  test('results: a row per reference under stable keys', () => {
    const d = build('results', { perReference: [{ xRef: 2, n: 5, mean: 2.1, bias: 0.1, percentBias: 4, tStat: NaN, pValue: 0.2 }] });
    assertDeepEqual(keys(d), ['reference', 'n', 'mean', 'bias', 'percentBias', 'tStat', 'pValue']);
    assertDeepEqual(d.rows, [[2, 5, 2.1, 0.1, 4, null, 0.2]]);
  });
});
