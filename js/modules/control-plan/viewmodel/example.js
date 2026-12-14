/**
 * D.Mike — Control plan: loading the example (hook `beforeLoadExample`).
 *
 * The example brings its own chart: the worksheet of the payload becomes a
 * Datensammlung, the chart a `control-chart` instance in the phase of this
 * plan (both added silently, like the worksheets of other examples), and the
 * plan's rows are linked to the new chart. If an instance cannot be created
 * the hook throws and the core cancels the load with its message.
 */
import { provisionInstance, provisionWorksheet } from '../../../core/examples-registry.js';
import descriptor from '../module.js';
import { exampleChartState, examplePlanState } from '../domain/example.js';

/**
 * @this {{ _context: any }} the module instance loading the example
 * @param {{ sourceWorksheetData?: object, chart: Record<string, any>, plan: { rows: Array<Record<string, any>> } }} data the example
 * @returns {{ rows: Array<Record<string, any>> }} the plan state the core sets
 * @throws {Error} when the worksheet or the chart cannot be created
 */
export function beforeLoadExample(data) {
  const ctx = this._context;
  const ws = provisionWorksheet(ctx, data.sourceWorksheetData);
  if (!ws) throw new Error('control-plan example: no worksheet');
  const own = ctx.instances?.list().find((/** @type {{ instanceId: string }} */ r) => r.instanceId === ctx.instanceId);
  const phase = own?.phase ?? descriptor.phase;
  const chartId = provisionInstance(ctx, { moduleId: 'control-chart', phase, state: exampleChartState(data, ws.instanceId) });
  if (!chartId) throw new Error('control-plan example: no chart');
  return examplePlanState(data, chartId);
}
