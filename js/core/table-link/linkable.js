/**
 * D.Mike — Linkable tables (table-link/linkable.js)
 *
 * A linkable table is a pure function in a module's `domain/` that returns a
 * table descriptor; `module.js` names them with `tables`. The viewmodel marks
 * the descriptor with `linkable`, so the table menu can offer the link.
 */

/**
 * What identifies a linkable table within its instance.
 * `table`: name in the module's `tables`; `params`: fixed when the link is
 * created; `suffix`: part of the sheet name, e.g. the filter.
 * @typedef {{ table: string, params: object, suffix?: string }} TableLink
 */

/**
 * What a table function gets. `d` reads a derived value, `src` other
 * instances, `t` translates into the language of the link.
 * @typedef {{ model: any, d: (name: string) => any, src: import('../source-reader.js').Source,
 *   t: (key: string, params?: object) => string, params: object }} TableContext
 */

/**
 * One way to ask for a table: its `params` exactly as the view passes them to
 * `linkable`, and the `suffix` of that link.
 * @typedef {{ params: object, suffix?: string }} TableSelection
 */

/**
 * What a function of the export `selections` gets.
 * @typedef {Omit<TableContext, 'params'>} SelectionContext
 */

/**
 * Mark a descriptor as linkable. Its columns are matched by `key` on every
 * update, so each one needs it.
 * @param {import('../table-export/descriptor.js').TableDescriptor|null} descriptor
 * @param {TableLink} link
 * @returns {(import('../table-export/descriptor.js').TableDescriptor & { link: TableLink })|null} null stays null
 * @throws {TypeError} when a column has no key
 */
export function linkable(descriptor, link) {
  if (!descriptor) return null;
  descriptor.columns.forEach((c, i) => {
    if (!c.key) throw new TypeError(`linkable table ${link.table}: column ${i} needs a key`);
  });
  return { ...descriptor, link };
}
