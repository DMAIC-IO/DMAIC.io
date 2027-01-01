/**
 * What a file holds and the table does not: every parser that leaves out a
 * column or a row names it on its sheet (`skipped`). The cases for Minitab are in
 * parser-formats.test.js, with its ZIP helper.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { parseAqdef } from '../../js/core/parser/aqdef.js';
import { parseCsv } from '../../js/core/parser/csv.js';
import { parseJson } from '../../js/core/parser/json.js';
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
  });

  test('one sentence each for columns and rows, five named, the others counted', () => {
    assertDeepEqual(skippedTexts(undefined, t), []);
    assertDeepEqual(skippedTexts({ columns: ['A', 'B'], rows: { unit: 'record', count: 1, at: [3] } }, t),
      ['skippedColumns(2|A, B)', 'skippedRecords(1|3)']);
    assertDeepEqual(skippedTexts({ rows: { unit: 'line', count: 30, at: [1, 2, 3, 4, 5, 6] } }, t),
      ['skippedLines(30|skippedMore(1, 2, 3, 4, 5|25))']);
  });
});
