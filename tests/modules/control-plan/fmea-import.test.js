/**
 * Control plan: rows from FMEA risks (domain/fmea-import.js), with the risks
 * of the pizza delivery example of the FMEA module.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { rowsFromRisks } from '../../../js/modules/control-plan/domain/fmea-import.js';

const PIZZA = await (await fetch(new URL('../../../js/modules/fmea/resources/examples/projects/fmea-pizza-lieferprozess.json', import.meta.url), { cache: 'no-cache' })).json();

suite('control-plan: rowsFromRisks', () => {
  test('only the risks with CC or SC become rows, with failure mode, special characteristic, control and link', () => {
    const rows = rowsFromRisks(PIZZA.risks, [], 'f1');
    assertDeepEqual(rows.map((r) => r.fmea.riskId), ['r3', 'r5']);
    assertDeepEqual(rows[0], {
      characteristic: 'Thermo-Box nicht ausreichend isoliert', specialChar: 'SC', method: '—',
      fmea: { instanceId: 'f1', riskId: 'r3' },
    });
    assertEqual(rows[1].specialChar, 'CC');
    assertEqual(rows[1].method, 'Stichprobe Speisekarte gegen Rezeptur (monatlich)');
  });

  test('the process step stands in for an empty failure mode', () => {
    const [row] = rowsFromRisks([{ id: 'a', step: 'Packen', failureMode: '', specialChar: 'CC' }], [], 'f1');
    assertEqual(row.characteristic, 'Packen');
    assertEqual(row.method, '');
  });

  test('second import skips linked risks of the same FMEA, not of another one', () => {
    const existing = [{ fmea: { instanceId: 'f1', riskId: 'r3' } }, { fmea: null }, { fmea: { instanceId: 'other', riskId: 'r5' } }];
    assertDeepEqual(rowsFromRisks(PIZZA.risks, existing, 'f1').map((r) => r.fmea.riskId), ['r5']);
    const all = [{ fmea: { instanceId: 'f1', riskId: 'r3' } }, { fmea: { instanceId: 'f1', riskId: 'r5' } }];
    assertDeepEqual(rowsFromRisks(PIZZA.risks, all, 'f1'), []);
  });

  test('a row input carries no undefined value', () => {
    for (const row of rowsFromRisks(PIZZA.risks, [], 'f1')) {
      for (const v of Object.values(row)) assertEqual(v === undefined, false);
    }
  });
});
