/**
 * The statistics table of the chart modules as a linkable table `stats`
 * (domain/tables.js of each module, core/table-export/stats-descriptor.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../js/core/derived.js';
import { storedSource } from '../helpers/stored-source.js';

const SRC = storedSource({});
const t = (key) => key;
const MODULES = ['boxplot', 'dot-plot', 'histogram', 'individual-value-plot', 'probability-plot', 'xy-plot'];
const STATS = [
  { name: 'A', stats: { n: 3, mean: 2, stddev: 1, min: 1, max: 3, median: 2, variance: 1, range: 2, skewness: 0, kurtosis: null }, ci: { mean: [1.5, 2.5] } },
];

suite('Linkable statistics table of the chart modules', () => {
  for (const id of MODULES) {
    test(`${id}: names the table and builds it from the derived stats`, async () => {
      const { default: descriptor } = await import(`../../js/modules/${id}/module.js`);
      const { default: tables } = await descriptor.tables();
      const d = checkTableDescriptor(tables.stats({ d: (name) => (name === 'stats' ? STATS : null), t }));
      assertEqual(d.columns[0].key, 'series');
      assertDeepEqual(d.rows[0].slice(0, 5), ['A', 3, 2, 1.5, 2.5]);
    });

    test(`${id}: no table without data`, async () => {
      const { State } = await import(`../../js/modules/${id}/domain/model.js`);
      const { default: tables } = await import(`../../js/modules/${id}/domain/tables.js`);
      const model = new State();
      assertEqual(tables.stats({ model, d: derivedReader(model, SRC, t), src: SRC, t, params: {} }), null);
    });

    test(`${id}: the widget in the view offers the link`, async () => {
      const html = await (await fetch(new URL(`../../js/modules/${id}/resources/view.html`, import.meta.url))).text();
      const tag = html.match(/<div[^>]*x-widget="stats-table"[^>]*>/)?.[0] ?? '';
      assertTrue(tag.includes(`x-widget-table="'stats'"`), tag);
    });
  }
});
