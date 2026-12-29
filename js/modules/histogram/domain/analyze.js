/**
 * D.Mike — Histogramm: Reihen aus Datensätzen. Rein.
 */
import { CHART_COLORS_RGBA, BORDER_COLORS } from '../../../core/chart/chart-colors.js';

/** @param {unknown} v @returns {v is number} */
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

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
 * Je Datensatz eine Reihe, mit Gruppenspalte eine je Stufe (mindestens zwei Werte).
 * Too short series and levels are named in `omitted`, columns without a single
 * level in `noLevels`; the others stay. Without a group column a short series
 * keeps its place (`values: []`), because colours and the settings of old
 * projects hang on the index.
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
    const buckets = new Map();
    for (let r = 0; r < Math.min(raw.length, levels.length); r++) {
      const v = raw[r];
      const g = levels[r];
      if (!isNum(v) || g == null || g === '') continue;
      const key = String(g);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(v);
    }
    if (buckets.size === 0) noLevels.push(col);
    for (const [level, values] of buckets) {
      if (values.length >= 2) groups.push({ col, level, values, ...keyOf(ds.id, level) });
      else omitted.push(groupSeriesName({ col, level }));
    }
  }
  return { groups, omitted, noLevels };
}

/**
 * Name einer Reihe: die Spalte, mit Gruppenspalte „Spalte — Stufe“.
 * @param {{ col: string, level: string|null }} g
 * @returns {string}
 */
export const groupSeriesName = (g) => (g.level === null ? g.col : `${g.col} — ${g.level}`);

/**
 * Reihen zum Zeichnen (ohne die zu kurzen) mit Darstellung (Farben, Rahmen, Einstellungen alter Stände je Index).
 * @param {{ datasets: { id?: string, valueRef: object|null, groupRef: object|null }[], legacySeries: readonly object[] }} model
 * @param {import('../../../core/value-groups.js').RowReader} readRow
 * @returns {{ series: Record<string, any>[], omitted: string[], noLevels: string[] }}
 */
export function buildSeries(model, readRow) {
  const { groups, omitted, noLevels } = buildGroups(model.datasets, readRow);
  return {
    series: groups.map((g, i) => ({
      ...(g.key !== undefined && { key: g.key }),
      name: groupSeriesName(g),
      values: g.values, visible: true,
      fillColor: CHART_COLORS_RGBA[i % CHART_COLORS_RGBA.length],
      borderColor: BORDER_COLORS[i % BORDER_COLORS.length],
      borderWidth: 1, borderStyle: 'solid', pattern: '', patternColor: '', patternSolidity: 0.4,
      showNormalCurve: true,
      ...(model.legacySeries[i] ?? {}),
    })).filter((s) => s.values.length > 0),
    omitted,
    noLevels,
  };
}
