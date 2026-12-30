/** @typedef {import('./table-limits.js').ImportBudget} ImportBudget */

// The ODS reader in SheetJS 0.20.3 uses this lexical XML grammar. In
// particular, it accepts local tag names, aliases ending in an underscore
// suffix, and attributes whose namespace prefixes and casing vary.
const TAG = /<([/]?)([^\s?><!/:"]*:|)([^\s?<>:/"]+)(?:\s+[^<>=?"'\s]+="[^"]*?")*\s*[/]?>/g;
const ATTRIBUTE = /\s([^"\s?>/]+)\s*=\s*"([^"]*)"/g;
const ENTITIES = { '&quot;': '"', '&apos;': "'", '&gt;': '>', '&lt;': '<', '&amp;': '&' };
const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';

function attributes(tag) {
  const values = Object.create(null);
  if (!/[ \r\n]/.test(tag)) return values;
  for (const [, qualified, value] of tag.matchAll(ATTRIBUTE)) {
    if (qualified === 'calcext:value-type') values[qualified] = value;
    const colon = qualified.indexOf(':');
    const name = colon === -1 ? qualified.split('_', 1)[0] : qualified.slice(colon + 1);
    if (colon >= 0 && values[name] && qualified.slice(colon - 3, colon) === 'ext') continue;
    values[name] = values[name.toLowerCase()] = value;
  }
  return values;
}

const typeOf = (attrs) => attrs['数据类型'] || attrs['value-type'];

function repeat(count) {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid ODS repeat count');
  return count || 1;
}

function decodedLength(text) {
  return text.replace(/&(?:quot|apos|gt|lt|amp|#x?([\da-f]+));/ig, (entity, number) => {
    return ENTITIES[entity] ?? String.fromCharCode(parseInt(number, entity.includes('x') ? 16 : 10));
  }).replace(/_x[\da-f]{4}_/ig, 'a').length;
}

/** Measure the spaces SheetJS adds to a paragraph without constructing them. */
function paragraphLength(text) {
  let extra = 0;
  const compact = text.replace(/[\t\r\n]/g, ' ').trim().replace(/ +/g, ' ')
    .replace(/<text:s\/>/g, ' ')
    .replace(/<text:s text:c="(\d+)"\/>/g, (_tag, count) => {
      const spaces = Number(count);
      if (!Number.isSafeInteger(spaces)) throw new Error('Invalid ODS space count');
      if (!spaces) return '';
      extra += spaces - 1;
      return ' ';
    })
    .replace(/<text:tab[^<>]*\/>/g, '\t')
    .replace(/<text:line-break\/>/g, '\n')
    .replace(/<[^<>]*>/g, '');
  return decodedLength(compact) + extra;
}

function decodeContent(bytes) {
  const [first, second] = bytes;
  let encoding = 'utf-8';
  if (first === 0xff && second === 0xfe) encoding = 'utf-16le';
  if (first === 0xfe && second === 0xff) encoding = 'utf-16be';
  return new TextDecoder(encoding, { fatal: true }).decode(bytes);
}

/**
 * Check work implicit in ODS repeats before SheetJS builds cells. Cursors
 * advance over blank runs, but a blank tail allocates no repeated cells.
 * SheetJS's resulting rectangle is checked independently before copying it.
 * @param {Uint8Array} bytes contents of content.xml
 * @param {ImportBudget|undefined} budget
 * @param {((text: string) => any)|undefined} parseXml
 */
export function preflightOds(bytes, budget, parseXml) {
  const text = decodeContent(bytes);
  const parse = parseXml ?? (typeof DOMParser === 'function'
    ? (source) => new DOMParser().parseFromString(source, 'application/xml')
    : null);
  if (parse) {
    const doc = parse(text);
    if (doc.doctype || doc.documentElement?.localName !== 'document-content'
        || doc.documentElement.namespaceURI !== OFFICE || !doc.getElementsByTagNameNS(OFFICE, 'spreadsheet').length) {
      throw new Error('No spreadsheet in ODS content');
    }
  }
  if (!budget) return;

  const source = text.replace(/<!--[\s\S]*?-->/g, '');
  if (source.includes('<!DOCTYPE')) throw new Error('Unsupported ODS document type');
  const checkText = budget.profile.fieldChars !== undefined;
  let row = -1;
  let col = -1;
  let rowRepeat = 1;
  let expanded = 0;
  let firstRow = Infinity;
  let firstCol = Infinity;
  let lastRow = -1;
  let lastCol = -1;
  let cell = null;
  let paragraph = 0;
  let chars = 0;
  let annotation = null;

  function charge(rows, columns) {
    firstRow = Math.min(row, firstRow);
    firstCol = Math.min(col, firstCol);
    lastRow = Math.max(row + rows - 1, lastRow);
    lastCol = Math.max(col + columns - 1, lastCol);
    budget.check('rows', lastRow - firstRow + 1);
    budget.check('columns', lastCol - firstCol + 1);
    expanded += rows * columns;
    budget.check('cells', expanded);
  }

  for (const match of source.matchAll(TAG)) {
    const [tag, closing, , qualified] = match;
    const localName = qualified.split('_', 1)[0];
    const selfClosing = tag.endsWith('/>');
    switch (localName) {
      case 'table':
      case '工作表':
        if (!closing && !selfClosing) {
          row = col = -1;
          firstRow = firstCol = Infinity;
          lastRow = lastCol = -1;
        }
        break;
      case 'table-row':
      case '行':
        if (closing) {
          row += rowRepeat;
          rowRepeat = 1;
        } else {
          const attr = attributes(tag);
          row = attr['行号'] ? Number(attr['行号']) - 1 : Math.max(0, row);
          if (!Number.isSafeInteger(row) || row < 0) throw new Error('Invalid ODS row number');
          rowRepeat = repeat(Number(attr['number-rows-repeated'] || 1));
          col = -1;
        }
        break;
      case 'covered-table-cell':
        if (!closing) col += repeat(parseInt(attributes(tag)['number-columns-repeated'] || '1', 10));
        chars = 0;
        break;
      case 'table-cell':
      case '数据':
        if (closing) {
          if (!cell) break;
          const width = repeat(parseInt(cell['number-columns-repeated'] || '1', 10));
          // String cells with neither a parsed paragraph nor an error are stubs.
          const type = typeOf(cell);
          if (paragraph || (type && type !== 'string' && type !== 'text') || cell['calcext:value-type'] === 'error') {
            charge(rowRepeat, width);
          }
          col += width - 1;
          cell = null;
          chars = 0;
        } else {
          col++;
          const attr = attributes(tag);
          if (checkText) budget.check('fieldChars', decodedLength(attr['string-value'] ?? ''));
          if (selfClosing) {
            if (typeOf(attr) === 'string') charge(1, 1);
            col += repeat(parseInt(attr['number-columns-repeated'] || '1', 10)) - 1;
          } else {
            cell = attr;
            paragraph = 0;
            chars = checkText ? decodedLength(attr['string-value'] ?? '') : 0;
          }
        }
        break;
      case 'annotation':
        if (closing && annotation) {
          ({ paragraph, chars } = annotation);
          annotation = null;
        } else if (!closing && !selfClosing) {
          annotation = { paragraph, chars };
          paragraph = chars = 0;
        }
        break;
      case 'p':
      case '文本串':
        if (closing && !cell?.['string-value']) {
          if (checkText) {
            chars += (chars ? 1 : 0) + paragraphLength(source.slice(paragraph, match.index));
            budget.check('fieldChars', chars);
          }
        } else if (selfClosing) {
          if (checkText) budget.check('fieldChars', ++chars);
        } else {
          paragraph = match.index + tag.length;
        }
        break;
    }
  }
}
