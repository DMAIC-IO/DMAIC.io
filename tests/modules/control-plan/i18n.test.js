/**
 * Control plan: texts in resources/i18n — one text per invariant, help per
 * command with every parameter and `params.command`, help per row field
 * and step field, in de and en; the handbook has both sections.
 */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/control-plan/domain/model.js';

const MOD = '../../../js/modules/control-plan/resources/i18n/';
const LANGS = ['de', 'en'];

/** @param {string} file */
async function fetchJson(file) {
  const res = await fetch(new URL(`${MOD}${file}`, import.meta.url), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.json();
}
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

suite('control-plan texts', () => {
  test('ui: name, description, whenToUse and one text per invariant', async () => {
    for (const lang of LANGS) {
      const t = await fetchJson(`ui.${lang}.json`);
      for (const k of ['name', 'description', 'whenToUse']) assertTrue(nonEmpty(t[k]), `${lang} ${k}`);
      assertDeepEqual(Object.keys(t.invariants), Object.keys(State.schema.invariants), lang);
      for (const v of Object.values(t.invariants)) assertTrue(nonEmpty(v), lang);
    }
  });

  test('context help: every command with every param, every row and step field', async () => {
    const shape = State.schema.fields.rows.item.shape;
    for (const lang of LANGS) {
      const { actions, fields } = await fetchJson(`context-help.${lang}.json`);
      for (const [name, def] of Object.entries(State.schema.commands)) {
        assertTrue(nonEmpty(actions[name]?.help), `${lang} actions.${name}.help`);
        assertTrue(nonEmpty(actions[name]?.params?.command), `${lang} actions.${name}.params.command`);
        for (const p of Object.keys(def.params ?? {})) assertTrue(nonEmpty(actions[name].params[p]), `${lang} actions.${name}.params.${p}`);
      }
      assertTrue(nonEmpty(fields.rows.help), `${lang} rows`);
      for (const k of Object.keys(shape)) assertTrue(nonEmpty(fields.rows[k]?.help), `${lang} rows.${k}`);
      for (const k of Object.keys(shape.steps.item.shape)) assertTrue(nonEmpty(fields.rows.steps[k]?.help), `${lang} rows.steps.${k}`);
      for (const k of ['instanceId', 'riskId']) assertTrue(nonEmpty(fields.rows.fmea[k]?.help), `${lang} rows.fmea.${k}`);
    }
  });

  test('handbook: the same sections in de and en, German with umlauts', async () => {
    const de = await fetchJson('help.de.json');
    const en = await fetchJson('help.en.json');
    assertDeepEqual(Object.keys(de.sections), ['methodology', 'example']);
    assertDeepEqual(Object.keys(en.sections), ['methodology', 'example']);
    assertTrue(/[äöüÄÖÜß]/.test(JSON.stringify(de.sections)), 'umlauts');
  });
});
