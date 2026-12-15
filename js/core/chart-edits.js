/**
 * D.Mike — Editor-Einstellungen der Diagramm-Widgets (chart-edits.js)
 *
 * Rein. Überlagert gespeicherte Einstellungen über die Konfiguration des
 * Moduls und leitet aus einer Editor-Änderung die neuen Einstellungen ab.
 * Reihen-Einstellungen hängen am Reihennamen der Modulkonfiguration; ein im
 * Editor geänderter Name steht als `label` in der Zeile.
 *
 * Series rows are matched by the item's `key` when it has one, else by one of
 * the item's `legacyKeys` (keys an older version gave it) that is no other
 * item's own key and not used by another item yet; a row without `key`
 * (written before keys existed) matches by `name`. `editable.items` names
 * the config list holding the items (`series` by default, `groups` for bar-like
 * types); the rows always live in `edits.series`.
 */

/** @param {any} v @returns {any} */
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
/** @param {any} a @param {any} b @returns {boolean} */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** @param {{ items?: string }} editable @returns {string} */
const itemsOf = (editable) => editable.items ?? 'series';

/**
 * The stored row for an item: the row with its key, else a row under one of
 * its `legacyKeys` that is not in `taken` (other items' own keys, legacy rows
 * already used), else a row without key and with its name. A row of another
 * key never matches.
 * @param {any[]} rows @param {string|undefined} key @param {string} name
 * @param {string[]} [legacyKeys] @param {Set<string>} [taken]
 * @returns {any}
 */
const findRow = (rows, key, name, legacyKeys = [], taken = new Set()) =>
  (key != null ? rows.find((r) => r.key === key) : undefined)
  ?? (key != null ? legacyKeys.filter((k) => k !== key && !taken.has(k)).map((k) => rows.find((r) => r.key === k)).find(Boolean) : undefined)
  ?? rows.find((r) => r.key == null && r.name === name);

/** @param {any} item @returns {string[]} */
const legacyOf = (item) => (item?.key != null && Array.isArray(item.legacyKeys) ? item.legacyKeys : []);

/**
 * Per item the stored row it reads (see `findRow`): a legacy key that is
 * another item's own key, or that an earlier item already took, is skipped.
 * @param {any[]} rows @param {any[]} items @returns {any[]}
 */
function rowsFor(rows, items) {
  const taken = new Set(items.map((s) => s?.key).filter((k) => k != null));
  return items.map((s) => {
    const row = findRow(rows, s.key, s.name, legacyOf(s), taken);
    if (row?.key != null && row.key !== s.key) taken.add(row.key);
    return row;
  });
}

/**
 * The stored editor row of a series item (`edits.series`): by key, else by one
 * of its `legacyKeys`, else by name. It sees one item only: an item whose
 * legacy key may be another item's own key goes through `applyEdits`.
 * @param {Record<string, any>|null|undefined} edits stored editor settings
 * @param {{ key?: string, legacyKeys?: string[], name: string }} item item of the module config
 * @returns {any}
 */
export function storedRow(edits, item) {
  return findRow(Array.isArray(edits?.series) ? edits.series : [], item.key, item.name, legacyOf(item));
}

/**
 * Schlüssel, die die Konfiguration des Moduls selbst setzt und die darum dem Modul gehören.
 * @param {Record<string, any>} config @returns {Set<string>}
 */
export function ownedKeys(config) {
  return new Set(['refLines', 'refAreas'].filter((k) => config[k] !== undefined));
}

/**
 * Gespeicherte Einstellungen über die Konfiguration des Moduls legen.
 * An item renamed through `label` keeps its module name in `sourceName` (not
 * shown, not stored), so a filled area stored with that name still finds it.
 * @param {Record<string, any>} config Konfiguration des Moduls
 * @param {Record<string, any>} edits gespeicherte Einstellungen
 * @param {{ base: readonly string[], series: readonly string[], items?: string }} editable
 * @param {Set<string>} owned
 * @returns {Record<string, any>}
 */
export function applyEdits(config, edits, editable, owned) {
  const out = { ...config };
  for (const k of editable.base) if (!owned.has(k) && edits[k] !== undefined) out[k] = clone(edits[k]);
  const items = itemsOf(editable);
  if (Array.isArray(config[items])) {
    const rows = Array.isArray(edits.series) ? edits.series : [];
    const found = rowsFor(rows, config[items]);
    out[items] = config[items].map((/** @type {any} */ s, /** @type {number} */ i) => {
      const e = found[i];
      // Immer eine Kopie: der Diagramm-Editor ändert die Reihen des Diagramms
      // an Ort und Stelle, das darf die Konfiguration des Moduls nicht berühren.
      const merged = { ...s };
      if (!e) return merged;
      for (const k of editable.series) if (e[k] !== undefined) merged[k] = clone(e[k]);
      if (typeof e.label === 'string' && e.label !== '') {
        // Not shown: the module name stays reachable for references stored by name (filled areas).
        if (merged.sourceName === undefined) merged.sourceName = s.name;
        merged.name = e.label;
      }
      return merged;
    });
  }
  return out;
}

/**
 * Was das Diagramm zeigt, beschränkt auf die bearbeitbaren Schlüssel (Reihen mit Namen).
 * Mit der Modulkonfiguration ist der Name einer Reihe der dort gleichen Index; ein
 * davon abweichender, nicht leerer Name im Diagramm steht als `label` daneben.
 * The item `key` also comes from the module config at the same index. The items
 * (`editable.items`) are always returned under `series`.
 * @param {Record<string, any>} chartConfig @param {{ base: readonly string[], series: readonly string[], items?: string }} editable
 * @param {Record<string, any>|null} [config] Konfiguration des Moduls ohne Einstellungen
 * @returns {Record<string, any>}
 */
