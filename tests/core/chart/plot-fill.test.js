/**
 * Plot fill: pure geometry and stop editing (plot-fill.js).
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertClose } from '../../test-utils.js';
import {
  PLOT_FILL_MIN_STOPS, PLOT_FILL_MAX_STOPS, gradientLine, resolvePlotFill, defaultGradient,
  addStop, removeStop, moveStop, convertAnchor, stopStep,
} from '../../../js/core/chart/plot-fill.js';
import ChartBase from '../../../js/core/chart/chart-base.js';
import { checkValue } from '../../../js/core/model.js';
import { PLOT_FILL } from '../../../js/widgets/chart-parts.js';
import { assertThrows } from '../../test-utils.js';

const RECT = { x: 0, y: 0, w: 200, h: 100 };
const view = (over = {}) => ({
  rect: RECT,
  xScale: (v) => v,
  yScale: (v) => 300 - v,
  numeric: { x: true, y: true },
  range: { x: [0, 200], y: [0, 200] },
  ...over,
});
const stops = (...pos) => pos.map((p) => ({ pos: p, color: 'rgba(0,0,0,1)' }));

suite('plot-fill', () => {
  test('limits', () => {
    assertEqual(PLOT_FILL_MIN_STOPS, 2);
    assertEqual(PLOT_FILL_MAX_STOPS, 10);
  });

  test('gradientLine: 0° spans the width at mid height', () =>
    assertDeepEqual(gradientLine({ x: 0, y: 0, w: 200, h: 100 }, 0), { x1: 0, y1: 50, x2: 200, y2: 50 }));

  test('gradientLine: 90° spans the height', () => {
    const l = gradientLine({ x: 0, y: 0, w: 200, h: 100 }, 90);
    assertClose(l.x1, 100, 1e-9); assertClose(l.y1, 0, 1e-9);
    assertClose(l.x2, 100, 1e-9); assertClose(l.y2, 100, 1e-9);
  });

  test('gradientLine: 45° on a non-square rect reaches both corners', () => {
    const l = gradientLine({ x: 0, y: 0, w: 200, h: 100 }, 45);
    const proj = (px, py) => ((px - l.x1) * (l.x2 - l.x1) + (py - l.y1) * (l.y2 - l.y1))
      / ((l.x2 - l.x1) ** 2 + (l.y2 - l.y1) ** 2);
    assertClose(proj(0, 0), 0, 1e-9);
    assertClose(proj(200, 100), 1, 1e-9);
  });

  test('solid fill resolves to its colour', () =>
    assertDeepEqual(resolvePlotFill({ mode: 'solid', color: 'red' }, view()), { color: 'red' }));

  test('null, unknown mode, non-object resolve to null', () => {
    assertEqual(resolvePlotFill(null, view()), null);
    assertEqual(resolvePlotFill(undefined, view()), null);
    assertEqual(resolvePlotFill('red', view()), null);
    assertEqual(resolvePlotFill({ mode: 'weird', color: 'red' }, view()), null);
    assertEqual(resolvePlotFill({ mode: 'gradient', anchor: 'diagonal', stops: stops(0, 1) }, view()), null);
  });

  test('area gradient: offsets are the stop positions', () => {
    const r = resolvePlotFill({ mode: 'gradient', anchor: 'area', angle: 0, stops: stops(0, 0.5, 1) }, view());
    assertDeepEqual(r.stops.map((s) => s.offset), [0, 0.5, 1]);
    assertDeepEqual(r.line, gradientLine(RECT, 0));
  });

  test('area gradient: stops outside 0..1 or non-finite are skipped', () => {
    const r = resolvePlotFill({
      mode: 'gradient', anchor: 'area', angle: 0,
      stops: [{ pos: -0.5, color: 'a' }, { pos: 0, color: 'b' }, { pos: NaN, color: 'c' }, { pos: 1, color: 'd' }, { pos: 2, color: 'e' }],
    }, view());
    assertDeepEqual(r.stops.map((s) => s.color), ['b', 'd']);
  });

  test('a stop with a non-string colour is skipped', () => {
    const r = resolvePlotFill({
      mode: 'gradient', anchor: 'area', angle: 0,
      stops: [{ pos: 0, color: 'a' }, { pos: 0.5, color: 7 }, { pos: 1, color: 'b' }],
    }, view());
    assertDeepEqual(r.stops.map((s) => s.color), ['a', 'b']);
  });

  test('resolvePlotFill does not mutate its input', () => {
    const fill = { mode: 'gradient', anchor: 'y', stops: [{ pos: 100, color: 'a' }, { pos: 0, color: 'b' }] };
    const copy = JSON.parse(JSON.stringify(fill));
    resolvePlotFill(fill, view());
    assertDeepEqual(fill, copy);
  });

  test('y anchor: line runs between the first and last stop pixels', () => {
    const r = resolvePlotFill({ mode: 'gradient', anchor: 'y', stops: stops(0, 50, 100) }, view());
    assertEqual(r.line.y1, 300);
    assertEqual(r.line.y2, 200);
    assertDeepEqual(r.stops.map((s) => s.offset), [0, 0.5, 1]);
  });

  test('x anchor: line runs between the first and last stop pixels', () => {
    const r = resolvePlotFill({ mode: 'gradient', anchor: 'x', stops: stops(20, 120, 220) }, view());
    assertEqual(r.line.x1, 20);
    assertEqual(r.line.x2, 220);
    assertDeepEqual(r.stops.map((s) => s.offset), [0, 0.5, 1]);
  });

  test('axis anchor on a categorical axis falls back to area 0°/90°, stops evenly by order', () => {
    const v = view({ numeric: { x: false, y: false } });
    const rx = resolvePlotFill({ mode: 'gradient', anchor: 'x', stops: stops(5, 6, 700) }, v);
    assertDeepEqual(rx.line, gradientLine(RECT, 0));
    assertDeepEqual(rx.stops.map((s) => s.offset), [0, 0.5, 1]);
    const ry = resolvePlotFill({ mode: 'gradient', anchor: 'y', stops: stops(5, 700) }, v);
    assertDeepEqual(ry.line, gradientLine(RECT, 90));
    assertDeepEqual(ry.stops.map((s) => s.offset), [0, 1]);
  });

  test('axis stop not mappable is skipped', () => {
    const v = view({ yScale: (val) => (val > 0 ? 300 - val : NaN) });
    const r = resolvePlotFill({ mode: 'gradient', anchor: 'y', stops: stops(0, 50, 100) }, v);
    assertEqual(r.stops.length, 2);
    assertEqual(r.line.y1, 250);
    assertEqual(r.line.y2, 200);
  });

  test('fewer than two usable stops: solid with the first, none: null', () => {
    const v = view({ yScale: (val) => (val > 0 ? 300 - val : NaN) });
    const fill = (s) => ({ mode: 'gradient', anchor: 'y', stops: s });
    assertDeepEqual(resolvePlotFill(fill([{ pos: 0, color: 'a' }, { pos: 10, color: 'b' }]), v), { color: 'b' });
    assertEqual(resolvePlotFill(fill([{ pos: 0, color: 'a' }]), v), null);
  });

  test('defaultGradient fades the colour to transparent', () => {
    const g = defaultGradient('rgba(10,20,30,0.8)');
    assertEqual(g.mode, 'gradient');
    assertEqual(g.anchor, 'area');
    assertEqual(g.angle, 90);
    assertDeepEqual(g.stops, [{ pos: 0, color: 'rgba(10,20,30,0.8)' }, { pos: 1, color: 'rgba(10,20,30,0)' }]);
  });

  test('addStop inserts in the largest gap with an interpolated colour; no-op at 10', () => {
    const s = [{ pos: 0, color: 'rgba(0,0,0,1)' }, { pos: 0.2, color: 'rgba(0,0,0,1)' }, { pos: 1, color: 'rgba(100,200,0,0)' }];
    const r = addStop(s);
    assertEqual(r.length, 4);
    assertClose(r[2].pos, 0.6, 1e-9);
    assertEqual(r[2].color, 'rgba(50,100,0,0.5)');
    assertEqual(s.length, 3);
    const ten = Array.from({ length: 10 }, (_, i) => ({ pos: i / 9, color: 'rgba(0,0,0,1)' }));
    assertEqual(addStop(ten).length, 10);
  });

  test('removeStop removes one; no-op at 2', () => {
    assertDeepEqual(removeStop(stops(0, 0.5, 1), 1).map((s) => s.pos), [0, 1]);
    assertEqual(removeStop(stops(0, 1), 0).length, 2);
  });

  test('moveStop re-sorts and returns the new index', () => {
    const r = moveStop(stops(0, 0.5, 1), 0, 0.8);
    assertEqual(r.index, 1);
    assertDeepEqual(r.stops.map((s) => s.pos), [0.5, 0.8, 1]);
    const b = moveStop(stops(0, 0.5, 1), 2, 0.1);
    assertEqual(b.index, 1);
  });

  test('convertAnchor area -> y -> area keeps the positions', () => {
    const range = { x: [0, 100], y: [0, 200] };
    const area = { mode: 'gradient', anchor: 'area', angle: 45, stops: stops(0.25, 1) };
    const y = convertAnchor(area, 'y', range);
    assertEqual(y.anchor, 'y');
    assertEqual(y.stops[0].pos, 50);
    assertEqual(y.stops[1].pos, 200);
    const back = convertAnchor(y, 'area', range);
    assertEqual(back.anchor, 'area');
    assertEqual(back.angle, 90);
    assertClose(back.stops[0].pos, 0.25, 1e-12);
    assertEqual(convertAnchor(y, 'area', range).stops.length, 2);
    assertEqual(convertAnchor(convertAnchor(area, 'x', range), 'area', range).angle, 0);
    assertEqual(area.anchor, 'area');
  });

  test('convertAnchor with an empty range (min == max) never yields NaN positions', () => {
    const range = { x: [5, 5], y: [0, 200] };
    const area = { mode: 'gradient', anchor: 'area', angle: 90, stops: stops(0.25, 1) };
    const x = convertAnchor(area, 'x', range);
    assertDeepEqual(x.stops.map((s) => s.pos), [5, 5]);
    // From an empty axis range back to the area: spread evenly by order.
    const back = convertAnchor({ ...area, anchor: 'x', stops: [...stops(5, 5), { pos: 5, color: 'rgba(0,0,0,1)' }] }, 'area', range);
    assertDeepEqual(back.stops.map((s) => s.pos), [0, 0.5, 1]);
    const toY = convertAnchor({ ...area, anchor: 'x', stops: stops(5, 5) }, 'y', range);
    assertDeepEqual(toY.stops.map((s) => s.pos), [0, 200]);
  });

  test('convertAnchor on a log axis keeps the relative place on the scale', () => {
    const range = { x: [1, 10000], y: [0, 200] };
    const log = { x: true, y: false };
    const area = { mode: 'gradient', anchor: 'area', angle: 0, stops: stops(0, 0.5, 1) };
    const x = convertAnchor(area, 'x', range, log);
    [1, 100, 10000].forEach((v, i) => assertClose(x.stops[i].pos, v, v * 1e-9));
    [0, 0.5, 1].forEach((v, i) => assertClose(convertAnchor(x, 'area', range, log).stops[i].pos, v, 1e-12));
    [0, 100, 200].forEach((v, i) => assertClose(convertAnchor(x, 'y', range, log).stops[i].pos, v, 1e-9));
  });

  test('convertAnchor from a log axis: a stop at or below 0 stays finite and before the start', () => {
    const range = { x: [1, 100], y: [0, 1] };
    const fill = { mode: 'gradient', anchor: 'x', angle: 0, stops: stops(-5, 1, 100) };
    const area = convertAnchor(fill, 'area', range, { x: true, y: false });
    assertTrue(Number.isFinite(area.stops[0].pos) && area.stops[0].pos < 0, String(area.stops[0].pos));
    assertDeepEqual(area.stops.slice(1).map((s) => s.pos), [0, 1]);
  });

  test('addStop on a log axis: largest gap and middle on the scale', () => {
    const r = addStop(stops(1, 100, 1000), true);
    assertEqual(r.length, 4);
    assertClose(r[1].pos, 10, 1e-9);
    assertDeepEqual(addStop(stops(-5, 1, 100), true).map((s) => Math.round(s.pos)), [-5, 1, 10, 100]);
  });

  test('stopStep: 0.01 for area, a tenth of the tick step for an axis', () => {
    assertEqual(stopStep({ anchor: 'area' }, { x: 5, y: 20 }), 0.01);
    assertEqual(stopStep({ anchor: 'y' }, { x: 5, y: 20 }), 2);
    assertEqual(stopStep({ anchor: 'x' }, { x: 5, y: 20 }), 0.5);
  });

  test('PLOT_FILL schema: list length 2-10, angle 0-359, null allowed', () => {
    const stop = (pos) => ({ pos, color: 'rgba(0,0,0,1)' });
    const fill = (over) => ({ mode: 'gradient', anchor: 'area', angle: 90, stops: [stop(0), stop(1)], ...over });
    assertEqual(checkValue(PLOT_FILL, 'plotFill', null), null);
    assertTrue(checkValue(PLOT_FILL, 'plotFill', fill({})) !== null);
    assertThrows(() => checkValue(PLOT_FILL, 'plotFill', fill({ angle: 400 })), /plotFill\.angle/);
    assertThrows(() => checkValue(PLOT_FILL, 'plotFill', fill({ stops: [stop(0)] })), /plotFill\.stops/);
    assertThrows(() => checkValue(PLOT_FILL, 'plotFill', fill({ stops: Array.from({ length: 11 }, (_, i) => stop(i / 10)) })), /plotFill\.stops/);
  });

  test('a gradient without anchor is drawn as the area, without angle at 90 degrees', () => {
    const noAnchor = resolvePlotFill({ mode: 'gradient', angle: 0, stops: stops(0, 1) }, view());
    assertDeepEqual(noAnchor.line, gradientLine(RECT, 0));
    const noAngle = resolvePlotFill({ mode: 'gradient', anchor: 'area', stops: stops(0, 1) }, view());
    assertDeepEqual(noAngle.line, gradientLine(RECT, 90));
  });

  test('a solid fill without colour draws nothing', () => {
    assertEqual(resolvePlotFill({ mode: 'solid' }, view()), null);
  });

  test('schema stop limits equal PLOT_FILL_MIN_STOPS / PLOT_FILL_MAX_STOPS', () => {
    assertEqual(PLOT_FILL.shape.stops.minCount, PLOT_FILL_MIN_STOPS);
    assertEqual(PLOT_FILL.shape.stops.maxCount, PLOT_FILL_MAX_STOPS);
  });

  test('plotFill is an editor key of ChartBase, right after bgColor', () => {
    const keys = ChartBase.editorKeys;
    assertEqual(keys[keys.indexOf('bgColor') + 1], 'plotFill');
  });
});
