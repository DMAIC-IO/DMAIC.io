/**
 * D.Mike — Data collection plan: hand-over of the check sheet (view part).
 *
 * Copies the check sheet into a new worksheet, on request with a Pareto chart
 * of it. One stack, so either everything is created or nothing.
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { userError } from '../../../core/user-error.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { completeStack, loadUnreadableWorksheets, worksheetWrite } from '../../../core/worksheet-write.js';
import { paretoActions, worksheetColumns } from '../domain/handover.js';

/**
 * Create the worksheet and, with `pareto`, the chart.
 * @param {any} vm the component @param {string} task name for the console @param {boolean} pareto
 * @returns {Promise<{ worksheetId: string, paretoId: string|null }>}
 */
async function create(vm, task, pareto) {
  const { services } = vm._ui;
  const failText = vm.t('handoverFailed');
  const columns = worksheetColumns(vm.model, { category: vm.t('category'), column: vm.t('column'), count: vm.t('count') });
  let res;
  let cause;
  /** @type {any[]} */
  let stack = [];
  try {
    let write = worksheetWrite().newWorksheet({ name: vm.sheetName, fitRows: true });
    for (const c of columns) write = write.column(c);
    const plan = write.build();
    await loadUnreadableWorksheets(services);
    stack = completeStack(services, plan);
    if (pareto) stack = [...stack, ...paretoActions({ sheetId: String(plan.sheetId), countIndex: columns.length - 1 })];
    res = await services.instances.interact(stack);
  } catch (err) {
    cause = err;
  }
  // The stack ran, only saving the project failed: nothing is taken back.
  if (res?.error === 'flush_failed') {
    console.warn(`[data-collection-plan] ${task}: not saved`, res);
    throw userError(vm.t('handoverNotSaved'), { cause: res });
  }
  /** @param {string} id @returns {string|undefined} */
  const added = (id) => res?.results?.find((/** @type {any} */ r) => r.id === id)?.result?.instanceId;
  const worksheetId = added('ws');
  const paretoId = pareto ? added('pareto') : null;
  if (res?.ok !== true || !worksheetId || paretoId === undefined) {
    console.warn(`[data-collection-plan] ${task} failed`, cause ?? res);
    throw userError(failText, { cause: cause ?? res });
  }
  const name = stack.find((a) => a.method === 'renameSheet')?.args?.[0]?.name ?? vm.sheetName;
  services.notify(vm.t('worksheetCreated', { name }), 'success');
  return { worksheetId, paretoId };
}

/** Why the check sheet cannot be handed over. @this {any} @returns {string|null} */
function blocked() {
  const problem = this.handoverProblem;
  return readOnlyReason(this.model) ?? (problem === null ? null : this.t(`problems.${problem}`));
}

/** Runs of the module. */
export const handoverTasks = {
  toWorksheet: asyncTask({
    blocked,
    /** @returns {Promise<{ instanceId: string }>} the new worksheet */
    async run() { return { instanceId: (await create(this, 'toWorksheet', false)).worksheetId }; },
  }),
  openPareto: asyncTask({
    blocked,
    /** @returns {Promise<{ instanceId: string, worksheetId: string }>} the new Pareto chart and its worksheet */
    async run() {
      const { worksheetId, paretoId } = await create(this, 'openPareto', true);
      return { instanceId: String(paretoId), worksheetId };
    },
  }),
};

/** @type {import('./state.types.js').DataCollectionPlanViewFn} */
export const handoverView = (ctx) => ({
  /** Name of the new worksheet. @returns {string} */
  get sheetName() { return this.model.sheetTitle.trim() || this.t('tab_checksheet'); },
  /** Why the check sheet cannot be handed over, else `null`. @returns {string|null} */
  get handoverBlocked() { return this._asyncTaskHost.blockedReason('toWorksheet'); },
  get isHandoverLocked() {
    return this.handoverBlocked !== null || this._asyncTasks.toWorksheet.running || this._asyncTasks.openPareto.running;
  },
  /** Copy the check sheet into a new worksheet, which the core opens. @returns {Promise<void>} */
  async startToWorksheet() {
    const out = await this._asyncTaskHost.start('toWorksheet', {});
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
  },
  /** Copy it, add a Pareto chart of it and open the chart. @returns {Promise<void>} */
  async startPareto() {
    const out = await this._asyncTaskHost.start('openPareto', {});
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
    if (out.status === 'done') ctx.eventBus.emit('module:activated', { instanceId: out.value.instanceId });
  },
});
