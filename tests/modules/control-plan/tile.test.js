/**
 * Control plan tile: number of rows, open signals in total and the rows with
 * open signals by name, read from the linked charts through the source.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tile from '../../../js/modules/control-plan/tile/tile.js';
import { validateSchema, resolveSettings } from '../../../js/pages/dashboard/tile-settings.js';

const i18n = { t: (k) => k, getLanguage: () => 'de' };
const row = (id, characteristic, chartInstanceId) => ({
  id, characteristic, kind: '', specialChar: '', lsl: null, target: null, usl: null,
  method: '', sampleSize: '', frequency: '', measuredBy: '', chartedBy: '', decisionRule: '',
  steps: [], chartInstanceId, fmea: null,
});
const sig = (index, o = {}) => ({ index, rules: [1], comment: '', date: '', user: '', excluded: false, acknowledged: false, ...o });

/** Tile scope the way the host builds it, with the charts of `reads` as source. */
function vmOf(rows, reads, settings = {}, modules = {}) {
  const source = {
    list: () => Object.keys(reads).map((instanceId) => ({ instanceId, moduleId: modules[instanceId] ?? 'control-chart', phase: 'control' })),
    read: (id) => {
      if (reads[id] === 'not_loaded') throw Object.assign(new Error('not_loaded'), { code: 'not_loaded' });
      return reads[id];
    },
    ensureLoaded: async () => true,
  };
  const resolved = resolveSettings(validateSchema(tile.settings), settings);
  return tile.viewModel({ tileId: 't', instanceId: 'i', state: { _schema: { name: 'control-plan', version: '1.1' }, rows }, settings: resolved, i18n, theme: 'light',
    chartManager: null, stateManager: null, source });
}

suite('control-plan tile', () => {
  test('refreshes on worksheet edits, because the signals come from charts that read the worksheet', () => {
    assertTrue(tile.refreshOn.includes('worksheet:dataChanged'));
    assertTrue(tile.refreshOn.includes('state:saved'));
  });

  test('without rows the tile is empty', () => {
    assertEqual(vmOf([], {}).empty, true);
  });

  test('rows, total of open signals and the rows with open signals by name, most open first', () => {
    const reads = {
      c1: { result: {}, signalLog: [sig(1), sig(4), sig(5, { acknowledged: true, comment: 'ok' })] },
      c2: { result: {}, signalLog: [sig(2)] },
      c3: { result: {}, signalLog: [] },
    };
    const vm = vmOf([row('a', 'Diameter', 'c1'), row('b', 'Weight', 'c2'), row('c', 'Length', 'c3'), row('d', 'Free', null), row('e', 'Shared', 'c1')], reads);
    assertDeepEqual(vm.metrics.map((m) => [m.key, m.value]), [['rows', '5'], ['open', '5']]);
    assertDeepEqual(vm.names.map((n) => n.name), ['Diameter', 'Shared', 'Weight']);
    assertEqual(vm.allClear, false);
  });

  test('a missing chart, a chart without a result and a chart not loaded yet count no signal', () => {
    const reads = { c2: { result: null, signalLog: [] }, c3: 'not_loaded' };
    const vm = vmOf([row('a', 'A', 'gone'), row('b', 'B', 'c2'), row('c', 'C', 'c3')], reads);
    assertEqual(vm.metrics[1].value, '0');
    assertEqual(vm.allClear, true);
  });

  test('charts without numbered rules count too; the transformed I-MR chart needs no result field', () => {
    const reads = { c1: { signalLog: [sig(1, { rules: [], signal: 'x' })] }, c2: { signalLog: null }, c3: { result: {}, signalLog: [sig(1)] } };
    const vm = vmOf([row('a', 'A', 'c1'), row('b', 'B', 'c2'), row('c', 'C', 'c3')], reads, {},
      { c1: 'transformed-imr-chart', c2: 'transformed-imr-chart', c3: 'short-run-chart' });
    assertDeepEqual(vm.names.map((n) => n.name), ['A', 'C']);
  });

  test('topN limits the named rows, not the total', () => {
    const reads = { c1: { result: {}, signalLog: [sig(1)] } };
    const rows = [row('a', 'A', 'c1'), row('b', 'B', 'c1'), row('c', 'C', 'c1')];
    const vm = vmOf(rows, reads, { topN: 2 });
    assertEqual(vm.names.length, 2);
    assertEqual(vm.metrics[1].value, '3');
  });
});
