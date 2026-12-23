/**
 * FMEA-MSR: scale keys and texts, and the CSV/XLSX rows (io/table.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { SCALE_KEYS } from '../../../js/modules/fmea/domain/scales.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { toRows } from '../../../js/modules/fmea/io/table.js';

const load = async (lang) => (await fetch(new URL(`../../../js/modules/fmea/resources/i18n/ui.${lang}.json`, import.meta.url))).json();
const UI = { de: await load('de'), en: await load('en') };
const T = (k) => UI.de[k];
const LEVELS = Array.from({ length: 10 }, (_, i) => i + 1);

/** Two risks, the first with two actions, the second unrated in F. */
function model(over = {}) {
  const action = { id: 'a1', text: 'Add sensor', resp: 'EE', date: '2026-04-01', done: true, deltaS: 3, deltaO: 2, deltaD: 1, deltaF: 1, deltaM: 2 };
  const risk = { id: 'r1', step: 'Brake control', failureMode: 'No signal', effect: 'No braking', cause: 'Broken wire',
    prevention: 'Strain relief', control: 'Bench test', monitoring: 'Range check', systemResponse: 'Warning and limp mode',
    specialChar: 'CC', justification: '', sev: 10, occ: 5, det: 6, freq: 4, mon: 3,
    actions: [action, { ...action, id: 'a2', text: 'Second', done: false, deltaF: 1, deltaM: 0 }] };
  return State.fromJSON({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'msr',
    risks: [risk, { ...risk, id: 'r2', freq: null, actions: [] }], ...over });
}

suite('fmea msr: scale texts', () => {
  test('SCALE_KEYS ends with the 60 MSR keys', () => {
    const want = ['sev', 'freq', 'mon'].flatMap((d) => LEVELS.flatMap((v) => [`ap.msr.${d}.${v}.meaning`, `ap.msr.${d}.${v}.criterion`]));
    assertDeepEqual(SCALE_KEYS.slice(150), want);
  });
  test('every level has its own meaning and criterion in both languages', () => {
    for (const lang of ['de', 'en']) {
      for (const dim of ['sev', 'freq', 'mon']) {
        const rows = LEVELS.map((v) => UI[lang].ap.msr[dim][v]);
        assertTrue(rows.every((r) => r.meaning.trim() && r.criterion.trim()), `${lang} ${dim}`);
        assertEqual(new Set(rows.map((r) => r.criterion)).size, 10, `${lang} ${dim}`);
      }
    }
  });
  test('a custom MSR text is stored', () => {
    const m = model();
    m.setScaleValue({ key: 'ap.msr.freq.4.criterion', text: 'Own' });
    assertDeepEqual(m.scales, { 'ap.msr.freq.4.criterion': 'Own' });
  });
});

suite('fmea msr: export', () => {
  test('MSR columns, target values once per risk, unrated cells empty', () => {
    const [head, first, second, unrated] = toRows(model(), T);
    assertDeepEqual(head, ['#', 'Prozessschritt', 'Potenzieller Fehlermodus', 'Potenzielle Fehlerfolge(n)', 'Potenzielle Fehlerursache(n)',
      'Vermeidungsmaßnahme', 'Monitoring', 'Systemreaktion', 'Besonderes Merkmal', 'Begründung (keine Maßnahme)',
      'S', 'F', 'M', 'AP', 'Maßnahme', 'Verantw.', 'Zieldatum', 'Umgesetzt', 'ΔF', 'ΔM', 'Proj.S', 'Proj.F', 'Proj.M', 'Proj.AP']);
    assertDeepEqual(first, [1, 'Brake control', 'No signal', 'No braking', 'Broken wire', 'Strain relief', 'Range check',
      'Warning and limp mode', 'CC', '', 10, 4, 3, 'H', 'Add sensor', 'EE', '2026-04-01', 'Ja', 1, 2, 10, 2, 1, 'L']);
    assertDeepEqual(second, [...Array(14).fill(''), 'Second', 'EE', '2026-04-01', 'Nein', 1, 0, '', '', '', '']);
    assertDeepEqual(unrated.slice(10), [10, '', 3, '', '', '', '', '', '', '', 10, '', 3, '']);
  });
  test('a risk without the MSR fields exports as unrated, reductions as 0', () => {
    const m = model();
    m.risks = [{ id: 'r1', step: 'Brake control', failureMode: '', effect: '', cause: '', prevention: '', control: 'Bench test',
      specialChar: '', justification: '', sev: 10, occ: 5, det: 6,
      actions: [{ id: 'a1', text: 'Add sensor', resp: '', date: '', done: false, deltaS: 3, deltaO: 2, deltaD: 1 }] }];
    assertDeepEqual(toRows(m, T)[1], [1, 'Brake control', '', '', '', '', '', '', '', '', 10, '', '', '',
      'Add sensor', '', '', 'Nein', 0, 0, 10, '', '', '']);
  });
  test('method rpn with type msr keeps the S/O/D columns', () => {
    const rpn = toRows(model({ method: 'rpn' }), T);
    assertDeepEqual(rpn, toRows(model({ method: 'rpn', fmeaType: 'process' }), T));
    assertEqual(rpn[0].includes('Proj.RPN'), true);
  });
});
