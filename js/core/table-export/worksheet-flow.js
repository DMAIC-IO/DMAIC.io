/**
 * D.Mike — From a table into a worksheet (table-export/worksheet-flow.js)
 *
 * The steps both table tasks share: ask for the target, start the core task,
 * show the worksheet, report the outcome.
 */
import { rejectedText } from '../async-task.js';

/**
 * Why a table cannot go to a worksheet now, as a translated text.
 * @param {{ ui: any, readOnly: boolean, tasks: string[] }} opts `tasks`: the core tasks that must be idle
 * @returns {string|null}
 */
export function worksheetBlocked({ ui, readOnly, tasks }) {
  if (readOnly) return ui.i18n.t('common.tableExport.readOnly');
  const running = tasks.some((name) => ui.services?.coreTasks?.status(name)?.running);
  return running ? ui.i18n.t('common.tableExport.running') : null;
}

/**
 * @param {{ ui: any, task: string, title: string, args: object | (() => object),
 *   choose: (opts: object) => Promise<object|null>, accepts?: (instanceId: string) => boolean,
 *   refocus: () => void, isGone: () => boolean, reveal?: boolean, onDone?: () => void,
 *   doneText?: (names: { table: string, worksheet: string, sheet: string }) => string }} opts
 *   `args` as a function is read after the dialog; `reveal: false` does not bring the worksheet to the front;
 *   `onDone` runs once the table is in the worksheet
 * @returns {Promise<void>}
 */
export async function tableToWorksheet({ ui, task, title, args, choose, accepts, refocus, isGone, reveal = true, onDone, doneText }) {
  const t = (key, params) => ui.i18n.t(key, params);
  const { instances, coreTasks, eventBus } = ui.services ?? {};
  let target;
  try {
    target = await choose({ dialog: ui.dialog, instances, i18n: ui.i18n, tableTitle: title, ...(accepts ? { accepts } : {}) });
  } finally {
    if (!isGone()) refocus();
  }
  if (!target || isGone()) return;
  const out = await coreTasks.start(task, { sourceInstanceId: ui.instanceId, ...(typeof args === 'function' ? args() : args), target });
  if (out.status === 'done') {
    onDone?.();
    const id = out.value.instanceId;
    // A new worksheet is shown as soon as it is added. Showing it again after the
    // writing would pull back a user who has moved on.
    if (reveal && !out.value.created) eventBus?.emit('module:activated', { instanceId: id });
    const worksheet = instances?.list?.().find((e) => e.instanceId === id)?.title || t('modules.worksheet.name');
    const names = { table: title, worksheet, sheet: out.value.sheetName ?? title };
    ui.notify(doneText ? doneText(names) : t('common.tableExport.toWorksheetDone', names), 'success');
  } else if (out.status === 'rejected') {
    ui.notify(rejectedText(ui.i18n, out), 'error');
  }
}
