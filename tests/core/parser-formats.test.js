/**
 * Tests für die Parser in core/parser/ und das Formatregister: CSV-Byteweg
 * (Trennzeichenerkennung, deutsches Zahlenformat), Typregel in JSON, XLSX und
 * AQDEF, Formatregister, Importgrenzen und den gebündelten Worker.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../test-utils.js';
import { parseCsv } from '../../js/core/parser/csv.js';
import { parseJson } from '../../js/core/parser/json.js';
import { parseXlsx } from '../../js/core/parser/xlsx.js';
import { parseMpx } from '../../js/core/parser/mpx.js';
import { parseAqdef } from '../../js/core/parser/aqdef.js';
import { FORMATS, ACCEPT, TEXT_FORMATS, formatForFilename, parseImportFile } from '../../js/core/parser/index.js';
import { ensureXLSX } from '../../js/core/export-utils.js';
import { createImportBudget } from '../../js/core/import-limits.js';
import { readZip } from '../../js/core/parser/zip.js';
import { runImportWorker } from '../../js/core/parser/import-worker-client.js';

const buf = (s) => new TextEncoder().encode(s).buffer;

suite('Parser — parseCsv', () => {
  test('deutsches CSV bei auto: Semikolon, Dezimalkomma', async () => {
    const out = await parseCsv(buf('A;B\n1,5;2,5\n3,5;4,5\n'), { delimiter: 'auto' });
    const cols = out.sheets[0].columns;
    assertEqual(cols.length, 2);
    assertEqual(cols[0].name, 'A');
    assertEqual(cols[0].type, 'numeric');
    assertDeepEqual(cols[0].values, [1.5, 3.5]);
    assertDeepEqual(cols[1].values, [2.5, 4.5]);
  });

  test('englisches CSV mit ; im Quote-Text bleibt Komma-getrennt', async () => {
    const out = await parseCsv(buf('Name,Note\nx,"a; b; c"\ny,"d; e"\n'), {});
    const cols = out.sheets[0].columns;
    assertEqual(cols.length, 2);
    assertDeepEqual(cols[1].values, ['a; b; c', 'd; e']);
  });

  test('Tausenderpunkt mit Dezimalkomma: 1.234,5 → 1234.5', async () => {
    const out = await parseCsv(buf('Wert;X\n1.234,5;1\n2,5;2\n'), {});
    const col = out.sheets[0].columns[0];
    assertEqual(col.type, 'numeric');
    assertDeepEqual(col.values, [1234.5, 2.5]);
  });

  test('englische Dezimalpunkte bleiben numerisch', async () => {
    const out = await parseCsv(buf('A,B\n1.5,2e3\n-3.25,4\n'), {});
    const cols = out.sheets[0].columns;
    assertDeepEqual(cols[0].values, [1.5, -3.25]);
    assertDeepEqual(cols[1].values, [2000, 4]);
  });

  test('Text-Spalte bleibt Text', async () => {
    const out = await parseCsv(buf('A;B\nfoo;1\nbar;2\n'), {});
    assertEqual(out.sheets[0].columns[0].type, 'text');
  });
});

const xlsxBuf = async (rows, bookType = 'xlsx', range) => {
  const XLSX = await ensureXLSX();
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  if (range) sheet['!ref'] = range;
  XLSX.utils.book_append_sheet(wb, sheet, 'S1');
  const out = XLSX.write(wb, { type: 'array', bookType, compression: true });
  return out instanceof ArrayBuffer ? out : new Uint8Array(out).buffer;
};

suite('Parser — JSON', () => {
  test('Datumsspalte wird date', async () => {
    const out = await parseJson(buf('[{"d":"24.12.2026"},{"d":"01.01.2027"}]'), {});
    assertEqual(out.sheets[0].columns[0].type, 'date');
  });

  test('7 von 10 Zahlen: numeric, Rest null', async () => {
    const rows = [1, 2, 3, 4, 5, 6, 7, 'a', 'b', 'c'].map(v => ({ x: v }));
    const out = await parseJson(buf(JSON.stringify(rows)), {});
    const col = out.sheets[0].columns[0];
    assertEqual(col.type, 'numeric');
    assertDeepEqual(col.values, [1, 2, 3, 4, 5, 6, 7, null, null, null]);
  });

  test('6 von 10 Zahlen: text, nichts geht verloren', async () => {
    const rows = [1, 2, 3, 4, 5, 6, 'a', 'b', 'c', 'd'].map(v => ({ x: v }));
    const col = (await parseJson(buf(JSON.stringify(rows)), {})).sheets[0].columns[0];
    assertEqual(col.type, 'text');
    assertDeepEqual(col.values, ['1', '2', '3', '4', '5', '6', 'a', 'b', 'c', 'd']);
  });

  test('Währung und Prozent werden erkannt', async () => {
    const out = await parseJson(buf('[{"p":"5,00 €","q":"12 %"},{"p":"7,50 €","q":"15 %"}]'), {});
    const [p, q] = out.sheets[0].columns;
    assertEqual(p.type, 'currency');
    assertDeepEqual(p.values, [5, 7.5]);
    assertEqual(q.type, 'percent');
  });

  test('leere Spalte ist text', async () => {
    const out = await parseJson(buf('[{"a":1,"b":null},{"a":2,"b":null}]'), {});
    assertEqual(out.sheets[0].columns[1].type, 'text');
    assertDeepEqual(out.sheets[0].columns[1].values, [null, null]);
  });
});

suite('Parser — XLSX', () => {
  test('legacy parsing keeps SheetJS workbook detection for array-buffer callers', async () => {
    const xml = await xlsxBuf([['Name', 'Value'], ['A', 1]], 'xlml');
    for (const data of [xml, buf('Name,Value\nA,1\n')]) {
      const out = await parseXlsx(data, { filename: 'legacy.xls' });
      assertDeepEqual(out.sheets[0].columns.map(column => column.values), [['A'], [1]]);
    }
  });

  test('7 Zahlen und 3 Texte: numeric', async () => {
    const rows = [['x'], [1], [2], [3], [4], [5], [6], [7], ['a'], ['b'], ['c']];
    const out = await parseXlsx(await xlsxBuf(rows), {});
    const col = out.sheets[0].columns[0];
    assertEqual(col.type, 'numeric');
    assertDeepEqual(col.values, [1, 2, 3, 4, 5, 6, 7, null, null, null]);
  });

  test('Zahlenzellen und Textzellen, Kopfzeile abschaltbar', async () => {
    const out = await parseXlsx(await xlsxBuf([['A', 'B'], [1.5, 'x'], [2.5, 'y']]), { hasHeader: false });
    const cols = out.sheets[0].columns;
    assertEqual(out.sheets[0].rowCount, 3);
    assertEqual(cols[1].type, 'text');
  });
});

/** ZIP ohne Kompression (Methode 0); die Prüfsumme liest der Leser nicht. */
function storedZip(files) {
  const enc = new TextEncoder();
  const chunks = [];
  const cd = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const nm = enc.encode(name);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, data.length, true);
    lh.setUint16(26, nm.length, true);
    chunks.push(new Uint8Array(lh.buffer), nm, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint32(20, data.length, true);
    ch.setUint32(24, data.length, true);
    ch.setUint16(28, nm.length, true);
    ch.setUint32(42, offset, true);
    cd.push(new Uint8Array(ch.buffer), nm);
    offset += 30 + nm.length + data.length;
  }
  const cdSize = cd.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...cd, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out.buffer;
}

