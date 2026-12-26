/**
 * D.Mike — Core task "linked table" (table-link/link-table-task.js)
 *
 * Writes a linkable table into a new worksheet or a new sheet, as one stack.
 * Its columns are locked and carry the link, so link-sync.js keeps them
 * current from then on. The table is evaluated like every later update.
 * With `chart` the same stack also adds a chart on the new columns.
 */
import { asyncTask } from '../async-task.js';
import { uid } from '../uid.js';
import { userError } from '../user-error.js';
import { commitWorksheetWrite, worksheetWrite } from '../worksheet-write.js';
import { uniqueName, worksheetCells } from '../table-export/to-worksheet.js';
import { evaluateTable } from './evaluate.js';
import { linkMeta } from './link-meta.js';
import { appendedFormat } from './link-plan.js';
import { chartActions, isChartOf } from './chart-stack.js';

/**
 * Empty columns of a new sheet, filled first. They show the shortest form
 * already; a format would also fix their role, which follows the values.
 */
const START_COLUMNS = 5;

/**
 * @typedef {{ sourceInstanceId: string, link: import('./linkable.js').TableLink, lang: string,
 *   target: import('../table-export/to-worksheet.js').WorksheetTarget,
 *   chart?: import('./chart-stack.js').ChartChoice }} LinkTableArgs
 */

/**
 * @param {import('./evaluate.js').TableServices} services `instances` also with
 *   `interact(stack, callerInstanceId)` and `read`
 * @returns {import('../async-task.js').AsyncTaskDef}
 */
export function createLinkTableTask(services) {
  const { instances, stateManager, i18n } = services;
  return asyncTask({
    /**
     * @param {LinkTableArgs} args
     * @returns {Promise<{ instanceId: string, sheetId: string, sheetName: string|null, created: boolean }>}
     */
    async run({ sourceInstanceId, link, lang, target, chart }) {
      const ref = { id: uid(), source: sourceInstanceId, table: link.table, params: link.params ?? {}, lang };
      const { descriptor, sourceTitle, yesNo } = await evaluateTable(services, ref);
      if (!descriptor) throw userError(i18n.t('common.tableExport.empty'));
      if (chart && !isChartOf(descriptor, chart)) throw userError(i18n.t('common.tableExport.chart.gone'));
      const name = link.suffix ? `${descriptor.title} – ${link.suffix}` : descriptor.title;
      const builder = target?.kind === 'sheet'
        ? worksheetWrite().worksheet(target.instanceId).newSheet({ name })
        : worksheetWrite().newWorksheet({ name, fitRows: true });
      const taken = [];
      descriptor.columns.forEach((c, i) => {
        const columnName = uniqueName(taken, c.label);
        taken.push(columnName);
        const cells = worksheetCells(descriptor, i, yesNo);
        builder.column({
          name: columnName, role: c.role, meta: linkMeta({ ...ref, totals: descriptor.totalRows ?? [] }, c.key, sourceTitle, 'ok'), ...cells,
          ...(i < START_COLUMNS ? {} : appendedFormat(cells)),
        });
      });
      const ctx = {
        instances: {
          interact: (stack) => instances.interact(stack, sourceInstanceId),
          list: instances.list,
          read: instances.read,
        },
        stateManager,
        instanceId: sourceInstanceId,
        i18n,
      };
      const plan = builder.build();
      if (chart) {
        const at = target?.kind === 'sheet'
          ? { instanceId: target.instanceId, sheetId: { $from: 'sheet', path: 'value' } }
          : { instanceId: { $from: 'ws', path: 'instanceId' }, sheetId: String(plan.sheetId) };
        plan.stack = [...plan.stack, ...chartActions(descriptor, chart, at)];
      }
      const out = await commitWorksheetWrite(ctx, plan);
      return { instanceId: out.instanceId, sheetId: out.sheetId, sheetName: out.sheetName, created: out.created };
    },
  });
}
