/** Risk register: the closer look — finding the entry of a risk and the stack that adds it. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { deepenStack, existingEntry } from '../../../js/modules/risk-register/domain/deepen.js';
import { FULL } from './fixtures.js';

const [OVEN, DRIVERS] = /** @type {any[]} */ (FULL.risks);
const marker = { riskId: 'oven', target: 'fmea', instanceId: 'F', entryId: 'f1', text: 'x' };
/** @param {any[]} entries @param {any[]} [handovers] */
const inFmea = (entries, handovers = []) => existingEntry({
  riskId: 'oven', target: 'fmea', name: OVEN.name, risks: /** @type {any} */ (FULL.risks), handovers, lists: [{ instanceId: 'F', entries }],
});

suite('Risk register — closer look', () => {
  test('the entry is found by its marker even when renamed, else by its name', () => {
    assertDeepEqual(inFmea([{ id: 'f1', failureMode: 'renamed' }], [marker]), { instanceId: 'F', entryId: 'f1', mark: false });
    assertDeepEqual(inFmea([{ id: 'f2', failureMode: ` ${OVEN.name} ` }]), { instanceId: 'F', entryId: 'f2', mark: true });
    assertEqual(inFmea([{ id: 'f2', failureMode: 'other' }], [marker]), null);
  });

  test('an entry of another risk is not taken', () => {
    assertEqual(inFmea([{ id: 'f1', failureMode: OVEN.name }], [{ ...marker, riskId: 'drivers' }]), null);
  });

  test('FMEA: name as failure mode, measure and person as action, no rating', () => {
    const instance = { $from: 'module', path: 'instanceId' };
    const riskId = { $from: 'entry', path: 'value' };
    const actionId = { $from: 'action', path: 'value' };
    const call = (/** @type {string} */ method, /** @type {object} */ args, /** @type {object} */ more = {}) => ({ op: 'instance.call', ...more, module: 'fmea', instance, method, args: [args] });
    assertDeepEqual(deepenStack({ risk: OVEN, target: 'fmea', name: OVEN.name, instanceId: null, registerId: 'reg' }), [
      { op: 'module.add', id: 'module', module: 'fmea' },
      call('addRisk', {}, { id: 'entry' }),
      call('setRiskValue', { riskId, field: 'failureMode', value: OVEN.name }),
      call('addRiskAction', { riskId }, { id: 'action' }),
      call('setActionValue', { riskId, actionId, field: 'text', value: 'Order now' }),
      call('setActionValue', { riskId, actionId, field: 'resp', value: 'Kim' }),
      { op: 'instance.call', module: 'risk-register', instance: 'reg', method: 'recordHandover',
        args: [{ riskId: 'oven', target: 'fmea', instanceId: instance, entryId: riskId, text: OVEN.name }] },
    ]);
    const bare = deepenStack({ risk: { ...OVEN, measure: ' ' }, target: 'fmea', name: 'n', instanceId: 'F', registerId: 'reg' });
    assertDeepEqual(bare.map((o) => /** @type {any} */ (o).method), ['addRisk', 'setRiskValue', 'recordHandover']);
  });

  test('stakeholder analysis: one stakeholder with the measure as note', () => {
    const [add, mark] = /** @type {any[]} */ (deepenStack({ risk: DRIVERS, target: 'stakeholder-analysis', name: 'Affected', instanceId: 'S', registerId: 'reg' }));
    assertDeepEqual(add, { op: 'instance.call', id: 'entry', module: 'stakeholder-analysis', instance: 'S', method: 'addStakeholder', args: [{ name: 'Affected', notes: 'Pilot with two drivers' }] });
    assertEqual(mark.args[0].target, 'stakeholder-analysis');
  });
});