async function expectLimit(run, metric, actual) {
  let error;
  try { await run(); } catch (caught) { error = caught; }
  assertEqual(error?.code, 'limitExceeded');
  assertEqual(error?.params?.metric, metric);
  assertEqual(error?.params?.actual, actual);
}

suite('Parser — ZIP limits', () => {
  test('stored entry counts its actual bytes even without collecting', async () => {
    const archive = storedZip({ 'sheet.xml': Uint8Array.of(1, 2, 3, 4) });
    await expectLimit(() => readZip(archive, {
      budget: createImportBudget({ entryBytes: 3 }), collect: false,
    }), 'entryBytes', 4);
  });

  test('inflation checks chunks instead of trusting the declared size', async () => {
    const archive = storedZip({ 'sheet.xml': Uint8Array.of(1, 2, 3, 4) });
    const view = new DataView(archive);
    view.setUint16(8, 8, true);
    view.setUint16(view.getUint32(archive.byteLength - 6, true) + 10, 8, true);
    const inflate = globalThis.DecompressionStream;
    try {
      globalThis.DecompressionStream = /** @type {any} */ (function () {
        return new TransformStream({
          transform(chunk, controller) {
            controller.enqueue(Uint8Array.of(1, 2, 3));
            controller.enqueue(Uint8Array.of(4, 5, 6));
          },
        });
      });
      await expectLimit(() => readZip(archive, {
        budget: createImportBudget({ entryBytes: 4 }),
      }), 'entryBytes', 6);
    } finally {
      globalThis.DecompressionStream = inflate;
    }
  });

  test('cumulative expanded budget counts two individually allowed entries', async () => {
    const bytes = Uint8Array.of(1, 2, 3, 4);
    const archive = storedZip({ 'one.xml': bytes, 'two.xml': bytes });
    await expectLimit(() => readZip(archive, {
      budget: createImportBudget({ entryBytes: 4, expandedBytes: 7 }), collect: false,
    }), 'expandedBytes', 8);
  });

  test('verification retains no entry bytes and rejects an incorrect stored size', async () => {
    const archive = storedZip({ 'sheet.xml': Uint8Array.of(1, 2, 3, 4) });
    assertEqual((await readZip(archive, {
      budget: createImportBudget({ entryBytes: 4, expandedBytes: 4 }), collect: false,
    })).size, 0);
    const view = new DataView(archive);
    view.setUint32(22, 4000, true);
    view.setUint32(view.getUint32(archive.byteLength - 6, true) + 24, 4000, true);
    let error;
    try { await readZip(archive); } catch (caught) { error = caught; }
    assertEqual(error?.message, 'zip: uncompressed size mismatch');
  });
});

const utf16Blob = (cells) => {
  const u = new Uint16Array(1 + cells.reduce((n, c) => n + c.length + 1, 0));
  let p = 0;
  u[p++] = 0xfeff;
  for (const c of cells) { for (const ch of c) u[p++] = ch.charCodeAt(0); u[p++] = 0; }
  return new Uint8Array(u.buffer);
};

