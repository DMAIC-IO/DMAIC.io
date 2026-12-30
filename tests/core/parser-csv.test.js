/**
 * Tests für den zentralen CSV-Parser (core/parser/csv.js). DOM-frei.
 * Die Datensatzfälle waren vorab gegen die frühere Satzzerlegung des Grids
 * gemessen; erwartet ist ihr Ergebnis.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { createImportBudget } from '../../js/core/import-limits.js';
import {
  parseCsvText, parseCsv, parseCsvFile, readCsvRecords, detectDelimiter, stripSepLine, CSV_PRESETS, CSV_OPTIONS,
} from '../../js/core/parser/csv.js';

const cases = [
  ["Anführungszeichen mit Trennzeichen", "A,B\n\"x,y\",2\n3,4", ",", [["A","B"],["x,y","2"],["3","4"]]],
  ["\"\" als Anführungszeichen", "A,B\n\"x \"\"y\"\"\",1\n2,3", ",", [["A","B"],["x \"y\"","1"],["2","3"]]],
  ["Umbruch im Feld", "A;B\n\"Zeile 1\nZeile 2\";2\n", ";", [["A","B"],["Zeile 1\nZeile 2","2"]]],
  ["sep=-Zeile", "sep=;\r\na;b\r\n1,5;2\r\n", ";", [["a","b"],["1,5","2"]]],
  ["BOM", "﻿A\n\n  \n1\n", ",", [["A"],["1"]]],
  ["leere und Leerzeichen-Zeilen", "A,B\n\n   \n1,2\n\n", ",", [["A","B"],["1","2"]]],
  ["Zeile aus Trennzeichen bleibt erhalten", "A,B\n,\n1,2", ",", [["A","B"],["",""],["1","2"]]],
  ["ungleich lange Zeilen", "A,B,C\n1\n2,3\n4,5,6,7", ",", [["A","B","C"],["1"],["2","3"],["4","5","6","7"]]],
  ["Semikolon", "a;b\n1;2", ";", [["a","b"],["1","2"]]],
  ["Tab", "a\tb\n1\t2", "\t", [["a","b"],["1","2"]]],
  ["Pipe", "a|b\n1|2", "|", [["a","b"],["1","2"]]],
  ["12\" Rohr", "A;B\n12\" Rohr;3\nx;4", ";", [["A","B"],["12\" Rohr","3"],["x","4"]]],
  ["nur \\r", "A,B\r1,2\r3,4", ",", [["A","B"],["1","2"],["3","4"]]],
  ["Trennzeichen am Zeilenende", "a|b\n1|2|\n3|4|", "|", [["a","b"],["1","2",""],["3","4",""]]],
  ["gemischte Zeilenenden", "A,B\r\n\"x \"\"y\"\"\",1\r2,3\n4,5", ",", [["A","B"],["x \"y\"","1"],["2","3"],["4","5"]]],
];

suite('CSV-Parser — Datensätze', () => {
  for (const [name, text, delim, expected] of cases) {
    test(name, () => {
      assertDeepEqual(readCsvRecords(text, { delimiter: delim }), expected);
    });
  }

  test('Umbruch im Feld in Anführungszeichen: \\r\\n wird \\n', () => {
    assertDeepEqual(readCsvRecords('A,B\n"x\r\ny",2', { delimiter: ',' }), [['A', 'B'], ['x\ny', '2']]);
  });

  test('detectDelimiter wie bisher', () => {
    assertEqual(detectDelimiter('A;B\n1,5;2,5\n3,5;4,5\n'), ';');
    assertEqual('Wert\n1,5\n2,5\n'.includes(detectDelimiter('Wert\n1,5\n2,5\n')), false);
    assertEqual(detectDelimiter('sep=;\r\na;b\r\n'), ';');
    assertEqual(detectDelimiter('A;B\n12" Rohr;3\nx;4\n'), ';');
    assertEqual(detectDelimiter('').length, 1);
  });

  test('stripSepLine', () => {
    assertDeepEqual(stripSepLine('sep=;\na;b'), { text: 'a;b', delim: ';' });
    assertDeepEqual(stripSepLine('a;b'), { text: 'a;b', delim: null });
  });
});

suite('CSV-Parser — parseCsvText', () => {
  const cols = (text, opts) => parseCsvText(text, opts).sheets[0].columns;

  test("hasHeader 'auto' erkennt Kopf und Daten", () => {
    const a = cols('1;2\n3;4', { hasHeader: 'auto' });
    assertDeepEqual(a.map(c => c.values), [[1, 3], [2, 4]]);
    assertEqual(a[0].name, '');
    const b = cols('A;B\n1;2', { hasHeader: 'auto' });
    assertEqual(b[0].name, 'A');
    assertDeepEqual(b[1].values, [2]);
  });

  test('ohne Kopfzeile: name leer, shortName C<n>', () => {
    const c = cols('x;y\n1;2', { hasHeader: false });
    assertEqual(c[0].name, '');
    assertEqual(c[0].shortName, 'C1');
    assertEqual(c[1].shortName, 'C2');
    assertEqual(parseCsvText('x;y\n1;2', { hasHeader: false }).sheets[0].rowCount, 2);
  });

  test('skipRows verwirft Zeilen vor der Trennzeichenerkennung', () => {
    const c = cols('Meta, mit, Kommas\nnoch Meta\nA;B\n1;2', { skipRows: 2 });
    assertDeepEqual(c.map(x => x.name), ['A', 'B']);
  });

  test('delimiter schlägt die Erkennung', () => {
    const c = cols('A;B,C\n1;2,3', { delimiter: 'comma' });
    assertDeepEqual(c.map(x => x.name), ['A;B', 'C']);
  });

  test('leerer Text wirft errCsvEmpty', () => {
    let code = null;
    try { parseCsvText('  \n '); } catch (e) { code = e.code; }
    assertEqual(code, 'errCsvEmpty');
  });

  test('Textzellen werden getrimmt', () => {
    assertDeepEqual(cols('A\n x \n')[0].values, ['x']);
  });

  test('Schwelle: 7 von 10 Zahlen sind Zahl, 6 von 10 Text', () => {
    const mk = (n) => 'A\n' + [...Array(10)].map((_, i) => (i < n ? String(i + 1) : 'w' + i)).join('\n');
    assertEqual(cols(mk(7))[0].type, 'numeric');
    assertEqual(cols(mk(6))[0].type, 'text');
  });

  test('Währung wird erkannt', () => {
    const c = cols('Preis\n3 €\n4 €')[0];
    assertEqual(c.type, 'currency');
    assertDeepEqual(c.values, [3, 4]);
    assertEqual(c.format.decimals, 2);
  });

  test('Blattname aus dem Dateinamen, Spalte ohne Werte ist Text', () => {
    const s = parseCsvText('A;B\n1;\n2;', { filename: 'daten.csv' }).sheets[0];
    assertEqual(s.name, 'daten');
    assertEqual(s.columns[1].type, 'text');
    assertDeepEqual(s.columns[1].values, [null, null]);
  });

  test('parseCsv liest Bytes mit Kodierung und BOM', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Ä;B\n1;2')]);
    const out = await parseCsv(bytes.buffer, {});
    assertEqual(out.format, 'csv');
    assertEqual(out.sheets[0].columns[0].name, 'Ä');
    const latin = await parseCsv(new Uint8Array([0xc4, 0x3b, 0x42, 0x0a, 0x31, 0x3b, 0x32]).buffer, { encoding: 'windows-1252' });
    assertEqual(latin.sheets[0].columns[0].name, 'Ä');
  });

  test('CSV_OPTIONS und CSV_PRESETS', () => {
    assertEqual(CSV_OPTIONS.kind, 'object');
    assertDeepEqual(Object.keys(CSV_OPTIONS.shape), ['delimiter', 'encoding', 'hasHeader', 'skipRows', 'preset']);
    assertEqual(CSV_OPTIONS.shape.delimiter.default, 'auto');
    assertEqual(CSV_OPTIONS.shape.encoding.default, 'utf-8');
    assertEqual(CSV_OPTIONS.shape.hasHeader.default, true);
    assertEqual(CSV_OPTIONS.shape.skipRows.default, 0);
    assertEqual(CSV_OPTIONS.shape.preset.default, 'generic');
    assertDeepEqual(CSV_PRESETS['zeiss-calypso'], { delimiter: 'semicolon', encoding: 'windows-1252', skipRows: 4, hasHeader: true });
  });
});

function byteStreamFile(bytes) {
  return {
    size: bytes.length,
    stream: () => new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }),
  };
}

suite('CSV-Parser — streaming file', () => {
  test('streamed UTF-8 and quoted line breaks equal a buffered parse', async () => {
    const bytes = new TextEncoder().encode('Name;Wert\r\n"Größe\r\nA";2\r\n');
    const opts = { delimiter: 'semicolon', encoding: 'utf-8' };
    const expected = await parseCsv(bytes.buffer, opts);
    const actual = await parseCsvFile(byteStreamFile(bytes), opts, {
      budget: createImportBudget({ fileBytes: bytes.length, rows: 4, fieldChars: 20 }),
    });
    assertDeepEqual(actual, expected);
  });
});

suite('CSV-Parser — streamed options and limits', () => {
  const encode = (text) => new TextEncoder().encode(text);
  const expectError = async (result, code, params = {}) => {
    let error;
    try { await result; } catch (caught) { error = caught; }
    assertEqual(error?.code, code);
    assertDeepEqual(error?.params, params);
  };

  test('split sep directive, skipped physical line and escaped quotes with Windows encoding', async () => {
    const bytes = Uint8Array.of(...encode('sEp=;\r\n"metadata only\r\nN'), 0xe4,
      ...encode('me;Wert\r\n"Gr'), 0xf6, ...encode('""'), 0xdf, ...encode('e\r\nA";2\r\n'));
    const opts = { encoding: 'windows-1252', hasHeader: 'auto', skipRows: 1, filename: 'data.csv' };
    const seen = [];
    const result = await parseCsvFile(byteStreamFile(bytes), opts, {
      budget: createImportBudget({ fileBytes: bytes.length, rows: 1, columns: 2, cells: 2, fieldChars: 20 }),
      onProgress: (progress) => seen.push(progress),
    });
    assertDeepEqual(result, await parseCsv(bytes.buffer, opts));
    assertEqual(result.sheets[0].columns[0].values[0], 'Grö"ße\nA');
    assertEqual(seen.length, bytes.length);
    assertDeepEqual(seen.at(-1), { readBytes: bytes.length, totalBytes: bytes.length });
  });

  test('UTF-8 BOM, alias fallback and tab auto-detection with multiline records', async () => {
    const opts = { encoding: 'unknown-encoding', hasHeader: 'auto' };
    const text = '\ufeffA\tB\r"x\r\n\tz"\t2\r\n' + 'a\t3\n'.repeat(12);
    const bytes = encode(text);
    const result = await parseCsvFile(byteStreamFile(bytes), opts, {
      budget: createImportBudget({ rows: 13, columns: 2, fieldChars: 10 }),
    });
    assertDeepEqual(result, await parseCsv(bytes.buffer, opts));
  });

  test('separator introduced after skipping overrides auto-detection only', async () => {
    const bytes = encode('ignored\r\nsep=;\nA;B,C\n1;2,3');
    for (const delimiter of ['auto', 'comma']) {
      const opts = { skipRows: 1, delimiter };
      const result = await parseCsvFile(byteStreamFile(bytes), opts, { budget: createImportBudget({}) });
      assertDeepEqual(result, await parseCsv(bytes.buffer, opts));
    }
  });

  test('a whitespace-only file stays empty even with tab delimiters', async () => {
    const bytes = encode('ignored\r\n \t\ufeff\r\n ');
    const opts = { skipRows: 1, delimiter: 'tab' };
    let code;
    try {
      await parseCsvFile(byteStreamFile(bytes), opts, { budget: createImportBudget({}) });
    } catch (error) {
      code = error.code;
    }
    assertEqual(code, 'errCsvEmpty');
  });

  test('preserves Papa quote recovery and nonstandard delimiter options', async () => {
    const bytes = encode('A::B\r"bad"junk\r\nline" ::2\r\n12" text::3\n"unterminated');
    const opts = { delimiter: '::', textColumns: [{ sheet: 0, column: 1, name: 'B' }] };
    const result = await parseCsvFile(byteStreamFile(bytes), opts, { budget: createImportBudget({}) });
    assertDeepEqual(result, await parseCsv(bytes.buffer, opts));
    assertDeepEqual(result.sheets[0].columns[1].values, ['2', '3', null]);
  });

  test('rejects before opening a file beyond the byte budget', async () => {
    const file = { size: 5, stream() { throw new Error('must not read'); } };
    await expectError(parseCsvFile(file, {}, { budget: createImportBudget({ fileBytes: 4 }) }),
      'limitExceeded', { metric: 'fileBytes', limit: 4, actual: 5 });
  });

  test('counts bytes read independently of the size metadata', async () => {
    const file = { ...byteStreamFile(encode('A;B\n1;2')), size: 3 };
    await expectError(parseCsvFile(file, {}, { budget: createImportBudget({ fileBytes: 4 }) }),
      'limitExceeded', { metric: 'fileBytes', limit: 4, actual: 5 });
  });

  test('rejects a long field in the UTF-8 test file', async () => {
    const bytes = encode('Name;Wert\r\n"Größe\r\nA";2\r\n');
    await expectError(parseCsvFile(byteStreamFile(bytes), { delimiter: 'semicolon' }, {
      budget: createImportBudget({ fieldChars: 2 }),
    }), 'limitExceeded', { metric: 'fieldChars', limit: 2, actual: 3 });
  });

  test('checks fields and width before a record has ended', async () => {
    for (const { prefix, limit, field } of [
      { prefix: '"abcd', limit: 3, field: 'fieldChars' },
      { prefix: 'a;b;', limit: 2, field: 'columns' },
    ]) {
      let reads = 0;
      const stream = new ReadableStream({
        pull(controller) {
          if (++reads !== 1) throw new Error('must stop before another chunk');
          controller.enqueue(encode(prefix));
        },
      }, { highWaterMark: 0 });
      const result = parseCsvFile({ size: 100, stream: () => stream }, { delimiter: 'semicolon' }, {
        budget: createImportBudget({ [field]: limit }),
      });
      await expectError(result, 'limitExceeded', { metric: field, limit, actual: limit + 1 });
      assertEqual(reads, 1);
      assertEqual(stream.locked, false);
    }
  });

  test('counts padding when a later row widens the table', async () => {
    const bytes = encode('A\n1\n2;3;4');
    const opts = { delimiter: 'semicolon' };
    const result = parseCsvFile(byteStreamFile(bytes), opts, { budget: createImportBudget({ cells: 5 }) });
    await expectError(result, 'limitExceeded', { metric: 'cells', limit: 5, actual: 6 });
  });

  test('does not count the header or empty records against the output row limit', async () => {
    const bytes = encode('A;B\n  \n1;2\n\n3;4');
    const opts = { delimiter: 'semicolon' };
    await expectError(parseCsvFile(byteStreamFile(bytes), opts, { budget: createImportBudget({ rows: 1 }) }),
      'limitExceeded', { metric: 'rows', limit: 1, actual: 2 });
    const exact = await parseCsvFile(byteStreamFile(bytes), opts, { budget: createImportBudget({ rows: 2 }) });
    assertEqual(exact.sheets[0].rowCount, 2);
  });

  test('auto-detection checks the winning separator budget without rejecting different candidate widths', async () => {
    const bytes = encode('A;B\n' + 'abc,x,y,z;2\n'.repeat(12));
    const result = await parseCsvFile(byteStreamFile(bytes), {}, {
      budget: createImportBudget({ rows: 12, columns: 2, cells: 24, fieldChars: 9 }),
    });
    assertDeepEqual(result, await parseCsv(bytes.buffer));
  });

  test('keeps auto-detected single column if delimiter characters appear after the sample', async () => {
    const bytes = encode('A\n' + 'word\n'.repeat(12) + 'x\t;y,z|v\u001fw');
    const result = await parseCsvFile(byteStreamFile(bytes), {}, {
      budget: createImportBudget({ fieldChars: 20 }),
    });
    assertDeepEqual(result, await parseCsv(bytes.buffer));
  });

  test('aborting in onProgress cancels the stream and releases the reader', async () => {
    const abort = new AbortController();
    let reads = 0;
    let cancelled = false;
    const stream = new ReadableStream({
      pull(controller) {
        reads++;
        controller.enqueue(encode('A;B\n'));
      },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const file = { size: 100, stream: () => stream };
    const result = parseCsvFile(file, {}, {
      budget: createImportBudget({}),
      signal: abort.signal,
      onProgress: () => abort.abort(),
    });
    await expectError(result, 'cancelled');
    assertEqual(reads, 1);
    assertEqual(cancelled, true);
    assertEqual(stream.locked, false);
  });

  test('auto detection rereads single-column files and reports distinct bytes once', async () => {
    const bytes = encode('A\n' + 'word\n'.repeat(100));
    const blob = new Blob([bytes]);
    let opened = 0;
    const file = {
      size: blob.size,
      stream() { opened++; return blob.stream(); },
    };
    const seen = [];
    const result = await parseCsvFile(file, {}, {
      budget: createImportBudget({ fileBytes: blob.size, rows: 100, columns: 1, cells: 100, fieldChars: 4 }),
      onProgress: ({ readBytes }) => seen.push(readBytes),
    });
    assertEqual(opened, 2);
    assertDeepEqual(seen, [blob.size]);
    assertDeepEqual(result, await parseCsv(bytes.buffer));
  });

  test('large whitespace after a potential closing quote stays outside the field budget', async () => {
    const padding = ' '.repeat(1024 * 1024);
    const file = new Blob(['A\n"x"', padding, '\n']);
    const budget = createImportBudget({ fileBytes: file.size, fieldChars: 2 });
    let fieldChecks = 0;
    const result = await parseCsvFile(file, { delimiter: 'comma' }, {
      budget: {
        add: budget.add,
        check(metric, value) {
          if (metric === 'fieldChars') fieldChecks++;
          budget.check(metric, value);
        },
      },
    });
    assertDeepEqual(result.sheets[0].columns[0].values, ['x']);
    assertEqual(fieldChecks < 10, true);

    const malformed = new Blob(['A\n"x"', padding, 'junk\n']);
    await expectError(parseCsvFile(malformed, { delimiter: 'comma' }, {
      budget: createImportBudget({ fieldChars: 2 }),
    }), 'limitExceeded', { metric: 'fieldChars', limit: 2, actual: 3 });
  });

  test('a timer can cancel even when all stream chunks are already queued', async () => {
    const abort = new AbortController();
    const file = byteStreamFile(encode('A\n' + 'data\n'.repeat(100)));
    let chunks = 0;
    const result = parseCsvFile(file, { delimiter: 'comma' }, {
      budget: createImportBudget({}),
      signal: abort.signal,
      onProgress() {
        if (++chunks === 1) setTimeout(() => abort.abort(), 0);
      },
    });
    await expectError(result, 'cancelled');
    assertEqual(chunks, 1);
  });

  test('known separator survives an empty initial decoder output and doubled line breaks', async () => {
    const bytes = encode('sep=;\r\n\r\n\r\n"ä"\r\n\n1;2');
    const opts = { hasHeader: 'auto' };
    const result = await parseCsvFile(byteStreamFile(bytes), opts, { budget: createImportBudget({}) });
    assertDeepEqual(result, await parseCsv(bytes.buffer, opts));
  });
});
