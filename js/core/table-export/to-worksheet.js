/**
 * D.Mike — Core task "table to worksheet" (table-export/to-worksheet.js)
 *
 * Writes a table descriptor into a new worksheet or into a new sheet of an
 * existing one, as one stack through the worksheet write builder. The core
 * starts it after the target dialog (ADR architecture/core-tasks); it never
 * navigates or notifies on success — the caller does.
 */
import { asyncTask } from '../async-task.js';
import { worksheetWrite, commitWorksheetWrite } from '../worksheet-write.js';
import { checkTableDescriptor } from './descriptor.js';

/**
 * @typedef {{ kind: 'new' } | { kind: 'sheet', instanceId: string }} WorksheetTarget
 * @typedef {{ sourceInstanceId: string, descriptor: object, yesNo: [string, string],
 *   target: WorksheetTarget }} TableToWorksheetArgs
 */

/**
 * One builder column per descriptor column; booleans become yes/no text.
 * @param {import('./descriptor.js').TableDescriptor} d checked descriptor
 * @param {[string, string]} yesNo
 * @returns {{ name: string, type: string, values: (string|number|null)[] }[]}
 */
function columnsOf(d, yesNo) {
  return d.columns.map((c, i) => {
    const values = d.rows.map((row) => row[i]);
    const hasBool = values.some((v) => typeof v === 'boolean');
    return {
      name: c.label,
      type: hasBool ? 'text' : c.type,
      values: values.map((v) => (typeof v === 'boolean' ? (v ? yesNo[0] : yesNo[1]) : v)),
    };
  });
}

/**
 * The core task def. `instances.interact(stack, callerInstanceId)` sends the
 * stack on behalf of the source instance, so a new worksheet may land in the
 * source's phase like a module-made one.
 * @param {{ instances: { interact: (stack: object[], callerInstanceId: string) => Promise<any> },
 *   stateManager: object, i18n: object }} deps
 * @returns {import('../async-task.js').AsyncTaskDef}
 */
export function createTableToWorksheetTask({ instances, stateManager, i18n }) {
  return asyncTask({
    /**
     * @param {TableToWorksheetArgs} args
     * @returns {Promise<{ instanceId: string, sheetId: string, created: boolean }>}
     */
    async run(args) {
      const { sourceInstanceId, target } = args;
      const d = checkTableDescriptor(args.descriptor);
      const yesNo = Array.isArray(args.yesNo) ? args.yesNo : ['true', 'false'];
      const builder = target?.kind === 'sheet'
        ? worksheetWrite().worksheet(target.instanceId).newSheet({ name: d.title })
        : worksheetWrite().newWorksheet({ name: d.title, fitRows: true });
      for (const column of columnsOf(d, yesNo)) builder.column(column);
      const plan = builder.build();
      const ctx = {
        instances: { interact: (stack) => instances.interact(stack, sourceInstanceId) },
        stateManager,
        instanceId: sourceInstanceId,
        i18n,
      };
      const out = await commitWorksheetWrite(ctx, plan);
      return { instanceId: out.instanceId, sheetId: out.sheetId, created: out.created };
    },
  });
}