suite('Parser — MPX', () => {
  test('Textspalte mit Zahlenwerten behält den Typ aus der Datei', async () => {
    const sheet = { Data: { Name: 'Blatt', Columns: [{ WorksheetVarBody: {
      Name: 'Charge',
      VarData: { VarDataBody: { CellCt: 3, HasTextData: true, TextData: '/blobs/blob1?size=3' } },
    } }] } };
    const zip = storedZip({
      'sheets/1/sheet.json': new TextEncoder().encode(JSON.stringify(sheet)),
      'blobs/blob1': utf16Blob(['1', '2', '3']),
    });
    const col = (await parseMpx(zip)).sheets[0].columns[0];
    assertEqual(col.type, 'text');
    assertDeepEqual(col.values, ['1', '2', '3']);
  });

  test('textColumns takes a number column as text, only under its name', async () => {
    const sheet = { Data: { Name: 'Blatt', Columns: [{ WorksheetVarBody: {
      Name: 'Wert',
      VarData: { VarDataBody: { CellCt: 2, HasNumericData: true, NumericData: '/blobs/blob1?size=2' } },
    } }] } };
    const zip = () => storedZip({
      'sheets/1/sheet.json': new TextEncoder().encode(JSON.stringify(sheet)),
      'blobs/blob1': new Uint8Array(new Float64Array([1.5, 2]).buffer),
    });
    const read = async (name) => {
      const [c] = (await parseMpx(zip(), { textColumns: [{ sheet: 0, column: 0, name }] })).sheets[0].columns;
      return [c.type, c.detected, c.values];
    };
    assertDeepEqual(await read('Wert'), ['text', 'numeric', ['1.5', '2']]);
    assertDeepEqual(await read('Anderer'), ['numeric', undefined, [1.5, 2]]);
  });

  /** The sheets of a file with these columns, given as `[name, body of the data, format]`. */
  const readColumns = async (...columns) => (await parseMpx(storedZip({
    'sheets/1/sheet.json': new TextEncoder().encode(JSON.stringify({ Data: { Name: 'Blatt', Columns: columns.map(([Name, VarDataBody, Format]) => (
      { WorksheetVarBody: { Name, Format, VarData: { VarDataBody } } })) } })),
    'blobs/blob1': new Uint8Array(new Float64Array([1.5, 2]).buffer),
  }))).sheets;
  const NUMBERS = { CellCt: 2, HasNumericData: true, NumericData: '/blobs/blob1?size=2' };

  // Shape and numbers as in ShippingData.MWX of the Minitab Data Set Library:
  // 45720.356944444444 is the order of 2025-03-04, 8:34.
  const MISSING = 1.23456e+30;
  const DATE = { Key: 2, Value: { ClassId: 19 } };
  const inline = (NumericData) => ({ CellCt: NumericData.length, HasNumericData: true, NumericData, HasTextData: false });
  const typed = async (...columns) => (await readColumns(...columns))[0].columns.map(c => [c.type, c.values]);

  test('reads numbers and texts that stand in the sheet itself', async () => {
    assertDeepEqual(await typed(
      ['Days', inline([4.28264, MISSING, 3.5]), { Key: 1 }],
      ['Status', { CellCt: 3, HasNumericData: false, HasTextData: true, TextData: ['On time', '', 'Late'] }, { Key: 3 }],
    ), [['numeric', [4.28264, null, 3.5]], ['text', ['On time', null, 'Late']]]);
  });

  test('reads date columns, from the sheet and from a blob', async () => {
    assertDeepEqual(await typed(['Date', inline([45755, MISSING, 40210]), DATE]), [['date', ['2025-04-08', null, '2010-02-01']]]);
    const day = new Uint8Array(new Float64Array([45691, MISSING]).buffer);
    const sheet = { Data: { Columns: [{ WorksheetVarBody: { Name: 'D', Format: DATE, VarData: { VarDataBody: {
      CellCt: 2, HasNumericData: true, NumericData: '/blobs/blob1?size=2' } } } }, { WorksheetVarBody: { Name: 'N', VarData: { VarDataBody: inline([1, 2]) } } }] } };
    const { sheets } = await parseMpx(storedZip({ 'sheets/1/sheet.json': new TextEncoder().encode(JSON.stringify(sheet)), 'blobs/blob1': day }));
    assertDeepEqual(sheets[0].columns[0].values, ['2025-02-03', null]);
  });

  test('a column of times is a time, one of date and time is text as from Excel', async () => {
    assertDeepEqual(await typed(
      ['Time', inline([0.25, 0.356944444444]), DATE],
      ['Order', inline([45720.356944444444, 45720]), DATE],
    ), [['time', ['06:00:00', '08:34:00']], ['text', ['2025-03-04 08:34:00', '2025-03-04']]]);
  });

  test('a date format on numbers no date can name leaves the numbers', async () => {
    assertDeepEqual(await typed(['D', inline([1e12, 1]), DATE]), [['numeric', [1e12, 1]]]);
  });

  test('a date column can be taken as text', async () => {
    const [sheet] = (await parseMpx(storedZip({ 'sheets/1/sheet.json': new TextEncoder().encode(JSON.stringify(
      { Data: { Columns: [{ WorksheetVarBody: { Name: 'D', Format: DATE, VarData: { VarDataBody: inline([45755]) } } }] } })) }),
    { textColumns: [{ sheet: 0, column: 0, name: 'D' }] })).sheets;
    assertDeepEqual(sheet.columns.map(c => [c.type, c.detected, c.values]), [['text', 'date', ['2025-04-08']]]);
  });

  test('names a column of unknown type and keeps the others', async () => {
    const [sheet] = await readColumns(['Datum', { CellCt: 2 }], ['Wert', NUMBERS], ['', { CellCt: 2 }]);
    assertDeepEqual(sheet.columns.map(c => c.name), ['Wert']);
    assertDeepEqual(sheet.skipped, { columns: ['Datum', 'C3'] });
  });

  test('a column without cells is no loss', async () => {
    const [sheet] = await readColumns(['Leer', { CellCt: 0 }], ['Wert', NUMBERS]);
    assertEqual('skipped' in sheet, false);
  });

  test('a sheet of unknown columns only stays, so that it can be named', async () => {
    const [sheet] = await readColumns(['Datum', { CellCt: 2 }]);
    assertDeepEqual([sheet.columns, sheet.rowCount, sheet.skipped], [[], 0, { columns: ['Datum'] }]);
  });
});

