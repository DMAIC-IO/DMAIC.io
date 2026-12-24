/**
 * D.Mike — Individual value plot: the linkable result table (domain/tables.js)
 */
import { seriesStatsTable } from '../../../core/table-export/stats-descriptor.js';

/** @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext */

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ d, t }) => seriesStatsTable(d('stats'), t),
};
