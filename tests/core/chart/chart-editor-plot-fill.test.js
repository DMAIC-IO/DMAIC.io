/**
 * D.Mike — chart editor row "plot area" (editor-plot-fill.js): none, solid
 * colour or a linear gradient with 2–10 stops on a stop bar. Moving a stop
 * marker is a move gesture of the interaction core; the drop is one write.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertClose, afterEach } from '../../test-utils.js';
import { edPlotFillRow } from '../../../js/core/chart/editor-plot-fill.js';
import { defaultGradient, PLOT_FILL_MAX_STOPS } from '../../../js/core/chart/plot-fill.js';
import ChartBase from '../../../js/core/chart/chart-base.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';

const t = (k) => k;
const RED = 'rgba(200,0,0,1)';
const BLUE = 'rgba(0,0,200,1)';
const cleanup = [];

const gradient = (over = {}) => ({
  mode: 'gradient', color: RED, anchor: 'area', angle: 90,
  stops: [{ pos: 0, color: RED }, { pos: 1, color: BLUE }], ...over,
});

/**
 * Mount a row with recorded callbacks.
 * @param {object} cfg
 * @param {object} [over] opts overrides
 */
function row(cfg, over = {}) {
  const calls = { change: 0, update: 0, preview: 0, picks: [] };
  const opts = {
    t,
    pick: (_e, color, cb) => calls.picks.push({ color, cb }),
    onChange: () => { calls.change++; },
    onUpdate: () => { calls.update++; },
    preview: () => { calls.preview++; },
    axes: { numeric: { x: true, y: true }, range: { x: [0, 100], y: [10, 20] }, tickStep: { x: 10, y: 2 } },
    lang: 'de',
    gestureT: (k) => k,
    ...over,
  };
  const r = edPlotFillRow(cfg, opts);
  document.body.appendChild(r.el);
  cleanup.push(() => { r.detach(); r.el.remove(); });
  const q = (sel) => r.el.querySelector(sel);
  const qa = (sel) => [...r.el.querySelectorAll(sel)];
  return { ...r, calls, q, qa, opts };
}

function change(el, value) {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function type(el, value) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function key(el, k) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

class Plain extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
}

/** Like a group axis (boxplot): not categorical, but no settable range on x. */
class GroupX extends Plain {
  _axisRangeAxes() { return { x: false, y: true }; }
}

function mountChart(Type, cfg) {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, cfg, { language: 'de' });
  cleanup.push(() => { chart.destroy(); host.remove(); });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  return chart;
}

