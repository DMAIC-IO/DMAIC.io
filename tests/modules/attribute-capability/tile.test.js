import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { validateSchema, resolveSettings } from '../../../js/pages/dashboard/tile-settings.js';
import tile from '../../../js/modules/attribute-capability/tile/tile.js';
import { model, sheet } from './fixture.js';

const P = 'modules.attribute-capability.';
const i18n = { t: (k) => k, getLanguage: () => 'de' };

/** Tile scope the way the host builds it. */
function vmOf(over, source, settings = {}) {
  return tile.viewModel({
    tileId: 't', instanceId: 'i', state: model(over).toJSON(), settings: resolveSettings(validateSchema(tile.settings), settings),
    i18n, theme: 'light', chartManager: null, stateManager: null, source,
  });
}
const totals = (count, units) => ({ source: 'totals', totals: { defectives: { count, units }, defects: { count: null, units: null } } });
const target = (defectives) => ({ target: { defectives, defects: null } });

suite('attribute-capability: tile', () => {
  test('rate and process Z with their intervals', () => {
    const vm = vmOf({}, sheet([5, 6, 4], [100, 110, 90]));
    assertEqual(vm.empty, null);
    assertDeepEqual(vm.metrics.map((m) => m.value), ['5 %', '1,6449']);
    assertTrue(vm.metrics.every((m) => m.sub === `${P}ciRange`));
  });

  test('without a target only the stability is shown', () => {
    assertDeepEqual(vmOf({}, sheet([5, 6, 4], [100, 110, 90])).status, { text: `${P}stability_stable`, modifier: '' });
    assertEqual(vmOf({}, sheet([2, 3, 40, 2], [100, 100, 100, 100])).status.text, `${P}stability_unstable`);
    assertEqual(vmOf(totals(5, 100), sheet([])).status.text, `${P}stability_unknown`);
  });

  test('a met target is green only for a stable process', () => {
    assertDeepEqual(vmOf(target(50), sheet([5, 6, 4], [100, 110, 90])).status,
      { text: `${P}judge_met`, modifier: 'dashboard-attr-cap__status--good' });
    const unstable = vmOf(target(50), sheet([2, 3, 40, 2], [100, 100, 100, 100])).status;
    assertEqual(unstable.modifier, 'dashboard-attr-cap__status--warn');
    assertTrue(unstable.text.includes('stability_unstable'));
  });

  test('skipped rows are named, otherwise nothing is said about them', () => {
    assertEqual(vmOf({}, sheet([5, null, 4], [100, 110, 90])).skipped, `${P}skippedShort`);
    assertEqual(vmOf({}, sheet([5, 6, 4], [100, 110, 90])).skipped, '');
  });

  test('showChart hides the chart, totals have none', () => {
    const source = sheet([5, 6, 4], [100, 110, 90]);
    assertEqual(vmOf({}, source).chart.values.length, 3);
    assertEqual(vmOf({}, source, { showChart: false }).chart, null);
    assertEqual(vmOf(totals(5, 100), sheet([])).chart, null);
  });

  test('no defects at all still gives figures', () => {
    const vm = vmOf(totals(0, 100), sheet([]));
    assertEqual(vm.empty, null);
    assertDeepEqual(vm.metrics.map((m) => m.value), ['0 %', '—']);
    assertEqual(vm.metrics[1].sub, `${P}ciAtLeast`);
  });

  test('a missing column or an empty instance shows the reason', () => {
    const missing = vmOf({ countRef: { instanceId: 'w', sheetId: 's', columnId: 'gone' } }, sheet([5, 6], [100, 110]));
    assertEqual(missing.empty, `${P}columnMissing`);
    assertEqual(missing.chart, null);
    assertEqual(vmOf({ countRef: null, sizeRef: null }, sheet([])).empty, `${P}needCount`);
  });
});
