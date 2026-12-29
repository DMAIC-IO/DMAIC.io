/**
 * Dot plot: the shipped example loads without repair.
 */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { rewriteColumnRefs } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { State } from '../../../js/modules/dot-plot/domain/model.js';
import { storedSource } from '../../helpers/stored-source.js';

const BASE = '../../../js/modules/dot-plot/resources/examples/';

async function fetchJson(relPath) {
  const res = await fetch(new URL(relPath, import.meta.url), { cache: 'no-cache' });
  assertTrue(res.ok, `could not fetch ${relPath}: HTTP ${res.status}`);
  return res.json();
}

suite('dot-plot: example', () => {
  test('three drivers with 15 trips each, one stack per minute', async () => {
    const { examples } = await fetchJson(`${BASE}examples.json`);
    assertDeepEqual(examples.map((e) => e.id), ['dot-plot-pizza-fahrer']);
    const { sourceWorksheetFile, ...data } = await fetchJson(`${BASE}${examples[0].file}`);
    const ws = await fetchJson(`../../../examples/${sourceWorksheetFile}`);
    const model = State.fromJSON(rewriteColumnRefs(State, data, '__source__', 'ws1'));
    assertDeepEqual(JSON.parse(JSON.stringify(model.chart)), { binWidth: 1 });
    const { stats, omitted } = evaluateDerived(model, storedSource({ ws1: ws }));
    assertDeepEqual(stats.map((s) => [s.name, s.stats.n]), [['Fahrer_A', 15], ['Fahrer_B', 15], ['Fahrer_C', 15]]);
    assertDeepEqual(omitted, []);
  });
});