suite('chart editor — plot area fill row', () => {
  afterEach(() => { while (cleanup.length) cleanup.pop()(); });

  test('mode select offers none, solid and gradient; none sets plotFill to null', () => {
    const cfg = { plotFill: { mode: 'solid', color: RED } };
    const r = row(cfg);
    const sel = r.q('select[data-key="plotFillMode"]');
    assertDeepEqual([...sel.options].map((o) => o.value), ['none', 'solid', 'gradient']);
    assertEqual(sel.value, 'solid');
    change(sel, 'none');
    assertEqual(cfg.plotFill, null);
    assertEqual(r.calls.update, 1);
    assertEqual(row({}).q('select[data-key="plotFillMode"]').value, 'none');
  });

  test('solid: a swatch; a pick writes { mode: solid, color }', () => {
    const cfg = { plotFill: null };
    const r = row(cfg);
    assertEqual(r.q('[data-key="plotFill"]'), null);
    change(r.q('select[data-key="plotFillMode"]'), 'solid');
    assertEqual(cfg.plotFill.mode, 'solid');
    assertTrue(typeof cfg.plotFill.color === 'string' && cfg.plotFill.color !== '', 'a fixed start colour');
    const r2 = row(cfg);
    const sw = r2.q('.dmike-chart-ed-color-swatch[data-key="plotFill"]');
    assertTrue(!!sw, 'swatch');
    sw.click();
    r2.calls.picks[0].cb(RED);
    assertDeepEqual(cfg.plotFill, { mode: 'solid', color: RED });
    assertEqual(r2.calls.change, 1);
  });

  test('to gradient creates defaultGradient(color); back to solid only changes mode', () => {
    const cfg = { plotFill: { mode: 'solid', color: RED } };
    change(row(cfg).q('select[data-key="plotFillMode"]'), 'gradient');
    assertDeepEqual(cfg.plotFill, defaultGradient(RED));
    const stored = JSON.parse(JSON.stringify(cfg.plotFill));
    change(row(cfg).q('select[data-key="plotFillMode"]'), 'solid');
    assertDeepEqual(cfg.plotFill, { ...stored, mode: 'solid' });
    change(row(cfg).q('select[data-key="plotFillMode"]'), 'gradient');
    assertDeepEqual(cfg.plotFill, stored);
  });

  test('gradient block: one marker per stop; add disabled at 10, remove at 2', () => {
    const r = row({ plotFill: gradient() });
    assertEqual(r.qa('.dmike-chart-ed-fill-stop').length, 2);
    assertTrue(r.qa('.dmike-chart-ed-fill-stop').every((b) => b.tagName === 'BUTTON'), 'markers are buttons');
    assertEqual(r.q('[data-action="removeStop"]').disabled, true);
    assertEqual(r.q('[data-action="addStop"]').disabled, false);

    const ten = Array.from({ length: PLOT_FILL_MAX_STOPS }, (_, i) => ({ pos: i / 9, color: RED }));
    const r10 = row({ plotFill: gradient({ stops: ten }) });
    assertEqual(r10.qa('.dmike-chart-ed-fill-stop').length, 10);
    assertEqual(r10.q('[data-action="addStop"]').disabled, true);
    assertEqual(r10.q('[data-action="removeStop"]').disabled, false);
  });

  test('add inserts a stop and selects it; remove deletes the selected stop', () => {
    const cfg = { plotFill: gradient() };
    const r = row(cfg);
    r.q('[data-action="addStop"]').click();
    assertDeepEqual(cfg.plotFill.stops.map((s) => s.pos), [0, 0.5, 1]);
    assertEqual(r.calls.update, 1);
    const r2 = row(cfg);
    assertTrue(r2.qa('.dmike-chart-ed-fill-stop')[1].classList.contains('dmike-chart-ed-fill-stop--selected'), 'added stop selected');
    r2.q('[data-action="removeStop"]').click();
    assertDeepEqual(cfg.plotFill.stops.map((s) => s.pos), [0, 1]);
  });

  test('anchor select offers the axes only when numeric; switching converts positions', () => {
    const cfg = { plotFill: gradient({ stops: [{ pos: 0.25, color: RED }, { pos: 1, color: BLUE }] }) };
    const r = row(cfg);
    const sel = r.q('select[data-key="plotFillAnchor"]');
    assertDeepEqual([...sel.options].map((o) => o.value), ['area', 'x', 'y']);
    change(sel, 'x');
    assertEqual(cfg.plotFill.anchor, 'x');
    assertDeepEqual(cfg.plotFill.stops.map((s) => s.pos), [25, 100]);
    assertEqual(r.calls.update, 1);

    const cat = row({ plotFill: gradient() }, { axes: { numeric: { x: false, y: true }, range: { x: [0, 1], y: [0, 1] }, tickStep: { x: 1, y: 1 } } });
    assertDeepEqual([...cat.q('select[data-key="plotFillAnchor"]').options].map((o) => o.value), ['area', 'y']);
  });

  test('angle field only for anchor area; 400 is rejected while typing', () => {
    const cfg = { plotFill: gradient() };
    const r = row(cfg);
    const inp = r.q('input[data-key="plotFillAngle"]');
    assertTrue(!!inp, 'angle field');
    type(inp, '400');
    assertTrue(inp.classList.contains('dmike-chart-ed-input--invalid'), 'marked while typing');
    change(inp, '400');
    assertEqual(cfg.plotFill.angle, 90);
    assertEqual(r.calls.change, 0);
    type(inp, '45');
    assertTrue(!inp.classList.contains('dmike-chart-ed-input--invalid'), 'mark cleared');
    change(inp, '45');
    assertEqual(cfg.plotFill.angle, 45);
    assertEqual(r.calls.change, 1);

    assertEqual(row({ plotFill: gradient({ anchor: 'x', stops: [{ pos: 0, color: RED }, { pos: 100, color: BLUE }] }) })
      .q('input[data-key="plotFillAngle"]'), null);
  });

  test('position field: area 150 % rejected; an axis value outside the range accepted, marker at the edge', () => {
    const cfg = { plotFill: gradient() };
    const r = row(cfg);
    const inp = r.q('input[data-key="plotFillPosition"]');
    type(inp, '150');
    assertTrue(inp.classList.contains('dmike-chart-ed-input--invalid'), '150 % invalid');
    change(inp, '150');
    assertDeepEqual(cfg.plotFill.stops.map((s) => s.pos), [0, 1]);

    const axis = { plotFill: gradient({ anchor: 'x', stops: [{ pos: 0, color: RED }, { pos: 100, color: BLUE }] }) };
    const ra = row(axis);
    const pa = ra.q('input[data-key="plotFillPosition"]');
    type(pa, '150');
    assertTrue(!pa.classList.contains('dmike-chart-ed-input--invalid'), 'axis value outside the range is fine');
    change(pa, '150');
    assertDeepEqual(axis.plotFill.stops.map((s) => s.pos), [100, 150]);
    assertEqual(ra.calls.change, 1);
    const outside = ra.qa('.dmike-chart-ed-fill-stop').find((b) => b.classList.contains('dmike-chart-ed-fill-stop--outside'));
    assertTrue(!!outside, 'outside marker');
    assertEqual(outside.style.left, '100%');
  });

  test('clicking a marker selects it: swatch writes its colour, position shows its pos', () => {
    const cfg = { plotFill: gradient({ stops: [{ pos: 0, color: RED }, { pos: 0.255, color: BLUE }] }) };
    const r = row(cfg);
    const markers = r.qa('.dmike-chart-ed-fill-stop');
    markers[1].click();
    assertTrue(markers[1].classList.contains('dmike-chart-ed-fill-stop--selected'), 'selected');
    assertEqual(markers[1].getAttribute('aria-pressed'), 'true');
    assertEqual(markers[0].getAttribute('aria-pressed'), 'false');
    assertEqual(r.q('input[data-key="plotFillPosition"]').value, '25,5');
    r.q('.dmike-chart-ed-color-swatch[data-key="plotFillColor"]').click();
    assertEqual(r.calls.picks[0].color, BLUE);
    r.calls.picks[0].cb('rgba(1,2,3,1)');
    assertEqual(cfg.plotFill.stops[1].color, 'rgba(1,2,3,1)');
    assertEqual(cfg.plotFill.stops[0].color, RED);

    const axis = row({ plotFill: gradient({ anchor: 'y', stops: [{ pos: 12.5, color: RED }, { pos: 20, color: BLUE }] }) });
    axis.qa('.dmike-chart-ed-fill-stop')[0].click();
    assertEqual(axis.q('input[data-key="plotFillPosition"]').value, '12,5');
  });

  test('Delete on a selected marker removes it, never below 2', () => {
    const cfg = { plotFill: gradient({ stops: [{ pos: 0, color: RED }, { pos: 0.5, color: RED }, { pos: 1, color: BLUE }] }) };
    const r = row(cfg);
    const m = r.qa('.dmike-chart-ed-fill-stop')[1];
    m.focus();
    m.click();
    key(m, 'Delete');
    assertDeepEqual(cfg.plotFill.stops.map((s) => s.pos), [0, 1]);
    const r2 = row(cfg);
    const m2 = r2.qa('.dmike-chart-ed-fill-stop')[0];
    m2.click();
    key(m2, 'Delete');
    assertEqual(cfg.plotFill.stops.length, 2);
  });

  test('a gradient without anchor shows anchor area and the angle field', () => {
    const r = row({ plotFill: { mode: 'gradient', stops: gradient().stops } });
    assertEqual(r.q('select[data-key="plotFillAnchor"]').value, 'area');
    assertEqual(r.q('input[data-key="plotFillAngle"]').value, '90');
  });

  test('Delete during a picked-up move does not delete', () => {
    const cfg = { plotFill: gradient({ stops: [{ pos: 0, color: RED }, { pos: 0.5, color: RED }, { pos: 1, color: BLUE }] }) };
    const r = row(cfg);
    const m = r.qa('.dmike-chart-ed-fill-stop')[1];
    m.focus();
    key(m, 'Enter');
    key(m, 'Delete');
    assertEqual(cfg.plotFill.stops.length, 3);
    assertEqual(r.calls.update, 0);
    key(m, 'Escape');
  });

  test('after Delete and add the rebuilt row focuses the selected marker', async () => {
    const cfg = { plotFill: gradient({ stops: [{ pos: 0, color: RED }, { pos: 0.5, color: RED }, { pos: 1, color: BLUE }] }) };
    const r = row(cfg);
    const m = r.qa('.dmike-chart-ed-fill-stop')[1];
    m.focus();
    m.click();
    key(m, 'Delete');
    r.detach(); r.el.remove();
    const r2 = row(cfg);
    await Promise.resolve();
    assertEqual(document.activeElement, r2.qa('.dmike-chart-ed-fill-stop')[1]);
    r2.q('[data-action="addStop"]').click();
    const r3 = row(cfg);
    await Promise.resolve();
    assertEqual(document.activeElement, r3.qa('.dmike-chart-ed-fill-stop')[1]);
  });

  test('keyboard move: preview while moving, one onChange on drop, stops re-sorted', () => {
    const cfg = { plotFill: gradient({ stops: [{ pos: 0.1, color: RED }, { pos: 0.12, color: BLUE }] }) };
    const r = row(cfg);
    const m = r.qa('.dmike-chart-ed-fill-stop')[0];
    m.focus();
    key(m, 'Enter');
    for (let i = 0; i < 3; i++) key(m, 'ArrowRight');
    assertTrue(r.calls.preview >= 3, 'preview while moving');
    assertEqual(r.calls.change, 0);
    key(m, 'Enter');
    assertEqual(r.calls.change, 1);
    assertEqual(r.calls.update, 0);
    assertDeepEqual(cfg.plotFill.stops.map((s) => s.color), [BLUE, RED]);
    assertClose(cfg.plotFill.stops[1].pos, 0.13, 1e-9);
    assertEqual(document.activeElement, m);
    assertTrue(m.classList.contains('dmike-chart-ed-fill-stop--selected'), 'moved stop stays selected');
  });

  test('Escape during a move restores the stored fill and writes nothing', () => {
    const cfg = { plotFill: gradient() };
    const before = JSON.parse(JSON.stringify(cfg.plotFill));
    const r = row(cfg);
    const m = r.qa('.dmike-chart-ed-fill-stop')[0];
    m.focus();
    key(m, ' ');
    key(m, 'ArrowRight');
    key(m, 'Escape');
    assertDeepEqual(cfg.plotFill, before);
    assertEqual(r.calls.change, 0);
  });

  test('pointer drag on the bar: one write with the position under the pointer', () => {
    const cfg = { plotFill: gradient() };
    const r = row(cfg);
    const bar = r.q('.dmike-chart-ed-fill__bar');
    bar.style.width = '200px';
    const m = r.qa('.dmike-chart-ed-fill-stop')[0];
    const box = bar.getBoundingClientRect();
    const ptr = (type, x) => m.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse',
      button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: box.top + 2,
    }));
    ptr('pointerdown', box.left);
    for (let i = 1; i <= 5; i++) ptr('pointermove', box.left + 10 * i);
    ptr('pointerup', box.left + 50);
    assertEqual(r.calls.change, 1);
    assertClose(cfg.plotFill.stops[0].pos, 50 / box.width, 1e-6);
  });

  const LOG_AXES = { numeric: { x: true, y: true }, log: { x: true, y: false }, range: { x: [1, 10000], y: [0, 1] }, tickStep: { x: 9, y: 0.1 } };
  const lefts = (r) => r.qa('.dmike-chart-ed-fill-stop').map((m) => parseFloat(m.style.left));

  test('log axis: markers and track sit at their place on the scale', () => {
    const cfg = { plotFill: gradient({ anchor: 'x', stops: [{ pos: 1, color: RED }, { pos: 100, color: BLUE }, { pos: 10000, color: RED }] }) };
    const r = row(cfg, { axes: LOG_AXES });
    lefts(r).forEach((v, i) => assertClose(v, [0, 50, 100][i], 1e-6));
    assertTrue(/ 50%/.test(r.q('.dmike-chart-ed-fill__track').style.background), r.q('.dmike-chart-ed-fill__track').style.background);
  });

  test('log axis: a stop at or below 0 waits at the left edge and keeps the track drawn', () => {
    const cfg = { plotFill: gradient({ anchor: 'x', stops: [{ pos: -5, color: RED }, { pos: 100, color: BLUE }] }) };
    const r = row(cfg, { axes: LOG_AXES });
    assertClose(lefts(r)[0], 0, 1e-6);
    assertTrue(r.qa('.dmike-chart-ed-fill-stop')[0].classList.contains('dmike-chart-ed-fill-stop--before'), 'before');
    assertTrue(r.q('.dmike-chart-ed-fill__track').style.background !== '', 'track');
  });

  test('log axis: an arrow key moves by 1 % of the scale, never below 0', () => {
    const cfg = { plotFill: gradient({ anchor: 'x', stops: [{ pos: 1, color: RED }, { pos: 100, color: BLUE }] }) };
    const m = row(cfg, { axes: LOG_AXES }).qa('.dmike-chart-ed-fill-stop')[1];
    m.focus();
    key(m, 'Enter');
    key(m, 'ArrowRight');
    key(m, 'Enter');
    assertClose(cfg.plotFill.stops[1].pos, 10 ** 2.04, 1e-6);
  });

  test('log axis: pointer drag lands at the value under the pointer', () => {
    const cfg = { plotFill: gradient({ anchor: 'x', stops: [{ pos: 1, color: RED }, { pos: 10000, color: BLUE }] }) };
    const r = row(cfg, { axes: LOG_AXES });
    const bar = r.q('.dmike-chart-ed-fill__bar');
    bar.style.width = '200px';
    const m = r.qa('.dmike-chart-ed-fill-stop')[0];
    const box = bar.getBoundingClientRect();
    const ptr = (type, x) => m.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse',
      button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: box.top + 2,
    }));
    ptr('pointerdown', box.left);
    for (let i = 1; i <= 4; i++) ptr('pointermove', box.left + (box.width / 8) * i);
    ptr('pointerup', box.left + box.width / 2);
    assertClose(cfg.plotFill.stops[0].pos, 100, 1e-3);
  });

  test('chart: the bar follows a zoom while the editor is open', () => {
    const chart = mountChart(Plain, { plotFill: gradient({ anchor: 'x', stops: [{ pos: 2, color: RED }, { pos: 8, color: BLUE }] }) });
    const markers = () => [...chart._editorInner.querySelectorAll('.dmike-chart-ed-fill-stop')];
    const place = () => markers().map((m) => parseFloat(m.style.left));
    const [first] = markers();
    chart._viewState = { xMin: 2, xMax: 6, yMin: 0, yMax: 10 };
    chart.render();
    const [lo, hi] = [chart._xDomain.min, chart._xDomain.max];
    assertEqual(markers()[0], first);
    assertClose(place()[0], ((2 - lo) / (hi - lo)) * 100, 1e-3);
    assertClose(place()[1], 100, 1e-3);
    assertTrue(markers()[1].classList.contains('dmike-chart-ed-fill-stop--after'), 'after');
    // An arrow key now moves within the new range.
    first.focus();
    key(first, 'Enter');
    key(first, 'ArrowRight');
    key(first, 'Enter');
    assertTrue(chart.config.plotFill.stops[0].pos > 2 && chart.config.plotFill.stops[0].pos < 2.2, String(chart.config.plotFill.stops[0].pos));
    chart._viewState = null;
    chart.render();
    assertClose(place()[1], ((8 - chart._xDomain.min) / (chart._xDomain.max - chart._xDomain.min)) * 100, 1e-3);
  });

  test('chart: switching the axis to log moves the markers to the log scale', () => {
    const series = [{ name: 'A', x: [1, 100, 10000], y: [1, 2, 3] }];
    const chart = mountChart(ScatterChart, { series, plotFill: gradient({ anchor: 'x', stops: [{ pos: 1, color: RED }, { pos: 100, color: BLUE }] }) });
    const scale = chart._editorInner.querySelector('select[data-axis-format="xScale"]');
    scale.value = 'log10';
    scale.dispatchEvent(new Event('change'));
    const { min, max } = chart._xDomain;
    const m = chart._editorInner.querySelectorAll('.dmike-chart-ed-fill-stop')[1];
    assertClose(parseFloat(m.style.left), (Math.log10(100 / min) / Math.log10(max / min)) * 100, 1e-3);
  });

  test('chart: a new anchor on a log axis keeps the drawn gradient', () => {
    const series = [{ name: 'A', x: [1, 100, 10000], y: [1, 2, 3] }];
    const stops = [{ pos: 0, color: RED }, { pos: 0.5, color: BLUE }, { pos: 1, color: RED }];
    const chart = mountChart(ScatterChart, { series, axisFormat: { xScale: 'log10' }, plotFill: gradient({ angle: 0, stops }) });
    const drawn = () => {
      const g = chart._svg.querySelector(`#plot-fill-${chart._uid}`);
      return [Number(g.getAttribute('x1')), Number(g.getAttribute('x2')), ...[...g.querySelectorAll('stop')].map((s) => Number(s.getAttribute('offset')))];
    };
    const before = drawn();
    change(chart._editorInner.querySelector('select[data-key="plotFillAnchor"]'), 'x');
    assertEqual(chart.config.plotFill.anchor, 'x');
    drawn().forEach((v, i) => assertClose(v, before[i], 1e-6));
  });

  test('chart: an axis without a settable range is not offered as anchor', () => {
    const chart = mountChart(GroupX, { plotFill: gradient() });
    const sel = chart._editorInner.querySelector('select[data-key="plotFillAnchor"]');
    assertDeepEqual([...sel.options].map((o) => o.value), ['area', 'y']);
  });

  test('chart: a stored x anchor on such an axis is drawn as the area fallback (horizontal line)', () => {
    const chart = mountChart(GroupX, { plotFill: gradient({ anchor: 'x', stops: [{ pos: 2, color: RED }, { pos: 8, color: BLUE }] }) });
    const pa = chart._plotArea;
    const g = chart._svg.querySelector(`#plot-fill-${chart._uid}`);
    assertTrue(!!g, 'gradient drawn');
    const n = (a) => Number(g.getAttribute(a));
    assertClose(n('x1'), pa.x, 1e-6);
    assertClose(n('x2'), pa.x + pa.w, 1e-6);
    assertClose(n('y1'), pa.y + pa.h / 2, 1e-6);
    assertClose(n('y2'), pa.y + pa.h / 2, 1e-6);
    assertDeepEqual([...g.querySelectorAll('stop')].map((st) => Number(st.getAttribute('offset'))), [0, 1]);
  });

  test('chart: the row sits in the chart section of axis charts; rebuild during a move writes nothing', () => {
    const host = document.createElement('div');
    host.style.width = '700px';
    host.style.height = '400px';
    document.body.appendChild(host);
    const chart = new Plain(host, { plotFill: gradient() }, { language: 'de' });
    let notified = 0;
    chart.config.onEditorChange = () => { notified++; };
    cleanup.push(() => { chart.destroy(); host.remove(); });
    chart.render();
    chart._editorOpen = true;
    chart._buildEditor();
    const sec = chart._editorInner.querySelector('[data-ed-section="chart"]');
    assertTrue(!!sec.querySelector('select[data-key="plotFillMode"]'), 'row in the chart section');
    const before = JSON.parse(JSON.stringify(chart.config.plotFill));
    const m = sec.querySelector('.dmike-chart-ed-fill-stop');
    m.focus();
    key(m, 'Enter');
    key(m, 'ArrowRight');
    chart._buildEditor();
    key(m, 'Enter');
    assertDeepEqual(chart.config.plotFill, before);
    assertEqual(notified, 0);
    // The new row works: a move there writes once.
    const m2 = chart._editorInner.querySelector('.dmike-chart-ed-fill-stop');
    m2.focus();
    key(m2, 'Enter');
    key(m2, 'ArrowRight');
    key(m2, 'Enter');
    assertClose(chart.config.plotFill.stops[0].pos, 0.01, 1e-9);
    assertEqual(notified, 1);
  });
});
