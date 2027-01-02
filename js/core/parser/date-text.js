/**
 * Dates of spreadsheet and statistics files as text, one form for all parsers.
 */

/** Day 0 of the serial day numbers Excel and Minitab count in. */
const SERIAL_EPOCH = Date.UTC(1899, 11, 30);

/**
 * A date (UTC) in compact ISO; midnight drops the time.
 * @param {Date} d
 * @returns {string|null} `null` for an invalid date
 */
export function dateText(d) {
  if (Number.isNaN(d.getTime())) return null;
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const ymd = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const hms = timeText(d);
  return hms === '00:00:00' ? ymd : `${ymd} ${hms}`;
}

/** @param {Date} d @returns {string} the time of day (UTC), `HH:MM:SS` */
export const timeText = (d) => d.toISOString().slice(11, 19);

/**
 * The moment of a serial day number, to the second: the fraction of a day is
 * not exact in binary.
 * @param {number} serial days since 1899-12-30, the fraction is the time of day
 * @returns {Date}
 */
export const serialDate = (serial) => new Date(SERIAL_EPOCH + Math.round(serial * 86400) * 1000);
