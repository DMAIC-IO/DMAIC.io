/**
 * Dot plot: handbook from the help files of the module.
 */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { helpDefFromFiles } from '../../../js/core/module-help-files.js';

const SECTION_IDS = ['overview', 'methodology', 'example', 'interpretation', 'pitfalls'];

async function load(lang) {
  const res = await fetch(new URL(`../../../js/modules/dot-plot/resources/i18n/help.${lang}.json`, import.meta.url));
  const { $schema: _schema, ...file } = await res.json();
  return file;
}

suite('dot-plot: handbook', () => {
  test('all sections with the same block types in German and English', async () => {
    const def = helpDefFromFiles('dot-plot', { de: await load('de'), en: await load('en') });
    assertDeepEqual(Object.keys(def.sections), SECTION_IDS);
    for (const id of SECTION_IDS) {
      const { de, en } = def.sections[id];
      assertTrue(de.title.length > 0 && en.title.length > 0 && de.blocks.length > 0, id);
      assertDeepEqual(de.blocks.map((b) => b.type), en.blocks.map((b) => b.type), id);
    }
  });
});
