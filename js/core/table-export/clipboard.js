/**
 * D.Mike — Copy a table (table-export/clipboard.js)
 *
 * Puts a table on the clipboard as tab-separated text and as an HTML table,
 * so it pastes as a table into spreadsheets and office documents.
 */
import { formatNumber } from '../number-format.js';
import { checkTableDescriptor, descriptorRows } from './descriptor.js';

/**
 * @param {any} descriptor
 * @param {{ lang: string, yesNo: [string, string], clipboard?: { write: (items: ClipboardItem[]) => Promise<void> } }} opts
 * @returns {Promise<void>}
 * @throws {Error} when the browser refuses the clipboard
 */
export async function copyTable(descriptor, { lang, yesNo, clipboard = navigator.clipboard }) {
  const rows = descriptorRows(checkTableDescriptor(descriptor), yesNo)
    .map((row) => row.map((v) => (typeof v === 'number'
      ? formatNumber(v, lang, { profile: 'input' })
      : (v ?? '').replace(/[\t\r\n]+/g, ' '))));
  const table = document.createElement('table');
  rows.forEach((row, r) => {
    const tr = table.insertRow();
    for (const text of row) {
      const cell = document.createElement(r === 0 ? 'th' : 'td');
      cell.textContent = text;
      tr.append(cell);
    }
  });
  const blob = (type, text) => new Blob([text], { type });
  await clipboard.write([new ClipboardItem({
    'text/plain': blob('text/plain', rows.map((row) => row.join('\t')).join('\n')),
    'text/html': blob('text/html', table.outerHTML),
  })]);
}
