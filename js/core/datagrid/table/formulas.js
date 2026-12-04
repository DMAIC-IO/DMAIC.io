/**
 * D.Mike — Formeln über TableData (datagrid/table/formulas.js)
 *
 * Reine Funktionen. Formeln liegen dünn besetzt je Blatt:
 * `{ [columnId]: { "<Zeile>": "=…" } }`. Berechnet wird mit `evaluateFormula`
 * (datagrid-formula.js); die Tabelle ist die Datenquelle. `recalcFormulas`
 * merkt sich je Tabelle, welche Zellen jede Formel zuletzt gelesen hat.
 */
import { evaluateFormula, referencedColumns } from '../datagrid-formula.js';

/**
 * @typedef {{ id: string, name?: string|null, shortName?: string }} ColumnHead
 * @typedef {Record<string, Record<string, string>>} Formulas
 */

/**
 * Adapter in der Form, die `evaluateFormula` erwartet. `values` ist die Spalte
 * der Tabelle selbst (keine Kopie).
 * @param {ColumnHead[]} columns Spaltenköpfe, parallel zu `table.columns`
 * @param {import('../../table-data.js').TableData} table
 * @param {Formulas} [_formulas] (nicht gebraucht; Signatur wie in P6)
 * @returns {{ columns: object[], rowCount: number, getColumnByIndex: (i: number) => object }}
 */
export function formulaGrid(columns, table, _formulas) {
  const cols = columns.map((h, i) => ({ ...h, values: table.columns[i] }));
  return { columns: cols, rowCount: table.rowCount, getColumnByIndex: (i) => cols[i] };
}

/**
 * A formula cell as it was last calculated. `reads` lists the cells it read as
 * triples: column, first row, last row.
 * @typedef {{ c: number, r: number, formula: string, reads: number[] }} FormulaCell
 * @typedef {{ index: number, start: number, count: number }} WrittenCells
 */

/** Per column the smallest span of rows that covers all rows added to it. */
class RowSpans {
  /** @param {number} columns */
  constructor(columns) {
    /** @type {number[]} */ this.from = new Array(columns).fill(Infinity);
    /** @type {number[]} */ this.to = new Array(columns).fill(-1);
  }

  /** @param {number} c @param {number} from @param {number} to */
  add(c, from, to) {
    if (from < this.from[c]) this.from[c] = from;
    if (to > this.to[c]) this.to[c] = to;
  }

  /** @param {number} c @param {number} from @param {number} to @returns {boolean} */
  hits(c, from, to) { return this.from[c] <= to && this.to[c] >= from; }
}

/**
 * The last pass over a table: its formula cells in order and the rows it
 * changed. `rev` is the table's counter once the command has reported its
 * change; any other value means something else wrote in between.
 * @type {WeakMap<import('../../table-data.js').TableData, { rev: number, cells: FormulaCell[], changed: RowSpans }>}
 */
const lastPass = new WeakMap();

/**
 * Reuses the result of a function call like `AVG(C1)` for all formulas of one
 * pass, until a column it read changes.
 * @param {Set<number>} seen columns the running formula reads; a reused result adds its own
 * @returns {{ once: (call: string, run: () => object) => object, changed: (c: number) => void }}
 */
function resultsOfPass(seen) {
  /** @type {Map<string, { result: object, reads: number[], at: number }>} */
  const results = new Map();
  /** @type {number[]} per column the time of its last change */
  const changedAt = [];
  let now = 0;
  return {
    changed(c) { changedAt[c] = ++now; },
    once(call, run) {
      const known = results.get(call);
      if (known && !known.reads.some((c) => changedAt[c] > known.at)) {
        for (const c of known.reads) seen.add(c);
        return known.result;
      }
      const before = [...seen];
      seen.clear();
      try {
        const result = run();
        results.set(call, { result, reads: [...seen], at: now });
        return result;
      } finally {
        for (const c of before) seen.add(c);
      }
    },
  };
}

/**
 * The cells a formula reads, if its text names single cells only (`C2[5]`).
 * @param {string} formula
 * @returns {number[]|null} triples as in `FormulaCell`; null for anything else
 */