suite('Parser — AQDEF', () => {
  test('Merkmalswerte bleiben numerisch', async () => {
    const txt = 'K0100 1\nK2002/1 Länge\nK0001/1 1,5\nK0001/1 2,5\nK0001/1 3,5\n';
    const out = await parseAqdef(buf(txt), { encoding: 'utf-8' });
    const col = out.sheets[0].columns[0];
    assertEqual(col.type, 'numeric');
    assertDeepEqual(col.values, [1.5, 2.5, 3.5]);
  });
});

suite('Parser — Formatregister', () => {
  test('Reihenfolge der Kennungen', () => {
    assertDeepEqual(FORMATS.map(f => f.id), ['mpx', 'csv', 'xlsx', 'json', 'aqdef']);
  });

  test('formatForFilename: Endung ohne Rücksicht auf Groß-/Kleinschreibung', () => {
    assertEqual(formatForFilename('x.DFQ').id, 'aqdef');
    assertEqual(formatForFilename('daten.tsv').id, 'csv');
    assertEqual(formatForFilename('a.b.JSONL').id, 'json');
    assertEqual(formatForFilename('x.pdf'), null);
    assertEqual(formatForFilename('ohne'), null);
  });

  test('ACCEPT enthält alle 14 Endungen', () => {
    const exts = ACCEPT.split(',');
    assertEqual(exts.length, 14);
    assertDeepEqual(exts, ['.mpx', '.csv', '.tsv', '.txt', '.xlsx', '.xlsm', '.xls', '.ods',
      '.json', '.ndjson', '.jsonl', '.dfq', '.dfd', '.dfx']);
    assert(exts.includes('.dfq'));
  });

  test('TEXT_FORMATS', () => {
    assertDeepEqual(TEXT_FORMATS, ['csv', 'json']);
  });

  test('Optionsschemata', () => {
    const get = (id) => FORMATS.find(f => f.id === id).options;
    assertEqual(get('xlsx').shape.hasHeader.default, true);
    assertEqual(get('aqdef').shape.encoding.default, 'windows-1252');
    assertEqual(get('csv').shape.delimiter.default, 'auto');
    assertEqual(get('json'), null);
    assertEqual(get('mpx'), null);
  });
});

suite('Parser — detectTypes', () => {
  // Mostly numbers and one text: type detection drops the text.
  const rows = [['Antwort'], [1], [2], [5], ['keine Angabe']];
  /** @type {Array<[string, (opts: object) => Promise<any>, any[]]>} */
  const cases = [
    ['CSV', async (opts) => parseCsv(buf(rows.map((r) => r.join(';')).join('\n')), opts), ['1', '2', '5', 'keine Angabe']],
    ['XLSX', async (opts) => parseXlsx(await xlsxBuf(rows), opts), [1, 2, 5, 'keine Angabe']],
  ];
  for (const [name, parse, cells] of cases) {
    test(`${name}: without the option as before, with false the cells stay`, async () => {
      const [before] = (await parse({})).sheets[0].columns;
      assertDeepEqual([before.name, before.type, before.values], ['Antwort', 'numeric', [1, 2, 5, null]]);
      assertDeepEqual((await parse({ detectTypes: true })).sheets[0].columns, [before]);
      const [raw] = (await parse({ detectTypes: false })).sheets[0].columns;
      assertDeepEqual([raw.name, raw.type, raw.values], ['Antwort', 'text', cells]);
    });
  }
});

suite('Parser — texts that do not fit the type of their column', () => {
  const cells = [1, 2, 3, 4, 5, 'keine Angabe'];
  /** @type {Array<[string, (opts?: object) => Promise<any>]>} */
  const cases = [
    ['CSV', async (opts) => parseCsv(buf(['Wert', ...cells].join('\n')), opts)],
    ['XLSX', async (opts) => parseXlsx(await xlsxBuf([['Wert'], ...cells.map((c) => [c])]), opts)],
    ['JSON', async (opts) => parseJson(buf(JSON.stringify(cells.map((Wert) => ({ Wert })))), opts)],
    ['AQDEF', async (opts) => parseAqdef(buf(['K0100 1', 'K2002/1 Wert', ...cells.map((c) => `K0001/1 ${c}`)].join('\n')), opts)],
  ];
  const lost = { count: 1, texts: [{ text: 'keine Angabe', count: 1 }], more: 0 };
  for (const [name, parse] of cases) {
    test(`${name}: counted, and kept when the column is taken as text`, async () => {
      const [col] = (await parse()).sheets[0].columns;
      assertDeepEqual([col.name, col.type, col.values, col.lost], ['Wert', 'numeric', [1, 2, 3, 4, 5, null], lost]);
      const [text] = (await parse({ textColumns: [{ sheet: 0, column: 0, name: 'Wert' }] })).sheets[0].columns;
      assertDeepEqual([text.type, text.values, text.detected, text.lost], ['text', cells.map(String), 'numeric', lost]);
    });
    test(`${name}: a choice for another column does not apply`, async () => {
      for (const textColumns of [[{ sheet: 0, column: 0, name: 'Andere' }], [{ sheet: 1, column: 0, name: 'Wert' }], [{ sheet: 0, column: 1, name: 'Wert' }]]) {
        assertEqual((await parse({ textColumns })).sheets[0].columns[0].type, 'numeric');
      }
    });
  }
});


