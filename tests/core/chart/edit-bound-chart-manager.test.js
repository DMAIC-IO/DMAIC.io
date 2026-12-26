/**
 * Edit-bound chart manager: lays stored edits over the caller's configs,
 * allocates stable chart keys, and records edits from the chart editor.
 * DOM-free: the base manager and charts are fakes.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { reactive } from '@vue/reactivity';
import { createEditBoundChartManager, LABEL_EDIT_KEYS, TILE_EDIT_KEYS } from '../../../js/core/chart/edit-bound-chart-manager.js';

function fakeChart(config) {
  const root = { parentNode: {} };
  return {
    config: { ...config }, _svg: {}, _card: root, renders: 0,
    render() { this.renders++; },
    update(patch) { Object.assign(this.config, patch); this.render(); },
    destroy() { this._svg = null; root.parentNode = null; },
    detach() { root.parentNode = null; },
  };
}

function fakeManager() {
  return {
    created: [],
    other() { return 'inherited'; },
    async create(_container, type, config) {
      await Promise.resolve();
      if (type === 'broken') return null;
      const c = fakeChart(config);
      c._card.parentNode = _container || {};
      if (_container && 'isConnected' in _container) c._card.isConnected = _container.isConnected;
      this.created.push(c); return c;
    },
    update(chart, patch) { if (chart) chart.update(patch); },
  };
}

function fakeStore(initial = {}) {
  const data = JSON.parse(JSON.stringify(initial));
  return {
    data,
    getChartEdits(i, k) { return data[i]?.[k] ?? null; },
    setChartEdit(i, k, key, v) {
      data[i] ??= {}; data[i][k] ??= {};
      if (v === '' || v == null) delete data[i][k][key]; else data[i][k][key] = v;
    },
  };
}

/** A manager bound to one owner of `store`, with the keys of a dashboard tile. */
function bound(manager, store, owner) {
  return createEditBoundChartManager(manager, {
    read: (k) => store.getChartEdits(owner, k),
    write: (k, key, v) => store.setChartEdit(owner, k, key, v),
    keys: [...LABEL_EDIT_KEYS, ...TILE_EDIT_KEYS],
  });
}

