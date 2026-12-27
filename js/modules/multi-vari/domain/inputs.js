/**
 * D.Mike — Multi-vari: the inputs of the calculation (domain/inputs.js)
 *
 * Read from the model and the worksheet, for the run of the view and for
 * linked tables.
 */
import { readColumn, columnLabel } from '../../../core/source-columns.js';
import { rowsLeftOut } from '../../../core/include-totals.js';

/** @typedef {{ values: any[]|null, name: string|null }} ColumnInput */

/**
 * Eine Spalte für den Lauf über den Leser `src`: Werte in Zeilenreihenfolge
 * und Anzeigename; beides `null`, wenn die Spalte nicht lesbar ist.
 * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
 * @param {object} ref Spaltenbezug
 * @returns {ColumnInput}
 */
export function readSourceColumn(src, ref) {
  const c = readColumn(src, /** @type {any} */ (ref));
  return c ? { values: [...c.values], name: columnLabel(c) } : { values: null, name: null };
}

/**
 * The chosen columns: the measurement and the factors.
 * @param {any} model
 * @returns {any[]} column references, `null` for an open choice
 */
export const columnsOf = (model) => [model.measurement, ...model.factors.map((/** @type {any} */ f) => f.ref)];

/**
 * The columns of the run. Their rows belong together: a total row of a linked
 * table is missing in all of them, unless `includeTotals`. It is removed, not
 * emptied, because the run reports incomplete rows as dropped.
 * @param {any} model
 * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
 * @returns {(ref: object) => ColumnInput}
 */
export function inputColumns(model, src) {
  const leftOut = rowsLeftOut(src, columnsOf(model), model.includeTotals);
  return (ref) => {
    const { values, name } = readSourceColumn(src, ref);
    return { values: values && values.filter((_, i) => !leftOut.has(i)), name };
  };
}

/**
 * Stand des Laufs: belegte Bezüge, Spalten, Modellform und Schätzer. Die
 * Anzeigeschalter gehören nicht dazu.
 * @param {import('./model.types.js').StateModel} model
 * @param {(ref: object) => ColumnInput} column
 * @returns {Parameters<typeof import('./analysis.js').analyze>[0]}
 */
export function readInputs(model, column) {
  const read = (ref) => {
    const c = column(ref);
    return { values: c.values ?? [], name: c.name ?? '?' };
  };
  return {
    measurement: model.measurement ? read(model.measurement) : null,
    factors: model.factors.filter((f) => f.ref).map((f) => read(f.ref)),
    modelForm: model.modelForm,
    estimator: model.estimator,
  };
}
