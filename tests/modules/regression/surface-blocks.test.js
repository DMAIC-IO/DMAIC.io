/**
 * Regression: central composite and Box-Behnken designs in orthogonal blocks,
 * with the block column of the worksheet — every term against R.
 */
import { suite, test, assertEqual, assertClose } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const { test_cases: CASES } = await (await fetch(new URL('../../fixtures/doe/response-surface-blocks.fixtures.json', import.meta.url))).json();
const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (/** @type {string} */ k, /** @type {any} */ p) => (k === 'numberLang' ? 'en' : p ? `${k}:${JSON.stringify(p)}` : k);

/** The name of a planner term in the regression: M0 → A, Q0 → A², I0_1 → A·B. */
function nameOf(/** @type {string} */ id) {
  const [i, j] = id.slice(1).split('_').map((n) => 'ABCDE'[Number(n)]);
  return /** @type {Record<string, string>} */ ({ M: i, Q: `${i}²`, I: `${i}·${j}` })[id[0]];
}

suite('regression surface blocks: against R', () => {
  for (const { id, inputs: { k, data: { coded, blocks, y, terms } }, expected } of CASES) {
    test(id, () => {
      const names = [...'ABCDE'].slice(0, k);
      const sheet = { ...Object.fromEntries(names.map((n, j) => [n, coded.map((/** @type {number[]} */ r) => r[j])])), y, block: blocks };
      const m = State.fromJSON({ _schema: { version: '1.0' }, colRefs: names.map(ref), yRef: ref('y'), blockRef: ref('block'), polyDegree: 2, excludedTerms: [] });
      const r = evaluateDerived(m, sheetSource(sheet), ['result'], t).result;
      assertEqual(r.splitPlot.reason, null);
      terms.forEach((/** @type {string} */ term, /** @type {number} */ j) => {
        const row = r.anova.terms.find((/** @type {any} */ x) => x.term === nameOf(term));
        assertClose(row.f, expected.t[j] ** 2, Math.max(1e-6, expected.t[j] ** 2 * 1e-4), `${term} F`);
        assertClose(row.p, expected.p[j], 2e-5, `${term} p`);
      });
    });
  }
});
