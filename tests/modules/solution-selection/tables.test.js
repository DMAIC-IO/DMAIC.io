/**
 * Solution selection: the linkable table (domain/tables.js) — keys, raw values, no table
 * without a result.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/solution-selection/domain/tables.js';
import { State } from '../../../js/modules/solution-selection/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { W, P } from './fixtures.js';

const SRC = sheetSource({});

const t = (key) => key;
/** @param {any} model @param {any} [src] */
const build = (model, src = SRC) => {
  const table = tables.sensitivity({ model, d: derivedReader(model, src, t), src, t, params: {} });
  return table && checkLinkable('solution-selection', 'sensitivity', table);
};
const keys = (table) => table.columns.map((c) => c.key);
const model = (/** @type {any} */ m) => State.fromJSON(structuredClone(m));

suite('solution-selection linkable tables', () => {
  test('sensitivity: a key per weight and per leader column', () => {
    const table = build(model(W));
    assertDeepEqual(keys(table), ['criterion', 'weight', 'lowerWeight', 'lowerLeaders', 'higherWeight', 'higherLeaders']);
    assertDeepEqual(table.rows[1], ['Time', 10, 5, 'Solution C', null, null]);
  });

  test('no table for Pugh or without criteria', () => {
    for (const m of [model(P), new State()]) assertEqual(build(m), null);
  });
});
