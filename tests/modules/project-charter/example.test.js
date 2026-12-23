/**
 * Tests for modules/project-charter/viewmodel/example.js — relative dates of an
 * example become calendar dates.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { resolveDateOffset } from '../../../js/core/date-offset.js';
import { resolveExampleDates } from '../../../js/modules/project-charter/viewmodel/example.js';

suite('project-charter example — relative dates', () => {
  test('goal target dates and the header dates are resolved, the input stays', () => {
    const data = { header: { number: 'P-7', startDate: '-1M', endDate: '+4M' }, goals: [{ id: 'a', targetDate: '+3M' }], approvals: [{ id: 'b', date: '-10d' }] };
    const out = resolveExampleDates(data);
    assertDeepEqual(out.header, { number: 'P-7', startDate: resolveDateOffset('-1M'), endDate: resolveDateOffset('+4M') });
    assertEqual(out.goals[0].targetDate, resolveDateOffset('+3M'));
    assertEqual(out.approvals[0].date, resolveDateOffset('-10d'));
    assertEqual(data.header.startDate, '-1M');
  });

  test('an example without header and goals passes through', () => {
    assertDeepEqual(resolveExampleDates({ problemStatement: 'x' }), { problemStatement: 'x' });
  });
});