export function pickShown(chartConfig, editable, config = null) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of editable.base) if (chartConfig[k] !== undefined) out[k] = clone(chartConfig[k]);
  const items = itemsOf(editable);
  if (Array.isArray(chartConfig[items])) {
    const own = Array.isArray(config?.[items]) ? config[items] : null;
    out.series = chartConfig[items].map((/** @type {any} */ s, /** @type {number} */ i) => {
      const name = own?.[i]?.name ?? s.name;
      const key = own ? own[i]?.key : s.key;
      /** @type {Record<string, any>} */
      const r = key != null ? { key, name } : { name };
      if (typeof s.name === 'string' && s.name !== '' && s.name !== name) r.label = s.name;
      for (const k of editable.series) if (s[k] !== undefined) r[k] = clone(s[k]);
      return r;
    });
  }
  return out;
}

/**
 * Neue Einstellungen aus einer Editor-Änderung. Ein geleertes Textfeld heißt
 * „automatisch“: der Schlüssel entfällt und steht in `cleared`. Reihen werden nach
 * Index verglichen, die Zeile hängt am Namen aus `before`; `label` (angezeigter
 * Name, siehe `pickShown`) zählt wie ein bearbeitbarer Reihenschlüssel.
 * A keyed item writes a key row; an old name row of that item becomes the key
 * row (its settings move over, the name row goes).
 * @param {Record<string, any>|null} prev bisher gespeicherte Einstellungen
 * @param {Record<string, any>} before `pickShown` vor der Änderung
 * @param {Record<string, any>} after `pickShown` danach
 * @param {{ base: readonly string[], series: readonly string[], items?: string }} editable
 * @param {Set<string>} owned
 * @param {Record<string, any>|null} [config] module config without edits (same as for
 *   `pickShown`): an item switched back to `visible: true` where the module does not hide it
 *   stores no `visible`, so the module's own `visible: false` (a placeholder for a series
 *   without data) wins again later
 * @returns {{ next: Record<string, any>, cleared: string[] }}
 */
export function diffEdits(prev, before, after, editable, owned, config = null) {
  const next = clone(prev ?? {});
  /** @type {string[]} */
  const cleared = [];
  for (const k of editable.base) {
    if (owned.has(k) || same(before[k], after[k])) continue;
    if (after[k] === '' || after[k] === undefined) { delete next[k]; cleared.push(k); } else next[k] = clone(after[k]);
  }
  if (Array.isArray(before.series) && Array.isArray(after.series)) {
    const rows = Array.isArray(next.series) ? next.series : [];
    const own = config?.[itemsOf(editable)];
    // The legacy row each keyed item reads now (by the module config), so its next edit moves it.
    const legacyRows = Array.isArray(own) ? rowsFor(rows, own).map((r, i) => (r?.key != null && r.key !== own[i]?.key ? r : null)) : [];
    after.series.forEach((/** @type {any} */ s, /** @type {number} */ i) => {
      const name = before.series[i]?.name;
      if (name == null) return;
      const key = before.series[i].key;
      // Another item that would still read a name row of this name: such a row is copied, not moved.
      const shared = before.series.some((/** @type {any} */ b, /** @type {number} */ j) => j !== i && b?.name === name
        && !(b.key != null && rows.some((/** @type {any} */ r) => r.key === b.key)));
      for (const k of [...editable.series, 'label']) {
        if (same(before.series[i][k], s[k])) continue;
        const row = rowFor(rows, key, name, shared, key != null && own?.[i]?.key === key ? legacyRows[i] : null);
        const moduleShows = k === 'visible' && s[k] === true && config?.[itemsOf(editable)]?.[i]?.visible !== false;
        if (s[k] === undefined || moduleShows) delete row[k]; else row[k] = clone(s[k]);
      }
    });
    const kept = rows.filter((/** @type {any} */ r) => Object.keys(r).some((k) => k !== 'name' && k !== 'key'));
    rows.length = 0; rows.push(...kept);
    if (rows.length) next.series = rows; else delete next.series;
  }
  return { next, cleared };
}

/**
 * The row an edit of an item writes to, created if missing. For a keyed item a
 * name row without key is turned into its key row in place; with `shared` (another
 * item still reads that name row) its settings are copied into a new key row and
 * the name row stays. A row under a legacy key of the item (`legacy`, see
 * `rowsFor`) becomes its key row the same way, moved. A key row's `name` is
 * refreshed to the current config name, so older app versions, which match by
 * name, keep finding it.
 * @param {any[]} rows @param {string|undefined} key @param {string} name
 * @param {boolean} [shared] @param {any} [legacy] the item's legacy row, if it reads one
 * @returns {any}
 */
function rowFor(rows, key, name, shared = false, legacy = null) {
  const keyRow = key != null ? rows.find((r) => r.key === key) : undefined;
  if (!keyRow && legacy && rows.includes(legacy)) {
    const row = { ...legacy, key, name };
    rows.splice(rows.indexOf(legacy), 1, row);
    return row;
  }
  const found = findRow(rows, key, name);
  if (key == null) {
    if (found) return found;
    const row = { name };
    rows.push(row);
    return row;
  }
  if (found?.key === key) { found.name = name; return found; }
  const row = { key, name, ...(found ? Object.fromEntries(Object.entries(found).filter(([k]) => k !== 'name')) : {}) };
  if (found && !shared) rows.splice(rows.indexOf(found), 1, row); else rows.push(row);
  return row;
}
