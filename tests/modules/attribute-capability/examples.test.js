import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/attribute-capability/domain/model.js';
import { analyze } from '../../../js/modules/attribute-capability/domain/analyze.js';
import { sourceColumns } from '../../../js/core/source-columns.js';
import { storedSource } from '../../helpers/stored-source.js';

const BASE = new URL('../../../js/modules/attribute-capability/resources/examples/', import.meta.url);

/** Reads a JSON file in Node and in the browser. */
async function json(path) {
  const url = new URL(path, BASE);
  if (url.protocol !== 'file:') return (await fetch(url)).json();
  const { readFile } = await import('node:fs/promises');
  return JSON.parse(await readFile(url, 'utf8'));
}

async function run(id) {
  const { sourceWorksheetFile, ...project } = await json(`projects/${id}.json`);
  const source = storedSource({ __source__: await json(sourceWorksheetFile) });
  return analyze(State.fromJSON({ _schema: { version: '1.0' }, ...project }), sourceColumns(source));
}

suite('attribute-capability: examples', () => {
  test('defectives: 25 lots, lot 17 beyond the limits', async () => {
    const a = await run('attribute-capability-defectives');
    assertEqual(a.result.samples, 25);
    assertDeepEqual(a.signals, [17]);
    assertEqual(a.judgement, null);
  });

  test('defects per unit: 20 panels, stable, with a met target', async () => {
    const a = await run('attribute-capability-defects');
    assertEqual(a.result.samples, 20);
    assertDeepEqual([a.stability, a.judgement], ['stable', 'met']);
  });
});
