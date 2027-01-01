/**
 * Arbeitsblatt: Datei-Eingabe und CSV-Export der Zielform (io/import.js,
 * io/export.js). Der CSV-Text muss zeichengleich zum Export der Altform sein
 * (der gelöschten Klasse `DataGrid`); deren echte Ausgabe derselben Daten liegt
 * in `fixtures/legacy-csv-export.json`.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { ACCEPT, formatForFilename } from '../../../js/core/parser/index.js';
import { TableData } from '../../../js/core/table-data.js';
import { sheetCsv } from '../../../js/modules/worksheet/io/export.js';
import { createImportBudget } from '../../../js/core/import-limits.js';
import { IMPORT_ACCEPT, canImport, extensionOf, prepareWorksheetImport } from '../../../js/modules/worksheet/io/import.js';

/** Ein Blatt der Zielform aus Köpfen und Spaltenwerten. */
function sheetOf(heads, columns) {
  const rowCount = columns[0].length;
  return {
    columns: heads.map((hd, i) => ({ id: `c${i}`, shortName: `C${i + 1}`, name: '', format: {}, ...hd })),
    data: TableData.fromJSON({ rowCount, columns }),
  };
}

const LEGACY = await (await fetch(new URL('./fixtures/legacy-csv-export.json', import.meta.url), { cache: 'no-cache' })).json();
const SAMPLE = sheetOf(LEGACY.sample.heads, LEGACY.sample.columns);

suite('worksheet io: CSV-Export wie die Altform', () => {
  for (const [name, { heads, columns, csv }] of Object.entries(LEGACY)) {
    for (const lang of ['de', 'en']) {
      test(`zeichengleich zur Ausgabe der Altform (${name}, ${lang})`, () => {
        assertEqual(sheetCsv(sheetOf(heads, columns), lang), csv[lang]);
      });
    }
  }

  test('Form: sep-Zeile, Kopf aus Name oder Kurzname, \\r\\n ohne Schluss-Umbruch, true ohne Anführungszeichen', () => {
    const lines = sheetCsv(SAMPLE, 'de').split('\r\n');
    assertEqual(lines[0], 'sep=;');
    assertEqual(lines[1], 'Länge;Notiz;C3;Zahl');
    assertEqual(lines[2], '1,50;"a;b";true;0,30000000000000004');
    assertEqual(lines.at(-1), '-0,10;schlicht;true;');
  });

  test('ein Kopf mit Trenner oder Anführungszeichen steht in Anführungszeichen', () => {
    const sheet = sheetOf([{ name: 'a;b' }, { name: 'x"y' }], [[1], [2]]);
    assertEqual(sheetCsv(sheet, 'en').split('\r\n')[1], '"a;b";"x""y"');
  });
});

suite('worksheet io: file input', () => {
  /** Without the import worker, which only the bundled app has. */
  const readInline = async (file, _format, opts) => formatForFilename(file.name).parse(await file.arrayBuffer(), { ...opts, filename: file.name });
  const read = (name, content, textColumns) => prepareWorksheetImport(
    new File([content], name), { budget: createImportBudget({}) }, { textColumns, parse: readInline },
  );

  test('offers every format of the register', () => {
    assertEqual(IMPORT_ACCEPT, ACCEPT);
    assertDeepEqual([canImport('a.XLSX'), canImport('a.xyz'), canImport('a')], [true, false, false]);
    assertEqual(extensionOf('Messung.1.XLSX'), 'xlsx');
  });

  test('CSV: a purely numeric first row is data', async () => {
    const [sheet] = await read('a.csv', '1;2\n3;4\n');
    assertEqual(sheet.rowCount, 2);
    assertDeepEqual(sheet.columns.map((c) => [c.name, c.values]), [['', [1, 3]], ['', [2, 4]]]);
  });

  test('a column without values stays numeric', async () => {
    const [sheet] = await read('a.csv', 'A;B\n1;\n2;\n');
    assertDeepEqual([sheet.columns[1].type, sheet.columns[1].values], ['numeric', [null, null]]);
  });

  test('names the texts a type drops; taken as text nothing is lost', async () => {
    const content = 'Wert\n1\n2\n3\n4\nn/a\n';
    const [sheet] = await read('a.csv', content);
    assertDeepEqual(sheet.losses, [{ column: 0, name: 'Wert', type: 'numeric', lost: { count: 1, texts: [{ text: 'n/a', count: 1 }], more: 0 } }]);
    const [asText] = await read('a.csv', content, [{ sheet: 0, column: 0, name: 'Wert' }]);
    assertDeepEqual(asText.losses, []);
    assertDeepEqual(asText.columns[0].values, ['1', '2', '3', '4', 'n/a']);
  });

  test('names what the file holds and the sheet does not; a sheet of skipped columns only is kept', async () => {
    const [sheet] = await read('a.json', '[{"a":1},5]');
    assertDeepEqual(sheet.skipped, { rows: { unit: 'record', count: 1, at: [2] } });
    const skipped = { columns: ['Datum'] };
    const parse = async () => ({ sheets: [{ name: 'S', rowCount: 0, columns: [], skipped }, { name: 'Leer', rowCount: 0, columns: [] }] });
    const sheets = await prepareWorksheetImport(new File(['x'], 'a.mpx'), { budget: createImportBudget({}) }, { parse });
    assertDeepEqual(sheets.map((s) => [s.name, s.skipped]), [['S', skipped]]);
  });

  test('a file without data gives no sheets, a broken one throws', async () => {
    assertDeepEqual(await read('a.csv', ''), []);
    assertDeepEqual(await read('a.json', ''), []);
    let code = null;
    try { await read('a.json', '{kaputt'); } catch (e) { code = e.code; }
    assertEqual(code, 'errJsonStructure');
  });
});
