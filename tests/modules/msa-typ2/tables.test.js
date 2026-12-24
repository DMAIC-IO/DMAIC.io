/**
 * MSA type 2: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tables from '../../../js/modules/msa-typ2/domain/tables.js';
import descriptor from '../../../js/modules/msa-typ2/module.js';
import { State } from '../../../js/modules/msa-typ2/domain/model.js';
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

const SOURCES = ['grr', 'repeatability', 'reproducibility', 'operator', 'interact', 'part', 'total'];
/** Result of a study; `extra` adds to every variance component. */
const result = (mode, extra = {}) => {
  const s = { ss: 1, df: 2, ms: 0.5, f: 3, pValue: 0.04 };
  return {
    mode, interactionPooled: false,
    anova: { part: s, equip: s, total: s, ...(mode === 'typ2' ? { operator: s, interact: s } : {}) },
    varComp: Object.fromEntries(SOURCES.map((k) => [k, { variance: 1, sigma: 1, studyVar: 6, pctContribution: 10, pctStudyVar: 20, ...extra }])),
  };
};

suite('msa-typ2 linkable tables', () => {
  test('the module offers the tables; no result, a refusal or a failure gives none', async () => {
    assertEqual((await descriptor.tables()).default, tables);
    assertDeepEqual(Object.keys(tables), ['anova', 'varComp']);
    for (const name of Object.keys(tables)) {
      for (const r of [null, { invalid: { key: 'x' } }, { error: 'x' }]) assertEqual(build(name, r), null, name);
      assertEqual(tables[name]({ model: new State(), d: derivedReader(new State(), EMPTY, t), src: EMPTY, t, params: {} }), null, name);
    }
  });

  test('anova: stable keys; type 3 has no operator rows', () => {
    const d = build('anova', result('typ2'));
    assertDeepEqual(keys(d), ['source', 'ss', 'df', 'ms', 'f', 'p']);
    assertDeepEqual(d.rows.map((r) => r[0]), ['sourcePart', 'sourceOperator', 'sourceInteract', 'sourceEquip', 'sourceTotal']);
    assertDeepEqual(build('anova', result('typ3')).rows.map((r) => r[0]), ['sourcePart', 'sourceEquip', 'sourceTotal']);
  });

  test('varComp: %tolerance and %process come and go, the other keys stay', () => {
    const base = ['source', 'variance', 'sigma', 'studyVar', 'pctContribution', 'pctStudyVar'];
    assertDeepEqual(keys(build('varComp', result('typ2'))), base);
    assertDeepEqual(keys(build('varComp', result('typ2', { pctTolerance: 5 }))), [...base, 'pctTolerance']);
    const d = build('varComp', result('typ3', { pctProcess: 7 }));
    assertDeepEqual(keys(d), [...base, 'pctProcess']);
    assertDeepEqual(d.rows.map((r) => r[0]), ['gageRR', 'repeatability', 'partToPartVar', 'sourceTotal']);
    assertEqual(d.rows[0][6], 7);
  });
});
