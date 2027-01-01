/**
 * Datenimport: Anzeige-Bausteine (viewmodel/present.js) ohne DOM.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { ChunkLoadError } from '../../../js/core/chunks.js';
import {
  parseErrorMessage, fmtBytes, summarize, clampSheet, typeLabel, previewColumns, previewRows, moreRows, lossRows, PREVIEW_ROWS,
} from '../../../js/modules/data-import/viewmodel/present.js';

suite('data-import present — parseErrorMessage', () => {
  const t = (k, p) => `${k}:${p?.message ?? ''}`;
  const tApp = (k) => `APP:${k}`;

  test('ein gescheitertes Nachladen zeigt die übersetzte Meldung der App', () => {
    assertEqual(parseErrorMessage(new ChunkLoadError(new Error('x')), t, tApp), 'APP:app.chunkLoadFailed');
  });

  test('ein Fehler mit Code nutzt den Code als Schlüssel, sonst den Satz mit dem Fehlertext', () => {
    assertEqual(parseErrorMessage({ code: 'bad' }, t, tApp), 'bad:');
    assertEqual(parseErrorMessage(new Error('boom'), t, tApp), 'parseErrorDetail:');
  });
});

suite('data-import present — Anzeige', () => {
  test('fmtBytes: B, KB mit einer, MB mit zwei Nachkommastellen', () => {
    assertEqual(fmtBytes(null), '');
    assertEqual(fmtBytes(512), '512 B');
    assertEqual(fmtBytes(1536), '1.5 KB');
    assertEqual(fmtBytes(3 * 1024 * 1024), '3.00 MB');
  });

  test('summarize lässt die Werte weg und nimmt shortName ohne Namen', () => {
    const parsed = {
      format: 'csv',
      sheets: [{ name: 'S', rowCount: 2, columns: [
        { name: 'A', shortName: 'C1', type: 'numeric', values: [1, 2] },
        { name: '', shortName: 'C2', type: 'text', values: ['x', 'y'] },
      ] }],
    };
    assertDeepEqual(summarize(parsed), {
      format: 'csv',
      sheets: [{ name: 'S', rowCount: 2, columns: [{ name: 'A', type: 'numeric' }, { name: 'C2', type: 'text' }] }],
    });
  });

  const lost = { count: 3, texts: [{ text: 'n/a', count: 2 }, { text: '-', count: 1 }], more: 0 };
  const changed = { count: 1, texts: [{ text: '1,5 €', value: '1.5', count: 1 }], more: 0 };

  test('summarize names what a type costs, and the detected type of a column taken as text', () => {
    const columns = [
      { name: 'A', shortName: 'C1', type: 'numeric', values: [], format: {}, lost, changed },
      { name: 'B', shortName: 'C2', type: 'text', detected: 'numeric', values: [], format: {}, lost },
    ];
    assertDeepEqual(summarize({ format: 'csv', sheets: [{ name: 'S', rowCount: 0, columns }] }).sheets[0].columns, [
      { name: 'A', type: 'numeric', lost, changed }, { name: 'B', type: 'text', detected: 'numeric', lost },
    ]);
  });

  test('summarize: names what the sheet left out', () => {
    const skipped = { columns: ['Datum'] };
    const parsed = { format: 'mpx', sheets: [{ name: 'S', rowCount: 0, columns: [], skipped }, { name: 'T', rowCount: 0, columns: [] }] };
    assertDeepEqual(summarize(parsed).sheets, [{ name: 'S', rowCount: 0, columns: [], skipped }, { name: 'T', rowCount: 0, columns: [] }]);
  });

  test('lossRows: only the columns that lose something, numbers in the language of the app', () => {
    const t = (k, p) => (p ? `${k}(${Object.values(p).join('|')})` : k);
    const many = { count: 7, texts: Array.from({ length: 7 }, (_, i) => ({ text: `t${i}`, count: 1 })), more: 2 };
    const rows = lossRows({ columns: [
      { name: 'ok', type: 'numeric' },
      { name: '', shortName: 'C2', type: 'numeric', lost, changed },
      { name: 'B', type: 'text', detected: 'date', lost: many },
    ] }, t, 'de');
    assertDeepEqual(rows[0], {
      column: 1, name: 'C2', typeLabel: 'typeNumeric', asText: false,
      lost: 'lossLost(3|lossText(n/a|2), lossText(-|1))', changed: 'lossChanged(1|lossChange(1,5 €|1,5|1))',
    });
    assertEqual(rows.length, 2);
    assertDeepEqual([rows[1].column, rows[1].asText, rows[1].typeLabel], [2, true, 'typeDate']);
    assertTrue(rows[1].lost.includes('lossText(t4|1)|4)'), rows[1].lost);
    assertDeepEqual(lossRows(null, t, 'de'), []);
  });

  test('clampSheet klemmt auf das letzte Blatt, -1 ohne Blätter', () => {
    assertEqual(clampSheet(2, 1), 0);
    assertEqual(clampSheet(1, 3), 1);
    assertEqual(clampSheet(0, 0), -1);
  });

  test('typeLabel je Spaltentyp', () => {
    const t = (k) => k;
    assertDeepEqual(['numeric', 'text', 'date', 'time', 'currency', 'percent', 'binary'].map((x) => typeLabel(x, t)),
      ['typeNumeric', 'typeText', 'typeDate', 'typeTime', 'typeCurrency', 'typePercent', 'typeBinary']);
  });

  test('Vorschau: höchstens PREVIEW_ROWS Zeilen, leere Zellen als Punkt, Zahlen rechtsbündig', () => {
    const n = PREVIEW_ROWS + 5;
    const sheet = {
      rowCount: n,
      columns: [
        { name: 'A', type: 'numeric', values: Array.from({ length: n }, (_, i) => (i === 1 ? null : i)) },
        { name: '', shortName: 'C2', type: 'text', values: Array.from({ length: n }, () => 'x') },
      ],
    };
    const rows = previewRows(sheet);
    assertEqual(rows.length, PREVIEW_ROWS);
    assertDeepEqual(rows[0][0], { cls: 'data-import__cell--num', text: '0' });
    assertDeepEqual(rows[1][0], { cls: 'data-import__cell--null', text: '·' });
    assertDeepEqual(rows[0][1], { cls: '', text: 'x' });
    assertEqual(moreRows(sheet), 5);
    assertDeepEqual(previewColumns(sheet, (k) => k).map((c) => c.name), ['A', 'C2']);
    assertDeepEqual(previewRows(null), []);
  });
});
