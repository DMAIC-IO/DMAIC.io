/**
 * D.Mike — local calendar dates (local-date.js)
 *
 * ISO `YYYY-MM-DD` strings in the user's local time zone. Unlike
 * `toISOString().slice(0, 10)` these never jump to yesterday's UTC date
 * shortly after midnight.
 */

import { localeOf } from './locale.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');

/**
 * Local date of `now` as `YYYY-MM-DD`.
 * @param {Date} [now]
 * @returns {string}
 */
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Add whole days to an ISO date (negative values go back).
 * @param {string} iso `YYYY-MM-DD`
 * @param {number} days
 * @returns {string}
 */
export function addDaysISO(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return todayISO(new Date(y, m - 1, d + days));
}

/**
 * True for any string in `YYYY-MM-DD` form, whether or not the calendar has
 * that day (`2026-02-30` counts). Use it to keep such values away from
 * text-style counting; use `isIsoDate` to know the date is real.
 * @param {unknown} s
 * @returns {boolean}
 */
export function looksLikeIsoDate(s) {
  return typeof s === 'string' && ISO_DATE.test(s);
}

/**
 * True for a `YYYY-MM-DD` string naming a date the calendar really has —
 * the pattern alone would let `2026-02-30` or `2026-13-01` through. Checked
 * by a UTC round trip, so the result never depends on the time zone.
 * @param {unknown} s
 * @returns {boolean}
 */
export function isIsoDate(s) {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(0);
  // setUTCFullYear, not Date.UTC: Date.UTC maps years 0–99 to 1900–1999.
  dt.setUTCFullYear(y, m - 1, d);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * An ISO date as `DD.MM.YYYY` in the app locale (`de`) or `MM/DD/YYYY`; a text
 * that is not an ISO date is returned unchanged.
 * @param {string} iso `YYYY-MM-DD`
 * @param {string} lang app language
 * @returns {string}
 */
export function dateLabel(iso, lang) {
  if (!isIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(localeOf(lang), { day: '2-digit', month: '2-digit', year: 'numeric' });
}
