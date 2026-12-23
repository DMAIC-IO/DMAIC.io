/**
 * D.Mike — Project charter: pure helpers for the header data.
 */
import { looksLikeIsoDate } from '../../../core/local-date.js';

/**
 * Is the planned end before the start? Only when both are dates; an empty or
 * unreadable value never is.
 * @param {{ startDate: string, endDate: string }} header
 * @returns {boolean}
 */
export function endsBeforeStart({ startDate, endDate }) {
  return looksLikeIsoDate(startDate) && looksLikeIsoDate(endDate) && endDate < startDate;
}
