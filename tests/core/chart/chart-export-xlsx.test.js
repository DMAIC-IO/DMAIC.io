/**
 * D.Mike — ChartBase data export (modebar CSV / XLSX) goes through the
 * serializers of core/exporter.js, so it looks like every other export.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import ChartBase from '../../../js/core/chart/chart-base.js';
import { toCsvText } from '../../../js/core/exporter.js';

/** A fake io as in exporter-run.test.js: records files instead of downloading. */
function fakeIo({ failXlsx = false } = {}) {
  const files = {};
  let loaded = false;
  const io = {
    downloadFile: (content, name, mime) => { files[name] = { content, mime }; },
    ensureXLSX: async () => {
      loaded = true;
      if (failXlsx) throw new Error('chunk');
      return {
        utils: {
          book_new: () => ({ sheets: [] }),
          aoa_to_sheet: (rows) => ({ rows }),
          book_append_sheet: (wb, sheet, name) => wb.sheets.push([name, sheet.rows]),
        },
        writeFile: (wb, name) => { files[name] = { sheets: wb.sheets }; },
      };
    },
  };
  return { io, files, loaded: () => loaded };
}

const fakeChart = (locale, data = { headers: ['x', 'y'], rows: [[24.5, -0.000012], [1234.5, null]] }) => ({
  locale,
  _getExportData: () => data,
  _getFileName: () => 'chart-data',
});

suite('ChartBase.exportXLSX', () => {
  test('writes <fileName>.xlsx (SheetJS reached through ensureXLSX)', async () => {
    const downloads = [];
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
    try {
      const fake = {
        _getExportData: () => ({ headers: ['x'], rows: [[1], [2]] }),
        _getFileName: () => 'chart-data',
      };
      await ChartBase.prototype.exportXLSX.call(fake);
    } finally {
      HTMLAnchorElement.prototype.click = origClick;
    }
    assertEqual(downloads.at(-1), 'chart-data.xlsx');
  });

  test('one sheet "Data": header row, then the rows; numbers stay numbers', async () => {
    const { io, files } = fakeIo();
    await ChartBase.prototype.exportXLSX.call(fakeChart('de'), io);
    assertDeepEqual(files['chart-data.xlsx'].sheets, [['Data', [['x', 'y'], [24.5, -0.000012], [1234.5, null]]]]);
  });

  test('no data: no file, SheetJS not loaded', async () => {
    const { io, files, loaded } = fakeIo();
    await ChartBase.prototype.exportXLSX.call(fakeChart('de', { headers: [], rows: [] }), io);
    assertDeepEqual(Object.keys(files), []);
    assertEqual(loaded(), false);
  });

  test('a load error of SheetJS ends silently (already reported by core/chunks.js)', async () => {
    const { io, files } = fakeIo({ failXlsx: true });
    await ChartBase.prototype.exportXLSX.call(fakeChart('de'), io);
    assertDeepEqual(Object.keys(files), []);
  });
});

suite('ChartBase.exportCSV', () => {
  /** Run exportCSV with a fake chart through the real download; returns the raw text. */
  async function rawCsvFor(locale) {
    let blob = null;
    const origClick = HTMLAnchorElement.prototype.click;
    const origUrl = URL.createObjectURL;
    HTMLAnchorElement.prototype.click = function () {};
    URL.createObjectURL = (b) => { blob = b; return 'blob:x'; };
    try {
      ChartBase.prototype.exportCSV.call(fakeChart(locale));
    } finally {
      HTMLAnchorElement.prototype.click = origClick;
      URL.createObjectURL = origUrl;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { bytes, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), type: blob.type };
  }

  test('same text as toCsvText: quoted header, empty cell "", newline after the last row', () => {
    const { io, files } = fakeIo();
    ChartBase.prototype.exportCSV.call(fakeChart('de'), io);
    const file = files['chart-data.csv'];
    assertEqual(file.content, 'sep=;\n"x";"y"\n24,5;-0,000012\n1234,5;""\n');
    assertEqual(file.content, toCsvText([['x', 'y'], [24.5, -0.000012], [1234.5, null]], 'de'));
    assertEqual(file.mime, 'text/csv;charset=utf-8');
  });

  test('en: decimal point', () => {
    const { io, files } = fakeIo();
    ChartBase.prototype.exportCSV.call(fakeChart('en'), io);
    assertEqual(files['chart-data.csv'].content.split('\n')[2], '24.5;-0.000012');
  });

  test('download: one BOM, then the text', async () => {
    const { bytes, text, type } = await rawCsvFor('de');
    assertDeepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
    assertEqual(text, '\ufeffsep=;\n"x";"y"\n24,5;-0,000012\n1234,5;""\n');
    assertEqual(type, 'text/csv;charset=utf-8');
  });

  test('no data: no file', () => {
    const { io, files } = fakeIo();
    ChartBase.prototype.exportCSV.call(fakeChart('de', { headers: [], rows: [] }), io);
    assertDeepEqual(Object.keys(files), []);
  });
});
