/**
 * D.Mike — XY-Plot: Reihen aus Datensätzen. Rein.
 */
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { sourceColumns, totalRowsOf, withoutTotals } from '../../../core/source-columns.js';
import { buildBubble } from './bubble.js';
import { buildErrorBars } from './error-bars.js';

export { sourceColumns };

/** @typedef {{ values: (ref: object) => any[]|null, name: (ref: object) => string|null, totals?: (ref: object) => number[] }} Read */

/** @param {unknown} v @returns {v is number} */
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);

/**
 * Stable key of a series: the row id, with a group split `id|level`; none
 * without a row id (old projects). Never from a name.
 * @param {unknown} id @param {unknown} level @param {boolean} grouped
 * @returns {string|undefined}
 */
const seriesKey = (id, level, grouped) => {
  if (typeof id !== 'string' || id === '') return undefined;
  return grouped ? `${id}|${String(level)}` : id;
};

/**
 * Eine Reihe mit Darstellung.
 * @param {number} idx
 * @param {string} name
 * @param {number[]} x
 * @param {number[]} y
 * @param {{ sizes: number[], rawSizes: number[], label: string }|null} bubble
 * @param {{ showMarkers: boolean, showLines: boolean }} model
 * @param {object|null} [errorBars] Konfiguration `series.errorBars` oder `null`
 * @returns {Record<string, any>}
 */
function makeSeries(idx, name, x, y, bubble, model, errorBars = null) {
  const s = {
    name,
    color: CHART_COLORS[idx % CHART_COLORS.length],
    stroke: 'var(--chart-marker-stroke)',
    strokeWidth: 1.5,
    symbol: 'circle',
    visible: true,
    x,
    y,
    markerSize: model.showMarkers ? 7 : 0,
    connectLine: { show: model.showLines, dash: 'solid', width: 2 },
  };
  if (bubble && model.showMarkers) {
    s.sizes = bubble.sizes;
    s.sizeValues = bubble.rawSizes;
    s.sizeLabel = bubble.label;
  }
  if (errorBars) s.errorBars = errorBars;
  return s;
}

/**
 * Eindeutige Reihennamen: die Editor-Einstellungen hängen am Namen. Teilen sich
 * mehrere Reihen einen Namen und unterscheiden sich ihre X-Spalten, bekommt
 * jede die X-Spalte angehängt (eine X-Spalte ohne Namen hängt nichts an). Wer
 * danach noch gleich heißt, zählt ab der zweiten Reihe „(2)“, „(3)“ weiter.
 * Eindeutige bleiben.
 * @param {{ name: string, xName: string }[]} items
 * @returns {string[]}
 */
function uniqueNames(items) {
  /** @type {Map<string, number[]>} */
  const byName = new Map();
  items.forEach((it, i) => byName.set(it.name, [...(byName.get(it.name) ?? []), i]));
  const names = items.map((it) => it.name);
  for (const [name, idx] of byName) {
    if (idx.length < 2) continue;
    const xs = idx.map((i) => String(items[i].xName ?? '').trim());
    if (new Set(xs).size < 2) continue;
    idx.forEach((i, k) => { if (xs[k]) names[i] = `${name} (${xs[k]})`; });
  }
  // Ein Zusatz kann auf einen vorhandenen Namen treffen: dann weiterzählen.
  const taken = new Set();
  return names.map((n) => {
    let out = n;
    for (let k = 2; taken.has(out); k++) out = `${n} (${k})`;
    taken.add(out);
    return out;
  });
}

/** @param {{ x: object|null, y: object|null, group: object|null, size: object|null }} ds */
const slotsOf = (ds) => [ds.x, ds.y, ds.group, ds.size];

/**
 * Number of total rows of a linked table in the chosen columns, over all data rows.
 * @param {{ datasets: any[] }} model @param {import('../../../core/source-reader.js').Source} src
 * @returns {number}
 */
export function totalRowCount({ datasets }, src) {
  const read = sourceColumns(src);
  return datasets.reduce((n, ds) => n + totalRowsOf(read, slotsOf(ds)).size, 0);
}

