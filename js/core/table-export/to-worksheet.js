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
 * A column name unique among `taken`, like the worksheet's `uniqueColumnName`
 * ("X", "X (2)", …). Empty names stay empty.
 * @param {string[]} taken names already used
 * @param {string} name
 * @returns {string}
 */
export function uniqueName(taken, name) {
  if (!name || !taken.includes(name)) return name;
  let n = 2;
  while (taken.includes(`${name} (${n})`)) n++;
  return `${name} (${n})`;
}

/**
 * Type and cells of one descriptor column for a worksheet; booleans become
 * yes/no text.
 * @param {import('./descriptor.js').TableDescriptor} d checked descriptor
 * @param {number} i column index
 * @param {[string, string]} yesNo
 * @returns {{ type: string, values: (string|number|null)[] }}
 */
export function worksheetCells(d, i, yesNo) {
  const values = d.rows.map((row) => row[i]);
  return {
    type: values.some((v) => typeof v === 'boolean') ? 'text' : d.columns[i].type,
    values: values.map((v) => (typeof v === 'boolean' ? (v ? yesNo[0] : yesNo[1]) : v)),
  };
}

/**
 * One builder column per descriptor column.
 * Duplicate labels get unique names — the target sheet is always new, so
 * only the stack's own names can collide.
 * @param {import('./descriptor.js').TableDescriptor} d checked descriptor
 * @param {[string, string]} yesNo
 * @returns {{ name: string, type: string, values: (string|number|null)[] }[]}
 */
function columnsOf(d, yesNo) {
  const taken = [];
  return d.columns.map((c, i) => {
    const name = uniqueName(taken, c.label);
    if (name) taken.push(name);
    return { name, ...worksheetCells(d, i, yesNo) };
  });
}

/**
 * The core task def. `instances.interact(stack, callerInstanceId)` sends the
 * stack on behalf of the source instance, so a new worksheet may land in the
 * source's phase like a module-made one. `list`/`read` let the commit load
 * worksheets whose code is not loaded yet, so sheet names come out unique.
 * @param {{ instances: { interact: (stack: object[], callerInstanceId: string) => Promise<any>,
 *     list?: Function, read?: Function },
 *   stateManager: object, i18n: object }} deps
 * @returns {import('../async-task.js').AsyncTaskDef}
 */
export function createTableToWorksheetTask({ instances, stateManager, i18n }) {
  return asyncTask({
    /**
     * @param {TableToWorksheetArgs} args
     * @returns {Promise<{ instanceId: string, sheetId: string, sheetName: string|null, created: boolean }>}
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
        instances: {
          interact: (stack) => instances.interact(stack, sourceInstanceId),
          list: instances.list,
          read: instances.read,
        },
        stateManager,
        instanceId: sourceInstanceId,
        i18n,
      };
      const out = await commitWorksheetWrite(ctx, plan);
      return { instanceId: out.instanceId, sheetId: out.sheetId, sheetName: out.sheetName, created: out.created };
    },
  });
}