suite('Parser — buffered file structure limits', () => {
  test('file size is rejected before opening a worker or reading', async () => {
    const file = new File(['[{}]'], 'data.json');
    await expectLimit(() => parseImportFile(file, 'json', {}, {
      budget: createImportBudget({ fileBytes: 3 }),
    }), 'fileBytes', 4);
  });

  test('the file entry delegates TSV to the streaming CSV parser', async () => {
    const file = new File(['A\tB\n1\t2\n'], 'data.tsv');
    const result = await parseImportFile(file, formatForFilename(file.name), {}, {
      budget: createImportBudget({ rows: 1, columns: 2, cells: 2 }),
    });
    assertDeepEqual(result.sheets[0].columns.map(c => c.values), [[1], [2]]);
  });

  test('sparse JSON records and unequal columns count padding', async () => {
    for (const data of ['[{"A":1},{"B":2}]', '{"A":[1,2],"B":[3]}']) {
      await expectLimit(() => parseJson(buf(data), {}, {
        budget: createImportBudget({ cells: 3 }),
      }), 'cells', 4);
    }
  });

  test('NDJSON depth and serialized JSON cell length are checked', async () => {
    await expectLimit(() => parseJson(buf('{"value":{"deep":1}}\n'), { filename: 'data.jsonl' }, {
      budget: createImportBudget({ depth: 2 }),
    }), 'depth', 3);
    await expectLimit(() => parseJson(buf('[{"x":{"y":1}}]'), {}, {
      budget: createImportBudget({ fieldChars: 6 }),
    }), 'fieldChars', 7);
  });

  test('a serialized JSON cell is sized before JSON.stringify allocates it', async () => {
    const source = '[{"x":["a","b"]}]';
    const original = JSON.stringify;
    try {
      JSON.stringify = (value, ...args) => {
        if (Array.isArray(value) && value[0] === 'a') throw new Error('serializing rejected cell');
        return original(value, ...args);
      };
      await expectLimit(() => parseJson(buf(source), {}, {
        budget: createImportBudget({ fieldChars: 8 }),
      }), 'fieldChars', 9);
    } finally {
      JSON.stringify = original;
    }
  });

  test('AQDEF preserves verbose empty measurements and compact missing values', async () => {
    const file = 'K0100 2\nK0001/1 \nK0002/1 \nK0001/2 4\n2;\n';
    const { sheets } = await parseAqdef(buf(file), { detectTypes: false });
    assertDeepEqual(sheets[0].columns.map(column => column.values), [['', '', 2], [4, null, null]]);
  });

  test('AQDEF checks the padded rectangle and cell text', async () => {
    const text = 'K2002/1 A\nK2002/2 B\nK0001/1 1\nK0001/1 2\nK0001/2 10';
    await expectLimit(() => parseAqdef(buf(text), {}, { budget: createImportBudget({ cells: 3 }) }), 'cells', 4);
    await expectLimit(() => parseAqdef(buf(text), {}, { budget: createImportBudget({ fieldChars: 1 }) }), 'fieldChars', 2);
  });

  test('SheetJS checks the sparse sheet rectangle before copying it', async () => {
    const workbook = await xlsxBuf([['A'], [1]], 'xlsx', 'A1:C3');
    await expectLimit(() => parseXlsx(workbook, {}, { budget: createImportBudget({ cells: 8 }) }), 'cells', 9);
  });

  test('follows the OOXML content-type manifest to a nonstandard workbook part', async () => {
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const parts = await readZip(await xlsxBuf([['A'], [1]]));
    parts.set('xl/alternate.xml', parts.get('xl/workbook.xml'));
    parts.set('xl/_rels/alternate.xml.rels', parts.get('xl/_rels/workbook.xml.rels'));
    parts.delete('xl/workbook.xml');
    parts.delete('xl/_rels/workbook.xml.rels');
    for (const part of ['[Content_Types].xml', '_rels/.rels']) {
      const updated = decoder.decode(parts.get(part)).replaceAll('xl/workbook.xml', 'xl/alternate.xml');
      parts.set(part, encoder.encode(updated));
    }
    const result = await parseXlsx(storedZip(Object.fromEntries(parts)), { filename: 'alternate.xlsx' }, { budget: createImportBudget({}) });
    assertDeepEqual(result.sheets[0].columns[0].values, [1]);
  });

  test('rejects non-relative spreadsheet part aliases', async () => {
    for (const path of ['Root Entry/content.xml', '/content.xml', 'META-INF\\manifest.xml']) {
      const archive = storedZip({ [path]: Uint8Array.of(1) });
      let error;
      try { await parseXlsx(archive, { filename: 'alias.ods' }, { budget: createImportBudget({}) }); } catch (caught) { error = caught; }
      assertEqual(error?.code, 'errXlsxParse');
      assert(error?.message.includes('Ambiguous spreadsheet package path'));
    }
  });

  test('rejects ambiguous duplicate names in a spreadsheet package', async () => {
    const archive = storedZip({ 'META-INF/manifest.xml': Uint8Array.of(),
      'content.xml': Uint8Array.of(1), 'CONTENT.XML': Uint8Array.of(2) });
    let error;
    try { await parseXlsx(archive, { filename: 'duplicate.ods' }, { budget: createImportBudget({}) }); } catch (caught) { error = caught; }
    assertEqual(error?.code, 'errXlsxParse');
    assert(error?.message.includes('Duplicate spreadsheet package part'));
  });

  test('MPX checks declared cell padding before reading a blob', async () => {
    const sheet = { Data: { Columns: [{ WorksheetVarBody: {
      VarData: { VarDataBody: { CellCt: 10, HasNumericData: true, NumericData: '/blobs/missing' } },
    } }] } };
    const zip = storedZip({ 'sheets/1/sheet.json': new TextEncoder().encode(JSON.stringify(sheet)) });
    await expectLimit(() => parseMpx(zip, {}, { budget: createImportBudget({ cells: 9 }) }), 'cells', 10);
  });
});

