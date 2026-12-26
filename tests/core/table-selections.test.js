/**
 * Selections of linkable tables (export `selections` of domain/tables.js):
 * a table that depends on `params` says which ones exist.
 */
import { suite, test, assertDeepEqual } from '../test-utils.js';
import { MODULES } from '../../js/modules/catalog.generated.js';

/** @param {Function} build @returns {boolean} whether the table asks for its `params` */
function readsParams(build) {
  let read = false;
  // Everything else is missing, so most tables fail soon; `params` may come first or after one more value.
  const any = () => new Proxy(function stub() {}, {
    get: (_t, key) => (key === Symbol.iterator ? function* none() {} : key === Symbol.toPrimitive ? () => '' : any()),
    apply: () => any(),
  });
  try {
    build({ model: any(), d: any(), src: any(), t: () => '', get params() { read = true; return {}; } });
  } catch { /* only the reading counts */ }
  return read;
}

suite('Linkable tables: selections', () => {
  test('exactly the tables that read params list their selections', async () => {
    const reading = [];
    const listed = [];
    for (const m of MODULES) {
      if (typeof m.tables !== 'function') continue;
      const { default: tables, selections = {} } = await m.tables();
      for (const [name, build] of Object.entries(tables)) if (readsParams(build)) reading.push(`${m.id}.${name}`);
      for (const name of Object.keys(selections)) listed.push(`${m.id}.${name}`);
    }
    // Reads them through the shared evaluation, but does not depend on the filter.
    assertDeepEqual(reading.sort(), [...listed, 'survey-builder.rateGroups'].sort());
  });
});
