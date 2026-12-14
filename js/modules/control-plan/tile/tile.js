/**
 * D.Mike — Control plan tile
 *
 * Number of rows, open signals in total and the rows with open signals by
 * name (at most `topN`, most open first). One tile per instance through the
 * standard enumeration (`control-plan:<instanceId>`). The signals belong to
 * the linked charts and are read through `ctx.source` (data at the owner,
 * ADR architecture/data-at-owner); a chart that is not loaded yet is
 * counted as without signals until the dashboard draws the tile again.
 * Form: createTile (core/template-tile.js); settings in settings.js, markup
 * in resources/tile.html.
 */
import { createTile } from '../../../core/template-tile.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { rowStatus, pickSignalLog } from '../domain/rows.js';
import { Settings } from './settings.js';

export default createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 3, defaultH: 8, minW: 2, minH: 5 },
  titlePrefix: 'Control Plan',
  refreshOn: ['state:saved', 'resize', 'worksheet:dataChanged'],

  /** @type {import('./settings.types.js').ControlPlanTileViewFn} */
  view(ctx) {
    /** @type {Array<{ name: string, open: number }>|null} per render, read once */
    let flagged = null;
    /**
     * The rows with open signals, most open first.
     * @param {Array<{ characteristic: string, chartInstanceId: string|null }>} rows
     * @returns {Array<{ name: string, open: number }>}
     */
    const openRows = (rows) => {
      const infos = ctx.source.list();
      /** @type {Map<string, ReturnType<typeof pickSignalLog>|null>} each chart is read once */
      const logs = new Map();
      /** @param {string} id @returns {ReturnType<typeof pickSignalLog>|null} */
      const logOf = (id) => {
        if (logs.has(id)) return logs.get(id) ?? null;
        /** @type {ReturnType<typeof pickSignalLog>|null} */
        let log = null;
        try {
          const read = /** @type {any} */ (ctx.source.read(id, { fields: ['result', 'signalLog'] }));
          if (read?.result !== null && read?.result !== undefined && Array.isArray(read?.signalLog)) log = pickSignalLog(read.signalLog);
        } catch (err) {
          if (/** @type {any} */ (err)?.code === 'not_loaded') {
            ctx.source.ensureLoaded(id).catch((e) => console.warn('[control-plan] tile: loading chart failed', e));
          } else {
            console.warn('[control-plan] tile: reading chart failed', err);
          }
        }
        logs.set(id, log);
        return log;
      };
      const out = [];
      for (const row of rows) {
        if (row.chartInstanceId === null) continue;
        const log = logOf(row.chartInstanceId);
        const info = infos.find((i) => i.instanceId === row.chartInstanceId);
        const open = rowStatus(row, log ? { result: true, signalLog: log } : null, info).open.length;
        if (open > 0) out.push({ name: row.characteristic, open });
      }
      return out.sort((a, b) => b.open - a.open);
    };
    return {
      /** No rows yet. */
      get empty() { return this.model.rows.length === 0; },
      /** The rows with open signals. */
      get flaggedRows() {
        flagged ??= openRows(this.model.rows);
        return flagged;
      },
      /** Rows, open signals in total and rows with open signals, as figures. */
      get metrics() {
        const total = this.flaggedRows.reduce((sum, r) => sum + r.open, 0);
        return [
          { key: 'rows', label: this.t('tileRows'), value: String(this.model.rows.length), modifier: '' },
          { key: 'open', label: this.t('tileOpen'), value: String(total), modifier: total > 0 ? 'control-plan-tile__value--bad' : 'control-plan-tile__value--ok' },
        ];
      },
      /** The names of the rows with open signals, at most `topN`. */
      get names() {
        return this.flaggedRows.slice(0, this.settings.topN).map((r, i) => ({
          key: String(i), name: r.name !== '' ? r.name : '—', text: this.t('tileOpenCount', { count: r.open }),
        }));
      },
      /** Hint when no row has an open signal. */
      get allClear() { return !this.empty && this.flaggedRows.length === 0; },
    };
  },
});