if (typeof window !== 'undefined') suite('Parser — bundled import worker', () => {
  let workerUrl;
  async function openWorker() {
    if (!workerUrl) {
      const app = new URL('../', location.href);
      const html = await (await fetch(app)).text();
      const name = html.match(/js\/chunks\/import-worker-[A-Z0-9]+\.min\.js/)?.[0];
      assert(name, 'the built shell lists the import worker');
      workerUrl = new URL(name, app);
    }
    return new Worker(workerUrl);
  }
  async function load(data, format, filename, profile = {}, options = {}) {
    const file = new File([data], filename);
    return runImportWorker(await openWorker(), { file, format, opts: { filename, ...options }, profile });
  }

  for (const format of ['xlsx', 'xlsm', 'xls', 'ods']) {
    test(`reads a native ${format} workbook`, async () => {
      const data = await xlsxBuf([['Name', 'Value'], ['A', 1], ['B', 2]], format);
      const result = await load(data, 'xlsx', `fixture.${format}`);
      assertDeepEqual(result.sheets[0].columns.map(c => c.values), [['A', 'B'], [1, 2]]);
    });
  }

  test('reads SpreadsheetML 2003 XLS, including UTF-8 and UTF-16LE BOMs', async () => {
    const data = await xlsxBuf([['Name', 'Value'], ['Größe', 1]], 'xlml');
    const xml = new TextDecoder().decode(data);
    const text16 = xml.replace('encoding="UTF-8"', 'encoding="UTF-16"');
    const utf16 = new DataView(new ArrayBuffer((text16.length + 1) * 2));
    utf16.setUint16(0, 0xfeff, true);
    for (let i = 0; i < text16.length; i++) utf16.setUint16((i + 1) * 2, text16.charCodeAt(i), true);
    for (const bytes of [data, buf(`\ufeff${xml}`), utf16.buffer]) {
      const profile = { fileBytes: bytes.byteLength, rows: 2, columns: 2, cells: 4, fieldChars: 5 };
      const result = await load(bytes, 'xlsx', 'native.xls', profile);
      assertDeepEqual(result.sheets[0].columns.map(c => c.values), [['Größe'], [1]]);
    }
  });

  test('checks SpreadsheetML XLS byte, padded shape and field limits', async () => {
    const bytes = await xlsxBuf([['Name', 'Value'], ['A', null, 1]], 'xlml');
    const cases = { fileBytes: bytes.byteLength, rows: 2, columns: 3, cells: 6, fieldChars: 5 };
    for (const [metric, actual] of Object.entries(cases)) {
      await expectLimit(() => load(bytes, 'xlsx', 'sparse.xls', { [metric]: actual - 1 }), metric, actual);
    }
    const result = await load(bytes, 'xlsx', 'sparse.xls', cases);
    assertDeepEqual(result.sheets[0].columns[2].values, [1]);
  });

  test('checks SpreadsheetML column formatting spans before SheetJS expands them', async () => {
    const workbook = await xlsxBuf([['Name', 'Value'], ['A', 1]], 'xlml');
    const xml = new TextDecoder().decode(workbook);
    const withStyles = buf(xml.replace(/(<Table[^>]*>)/,
      '$1<Column ss:Index="3" ss:Span="2" ss:Width="65"/>'));
    await expectLimit(() => load(withStyles, 'xlsx', 'styled.xls', { columns: 4 }), 'columns', 5);
    const result = await load(withStyles, 'xlsx', 'styled.xls', { columns: 5 });
    assertDeepEqual(result.sheets[0].columns.map(c => c.values), [['A'], [1]]);
  });

  test('SpreadsheetML column notes do not change the formatting span', async () => {
    const workbook = await xlsxBuf([['Name', 'Value'], ['A', 1]], 'xlml');
    const xml = new TextDecoder().decode(workbook);
    const column = `<Column ss:Index="3" ss:Span="2" ss:Width="65"
      xmlns:review="urn:example:review" review:Note="Template uses ss:Span='3' for grouped headers"/>`;
    const annotated = buf(xml.replace(/(<Table[^>]*>)/, `$1${column}`));
    await expectLimit(() => load(annotated, 'xlsx', 'annotated.xls', { columns: 4 }), 'columns', 5);
    const result = await load(annotated, 'xlsx', 'annotated.xls', { columns: 5 });
    assertDeepEqual(result.sheets[0].columns.map(c => c.values), [['A'], [1]]);
  });

  test('recognizes raw BIFF as well as compound binary XLS', async () => {
    const bytes = await xlsxBuf([['Name', 'Value'], ['A', 1]], 'biff2');
    const result = await load(bytes, 'xlsx', 'raw.xls', { rows: 2, columns: 2, cells: 4 });
    assertDeepEqual(result.sheets[0].columns.map(c => c.values), [['A'], [1]]);
  });

  test('rejects foreign XML and other text disguised as XLS', async () => {
    const native = await xlsxBuf([['Name'], ['A']], 'xlml');
    const xml = new TextDecoder().decode(native);
    for (const [bytes, filename] of [
      [buf(xml.replaceAll('urn:schemas-microsoft-com:office:spreadsheet', 'urn:other')), 'foreign.xls'],
      [buf('<html><table><tr><td>A</td></tr></table></html>'), 'html.xls'],
      [buf('A,B\n1,2'), 'text.xls'],
      [native, 'renamed.xlsx'],
    ]) {
      let error;
      try { await load(bytes, 'xlsx', filename); } catch (caught) { error = caught; }
      assertEqual(error?.code, 'errXlsxParse');
    }
  });

  test('rejects renamed text and ZIPs without workbook parts', async () => {
    const fixtures = [buf('A,B\n1,2'), storedZip({ 'other.xml': Uint8Array.of(1) })];
    for (const data of fixtures) {
      let error;
      try { await load(data, 'xlsx', 'bad.xlsx'); } catch (caught) { error = caught; }
      assertEqual(error?.code, 'errXlsxParse');
    }
  });

  for (const ext of ['json', 'ndjson', 'jsonl', 'dfq', 'dfd', 'dfx']) {
    test(`reads tabular ${ext}`, async () => {
      const json = ext.includes('json');
      const lines = '{"Value":1}\n{"Value":2}';
      const data = json ? (ext === 'json' ? '[{"Value":1},{"Value":2}]' : lines)
        : 'K0100 1\nK2002/1 Value\nK0001/1 1\nK0001/1 2';
      const result = await load(data, json ? 'json' : 'aqdef', `fixture.${ext}`);
      assertDeepEqual(result.sheets[0].columns[0].values, [1, 2]);
    });
  }

  test('reads modern and all three legacy MPX shapes in the worker', async () => {
    const enc = new TextEncoder();
    const json = { Data: { Columns: [{ WorksheetVarBody: {
      VarData: { VarDataBody: { CellCt: 1, HasTextData: true, TextData: '/blobs/blob1' } },
    } }] } };
    const modern = await load(storedZip({
      'sheets/1/sheet.json': enc.encode(JSON.stringify(json)), 'blobs/blob1': utf16Blob(['A & B']),
    }), 'mpx', 'fixture.mpx');
    assertDeepEqual(modern.sheets[0].columns[0].values, ['A & B']);
    const cases = [
      '<Column Name="Data"><Value>A &amp; B</Value></Column>',
      '<row><c><v>A &amp; B</v></c></row>',
      '<Cell RowIndex="0" ColumnIndex="0">A &amp; B</Cell>',
    ];
    for (const body of cases) {
      const archive = storedZip({ 'first.xml': enc.encode('<broken>'),
        'sheet.xml': enc.encode(`<Worksheet Name="Legacy">${body}</Worksheet>`) });
      const out = await load(archive, 'mpx', 'fixture.mpx');
      assertEqual(out.sheets[0].name, 'Legacy');
      assertDeepEqual(out.sheets[0].columns[0].values, ['A & B']);
    }
  });

  test('counts MPX XML cells across column and row layouts', async () => {
    const encode = (xml) => new TextEncoder().encode(`<Worksheet>${xml}</Worksheet>`);
    const archive = storedZip({
      'first.xml': encode('<Column><Value>1</Value><Value>2</Value></Column>'),
      'second.xml': encode('<row><c>3</c></row><row><c>4</c></row>'),
    });
    await expectLimit(() => load(archive, 'mpx', 'data.mpx', { cells: 3 }), 'cells', 4);
    assertEqual((await load(archive, 'mpx', 'data.mpx', { cells: 4 })).sheets.length, 2);
  });

  function odsArchive(rows, encode = (xml) => new TextEncoder().encode(xml)) {
    const xml = `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
      xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:custom="urn:custom">
      <office:body><office:spreadsheet><table:table table:name="S1">${rows}
      </table:table></office:spreadsheet></office:body></office:document-content>`;
    return storedZip({ 'META-INF/manifest.xml': Uint8Array.of(), 'content.xml': encode(xml),
      'styles.xml': new TextEncoder().encode('<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"/>') });
  }

  test('ODS follows SheetJS repeat aliases and accepts blank tails', async () => {
    const rows = `<table:table-row custom:NUMBER-ROWS-REPEATED="2">
      <table:table-cell custom:NUMBER-COLUMNS-REPEATED="2" office:value-type="float" office:value="1"></table:table-cell>
      </table:table-row><table:table-row table:number-rows-repeated="9">
      <table:table-cell table:number-columns-repeated="7"/></table:table-row>`;
    const archive = odsArchive(rows);
    await expectLimit(() => load(archive, 'xlsx', 'repeat.ods', { cells: 3 }), 'cells', 4);
    const { sheets } = await load(archive, 'xlsx', 'repeat.ods', { rows: 2, columns: 2, cells: 4 }, { hasHeader: false });
    // SheetJS copies two cells per row internally, but its public range ends
    // at the last explicitly positioned cell.
    assertDeepEqual(sheets[0].columns.map(col => col.values), [[1, 1]]);
  });

  test('ODS counts expanded paragraph text and newlines before SheetJS reads it', async () => {
    const archive = odsArchive(`<table:table-row><table:table-cell office:value-type="string">
      <text:p>A<text:s text:c="3"/>B</text:p><text:p>C</text:p></table:table-cell></table:table-row>`);
    await expectLimit(() => load(archive, 'xlsx', 'text.ods', { fieldChars: 6 }), 'fieldChars', 7);
    const { sheets } = await load(archive, 'xlsx', 'text.ods', { fieldChars: 7 }, { hasHeader: false });
    assertDeepEqual(sheets[0].columns[0].values, ['A   B\nC']);
  });

  test('ODS line-break spellings match SheetJS at the inclusive field limit', async () => {
    for (const [markup, expected] of [['<text:line-break/>', 'A\nBC'], ['<text:line-break />', 'ABC']]) {
      const archive = odsArchive(`<table:table-row><table:table-cell office:value-type="string">
        <text:p>A${markup}BC</text:p></table:table-cell></table:table-row>`);
      const { sheets } = await load(archive, 'xlsx', 'text.ods', { fieldChars: expected.length }, { hasHeader: false });
      assertDeepEqual(sheets[0].columns[0].values, [expected]);
      await expectLimit(() => load(archive, 'xlsx', 'text.ods', {
        fieldChars: expected.length - 1,
      }), 'fieldChars', expected.length);
    }
  });

  test('ODS preflight accepts BOM-marked UTF-16 content in both byte orders', async () => {
    const rows = `<table:table-row><table:table-cell office:value-type="float" office:value="5"></table:table-cell></table:table-row>`;
    for (const littleEndian of [true, false]) {
      const archive = odsArchive(rows, (xml) => {
        const bytes = new Uint8Array((xml.length + 1) * 2);
        const view = new DataView(bytes.buffer);
        view.setUint16(0, 0xfeff, littleEndian);
        for (let i = 0; i < xml.length; i++) view.setUint16(2 + i * 2, xml.charCodeAt(i), littleEndian);
        return bytes;
      });
      const { sheets } = await load(archive, 'xlsx', 'wide-chars.ods', { cells: 1 }, { hasHeader: false });
      assertDeepEqual(sheets[0].columns[0].values, [5]);
    }
  });

  test('checks repeated ODS cells before SheetJS materializes them', async () => {
    const xml = `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0">
      <office:body><office:spreadsheet><table:table table:name="S1">
      <table:table-row table:number-rows-repeated="8">
      <table:table-cell table:number-columns-repeated="3" office:value-type="float" office:value="1"></table:table-cell>
      </table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
    const archive = storedZip({ 'META-INF/manifest.xml': Uint8Array.of(), 'content.xml': new TextEncoder().encode(xml) });
    await expectLimit(() => load(archive, 'xlsx', 'data.ods', { cells: 23 }), 'cells', 24);
  });

  test('legacy MPX cannot read external entities', async () => {
    const xml = '<!DOCTYPE Worksheet [<!ENTITY remote SYSTEM "https://example.invalid/xml">]>'
      + '<Worksheet><Column><Value>&remote;</Value></Column></Worksheet>';
    let error;
    try { await load(storedZip({ 'sheet.xml': new TextEncoder().encode(xml) }), 'mpx', 'fixture.mpx'); }
    catch (caught) { error = caught; }
    assertEqual(error?.code, 'errMpxStructure');
  });

  test('reports actual archive limits through the worker', async () => {
    const data = storedZip({ 'sheet.xml': Uint8Array.of(1, 2, 3, 4) });
    await expectLimit(() => load(data, 'xlsx', 'data.xlsx', { expandedBytes: 3 }), 'expandedBytes', 4);
  });

  test('reports progress and terminates the worker after cancellation', async () => {
    const file = new File(['[{"A":1}]'], 'data.json');
    const controller = new AbortController();
    const worker = await openWorker();
    const terminate = worker.terminate.bind(worker);
    let terminated = false;
    worker.terminate = () => { terminated = true; terminate(); };
    let progress;
    let error;
    try {
      await runImportWorker(worker, { file, format: 'json', opts: {}, profile: {} }, {
        signal: controller.signal,
        onProgress: (value) => { progress = value; controller.abort(); },
      });
    } catch (caught) { error = caught; }
    assertDeepEqual(progress, { readBytes: file.size, totalBytes: file.size });
    assertEqual(error?.code, 'cancelled');
    assert(terminated);
  });
});
