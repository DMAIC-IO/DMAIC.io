/**
 * D.Mike — Update plan of a linked table (table-link/link-plan.js)
 *
 * Compares the linked columns of a sheet with the current table and plans the
 * api stack that brings them up to date. Pure. Rows are never removed:
 * `writeColumns` empties the cells below shorter values.
 */
import { uniqueName, worksheetCells } from '../table-export/to-worksheet.js';
import { defaultColumnFormat } from '../worksheet-write.js';
import { linkMeta, readLink, withKnownTotals } from './link-meta.js';

const WRITE_ID = 'write';

/** @param {any[]} values @returns {any[]} without the empty cells at the end */
function trimmed(values) {
  let n = values.length;
  while (n > 0 && (values[n - 1] ?? null) === null) n--;
  return values.slice(0, n);
}

/**
 * Format of a numeric column that a link appends. Whole numbers get the
 * shortest form: "280" instead of "280.000000", and a later 0.5 still shows as
 * 0.5. Any other column keeps the default of the worksheet, because the
 * shortest form of 1/3 has 16 digits.
 * @param {{ type: string, values: any[] }} column
 * @returns {{ format?: object }} empty for the default
 */
export function appendedFormat({ type, values }) {
  const filled = trimmed(values).filter((v) => (v ?? null) !== null);
  return type === 'numeric' && filled.length > 0 && filled.every(Number.isInteger) ? { format: {} } : {};
}

/** @param {any[]} a @param {any[]} b @returns {boolean} equal apart from empty cells at the end */
function sameValues(a, b) {
  const x = trimmed(a);
  const y = trimmed(b);
  return x.length === y.length && x.every((v, i) => (v ?? null) === (y[i] ?? null));
}

/**
 * Plan the update of one link in one sheet. `state` other than `'ok'` changes
 * only the metadata and keeps the values; `descriptor: null` empties them.
 * @param {{ instanceId: string, sheetId: string,
 *   columns: { id: string, name: string, type: string, meta: any, values: any[] }[],
 *   ref: import('./link-meta.js').LinkRef,
 *   descriptor: import('../table-export/descriptor.js').TableDescriptor|null,
 *   sourceTitle: string, yesNo: [string, string], state: import('./link-meta.js').LinkState }} input
 * @returns {object[]} stack for `interactAsKernel`, `[]` if nothing differs
 */
export function planLinkUpdate({ instanceId, sheetId, columns, ref, descriptor, sourceTitle, yesNo, state }) {
  const call = (method, args, id) => ({
    op: 'instance.call', ...(id ? { id } : {}), instance: instanceId, module: 'worksheet', method, args: [{ sheetId, ...args }],
  });
  /** @param {import('./link-meta.js').LinkRef} r @returns {import('./link-meta.js').LinkRef} with the total rows of today */
  const refNow = (r) => (state === 'ok' ? { ...r, totals: descriptor?.totalRows ?? [] } : withKnownTotals(r));
  const linked = columns.map((column) => ({ column, link: readLink(column) })).filter(({ link }) => link?.ref.id === ref.id);
  const entries = [];
  const metas = [];

  for (const { column, link } of linked) {
    if (state === 'ok') {
      const i = descriptor ? descriptor.columns.findIndex((c) => c.key === link.key) : -1;
      const next = i < 0 ? { type: column.type, values: [] } : worksheetCells(descriptor, i, yesNo);
      if (!sameValues(column.values, next.values)) {
        // An all-empty column says nothing about its type.
        const retype = next.type !== column.type && trimmed(next.values).length > 0;
        entries.push({ to: column.id, values: next.values, ...(retype ? { type: next.type, format: defaultColumnFormat(next.type) } : {}) });
      }
    }
    const meta = linkMeta(refNow(link.ref), link.key, sourceTitle, state);
    // Missing total rows alone are no reason to write: opening an older project changes nothing.
    const compared = link.ref.totals ? meta : linkMeta(link.ref, link.key, sourceTitle, state);
    if (Object.keys(meta).some((k) => compared[k] !== column.meta[k])) {
      const kept = Object.fromEntries(Object.entries(column.meta).filter(([, v]) => v !== null && v !== undefined));
      metas.push(call('setColumnMeta', { columnId: column.id, meta: { ...kept, ...meta } }));
    }
  }

  if (state === 'ok' && descriptor && linked.length) {
    const known = new Set(linked.map(({ link }) => link.key));
    const names = columns.map((c) => c.name);
    descriptor.columns.forEach((c, i) => {
      if (known.has(c.key)) return;
      const name = uniqueName(names, c.label);
      names.push(name);
      const columnId = { $from: WRITE_ID, path: `value.${entries.length}` };
      const cells = worksheetCells(descriptor, i, yesNo);
      entries.push({ to: 'append', name, ...cells, ...appendedFormat(cells) });
      if (c.role) metas.push(call('setColumnRole', { columnId, role: c.role }));
      metas.push(call('setColumnMeta', { columnId, meta: linkMeta(refNow(ref), c.key, sourceTitle, state) }));
    });
  }
  return [...(entries.length ? [call('writeColumns', { columns: entries }, WRITE_ID)] : []), ...metas];
}
