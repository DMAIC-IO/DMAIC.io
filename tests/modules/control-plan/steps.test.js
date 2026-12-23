/**
 * Control plan: the reaction steps as text (table export) and the choices for
 * the target of "no" (domain/steps.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { stepsText, targetOptions } from '../../../js/modules/control-plan/domain/steps.js';

const step = (id, p = {}) => ({ id, text: id, responsible: '', kind: 'action', noTo: null, ...p });
const LABELS = { check: 'Check', no: 'No', end: 'End', step: (n) => `step ${n}` };

suite('control-plan reaction steps', () => {
  test('stepsText numbers the steps and names the person', () => {
    assertEqual(stepsText([step('Stop', { responsible: 'Operator' }), step('Look')], LABELS), '1. Stop (Operator)\n2. Look');
    assertEqual(stepsText([], LABELS), '');
  });

  test('stepsText marks a check and says where "no" leads', () => {
    const steps = [step('Good?', { kind: 'check', responsible: 'QA', noTo: 'Fix' }), step('Fix', { noTo: 'Good?' }), step('Sure?', { kind: 'check' })];
    assertEqual(stepsText(steps, LABELS), '1. Check: Good? (QA) – No: step 2\n2. Fix\n3. Check: Sure? – No: End');
  });

  test('a step without kind and target reads as an action, a check without target leads to the end', () => {
    const steps = [{ id: 'a', text: 'Stop', responsible: '' }, { id: 'b', text: 'Good?', responsible: '', kind: 'check' }];
    assertEqual(stepsText(steps, LABELS), '1. Stop\n2. Check: Good? – No: End');
    assertDeepEqual(targetOptions(steps, steps[1]), [{ id: 'a', label: '1. Stop', selected: false }]);
  });

  test('targetOptions lists the other steps by number and text, the stored one selected', () => {
    const steps = [step('a'), step('b', { kind: 'check', noTo: 'c' }), step('c', { text: '' })];
    assertDeepEqual(targetOptions(steps, steps[1]), [
      { id: 'a', label: '1. a', selected: false }, { id: 'c', label: '3.', selected: true },
    ]);
  });
});
