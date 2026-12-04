/**
 * Copy a table (core/table-export/clipboard.js): tab-separated text and an
 * HTML table, so it pastes as a table into Excel, Word and PowerPoint.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { copyTable } from '../../js/core/table-export/clipboard.js';

const YES_NO = /** @type {[string, string]} */ (['Ja', 'Nein']);

/** Copy through a recording clipboard. */
async function copied(descriptor, lang = 'de') {
  const items = [];
  await copyTable(descriptor, { lang, yesNo: YES_NO, clipboard: { write: async (list) => { items.push(...list); } } });
  assertEqual(items.length, 1);
  assertDeepEqual([...items[0].types].sort(), ['text/html', 'text/plain']);
  const text = async (type) => (await items[0].getType(type)).text();
  const box = new DOMParser().parseFromString(await text('text/html'), 'text/html');
  return {
    plain: await text('text/plain'),
    cells: [...box.querySelectorAll('tr')].map((r) => [...r.children].map((c) => `${c.tagName}:${c.textContent}`)),
  };
}

suite('table-export-clipboard', () => {
  test('copies headings and rows as text and as an HTML table', async () => {
    const out = await copied({ title: 'T', columns: [{ label: 'A' }, { label: 'B' }], rows: [['x', 1], [null, true]] });
    assertEqual(out.plain, 'A\tB\nx\t1\n\tJa');
    assertDeepEqual(out.cells, [['TH:A', 'TH:B'], ['TD:x', 'TD:1'], ['TD:', 'TD:Ja']]);
  });

  test('numbers are unrounded, ungrouped, with the decimal sign of the language', async () => {
    const d = { title: 'T', columns: [{ label: 'A' }], rows: [[1400.5], [0.123456789012]] };
    assertEqual((await copied(d, 'de')).plain, 'A\n1400,5\n0,123456789012');
    assertEqual((await copied(d, 'en')).plain, 'A\n1400.5\n0.123456789012');
  });

  test('tabs and line breaks in text become a space; markup stays text', async () => {
    const out = await copied({ title: 'T', columns: [{ label: 'A\tB' }], rows: [['a\r\nb'], ['<b>c</b>']] });
    assertEqual(out.plain, 'A B\na b\n<b>c</b>');
    assertDeepEqual(out.cells, [['TH:A B'], ['TD:a b'], ['TD:<b>c</b>']]);
  });

  test('a refused clipboard rejects', async () => {
    const clipboard = { write: async () => { throw new Error('denied'); } };
    let error = null;
    try {
      await copyTable({ title: 'T', columns: [{ label: 'A' }], rows: [[1]] }, { lang: 'de', yesNo: YES_NO, clipboard });
    } catch (err) { error = err; }
    assertTrue(error !== null);
  });
});
