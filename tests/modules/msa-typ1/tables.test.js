/**
 * MSA type 1: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tables from '../../../js/modules/msa-typ1/domain/tables.js';
import descriptor from '../../../js/modules/msa-typ1/module.js';
import { analyzeTyp1 } from '../../../js/modules/msa-typ1/domain/analyze.js';
import { State } from '../../../js/modules/msa-typ1/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { storedSource } from '../../helpers/stored-source.js';

const t = (key) => key;
const EMPTY = storedSource({});
/** Evaluates a table like the core does, on a stand-in for the analysis. */
const build = (name, result, params = {}) => {
  const d = tables[name]({ model: new State(), d: () => result, src: EMPTY, t, params });
  return d && checkLinkable('msa-typ1', name, d);
};
/** Keys of a table, all of them set. */
const keys = (d) => d.columns.map((c) => c.key);

/** The study asks for at least 25 values. */
const VALUES = Array.from({ length: 30 }, (_, i) => 10 + (((i * 7) % 11) - 5) * 0.002);

suite('msa-typ1 linkable tables', () => {
  test('the module offers the tables; no result, a refusal or a failure gives none', async () => {
    assertEqual((await descriptor.tables()).default, tables);
    assertDeepEqual(Object.keys(tables), ['stats']);
    for (const name of Object.keys(tables)) {
      for (const r of [null, { invalid: { key: 'x' } }, { error: 'x' }]) assertEqual(build(name, r), null, name);
      assertEqual(tables[name]({ model: new State(), d: derivedReader(new State(), EMPTY, t), src: EMPTY, t, params: {} }), null, name);
    }
  });

  test('stats: raw values under stable keys, the unit of the model', () => {
    const r = analyzeTyp1({ ref: 10, lsl: 9.9, usl: 10.1, k1: 0.2, k2: 3 }, VALUES);
    const m = new State();
    m.params = { ...m.params, unit: 'mm' };
    const d = checkLinkable('msa-typ1', 'stats', tables.stats({ model: m, d: () => r, src: EMPTY, t, params: {} }));
    assertDeepEqual(keys(d), ['n', 'mean', 's', 'min', 'max', 'range', 'reference', 'tolerance', 'resolution', 'resolutionPct', 'k1', 'k2', 'unit']);
    assertDeepEqual([d.rows[0][0], d.rows[0][1], d.rows[0][6], d.rows[0][12]], [30, r.xbar, 10, 'mm']);
  });
});
