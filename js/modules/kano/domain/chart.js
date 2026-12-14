/**
 * D.Mike — Kano: Better/Worse-Diagramm (Konfiguration). Rein.
 *
 * Better/Worse scatter config shared by the Kano module and its dashboard
 * tile. Pure: no DOM, no i18n (the size label is passed in as text).
 */

/**
 * Bubble diameter from the mean importance: 10 px (w̄ = 1) to 26 px (w̄ = 9).
 * Items without importance get 10 px — never 0, because the scatter type
 * renders sizes[i] <= 0 invisible.
 * @param {{importanceMean: number|null}[]} rows
 * @returns {number[]}
 */
export function bubbleSizes(rows) {
  return rows.map((r) => {
    if (r.importanceMean === null) return 10;
    return 10 + ((r.importanceMean - 1) / 8) * 16;
  });
}

/**
 * Series and reference lines of the Better/Worse diagram. One series per item
 * (not one series with many points): the scatter type uses the series name as
 * tooltip head. Rows without cs or ds are left out. Series are keyed by the
 * item id, the two reference lines by role (`l:kano-h`, `l:kano-v`).
 * @param {object[]} rows - rows of evaluate()
 * @param {{importance: boolean, sizeLabel: string}} opts
 * @returns {{series: object[], moduleRefLines: object[]}}
 */
export function kanoScatterConfig(rows, { importance, sizeLabel }) {
  const plotted = (rows || []).filter((r) => r.cs !== null && r.ds !== null);
  const sizes = importance ? bubbleSizes(plotted) : null;
  const series = plotted.map((r, i) => {
    /** @type {Record<string, any>} */
    const s = {
      // Keyed by the requirement id, so a renamed requirement keeps its chart settings.
      ...(r.itemId != null && { key: r.itemId }),
      name: r.label,
      color: 'var(--color-chart-1)',
      symbol: 'circle',
      markerSize: 8,
      strokeWidth: 1,
      x: [Math.abs(r.ds)],
      y: [r.cs],
    };
    if (importance) {
      s.sizes = [sizes[i]];
      // Ohne Wichtigkeitsangabe kein Wert: der Tooltip lässt die Zeile weg
      // (das Widget nimmt in `sizeValues` nur Zahlen).
      if (r.importanceMean !== null) s.sizeValues = [r.importanceMean];
      s.sizeLabel = sizeLabel;
    }
    return s;
  });
  return {
    series,
    moduleRefLines: [
      { key: 'l:kano-h', dir: 'h', value: 0.5, dash: 'dash', width: 1, color: 'var(--color-text-tertiary)' },
      { key: 'l:kano-v', dir: 'v', value: 0.5, dash: 'dash', width: 1, color: 'var(--color-text-tertiary)' },
    ],
  };
}

/** Exportgröße, wenn sich das Diagramm auf dem Bildschirm nicht messen lässt. */
const EXPORT_FALLBACK = Object.freeze({ w: 800, h: 450 });

/** @param {unknown} v @returns {number|null} positive ganze Pixel, sonst `null` */
const side = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Die Diagrammkonfiguration für den Export (PNG/SVG) in fester Größe: je
 * Seite die Größe aus dem Editor (auch wenn sie nur für den Export gilt),
 * sonst die gemessene Bildschirmgröße, sonst 800 × 450. Der Export zeichnet
 * in einem unsichtbaren Wirt ohne eigene Größe; ohne feste Größe entstünde
 * ein leeres Bild.
 * @template {Record<string, any>} C
 * @param {C} config
 * @param {{ w: number, h: number }|null|undefined} screen
 * @returns {C & { chartWidth: number, chartHeight: number, sizeExportOnly: false }}
 */
export function exportSized(config, screen) {
  const sw = side(screen?.w);
  const sh = side(screen?.h);
  const fallback = sw === null || sh === null;
  return {
    ...config,
    chartWidth: side(config.chartWidth) ?? (fallback ? EXPORT_FALLBACK.w : sw),
    chartHeight: side(config.chartHeight) ?? (fallback ? EXPORT_FALLBACK.h : sh),
    sizeExportOnly: false,
  };
}