suite('EditBoundChartManager — chart keys and labels', () => {
  test('stored edits override module config; other methods are inherited', async () => {
    const store = fakeStore({ i1: { scatter: { xLabel: 'Mine' } } });
    const f = bound(fakeManager(), store, 'i1');
    const c = await f.create({}, 'scatter', { xLabel: 'Auto', yLabel: 'AutoY' });
    assertEqual(c.config.xLabel, 'Mine');
    assertEqual(c.config.yLabel, 'AutoY');
    assertDeepEqual(c._autoLabels, { xLabel: 'Auto', yLabel: 'AutoY' });
    assertEqual(f.other(), 'inherited');
  });

  test('editKey is used instead of type', async () => {
    const store = fakeStore({ i1: { xbar: { title: 'T' } } });
    const f = bound(fakeManager(), store, 'i1');
    const a = await f.create({}, 'scatter', { editKey: 'xbar' });
    const b = await f.create({}, 'scatter', { editKey: 'r' });
    assertEqual(a.config.title, 'T');
    assertEqual(b.config.title, undefined);
  });

  test('same base key among live charts gets #2, #3', async () => {
    const store = fakeStore({ i1: { 'scatter#2': { title: 'Second' } } });
    const f = bound(fakeManager(), store, 'i1');
    const a = await f.create({}, 'scatter', {});
    const b = await f.create({}, 'scatter', {});
    assertEqual(a.config.title, undefined);
    assertEqual(b.config.title, 'Second');
  });

  test('destroyed or detached chart frees its key', async () => {
    const store = fakeStore({ i1: { scatter: { title: 'One' } } });
    const f = bound(fakeManager(), store, 'i1');
    const a = await f.create({}, 'scatter', {});
    a.destroy();
    const b = await f.create({}, 'scatter', {});
    assertEqual(b.config.title, 'One');
    b.detach();   // module cleared its container without destroy()
    const c = await f.create({}, 'scatter', {});
    assertEqual(c.config.title, 'One');
  });

  test('parallel creates get distinct keys', async () => {
    const store = fakeStore({ i1: { scatter: { title: 'A' }, 'scatter#2': { title: 'B' } } });
    const f = bound(fakeManager(), store, 'i1');
    const [a, b] = await Promise.all([f.create({}, 'scatter', {}), f.create({}, 'scatter', {})]);
    assertEqual(a.config.title, 'A');
    assertEqual(b.config.title, 'B');
  });

  test('a newer create in the same container takes over the pending key', async () => {
    const store = fakeStore({ i1: { scatter: { title: 'A' } } });
    const f = bound(fakeManager(), store, 'i1');
    const el = {};
    // A module re-renders before its previous create resolved; the stale
    // chart is discarded, the newer one must still carry the stored edits.
    const [stale, fresh] = await Promise.all([f.create(el, 'scatter', {}), f.create(el, 'scatter', {})]);
    stale.destroy();
    assertEqual(fresh.config.title, 'A');
  });

  test('a pending create whose container left the document frees its key', async () => {
    const store = fakeStore({ i1: { scatter: { title: 'A' } } });
    const f = bound(fakeManager(), store, 'i1');
    const oldEl = { isConnected: true };
    const newEl = { isConnected: true };
    // The module's template replaced its plot element while a create into
    // the old one was still pending; the chart in the new element is the real one.
    const stalePromise = f.create(oldEl, 'scatter', {});
    oldEl.isConnected = false;
    const fresh = await f.create(newEl, 'scatter', {});
    (await stalePromise).destroy();
    assertEqual(fresh.config.title, 'A');
  });

  test('failed create frees its reserved key', async () => {
    const store = fakeStore({ i1: { broken: { title: 'X' } } });
    const f = bound(fakeManager(), store, 'i1');
    assertEqual(await f.create({}, 'broken', {}), null);
    assertEqual(await f.create({}, 'broken', {}), null);
  });

  test('_onLabelEdit stores the edit under the chart key', async () => {
    const store = fakeStore();
    const f = bound(fakeManager(), store, 'i1');
    await f.create({}, 'scatter', {});
    const b = await f.create({}, 'scatter', {});
    b.config.yLabel = 'Edited';
    b._onLabelEdit('yLabel', 'Edited');
    assertDeepEqual(store.data.i1['scatter#2'], { yLabel: 'Edited' });
  });

  test('clearing a text field restores the automatic value', async () => {
    const store = fakeStore({ i1: { scatter: { xLabel: 'Mine' } } });
    const f = bound(fakeManager(), store, 'i1');
    const c = await f.create({}, 'scatter', { xLabel: 'ColumnX' });
    c.config.xLabel = '';
    c._onLabelEdit('xLabel', '');
    assertEqual(c.config.xLabel, 'ColumnX');
    assertEqual(store.getChartEdits('i1', 'scatter').xLabel, undefined);
  });

  test('update keeps stored edits and refreshes automatic values', async () => {
    const store = fakeStore({ i1: { bar: { title: 'Mine' } } });
    const f = bound(fakeManager(), store, 'i1');
    const c = await f.create({}, 'bar', { title: 'Auto1', data: 1 });
    f.update(c, { title: 'Auto2', data: 2 });
    assertEqual(c.config.title, 'Mine');
    assertEqual(c.config.data, 2);
    assertEqual(c._autoLabels.title, 'Auto2');
  });

  test('update through a reactive proxy of the chart keeps stored edits', async () => {
    // Alpine view models hold the chart in reactive data and pass what they
    // read back to update(). create() marks the chart non-reactive (Bug 14),
    // so that read is the chart itself, not a proxy.
    const store = fakeStore({ i1: { pie: { showLegend: false } } });
    const f = bound(fakeManager(), store, 'i1');
    const vm = reactive({ _chart: null });
    vm._chart = await f.create({}, 'pie', { showLegend: true, data: 1 });
    const c = vm._chart;
    f.update(vm._chart, { showLegend: true, data: 2 });
    assertEqual(c.config.showLegend, false);
    assertEqual(c.config.data, 2);
  });

  test('create marks the chart non-reactive, also when the base manager does not', async () => {
    const f = bound(fakeManager(), fakeStore(), 'i1');
    const c = await f.create({}, 'bar', { title: 'x' });
    assertEqual(c.__v_skip, true);
  });

  test('update of a chart not created by the facade passes through', () => {
    const f = bound(fakeManager(), fakeStore(), 'i1');
    const c = fakeChart({ title: 'x' });
    f.update(c, { title: 'y' });
    assertEqual(c.config.title, 'y');
    assertTrue(c._autoLabels === undefined);
  });
});

