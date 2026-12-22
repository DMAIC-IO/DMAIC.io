/**
 * Worksheet: the shipped examples of the module.
 *
 * Entries live in `resources/examples/examples.json`. A worksheet that projects
 * of other modules use too stays in `examples/shared/worksheets/`
 * (`file: 'shared/…'`). Every file loads strictly, without repair.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { WorksheetModel } from '../../../js/modules/worksheet/domain/model.js';

const OWN = '../../../js/modules/worksheet/resources/examples/';
const GLOBAL = '../../../examples/';
const IDS = [
  'worksheet-vollbeispiel', 'worksheet-multisheet-quartal', 'worksheet-formula-demo',
  'worksheet-hubschrauber-flyer', 'worksheet-msa-typ1-hubschrauber-flyer', 'worksheet-pizza-lieferungen',
  'worksheet-pizza-fahrer', 'worksheet-resampling-ruestzeit', 'worksheet-bolzendurchmesser',
  'worksheet-motorversuche', 'worksheet-spritverbrauch', 'worksheet-pizza-pilot',
];

/** @param {string} rel @returns {Promise<any>} */
async function fetchJson(rel) {
  const res = await fetch(new URL(rel, import.meta.url), { cache: 'no-cache' });
  assertTrue(res.ok, `could not fetch ${rel}: HTTP ${res.status}`);
  return res.json();
}

const { examples } = await fetchJson(`${OWN}examples.json`);

suite('worksheet: examples', () => {
  test('all examples live in the module, none in the shared catalog', async () => {
    assertDeepEqual(examples.map((e) => e.id), IDS);
    const catalog = await fetchJson(`${GLOBAL}index.json`);
    assertEqual(catalog.examples.filter((e) => e.modules.includes('worksheet')).length, 0);
  });

  for (const e of examples) {
    test(`${e.id}: loads without repair and keeps its data`, async () => {
      const data = await fetchJson(`${e.file.startsWith('shared/') ? GLOBAL : OWN}${e.file}`);
      const model = WorksheetModel.fromJSON(data);
      assertDeepEqual(model.sheets.map((s) => s.id), data.sheets.map((s) => s.id));
      assertTrue(model.hasContent(), 'has content');
    });
  }
});