/**
 * Reihen je Datensatz (mit Gruppenspalte eine je Stufe, mindestens zwei Punkte)
 * mit eindeutigen Namen, dann die Einstellungen alter Stände je Index.
 * A row with an `id` keys its series (`key` = id, with a group column `id|level`),
 * so editor settings, legend place and fills follow the row across renames.
 * Unvollständige Datensätze entfallen. Zu kurze Reihen und Stufen stehen mit
 * Namen in `omitted`, Spalten ohne eine einzige Stufe in `noLevels`; die
 * übrigen bleiben. Ohne Gruppenspalte behält eine zu kurze Reihe ihren Index:
 * daran hängen Farbe und alte Einstellungen. Je Punkt wird die Quellzeile
 * mitgeführt: daran hängen die Fehlerbalken der Reihe (`errorBars`). The
 * total rows of a linked table are left out unless `showTotals` is set.
 * @param {{ datasets: { id?: string, x: object|null, y: object|null, group: object|null, size: object|null, errorBars?: any }[], showMarkers: boolean, showLines: boolean, showTotals?: boolean, legacySeries: readonly (object|undefined)[] }} model
 * @param {Read} columns `totals`: the total rows, see `withoutTotals`
 * @returns {{ series: Record<string, any>[], xRef: object|null, omitted: string[], noLevels: string[] }}
 */
export function buildSeries(model, columns) {
  /** @type {{ key: string|undefined, name: string, xName: string, x: number[], y: number[], bubble: { sizes: number[], rawSizes: number[], label: string }|null, errorBars: object|null }[]} */
  const items = [];
  let xRef = null;
  /** @type {string[]} */
  const omitted = [];
  /** @type {string[]} */
  const noLevels = [];

  for (const ds of model.datasets) {
    if (!ds.x || !ds.y) continue;
    const read = model.showTotals ? columns : withoutTotals(columns, slotsOf(ds));
    const xVals = read.values(ds.x) ?? [];
    const yVals = read.values(ds.y) ?? [];
    const yName = read.name(ds.y) ?? '';
    const xName = read.name(ds.x) ?? '';
    const gVals = ds.group ? (read.values(ds.group) ?? []) : null;
    const sVals = ds.size ? (read.values(ds.size) ?? []) : null;
    const sName = ds.size ? (read.name(ds.size) ?? '') : '';
    const len = Math.min(
      xVals.length, yVals.length,
      gVals ? gVals.length : Infinity,
      sVals ? sVals.length : Infinity,
    );

    /** @type {Map<string, { level: any, x: number[], y: number[], rows: number[], sizes: number[]|null }>} */
    const buckets = new Map();
    for (let r = 0; r < len; r++) {
      const vx = xVals[r];
      const vy = yVals[r];
      if (!isNum(vx) || !isNum(vy)) continue;
      let key = '';
      if (gVals) {
        const vg = gVals[r];
        if (vg == null || vg === '') continue;
        key = String(vg);
      }
      if (sVals) {
        const vs = sVals[r];
        if (!isNum(vs) || vs < 0) continue;
      }
      let b = buckets.get(key);
      if (!b) {
        b = { level: gVals ? gVals[r] : null, x: [], y: [], rows: [], sizes: sVals ? [] : null };
        buckets.set(key, b);
      }
      b.x.push(vx);
      b.y.push(vy);
      b.rows.push(r);
      if (sVals) b.sizes?.push(sVals[r]);
    }

    if (gVals && buckets.size === 0) noLevels.push(yName);
    if (!gVals && !buckets.has('')) buckets.set('', { level: null, x: [], y: [], rows: [], sizes: sVals ? [] : null });

    for (const b of buckets.values()) {
      const name = gVals ? `${yName} — ${String(b.level)}` : yName;
      if (b.x.length < 2) {
        omitted.push(name);
        if (gVals) continue;
      }
      items.push({
        key: seriesKey(ds.id, b.level, !!gVals), name, xName, x: b.x, y: b.y, bubble: b.sizes ? buildBubble(b.sizes, sName) : null,
        errorBars: buildErrorBars(ds.errorBars, b.rows, read),
      });
      if (!xRef && b.x.length >= 2) xRef = ds.x;
    }
  }
  const names = uniqueNames(items);
  const series = items.map((it, idx) => ({
    ...(it.key !== undefined && { key: it.key }),
    ...makeSeries(idx, names[idx], it.x, it.y, it.bubble, model, it.errorBars),
    ...(model.legacySeries[idx] ?? {}),
  })).filter((s) => s.x.length >= 2);
  return { series, xRef, omitted, noLevels };
}

/**
 * Statistikeingabe: Y-Werte der sichtbaren Reihen.
 * @param {{ name: string, y: number[], color: string, visible?: boolean }[]} series
 * @returns {{ name: string, values: number[], color: string, visible: true }[]}
 */
export function statsInput(series) {
  return series
    .filter((s) => s.visible !== false)
    .map((s) => ({ name: s.name, values: s.y, color: s.color, visible: true }));
}
