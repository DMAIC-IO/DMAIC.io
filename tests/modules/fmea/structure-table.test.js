/**
 * FMEA structure and function analysis: the columns element, function and
 * requirement in the risk export (io/table.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { toRows } from '../../../js/modules/fmea/io/table.js';

const T = (/** @type {string} */ k) => k;
const ACTION = { id: 'a1', text: 'Add sensor', resp: '', date: '', done: false, deltaS: 0, deltaO: 0, deltaD: 0 };
const RISK = { id: 'r1', step: 'Mix', failureMode: 'Too dry', effect: '', cause: '', prevention: '', control: '',
  specialChar: '', justification: '', sev: 8, occ: 5, det: 6, actions: [ACTION, { ...ACTION, id: 'a2' }] };
const ELEMENTS = [{ id: 'mix', name: 'Mixer', parentId: '', functions: [{ id: 'f1', text: 'Knead', requirement: '24 °C' }] }];
const model = (/** @type {object} */ over) => State.fromJSON({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'process',
  risks: [{ ...RISK, functionId: 'f1' }, { ...RISK, id: 'r2' }], elements: ELEMENTS, scales: {}, collapsed: [], ...over });

suite('fmea structure: export', () => {
  for (const fmeaType of ['process', 'msr']) {
    test(`${fmeaType}: three columns after the step, filled in the first row of a linked risk only`, () => {
      const rows = toRows(model({ fmeaType }), T);
      assertDeepEqual(rows[0].slice(0, 6), ['#', 'step', 'element', 'elementFunction', 'requirement', 'failureMode']);
      assertDeepEqual(rows.slice(1).map((r) => r.slice(0, 6)), [
        [1, 'Mix', 'Mixer', 'Knead', '24 °C', 'Too dry'], ['', '', '', '', '', ''],
        [2, 'Mix', '', '', '', 'Too dry'], ['', '', '', '', '', '']]);
      const without = toRows(model({ fmeaType, elements: [], risks: [RISK, { ...RISK, id: 'r2' }] }), T);
      assertDeepEqual(rows.map((r) => [...r.slice(0, 2), ...r.slice(5)]), without);
      assertEqual(without[0][2], 'failureMode');
    });
  }
});
