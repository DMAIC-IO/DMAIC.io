/**
 * Every linkable table is listed with what names its rows. A new table fails
 * here until somebody has thought about it (tests/helpers/row-names.js).
 */
import { suite, test, assertDeepEqual } from '../test-utils.js';
import { MODULES } from '../../js/modules/catalog.generated.js';
import { NOT_IN_A_MENU, ROW_NAMES } from '../helpers/row-names.js';

suite('Linkable tables: what names a row', () => {
  test('every table of every module is listed, and no other', async () => {
    const found = [];
    for (const m of MODULES) {
      if (typeof m.tables !== 'function') continue;
      for (const name of Object.keys((await m.tables()).default)) found.push(`${m.id}.${name}`);
    }
    const listed = Object.entries(ROW_NAMES).flatMap(([id, tables]) => Object.keys(tables).map((name) => `${id}.${name}`));
    assertDeepEqual([...listed, ...NOT_IN_A_MENU].sort(), found.sort());
  });
});
