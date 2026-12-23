/**
 * D.Mike — Control plan: the live state of a row.
 *
 * `rowStatus` combines a row with the read of its linked chart (the
 * `signalLog` and `result` keys, see domain/charts.js) and the chart's entry in `ctx.instances.list()`.
 * Pure: no DOM, no i18n, no services.
 */

/**
 * One signalling point of a chart, as its `read().signalLog` lists it.
 * @typedef {object} SignalLogEntry
 * @property {number} index  point index, from 0
 * @property {number[]} rules  ids of the rules the point breaks, ascending
 * @property {string} comment  annotation text
 * @property {string} date  ISO date of the annotation or ''
 * @property {string} user  who annotated, or ''
 * @property {boolean} excluded  point excluded from the limits
 * @property {boolean} acknowledged  annotation with a non-blank comment
 * @property {string} [signal]  which check signalled, as text; only charts without numbered rules
 * @property {string} [row]  the worksheet row of the point (control-chart), passed back when annotating
 */

/**
 * The live state of a row.
 * @typedef {object} RowStatus
 * @property {'unlinked'|'missing'|'noData'|'ok'} state  no chart linked; linked chart gone;
 *   chart without an ok analysis; chart read
 * @property {SignalLogEntry[]} open  signals without acknowledgement, by index
 * @property {SignalLogEntry[]} acknowledged  acknowledged signals, newest date first, then index descending
 */

/**
 * Newest date first ('' counts as oldest), then index descending.
 * @param {SignalLogEntry} a @param {SignalLogEntry} b @returns {number}
 */
function newestFirst(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return b.index - a.index;
}

/**
 * The live state of a control-plan row.
 * @param {{ chartInstanceId: string|null }} row the row
 * @param {{ result?: unknown, signalLog?: SignalLogEntry[] }|null|undefined} chartRead the read of the linked chart
 * @param {{ instanceId: string }|undefined} chartInfo the chart's entry in the instance list, undefined when absent
 * @returns {RowStatus}
 */
export function rowStatus(row, chartRead, chartInfo) {
  if (row.chartInstanceId === null || row.chartInstanceId === undefined) return { state: 'unlinked', open: [], acknowledged: [] };
  if (chartInfo === undefined) return { state: 'missing', open: [], acknowledged: [] };
  const log = chartRead?.signalLog;
  if (chartRead === null || chartRead === undefined || chartRead.result === null || chartRead.result === undefined || !Array.isArray(log)) {
    return { state: 'noData', open: [], acknowledged: [] };
  }
  return {
    state: 'ok',
    open: log.filter((e) => !e.acknowledged),
    acknowledged: log.filter((e) => e.acknowledged).sort(newestFirst),
  };
}

/**
 * Only well-formed entries of a read `signalLog`.
 * @param {unknown} log @returns {SignalLogEntry[]}
 */
export function pickSignalLog(log) {
  return (Array.isArray(log) ? log : [])
    .filter((e) => e && typeof e === 'object' && Number.isInteger(e.index))
    .map((e) => ({
      index: e.index,
      rules: Array.isArray(e.rules) ? e.rules.filter(Number.isInteger) : [],
      comment: typeof e.comment === 'string' ? e.comment : '',
      date: typeof e.date === 'string' ? e.date : '',
      user: typeof e.user === 'string' ? e.user : '',
      excluded: e.excluded === true,
      acknowledged: e.acknowledged === true,
      ...(typeof e.signal === 'string' && e.signal !== '' ? { signal: e.signal } : {}),
      ...(typeof e.row === 'string' && e.row !== '' ? { row: e.row } : {}),
    }));
}

/**
 * What a point breaks, for the column "rules": the rule numbers, or the text of
 * the check when the chart has no numbered rules.
 * @param {SignalLogEntry} entry @returns {string}
 */
export function brokenRules(entry) {
  return entry.rules.length > 0 ? entry.rules.join(', ') : entry.signal ?? '';
}
