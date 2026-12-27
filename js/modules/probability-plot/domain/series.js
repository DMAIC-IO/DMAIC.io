/**
 * D.Mike — Wahrscheinlichkeitsnetz: Reihen aus Datensätzen. Rein.
 */

/**
 * Wie der alte Reihenbau: jede Zahl außer `NaN` zählt, Text („2,5“) nicht.
 * @param {unknown} v @returns {v is number}
 */
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);

/**
 * Stable key of a series: the row id, with a group split `id|level`; none
 * without a row id (old projects). Never from a name.
 * @param {unknown} id @param {string|null} level
 * @returns {{ key?: string }}
 */
const keyOf = (id, level) => {
  if (typeof id !== 'string' || id === '') return {};
  return { key: level === null ? id : `${id}|${level}` };
};

/**
 * Je Datensatz eine Gruppe, mit Gruppenspalte eine je Stufe (mindestens zwei
 * Werte, Reihenfolge des ersten Auftretens). Zeilen ohne Wertespalte zählen
 * nicht; eine fehlende Spalte zählt wie eine leere.
 *
 * Zu kurze Reihen und Stufen stehen mit Namen in `omitted`, Spalten ohne eine
 * einzige Stufe in `noLevels`; die übrigen bleiben. Ohne Gruppenspalte behält
 * eine zu kurze Reihe ihren Platz (`values: []`), weil die Einstellungen alter
 * Stände am Index hängen.
 * A row with an `id` keys its groups (`key` = id, with a group column `id|level`).
 * @param {{ id?: string, valueRef: object|null, groupRef: object|null }[]} datasets
 * @param {import('../../../core/value-groups.js').RowReader} readRow
 * @returns {{ groups: { col: string, level: string|null, values: number[], key?: string }[], omitted: string[], noLevels: string[] }}
 */
export function buildGroups(datasets, readRow) {
  const groups = [];
  /** @type {string[]} */
  const omitted = [];
  /** @type {string[]} */
  const noLevels = [];
  for (const ds of datasets) {
    if (!ds.valueRef) continue;
    const read = readRow([ds.valueRef, ds.groupRef]);
    const raw = read.values(ds.valueRef) ?? [];
    const col = read.name(ds.valueRef) ?? '?';
    if (!ds.groupRef) {
      const values = raw.filter(isNum);
      if (values.length < 2) omitted.push(col);
      groups.push({ col, level: null, values: values.length < 2 ? [] : values, ...keyOf(ds.id, null) });
      continue;
    }
    const levels = read.values(ds.groupRef) ?? [];
    /** @type {Map<string, number[]>} */
    const buckets = new Map();
    for (let r = 0; r < Math.min(raw.length, levels.length); r++) {
      const v = raw[r];
      const g = levels[r];
      if (!isNum(v) || g == null || g === '') continue;
      const key = String(g);
      if (!buckets.has(key)) buckets.set(key, []);
      /** @type {number[]} */ (buckets.get(key)).push(v);
    }
    if (buckets.size === 0) noLevels.push(col);
    for (const [level, values] of buckets) {
      if (values.length >= 2) groups.push({ col, level, values, ...keyOf(ds.id, level) });
      else omitted.push(seriesName({ col, level }));
    }
  }
  return { groups, omitted, noLevels };
}

/**
 * Name einer Reihe: die Spalte, mit Gruppenspalte „Spalte — Stufe“ (in jeder
 * Sprache derselbe Text).
 * @param {{ col: string, level: string|null }} g
 * @returns {string}
 */
export const seriesName = (g) => (g.level === null ? g.col : `${g.col} — ${g.level}`);

/**
 * Reihen zum Zeichnen (ohne die zu kurzen), mit den Einstellungen alter Stände je Index (samt
 * `name`). Keine Farben: der Diagrammtyp nimmt die Palette je Index.
 * @param {{ datasets: { id?: string, valueRef: object|null, groupRef: object|null }[], legacySeries: readonly object[] }} model
 * @param {import('../../../core/value-groups.js').RowReader} readRow
 * @returns {{ series: Record<string, any>[], omitted: string[], noLevels: string[] }}
 */
export function buildSeries(model, readRow) {
  const { groups, omitted, noLevels } = buildGroups(model.datasets, readRow);
  return {
    series: groups.map((g, i) => ({
      ...(g.key !== undefined && { key: g.key }),
      name: seriesName(g), values: g.values, visible: true,
      ...(model.legacySeries[i] ?? {}),
    })).filter((s) => s.values.length > 0),
    omitted,
    noLevels,
  };
}
