/**
 * What a file holds and the table does not: every parser that leaves out a
 * column or a row names it on its sheet (`skipped`). The cases for Minitab are in
 * parser-formats.test.js, with its ZIP helper.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { parseAqdef } from '../../js/core/parser/aqdef.js';
import { parseCsv } from '../../js/core/parser/csv.js';
import { parseJson } from '../../js/core/parser/json.js';
import { parseXlsx } from '../../js/core/parser/xlsx.js';
import { ensureXLSX } from '../../js/core/export-utils.js';
import { skippedReport, skippedTotals, skippedTexts } from '../../js/core/parser/skipped.js';

const buf = (s) => new TextEncoder().encode(s).buffer;
const aqdef = async (lines) => (await parseAqdef(buf(lines.join('\n')), {})).sheets[0];
const json = async (data) => (await parseJson(buf(JSON.stringify(data)), {})).sheets[0];

suite('Parser — skipped: AQDEF', () => {
  test('names the lines of data rows with a wrong number of fields', async () => {
    const s = await aqdef(['K0100 2', 'K2002/1 A', 'K2002/2 B', '1;2', '3', '', '4;5;6', '7;8']);
    assertEqual(s.rowCount, 2);
    assertDeepEqual(s.skipped, { rows: { unit: 'line', count: 2, at: [5, 7] } });
  });

  test('names data rows none of which fits', async () => {
    const s = await aqdef(['K0100 2', 'K0001/1 1', 'K0001/2 2', '1;2;3']);
    assertDeepEqual(s.skipped, { rows: { unit: 'line', count: 1, at: [4] } });
  });

  test('names a measured value without a characteristic or without a value', async () => {
    const s = await aqdef(['K0100 1', 'K0001/1 1', 'K0001 2', 'K0001/1']);
    assertDeepEqual(s.skipped, { rows: { unit: 'line', count: 2, at: [3, 4] } });
  });

  test('a metadata key without a value is no loss', async () => {
    assertEqual('skipped' in await aqdef(['K0100 1', 'K1001', 'K2002/1 A', 'K0001/1 1']), false);
  });
});

suite('Parser — AQDEF: compact rows of one characteristic', () => {
  const values = async (lines) => (await aqdef(lines)).columns[0].values;

  test('a number per line is a value, with decimal comma too', async () => {
    const s = await aqdef(['K0100 1', 'K2002/1 Diameter', '10,01', ' 10.02 ', '', '-3']);
    assertDeepEqual([s.columns[0].name, s.columns[0].values, 'skipped' in s], ['Diameter', [10.01, 10.02, -3], false]);
  });

  test('works without K0100 and after values with a key', async () => {
    assertDeepEqual(await values(['K2002/1 A', '1', '2']), [1, 2]);
    assertDeepEqual(await values(['K0100 1', 'K0001/1 1', '2']), [1, 2]);
  });

  test('a line that is not one number is named, not taken over', async () => {
    const s = await aqdef(['K0100 1', 'K2002/1 A', '1', 'Remark', '2;3', '4']);
    assertDeepEqual([s.columns[0].values, s.skipped], [[1, 4], { rows: { unit: 'line', count: 2, at: [4, 5] } }]);
  });
});

suite('Parser — skipped: error cells of a spreadsheet', () => {
  /** @param {string} bookType @param {Record<string, object>} cells replaced in a 2 × 3 table with header */
  const book = async (bookType, cells) => {
    const XLSX = await ensureXLSX();
    const ws = Object.assign(XLSX.utils.aoa_to_sheet([['A', 'B'], [1, 2], [3, 4], [5, 6]]), cells);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'S');
    return (await parseXlsx(XLSX.write(wb, { type: 'array', bookType }))).sheets[0];
  };
  const NA = { t: 'e', v: 42, w: '#N/A' };
  const DIV = { t: 'e', v: 7, w: '#DIV/0!' };

  for (const type of ['xlsx', 'biff8', 'xlml']) {
    test(`names address and error, row by row (${type})`, async () => {
      const s = await book(type, { A3: NA, B2: DIV });
      assertDeepEqual(s.columns.map((c) => c.values), [[1, null, 5], [null, 4, 6]]);
      assertDeepEqual(s.skipped, { cells: { count: 2, at: [{ at: 'B2', text: '#DIV/0!' }, { at: 'A3', text: '#N/A' }] } });
    });
  }

  test('empty cells and the text of an error are not reported', async () => {
    assertEqual('skipped' in await book('xlsx', { A3: { t: 'z' }, B2: { t: 's', v: 'x' } }), false);
  });
});

suite('Parser — skipped: JSON and CSV', () => {
  test('names the records without fields, whose row stays empty', async () => {
    const s = await json([{ a: 1 }, 5, null, { a: 2 }, [3]]);
    assertEqual(s.rowCount, 5);
    assertDeepEqual(s.skipped, { rows: { unit: 'record', count: 2, at: [2, 5] } });
  });

  test('NDJSON too; clean data says nothing', async () => {
    const nd = (await parseJson(buf('{"a":1}\n7\n'), { filename: 'x.ndjson' })).sheets[0];
    assertDeepEqual(nd.skipped, { rows: { unit: 'record', count: 1, at: [2] } });
    assertEqual('skipped' in await json([{ a: 1 }]), false);
    assertEqual('skipped' in await json({ a: [1, 2] }), false);
  });

  test('CSV keeps rows of every width', async () => {
    const s = (await parseCsv(buf('A;B\n1;2\n3\n4;5;6\n'), { delimiter: 'semicolon' })).sheets[0];
    assertDeepEqual([s.rowCount, s.columns.length, 'skipped' in s], [3, 3, false]);
  });
});

suite('Parser — skipped: report and words', () => {
  const t = (key, p) => `${key}(${Object.values(p).join('|')})`;

  test('at most 20 positions, all are counted', () => {
    const at = Array.from({ length: 30 }, (_, i) => i + 1);
    const { skipped } = skippedReport({ unit: 'line', at });
    assertDeepEqual([skipped.rows.count, skipped.rows.at.length], [30, 20]);
    assertDeepEqual(skippedReport({ columns: [], at: [] }), {});
  });

  test('totals over sheets, only what is not zero', () => {
    assertDeepEqual(skippedTotals([{}]), {});
    assertDeepEqual(skippedTotals([
      { skipped: { columns: ['A', 'B'] } }, { skipped: { columns: ['C'], rows: { unit: 'line', count: 4, at: [1] } } },
    ]), { skippedColumns: 3, skippedRows: 4 });
    assertDeepEqual(skippedTotals([{ skipped: { cells: { count: 2, at: [] } } }, {}]), { skippedCells: 2 });
  });

  test('one sentence each for columns and rows, five named, the others counted', () => {
    assertDeepEqual(skippedTexts(undefined, t), []);
    assertDeepEqual(skippedTexts({ columns: ['A', 'B'], rows: { unit: 'record', count: 1, at: [3] } }, t),
      ['skippedColumns(2|A, B)', 'skippedRecords(1|3)']);
    assertDeepEqual(skippedTexts({ rows: { unit: 'line', count: 30, at: [1, 2, 3, 4, 5, 6] } }, t),
      ['skippedLines(30|skippedMore(1, 2, 3, 4, 5|25))']);
    assertDeepEqual(skippedTexts({ cells: { count: 1, at: [{ at: 'B2', text: '#N/A' }] } }, t), ['skippedCells(1|B2 (#N/A))']);
  });
});
