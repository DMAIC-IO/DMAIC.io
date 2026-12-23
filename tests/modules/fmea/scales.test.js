/**
 * FMEA: Skalenschlüssel (domain/scales.js) — das Literal gleicht der
 * Erzeugung der Altform (`buildScaleKeys` in fmea.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { SCALE_KEYS, RPN_ROWS, RPN_SECOND, scaleRow, isScaleKey, isDefaultScaleText } from '../../../js/modules/fmea/domain/scales.js';

/** Die Erzeugung der Altform, wörtlich. */
function buildScaleKeys() {
  const keys = new Set();
  const rpn = {
    sev: ['sevNone', 'sevLow', 'sevMod', 'sevHigh', 'sevVHigh'],
    occ: ['occUnlikely', 'occLow', 'occMod', 'occHigh', 'occVHigh'],
    det: ['detCertain', 'detHigh', 'detMod', 'detLow', 'detVLow'],
  };
  for (const k of rpn.sev) { keys.add(k); keys.add(`${k}Desc`); }
  for (const k of rpn.occ) { keys.add(k); keys.add(`${k}Rate`); }
  for (const k of rpn.det) { keys.add(k); keys.add(`${k}Desc`); }
  for (const type of ['process', 'design']) {
    for (const dim of ['sev', 'occ', 'det']) {
      for (let v = 1; v <= 10; v++) {
        keys.add(`ap.${type}.${dim}.${v}.meaning`);
        keys.add(`ap.${type}.${dim}.${v}.criterion`);
      }
    }
  }
  return keys;
}

suite('fmea Skalen', () => {
  test('SCALE_KEYS gleicht buildScaleKeys der Altform, in derselben Reihenfolge', () => {
    assertDeepEqual(SCALE_KEYS.slice(0, 150), [...buildScaleKeys()]);
    assertEqual(SCALE_KEYS.length, 210, '150 and the 60 of FMEA-MSR');
  });
  test('RPN_ROWS: fünf Zeilen, Schlüssel samt zweiter Spalte aus SCALE_KEYS', () => {
    assertDeepEqual(RPN_ROWS.map((r) => r.label), ['1', '2–3', '4–6', '7–8', '9–10']);
    for (const row of RPN_ROWS) {
      for (const dim of ['sev', 'occ', 'det']) {
        assertTrue(isScaleKey(row[dim]), row[dim]);
        assertTrue(isScaleKey(`${row[dim]}${RPN_SECOND[dim]}`), `${row[dim]}${RPN_SECOND[dim]}`);
      }
    }
    assertEqual(RPN_ROWS.length * 3 * 2, 30);
  });
  test('scaleRow: Stufe → Zeile', () => {
    assertDeepEqual([1, 2, 3, 4, 6, 7, 8, 9, 10].map(scaleRow), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  test('isScaleKey lehnt Fremdes ab', () => {
    assertEqual(isScaleKey('legacyNote'), false);
    assertEqual(isScaleKey('ap.process.sev.11.meaning'), false);
    assertEqual(isScaleKey(7), false);
  });

  test('isDefaultScaleText: exact match after trim against any language, own text stays own', () => {
    const defaults = ['Keine', 'None'];
    assertEqual(isDefaultScaleText('Keine', defaults), true);
    assertEqual(isDefaultScaleText('None', defaults), true);
    assertEqual(isDefaultScaleText('  None \n', defaults), true);
    assertEqual(isDefaultScaleText('none', defaults), false);
    assertEqual(isDefaultScaleText('None at all', defaults), false);
    assertEqual(isDefaultScaleText('', defaults), false);
    assertEqual(isDefaultScaleText('Keine', []), false);
  });
  test('every shipped default of every scale key is recognised in both directions', async () => {
    const base = '../../../js/modules/fmea/resources/i18n/';
    const load = async (lang) => (await fetch(new URL(`${base}ui.${lang}.json`, import.meta.url), { cache: 'no-cache' })).json();
    const flat = (o, p = '', out = {}) => {
      for (const [k, v] of Object.entries(o)) typeof v === 'string' ? (out[p ? `${p}.${k}` : k] = v) : flat(v, p ? `${p}.${k}` : k, out);
      return out;
    };
    const de = flat(await load('de'));
    const en = flat(await load('en'));
    for (const key of SCALE_KEYS) {
      const defaults = [de[key], en[key]];
      assertTrue(isDefaultScaleText(de[key], defaults), `de ${key}`);
      assertTrue(isDefaultScaleText(en[key], defaults), `en ${key}`);
      assertEqual(isDefaultScaleText(`${de[key]} (own)`, defaults), false, key);
    }
  });
});
