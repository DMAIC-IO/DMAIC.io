/**
 * Table descriptor (core/table-export/descriptor.js): the neutral form of a
 * result table and its CSV, JSON and XLSX mappings.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertThrows } from '../test-utils.js';
import { checkTableDescriptor, hasRows, descriptorRows, descriptorJson, descriptorExports, exportFileName }
  from '../../js/core/table-export/descriptor.js';
import { toCsvText, sheetName } from '../../js/core/exporter.js';

const OPTS = { fileName: 'Statistik – Tabelle', yesNo: ['Ja', 'Nein'], emptyLabel: (n) => `Spalte ${n}` };

const sample = () => ({
  title: 'Deskriptive Statistik',
  columns: [{ label: 'Spalte' }, { label: 'Wert' }, { label: 'Notiz' }],
  rows: [['A', 1234.5, 'x;y'], ['B', null, 'ok']],
});

async function fixture(name) {
  const res = await fetch(new URL(`./fixtures/table-export/${name}`, import.meta.url), { cache: 'no-cache' });
  return res.text();
}

suite('table-export-descriptor', () => {
  test('infers numeric and text types', () => {
    const d = checkTableDescriptor({ title: 'T', columns: [{ label: 'N' }, { label: 'S' }], rows: [[1, 'a'], [null, 'b']] });
    assertDeepEqual(d.columns.map((c) => c.type), ['numeric', 'text']);
  });

  test('explicit type wins', () => {
    const d = checkTableDescriptor({ title: 'T', columns: [{ label: 'Code', type: 'text' }], rows: [[1], [2]] });
    assertEqual(d.columns[0].type, 'text');
  });

  test('boolean columns infer as text', () => {
    const d = checkTableDescriptor({ title: 'T', columns: [{ label: 'Done' }], rows: [[true], [false]] });
    assertEqual(d.columns[0].type, 'text');
  });

  test('returns a copy, not the input', () => {
    const input = sample();
    const d = checkTableDescriptor(input);
    d.rows[0][0] = 'changed';
    assertEqual(input.rows[0][0], 'A');
    assertEqual(input.columns[0].type, undefined);
  });

  test('rejects ragged rows', () => {
    assertThrows(() => checkTableDescriptor({ title: 'T', columns: [{ label: 'A' }, { label: 'B' }], rows: [[1]] }),
      /row 0 has 1 cells, expected 2/);
  });

  test('rejects NaN', () => {
    assertThrows(() => checkTableDescriptor({ title: 'T', columns: [{ label: 'A' }], rows: [[NaN]] }), /non-finite/);
  });

  test('rejects a missing title, empty columns and object cells', () => {
    assertThrows(() => checkTableDescriptor({ columns: [{ label: 'A' }], rows: [] }), /table descriptor: .*title/);
    assertThrows(() => checkTableDescriptor({ title: 'T', columns: [], rows: [] }), /table descriptor: .*columns/);
    assertThrows(() => checkTableDescriptor({ title: 'T', columns: [{ label: 'A' }], rows: [[{}]] }), /table descriptor: /);
  });

  test('hasRows false for null and empty', () => {
    assertEqual(hasRows(null), false);
    assertEqual(hasRows(undefined), false);
    assertEqual(hasRows({ title: 'T', columns: [{ label: 'A' }], rows: [] }), false);
    assertEqual(hasRows(sample()), true);
  });

  test('rows put the header labels first', () => {
    assertDeepEqual(descriptorRows(sample())[0], ['Spalte', 'Wert', 'Notiz']);
    assertDeepEqual(descriptorRows({ title: 'T', columns: [{ label: 'Done' }], rows: [[true]] })[1], ['true']);
  });

  test('json dedups labels', () => {
    const json = descriptorJson({ title: 'T', columns: [{ label: 'A' }, { label: 'A' }, { label: 'A' }], rows: [[1, 2, 3]] }, OPTS.emptyLabel);
    assertDeepEqual(Object.keys(json[0]), ['A', 'A (2)', 'A (3)']);
  });

  test('json names an empty label after its column', () => {
    const json = descriptorJson({ title: 'T', columns: [{ label: 'A' }, { label: '' }], rows: [[1, 2]] }, OPTS.emptyLabel);
    assertDeepEqual(Object.keys(json[0]), ['A', 'Spalte 2']);
  });

  test('json keeps booleans', () => {
    assertDeepEqual(descriptorJson({ title: 'T', columns: [{ label: 'Done' }], rows: [[true]] }, OPTS.emptyLabel), [{ Done: true }]);
  });

  test('table translates booleans with yesNo', () => {
    const ex = descriptorExports({ title: 'T', columns: [{ label: 'Done' }], rows: [[true], [false]] }, OPTS);
    assertDeepEqual(ex.table(), [['Done'], ['Ja'], ['Nein']]);
    assertEqual(ex.fileName, OPTS.fileName);
  });

  test('csv fixture de', async () => {
    assertEqual(toCsvText(descriptorExports(sample(), OPTS).table(), 'de'), await fixture('sample.csv'));
  });

  test('json fixture', async () => {
    assertEqual(JSON.stringify(descriptorExports(sample(), OPTS).tree(), null, 2), await fixture('sample.json'));
  });

  test('file name strips forbidden characters', () => {
    assertEqual(exportFileName('MSA: Gage R&R', 'Var/Komp'), 'MSA Gage R&R – VarKomp');
  });

  test('file name is at most 120 characters', () => {
    assertTrue(exportFileName('x'.repeat(100), 'y'.repeat(100)).length <= 120);
  });

  test('xlsx sheet keeps numbers as numbers', () => {
    const tables = descriptorExports(sample(), OPTS).tables();
    assertDeepEqual(Object.keys(tables), [sheetName('Deskriptive Statistik')]);
    const rows = tables[sheetName('Deskriptive Statistik')];
    assertEqual(typeof rows[1][1], 'number');
    assertEqual(rows[1][1], 1234.5);
  });
});