function boundStore(initial = {}) {
  const data = JSON.parse(JSON.stringify(initial));
  const writes = [];
  return {
    data, writes,
    read: (k) => data[k] ?? null,
    write: (k, key, v) => {
      writes.push([k, key, v]);
      data[k] ??= {};
      if (v === '' || v == null) delete data[k][key]; else data[k][key] = v;
    },
  };
}

suite('EditBoundChartManager', () => {
  const TILE_KEYS = [...LABEL_EDIT_KEYS, ...TILE_EDIT_KEYS];

  test('stored tick/legend edits override the config when listed', async () => {
    const s = boundStore({ histogram: { showYTicks: true, showLegend: true } });
    const f = createEditBoundChartManager(fakeManager(), { read: s.read, write: s.write, keys: TILE_KEYS });
    const c = await f.create({}, 'histogram', { showYTicks: false, showLegend: false, showXTicks: false });
    assertEqual(c.config.showYTicks, true);
    assertEqual(c.config.showLegend, true);
    assertEqual(c.config.showXTicks, false);
  });

  test('only listed keys are written', async () => {
    const s = boundStore();
    const f = createEditBoundChartManager(fakeManager(), { read: s.read, write: s.write, keys: TILE_KEYS });
    const c = await f.create({}, 'histogram', {});
    c._onLabelEdit('showYTicks', true);
    c._onLabelEdit('showXGrid', false);
    c._onLabelEdit('bgColor', 'red');
    assertDeepEqual(s.writes, [['histogram', 'showYTicks', true]]);
  });

  test('tile charts store the legend order and lay it over on create', async () => {
    const s = boundStore();
    const f = createEditBoundChartManager(fakeManager(), { read: s.read, write: s.write, keys: TILE_KEYS });
    const c = await f.create({}, 'histogram', {});
    c._onLabelEdit('legendOrder', ['s:B', 's:A']);
    assertDeepEqual(s.writes, [['histogram', 'legendOrder', ['s:B', 's:A']]]);
    c.destroy?.();
    const d = await f.create({}, 'histogram', {});
    assertDeepEqual(d.config.legendOrder, ['s:B', 's:A']);
  });

  test('tile charts store the axis range and lay it over on create', async () => {
    const s = boundStore();
    const f = createEditBoundChartManager(fakeManager(), { read: s.read, write: s.write, keys: TILE_KEYS });
    const c = await f.create({}, 'histogram', {});
    c._onLabelEdit('axisRange', { yMax: 5 });
    assertDeepEqual(s.writes, [['histogram', 'axisRange', { yMax: 5 }]]);
    c.destroy?.();
    const d = await f.create({}, 'histogram', { axisRange: null });
    assertDeepEqual(d.config.axisRange, { yMax: 5 });
  });

  test('tile charts store the axis format and lay it over on create', async () => {
    const s = boundStore();
    const f = createEditBoundChartManager(fakeManager(), { read: s.read, write: s.write, keys: TILE_KEYS });
    const c = await f.create({}, 'scatter', {});
    c._onLabelEdit('axisFormat', { yScale: 'log10', yExp: 3 });
    assertDeepEqual(s.writes, [['scatter', 'axisFormat', { yScale: 'log10', yExp: 3 }]]);
    c.destroy?.();
    const d = await f.create({}, 'scatter', { axisFormat: null });
    assertDeepEqual(d.config.axisFormat, { yScale: 'log10', yExp: 3 });
  });

  test('stored edits with unknown keys are ignored on create and update', async () => {
    const s = boundStore({ histogram: { bgColor: 'red', title: 'Mine' } });
    const f = createEditBoundChartManager(fakeManager(), { read: s.read, write: s.write, keys: TILE_KEYS });
    const c = await f.create({}, 'histogram', { bgColor: 'white' });
    assertEqual(c.config.bgColor, 'white');
    assertEqual(c.config.title, 'Mine');
    f.update(c, { bgColor: 'blue' });
    assertEqual(c.config.bgColor, 'blue');
  });

  test('isInside defaults to "attached": a detached chart frees its key', async () => {
    const s = boundStore();
    const f = createEditBoundChartManager(fakeManager(), { read: s.read, write: s.write, keys: TILE_KEYS });
    const a = await f.create({}, 'histogram', {});
    a.detach();
    const b = await f.create({}, 'histogram', {});
    b._onLabelEdit('title', 'B');
    assertDeepEqual(s.writes, [['histogram', 'title', 'B']]);
  });
});
