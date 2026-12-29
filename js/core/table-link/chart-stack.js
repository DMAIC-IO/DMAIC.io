/**
 * D.Mike — Chart from a linked table (table-link/chart-stack.js)
 *
 * Which charts a table offers, and the actions that add one on the columns the
 * link just wrote. They belong to the stack of the link: all or nothing. Pure.
 */

/**
 * @typedef {import('../table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {{ module: string, x: string, y: string }} ChartChoice `x`, `y`: column keys
 * @typedef {{ module: string, x: TableColumn[], y: TableColumn[] }} ChartOffer
 */

/** The charts by module: whether X needs numbers, and the slots left empty. */
const CHARTS = [
  { module: 'bar', numericX: false, empty: ['g'] },
  { module: 'pareto', numericX: false, empty: ['g'] },
  { module: 'xy-plot', numericX: true, empty: ['group', 'size'] },
];

/**
 * The charts a table can feed, each with the columns for X and Y. Columns
 * without a key or without any cell are left out; total rows do not count, the
 * charts leave them out.
 * @param {TableDescriptor|null} descriptor
 * @returns {ChartOffer[]} empty when no two different columns fit
 */
export function chartChoices(descriptor) {
  if (!descriptor) return [];
  const { columns, totalRows = [] } = descriptor;
  const rows = descriptor.rows.filter((_, i) => !totalRows.includes(i));
  const filled = columns.filter((c, i) => c.key && rows.some((r) => (r[i] ?? null) !== null && r[i] !== ''));
  // A column may come without a type; its cells decide then, as in the export.
  const numeric = filled.filter((c) => {
    const i = columns.indexOf(c);
    return c.type !== 'text' && rows.every((r) => (r[i] ?? null) === null || typeof r[i] === 'number');
  });
  return CHARTS
    .map(({ module, numericX }) => ({
      module,
      // A label column has to leave another column for the values.
      x: (numericX ? numeric : filled).filter((c) => numeric.some((other) => other !== c)),
      y: numeric,
    }))
    .filter(({ x }) => x.length > 0);
}

/**
 * Whether the table, as it is now, still offers this chart.
 * @param {TableDescriptor} descriptor
 * @param {ChartChoice} chart
 * @returns {boolean}
 */
export function isChartOf(descriptor, { module, x, y }) {
  const offer = chartChoices(descriptor).find((c) => c.module === module);
  return !!offer && x !== y && offer.x.some((c) => c.key === x) && offer.y.some((c) => c.key === y);
}

/**
 * The actions after the stack of the link; they refer to its action `write`.
 * The chart gets no phase: the api puts it into the one of its module.
 * @param {TableDescriptor} descriptor
 * @param {ChartChoice} chart a choice that fits (`isChartOf`)
 * @param {{ instanceId: string|object, sheetId: string|object }} at worksheet and sheet, or references to them
 * @returns {any[]}
 */
export function chartActions(descriptor, { module, x, y }, { instanceId, sheetId }) {
  /** @param {string} key */
  const column = (key) => ({
    instanceId, sheetId, columnId: { $from: 'write', path: `value.${descriptor.columns.findIndex((c) => c.key === key)}` },
  });
  const empty = CHARTS.find((c) => c.module === module)?.empty ?? [];
  return [
    { op: 'module.add', id: 'chart', module },
    {
      op: 'instance.set', module, instance: { $from: 'chart', path: 'instanceId' },
      values: { datasets: [{ x: column(x), y: column(y), ...Object.fromEntries(empty.map((slot) => [slot, null])) }] },
    },
  ];
}
