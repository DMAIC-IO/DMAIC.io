/**
 * Chart settings (`<Widget>.edits()`) on the agent surface: content fields with
 * help from the widget, a label prefix, and sub-key help written once
 * (modules.shared.chartSettings).
 */
import { suite, test, assertEqual, assertTrue, assertThrows } from '../../test-utils.js';
import { defineModel, map, text } from '../../../js/core/model.js';
import { schemaApiEntry } from '../../../js/core/api/api-schema.js';
import { describeModule } from '../../../js/core/api/api-catalog.js';
import histogramChart from '../../../js/widgets/histogram-chart/schema.js';
import scatterChart from '../../../js/widgets/scatter-chart/schema.js';

const Two = defineModel({
  fields: {
    mainEdits: scatterChart.edits({ label: 'tabs.main' }),
    perStrip: map(text(), histogramChart.edits({ label: 'tabs.strips' })),
  },
});
const One = defineModel({ fields: { chart: histogramChart.edits() } });

const TABLE = {
  'modules.shared.chartSettings.help': 'Diagramm-Einstellungen.',
  'modules.shared.chartSettings.keys.title.help': 'Titel über dem Diagramm.',
  'modules.shared.chartSettings.keys.plotFill.help': 'Füllung der Zeichenfläche.',
  'modules.shared.chartSettings.keys.stops.help': 'Farbpunkte des Verlaufs.',
  'modules.demo.tabs.main': 'Streudiagramm',
  'modules.demo.tabs.strips': 'Streifen',
  'modules.demo.name': 'Demo',
};
const I18N = {
  exists: (k) => Object.hasOwn(TABLE, k),
  t: (k) => TABLE[k],
  getLanguage: () => 'de',
};
const describe = (entry) => describeModule({
  moduleRegistry: { get: () => ({ id: 'demo', phase: 'analyze' }), getActiveCycle: () => 'dmaic', getAll: () => [] },
  i18n: I18N, registry: { demo: entry }, getHelp: async () => ({ sections: {} }),
}, 'demo');

suite('chart settings — field entry from the schema', () => {
  test('an edits() field is settable and carries the widget help key', () => {
    const entry = schemaApiEntry(One);
    assertTrue(entry.settable.includes('chart'));
    assertEqual(entry.fields.chart.helpKey, 'chartSettings.help');
    assertEqual(entry.fields.chart.helpLabel, undefined);
    assertEqual(entry.fields.chart.keysHelp, 'chartSettings.keys');
    assertTrue('title' in entry.fields.chart.keys);
  });

  test('label and map fields', () => {
    const entry = schemaApiEntry(Two);
    assertEqual(entry.fields.mainEdits.helpLabel, 'tabs.main');
    assertEqual(entry.fields.perStrip.helpKey, 'chartSettings.help');
    assertEqual(entry.fields.perStrip.helpLabel, 'tabs.strips');
    assertTrue('series' in entry.fields.perStrip.keys);
  });

  test('edits() takes only a non-empty label', () => {
    assertThrows(() => histogramChart.edits({ label: '' }), /label/);
    assertThrows(() => histogramChart.edits({ title: 'x' }), /label/);
    assertEqual(histogramChart.edits(), histogramChart.edits());
  });
});

suite('chart settings — describe', () => {
  test('field help: label prefix plus the shared text; sub-keys by name at every level', async () => {
    const out = await describe(schemaApiEntry(Two));
    const main = out.fields.find((f) => f.name === 'mainEdits');
    assertEqual(main.help, 'Streudiagramm — Diagramm-Einstellungen.');
    assertEqual(main.keys.find((k) => k.name === 'title').help, 'Titel über dem Diagramm.');
    const fill = main.keys.find((k) => k.name === 'plotFill');
    assertEqual(fill.help, 'Füllung der Zeichenfläche.');
    assertEqual(fill.keys.find((k) => k.name === 'stops').help, 'Farbpunkte des Verlaufs.');
  });

  test('without a label only the shared text; a module text wins', async () => {
    const out = await describe(schemaApiEntry(One));
    assertEqual(out.fields.find((f) => f.name === 'chart').help, 'Diagramm-Einstellungen.');
    TABLE['modules.demo.fields.chart.help'] = 'Eigener Satz.';
    try {
      const own = await describe(schemaApiEntry(One));
      assertEqual(own.fields.find((f) => f.name === 'chart').help, 'Eigener Satz.');
    } finally { delete TABLE['modules.demo.fields.chart.help']; }
  });
});
