/**
 * MSA type 6: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tables from '../../../js/modules/msa-typ6/domain/tables.js';
import descriptor from '../../../js/modules/msa-typ6/module.js';
import { State } from '../../../js/modules/msa-typ6/domain/model.js';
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

suite('msa-typ6 linkable tables', () => {
  test('the module offers the tables; no result, a refusal or a failure gives none', async () => {
    assertEqual((await descriptor.tables()).default, tables);
    assertDeepEqual(Object.keys(tables), ['violations']);
    for (const name of Object.keys(tables)) {
      for (const r of [null, { invalid: { key: 'x' } }, { error: 'x' }]) assertEqual(build(name, r), null, name);
      assertEqual(tables[name]({ model: new State(), d: derivedReader(new State(), EMPTY, t), src: EMPTY, t, params: {} }), null, name);
    }
  });

  test('violations: a row per point under stable keys; without a violation no table', () => {
    const d = build('violations', { ruleViolations: [{ time: 4, value: 10.2, ruleIds: [1, 5] }] });
    assertDeepEqual(keys(d), ['time', 'value', 'rules', 'description']);
    assertDeepEqual(d.rows, [[4, 10.2, '1, 5', 'common.nelson.1.short; common.nelson.5.short']]);
    assertEqual(build('violations', { ruleViolations: [] }), null);
  });
});
