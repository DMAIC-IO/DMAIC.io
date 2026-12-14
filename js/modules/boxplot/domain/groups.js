/**
 * D.Mike — Boxplot: Boxen aus den Datensätzen. Rein.
 */

/** @param {unknown} v @returns {v is number} */
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);

/**
 * @typedef {{ id?: string, value: object|null, group: object|null }} DatasetRow
 * @typedef {{ values: (ref: object) => any[]|null, name: (ref: object) => string|null }} ColumnReader
 * @typedef {{ key?: string, name: string, values: number[], visible?: boolean }} Group
 */

/**
 * Die Boxen aller Zeilen. Ohne Gruppenspalte bildet eine Zeile eine Box, mit
 * Gruppenspalte eine je Gruppenwert („Spalte — A“) in der Reihenfolge des
 * ersten Auftretens; gelesen wird bis zur kürzeren Spalte, Zeilen mit
 * fehlendem Wert oder Gruppenwert fallen heraus. Es zählen nur Zahlen (kein
 * Text, kein NaN). Zeilen ohne Wertespalte zählen nicht.
 *
 * Eine Box braucht mindestens zwei Werte. Kürzere Reihen und Gruppen stehen
 * mit Namen in `omitted`, die übrigen Boxen bleiben. Eine kurze Reihe ohne
 * Gruppe behält ihren Platz (`visible: false`), damit die Farben der
 * folgenden Boxen nicht wechseln.
 *
 * Stable key: a box of a row with an `id` carries `key` = the row id, a box of
 * a group split `<row id>|<level value>`. Rows without an id give no key.
 *
 * @param {readonly DatasetRow[]} datasets
 * @param {ColumnReader} read
 * @returns {{ groups: Group[], omitted: string[] }}
 */
export function buildGroups(datasets, read) {
  const rows = datasets.filter((ds) => ds.value);
  /** @type {Group[]} */
  const groups = [];
  /** @type {string[]} */
  const omitted = [];
  for (const ds of rows) {
    const raw = read.values(/** @type {object} */ (ds.value)) ?? [];
    const col = read.name(/** @type {object} */ (ds.value)) ?? '?';
    /** @param {string} [level] */
    const keyOf = (level) => (ds.id ? { key: level === undefined ? ds.id : `${ds.id}|${level}` } : {});
    if (!ds.group) {
      const values = raw.filter(isNum);
      if (values.length < 2) {
        omitted.push(col);
        groups.push({ ...keyOf(), name: col, values: [], visible: false });
      } else groups.push({ ...keyOf(), name: col, values });
      continue;
    }
    const rawGroups = read.values(ds.group) ?? [];
    const len = Math.min(raw.length, rawGroups.length);
    /** @type {Map<string, number[]>} */
    const buckets = new Map();
    for (let j = 0; j < len; j++) {
      const v = raw[j];
      const g = rawGroups[j];
      if (!isNum(v) || g == null) continue;
      const key = String(g);
      if (!buckets.has(key)) buckets.set(key, []);
      /** @type {number[]} */ (buckets.get(key)).push(v);
    }
    if (buckets.size === 0) omitted.push(col);
    for (const [key, values] of buckets) {
      const name = `${col} — ${key}`;
      if (values.length >= 2) groups.push({ ...keyOf(key), name, values });
      else omitted.push(name);
    }
  }
  return { groups, omitted };
}

/**
 * Die gezeichneten Boxen.
 * @param {readonly Group[]} groups
 * @returns {Group[]}
 */
export const drawn = (groups) => groups.filter((g) => g.visible !== false);
