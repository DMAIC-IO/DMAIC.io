/**
 * D.Mike — Control plan: example shape.
 *
 * The example carries the state of a chart (`chart`, its column reference on
 * the placeholder `__source__`) and the plan (`plan`, rows linked to the
 * placeholder `__chart__`). These pure functions put the real instance ids in.
 */

/** Placeholder for the chart instance in the rows of an example. */
export const CHART_PLACEHOLDER = '__chart__';

/**
 * The chart state of the example on the provisioned worksheet.
 * @param {{ chart: Record<string, any> }} data the example
 * @param {string} worksheetId the provisioned worksheet
 * @returns {Record<string, any>}
 */
export function exampleChartState(data, worksheetId) {
  const chart = { ...data.chart };
  if (chart.columnRef && chart.columnRef.instanceId === '__source__') chart.columnRef = { ...chart.columnRef, instanceId: worksheetId };
  if (chart.annotationColumn && chart.annotationColumn.instanceId === '__source__') chart.annotationColumn = { ...chart.annotationColumn, instanceId: worksheetId };
  chart.exampleWorksheetId = worksheetId;
  return chart;
}

/**
 * The plan state of the example with its rows linked to the chart instance.
 * @param {{ plan: { rows: Array<Record<string, any>> } }} data the example
 * @param {string} chartId the provisioned chart instance
 * @returns {{ rows: Array<Record<string, any>> }}
 */
export function examplePlanState(data, chartId) {
  return {
    ...data.plan,
    rows: data.plan.rows.map((r) => (r.chartInstanceId === CHART_PLACEHOLDER ? { ...r, chartInstanceId: chartId } : r)),
  };
}
