/**
 * D.Mike — Project charter: relative dates of an example (viewmodel/example.js).
 */
import { resolveDateOffset } from '../../../core/date-offset.js';

/**
 * Resolves the relative dates of an example ("+3M") to calendar dates: target
 * dates of the goals, start and planned end of the project, sign-off dates.
 * @param {object} data module state of the example
 * @returns {object} copy with resolved dates
 */
export function resolveExampleDates(data) {
  const result = JSON.parse(JSON.stringify(data));
  for (const g of result.goals ?? []) g.targetDate = resolveDateOffset(g.targetDate);
  for (const a of result.approvals ?? []) a.date = resolveDateOffset(a.date);
  if (result.header) {
    result.header.startDate = resolveDateOffset(result.header.startDate);
    result.header.endDate = resolveDateOffset(result.header.endDate);
  }
  return result;
}