function singleCells(formula) {
  if (/['":]/.test(formula)) return null;
  const reads = [];
  for (const [, c, r] of formula.matchAll(/C(\d+)(?:\[\$?(\d+)\])?/gi)) {
    if (r === undefined) return null;
    reads.push(Number(c) - 1, Number(r) - 1, Number(r) - 1);
  }
  return reads;
}

/**
 * Calculates the formula cells (by column, then row, one pass) and writes the
 * results into the table; an error gives `null`. A formula that refers to a
 * formula further right or down reads that cell's value from the pass before.
 *
 * With `written`, only formulas that read a changed cell are calculated; the
 * values are the same as with all of them. Columns, names, row count and
 * formulas must be those of the pass before, and each pass is followed by one
 * `markTableChanged`. Otherwise, or if the table was written to in another
 * way, every formula is calculated.
 * @param {ColumnHead[]} columns
 * @param {import('../../table-data.js').TableData} table
 * @param {Formulas} formulas
 * @param {(c: number, r: number, error: string) => void} [onError] gets the error code per cell
 * @param {WrittenCells[]} [written] the cells changed since the pass before
 * @returns {number} number of calculated cells
 */
export function recalcFormulas(columns, table, formulas, onError, written) {
  let n = 0;
  if (!formulas) return n;
  /** @type {Set<number>} columns the running formula reads */
  const seen = new Set();
  const results = resultsOfPass(seen);
  const grid = { ...formulaGrid(columns, table, formulas), once: results.once };
  grid.columns.forEach((col, i) => Object.defineProperty(col, 'values', { get() { seen.add(i); return table.columns[i]; } }));
  const changed = new RowSpans(columns.length);

  /** @param {FormulaCell} cell */
  const calculate = (cell) => {
    const { c, r, formula } = cell;
    seen.clear();
    const { result, error } = evaluateFormula(formula, grid);
    const value = error ? null : result;
    if (!Object.is(table.columns[c][r], value)) {
      table.columns[c][r] = value;
      changed.add(c, r, r);
      results.changed(c);
    }
    if (error && onError) onError(c, r, error);
    cell.reads = singleCells(formula) ?? [...seen].flatMap((i) => [i, 0, Infinity]);
    n++;
  };

  const last = written && lastPass.get(table);
  if (last && last.rev === table.rev) {
    const edited = new RowSpans(columns.length);
    for (const { index, start, count } of written) edited.add(index, start, start + count - 1);
    for (const cell of last.cells) {
      const { c, r, reads } = cell;
      let due = edited.hits(c, r, r);
      for (let i = 0; i < reads.length && !due; i += 3) {
        const col = reads[i];
        const from = reads[i + 1];
        const to = reads[i + 2];
        due = edited.hits(col, from, to) || changed.hits(col, from, to)
          // Changed in the pass before, after this formula had read it.
          || (col >= c && last.changed.hits(col, col === c ? Math.max(from, r) : from, to));
      }
      if (due) calculate(cell);
    }
    lastPass.set(table, { rev: table.rev + 1, cells: last.cells, changed });
    return n;
  }

  /** @type {FormulaCell[]} */
  const cells = [];
  for (let c = 0; c < columns.length; c++) {
    const byRow = formulas[columns[c].id];
    if (!byRow) continue;
    const rows = Object.keys(byRow).map(Number).sort((a, b) => a - b);
    for (const r of rows) {
      const formula = byRow[r];
      if (!formula || r < 0 || r >= table.rowCount) continue;
      const cell = { c, r, formula, reads: [] };
      calculate(cell);
      cells.push(cell);
    }
  }
  lastPass.set(table, { rev: table.rev + 1, cells, changed });
  return n;
}

/**
 * The column and every column it is calculated from, also through the formulas
 * of other columns.
 * @param {string} columnId
 * @param {ColumnHead[]} columns
 * @param {{ columnId: string, formula: string }[]} formulas
 * @returns {Set<string>} column ids
 */
export function inputColumns(columnId, columns, formulas) {
  const found = new Set([columnId]);
  // A Set also visits the ids added while iterating.
  for (const id of found) {
    for (const f of formulas) {
      if (f.columnId !== id) continue;
      for (const i of referencedColumns(f.formula, columns)) found.add(columns[i].id);
    }
  }
  return found;
}

/**
 * Setzt die Zeilenschlüssel um (Sortieren, Verschieben, Einfügen, Löschen).
 * `mapRow(alteZeile)` liefert die neue Zeile oder `-1`/`null`: dann fällt die
 * Formel weg. Ändert `formulas` direkt.
 * @param {Formulas} formulas
 * @param {(row: number) => number|null} mapRow
 * @returns {{ columnId: string, row: number, formula: string }[]} die weggefallenen Formeln
 */
export function remapFormulaRows(formulas, mapRow) {
  const dropped = [];
  for (const columnId of Object.keys(formulas)) {
    const byRow = formulas[columnId];
    const next = {};
    for (const key of Object.keys(byRow)) {
      const old = Number(key);
      const to = mapRow(old);
      if (to == null || to < 0) dropped.push({ columnId, row: old, formula: byRow[key] });
      else next[to] = byRow[key];
    }
    if (Object.keys(next).length) formulas[columnId] = next;
    else delete formulas[columnId];
  }
  return dropped;
}

/**
 * Ersetzt `'alt'` durch `'neu'` in allen Formeln (wie `_rewriteFormulasOnRename`);
 * ohne neuen Namen tritt `shortName` an die Stelle. Ändert `formulas` direkt.
 * @param {Formulas} formulas
 * @param {string} oldName
 * @param {string|null} newName
 * @param {string} [shortName]
 * @returns {{ columnId: string, row: number, oldFormula: string }[]} Umkehrdaten
 */
export function renameInFormulas(formulas, oldName, newName, shortName) {
  if (!oldName) return [];
  const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`'${escaped}'`, 'g');
  const replacement = newName ? `'${newName}'` : (shortName || '');
  const rewritten = [];
  for (const columnId of Object.keys(formulas)) {
    const byRow = formulas[columnId];
    for (const key of Object.keys(byRow)) {
      const f = byRow[key];
      if (!f || !pattern.test(f)) { pattern.lastIndex = 0; continue; }
      pattern.lastIndex = 0;
      rewritten.push({ columnId, row: Number(key), oldFormula: f });
      byRow[key] = f.replace(pattern, () => replacement);
    }
  }
  return rewritten;
}
