/**
 * Process Capability: Beispielform (io/example.js). Rein, läuft in Node.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../../test-utils.js';
import { State } from '../../../js/modules/process-capability/domain/model.js';
import { analyze } from '../../../js/modules/process-capability/domain/analyze.js';
import { fromExample } from '../../../js/modules/process-capability/io/example.js';

const csvData = { columns: [{ name: 'Durchmesser', type: 'numeric', values: [9.9, 10, 10.1, 'x', NaN] }] };
const csvMeta = {
  id: 'capability-bolzendurchmesser',
  title: { de: 'Bolzendurchmesser (fähig)', en: 'Bolt Diameter (capable)' },
  spec: { lsl: 9.8, usl: 10.2, target: 10 },
  columns: [{ name: 'Durchmesser', type: 'numeric', unit: 'mm' }],
};

suite('process-capability: fromExample', () => {
  test('CSV-Form, Sprache de: deutscher Titel, Grenzen, nur endliche Zahlen', () => {
    const out = State.fromJSON(fromExample(csvData, csvMeta, { lang: 'de' }));
    assertDeepEqual(out.embeddedValues, [9.9, 10, 10.1]);
    assertEqual(out.embeddedLabel, 'Bolzendurchmesser (fähig)');
    assertEqual(out.params.name, 'Bolzendurchmesser (fähig)');
    assertEqual(out.params.lsl, 9.8);
    assertEqual(out.params.usl, 10.2);
    assertEqual(out.params.target, 10);
    assertEqual(out.params.unit, 'mm');
    assertEqual(out.columnRef, null);
  });
  test('Kontext: das Beispiel übernimmt dessen Konfidenzniveau, ohne Kontext 95', () => {
    const ctx = { cycle: 'dmaic', confidenceLevel: 90, power: 80 };
    assertEqual(fromExample(csvData, csvMeta, { lang: 'de', context: ctx }).params.confidence, 90);
    assertEqual(fromExample(csvData, csvMeta, { lang: 'de' }).params.confidence, 95);
  });
  test('unbekannte Sprache: englischer Titel, ohne Titel die id', () => {
    assertEqual(fromExample(csvData, csvMeta, { lang: 'fr' }).embeddedLabel, 'Bolt Diameter (capable)');
    assertEqual(fromExample(csvData, { id: 'x' }, { lang: 'de' }).embeddedLabel, 'x');
  });
  test('Einheit aus der Spalte hat Vorrang', () => {
    const d = { columns: [{ values: [1, 2], unit: 'µm' }] };
    assertEqual(fromExample(d, csvMeta, { lang: 'en' }).params.unit, 'µm');
  });
  test('Stand des Models mit Spaltenbezug: geht unverändert durch', () => {
    const data = { params: { usl: 30 }, columnRef: { instanceId: '__source__', sheetId: 's', columnId: 'c' }, sourceWorksheetData: {} };
    assertEqual(fromExample(data, csvMeta, { lang: 'de' }), data);
  });
  test('Beispiel Oberflächenrauheit: als Normalverteilung fähig mit Warnung, als Weibull nicht fähig', async () => {
    const load = (/** @type {string} */ file) => fetch(new URL(`../../../examples/${file}`, import.meta.url));
    const meta = (await (await load('index.json')).json()).examples.find((/** @type {any} */ e) => e.id === 'capability-rauheit');
    const [name, ...cells] = (await (await load(meta.file)).text()).trim().split('\n');
    const m = State.fromJSON(fromExample({ columns: [{ name, type: 'numeric', values: cells.map(Number) }] }, meta, { lang: 'de' }));
    const none = { values: () => null, name: () => null };
    assertEqual(m.params.evaluation, 'normal');
    assertEqual(m.params.lsl, null);
    const normal = analyze(m, none);
    assertEqual(normal.result.n, 60);
    assertEqual(normal.result.Cpk.toFixed(2), '1.37');
    assertEqual(normal.result.overall, 'pass');
    assertEqual(normal.suggestion, 'weibull');
    m.params.evaluation = 'weibull';
    const weibull = analyze(m, none);
    assertEqual(weibull.result.Ppk.toFixed(2), '0.91');
    assertEqual(weibull.result.overall, 'fail');
    assertEqual(weibull.check.status, 'ok');
  });
  test('ohne Zahlen: wirft', () => {
    assertThrows(() => fromExample({ columns: [{ values: ['a'] }] }, csvMeta, { lang: 'de' }), /no numeric values/);
    assertThrows(() => fromExample({}, csvMeta, { lang: 'de' }), /no numeric values/);
  });
  test('Generatorform von capability-shifted: Werte eingebettet', () => {
    const gen = { columns: [{ name: 'Durchmesser', type: 'numeric', values: [10.1, 10.05, 10.12] }], rows: [[10.1], [10.05], [10.12]] };
    const meta = { id: 'capability-shifted', title: { de: 'Verschobener Prozess', en: 'Shifted Process' }, columns: [{ name: 'Durchmesser', unit: 'mm' }] };
    const out = State.fromJSON(fromExample(gen, meta, { lang: 'en' }));
    assertDeepEqual(out.embeddedValues, [10.1, 10.05, 10.12]);
    assertEqual(out.params.name, 'Shifted Process');
    assertEqual(out.params.lsl, null);
  });
});
