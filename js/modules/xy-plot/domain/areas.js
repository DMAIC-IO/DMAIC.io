/**
 * D.Mike — XY plot: size of the filled areas, in data units. Pure.
 *
 * The number belongs to the data: axis range, zoom and a log scale do not
 * change it. Edges and reasons are those of the drawing (`fill-geometry.js`).
 */
import { areaBetween } from '../../../engines/area-between.js';
import { ascending, fillProblem, fillRange, findSeries } from '../../../core/chart/fill-geometry.js';

/** @typedef {import('./model.js').AreaValue} AreaValue */

/** @param {{ x: number[], y: number[] }} s @returns {[number, number][]} points of a series, x ascending */
const points = (s) => ascending(s.x.map((x, i) => /** @type {[number, number]} */ ([x, s.y[i]])));

/**
 * One entry per area that is switched on, in the order of the editor.
 * @param {readonly any[]|undefined} fills `chart.fills`
 * @param {any[]} series series with the editor settings, hidden ones included
 * @returns {AreaValue[]}
 */
export function areaValues(fills, series) {
  return (fills ?? []).map((fill, i) => ({ fill, number: i + 1 })).filter(({ fill }) => !fill.hidden).map(({ fill, number }) => {
    const first = findSeries(series, fill.series);
    const second = fill.to === 'series' ? findSeries(series, fill.toSeries) : undefined;
    const entry = {
      number, name: fill.label || null, series: first?.name ?? null, to: fill.to, toSeries: second?.name ?? null,
      value: fill.to === 'value' ? fill.value : null,
    };
    const none = { area: null, above: null, below: null, net: null, xFrom: null, xTo: null };
    // The upper or lower border depends on the axis range, so there is no edge in the data.
    const problem = fillProblem(fill, series) ?? (fill.to === 'top' || fill.to === 'bottom' ? 'plotEdge' : null);
    if (problem) return { ...entry, ...none, problem };
    const size = areaBetween(points(first), second ? points(second) : fill.value, fillRange(fill));
    if (!size) return { ...entry, ...none, problem: 'noOverlap' };
    const above = fill.zone === 'below' ? null : size.above;
    const below = fill.zone === 'above' ? null : size.below;
    return {
      ...entry, area: (above ?? 0) + (below ?? 0), above, below, net: above === null || below === null ? null : size.net,
      xFrom: size.xFrom, xTo: size.xTo, problem: null,
    };
  });
}

/**
 * What an area is called: its name, else its two edges.
 * @param {AreaValue} area
 * @param {(key: string, params?: object) => string} t
 * @param {(value: number) => string} [format] of a constant edge
 * @returns {string}
 */
export function areaName({ number, name, series, to, toSeries, value }, t, format = String) {
  if (name) return name;
  const second = { value: value === null ? null : format(value), series: toSeries, top: t('areaTop'), bottom: t('areaBottom') }[to];
  return series === null || second === null ? t('areaNumber', { n: number }) : `${series} – ${second}`;
}
