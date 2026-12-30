/**
 * CSV-Parser (PapaParse) für Grid, Datenimport und Beispieldatensätze.
 *
 * Zeilenenden werden vor dem Lesen vereinheitlicht, leere Datensätze
 * (ein einziges leeres Feld) entfallen, Textzellen sind getrimmt. Die
 * Spaltentypen bestimmt `typeFileColumn`.
 */
import { Papa } from '../vendor/papaparse.js';
import { object, oneOf, boolean, number } from '../model.js';
import { parseNumeric } from '../datagrid/datagrid-utils.js';
import { typeFileColumn } from './column-types.js';
import { ImportError } from '../import-errors.js';

/**
 * @typedef {{ encoding?: string, delimiter?: string, hasHeader?: boolean|'auto',
 *   skipRows?: number, filename?: string, detectTypes?: boolean,
 *   textColumns?: import('./column-types.js').TextColumn[] }} CsvOptions
 * @typedef {ReturnType<import('../import-limits.js').createImportBudget>} ImportBudget
 */

/** Schlüssel der Oberfläche → Trennzeichen. */
const DELIMITER_MAP = { comma: ',', semicolon: ';', tab: '\t', pipe: '|' };

/** Voreinstellungen für gängige Messsystem-Exporte. */
export const CSV_PRESETS = {
  generic:               { delimiter: 'auto',      encoding: 'utf-8',        skipRows: 0, hasHeader: true },
  'zeiss-calypso':       { delimiter: 'semicolon', encoding: 'windows-1252', skipRows: 4, hasHeader: true },
  'hexagon-pcdmis':      { delimiter: 'comma',     encoding: 'utf-8',        skipRows: 4, hasHeader: true },
  'mitutoyo-measurlink': { delimiter: 'comma',     encoding: 'utf-8',        skipRows: 0, hasHeader: true },
};

/** Optionen des CSV-Formats. */
export const CSV_OPTIONS = object({
  delimiter: oneOf(['auto', 'comma', 'semicolon', 'tab', 'pipe'], { default: 'auto' }),
  encoding: oneOf(['utf-8', 'windows-1252', 'iso-8859-1'], { default: 'utf-8' }),
  hasHeader: boolean({ default: true }),
  skipRows: number({ integer: true, min: 0, default: 0 }),
  preset: oneOf(Object.keys(CSV_PRESETS), { default: 'generic' }),
});

/** Kandidaten in Rangfolge (früher gewinnt bei Gleichstand). */
const CANDIDATES = ['\t', ';', ',', '|'];

/** Anzahl nicht leerer Datensätze, die `detectDelimiter` prüft. */
const DETECT_SAMPLE = 10;

/** Zeilenenden `\r\n` und `\r` zu `\n`. */
const normalizeEol = (s) => s.replace(/\r\n?/g, '\n');

const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

const isBlank = (r) => r.length === 1 && r[0].trim() === '';

/**
 * Trennt Excels führende `sep=<Zeichen>`-Zeile ab.
 * @param {string} text
 * @returns {{ text: string, delim: string|null }} Text ohne die Zeile und ihr Trennzeichen
 */
export function stripSepLine(text) {
  const s = String(text ?? '');
  const m = /^(\ufeff?)sep=(.)\r?\n/i.exec(s);
  return m ? { text: m[1] + s.slice(m[0].length), delim: m[2] } : { text: s, delim: null };
}

/**
 * Zerlegt CSV-Text in Datensätze. Ein Anführungszeichen öffnet ein Feld nur
 * am Feldanfang (`12" Rohr` bleibt Text). Leere Datensätze entfallen.
 *
 * @param {string} text
 * @param {{ delimiter: string, maxRecords?: number }} opts einzelnes Trennzeichen
 * @returns {string[][]}
 */
export function readCsvRecords(text, { delimiter, maxRecords = Infinity }) {
  const s = normalizeEol(stripBom(stripSepLine(text).text));
  const records = [];
  const config = { delimiter, skipEmptyLines: false, dynamicTyping: false };
  if (maxRecords === Infinity) {
    for (const r of Papa.parse(s, config).data) if (!isBlank(r)) records.push(r);
  } else {
    Papa.parse(s, {
      ...config,
      step: (res, parser) => {
        if (!isBlank(res.data)) records.push(res.data);
        if (records.length >= maxRecords) parser.abort();
      },
    });
  }
  return records;
}

/**
 * Erkennt das Trennzeichen. Die ersten zehn nicht leeren Datensätze werden je
 * Kandidat (Tab, Semikolon, Komma, Pipe) gelesen:
 *
 * - die häufigste Feldzahl muss mindestens 2 sein;
 * - Konsistenz = Anteil der Datensätze mit dieser Feldzahl;
 * - ein Kandidat entfällt bei Konsistenz unter 1, wenn der erste Datensatz
 *   weniger Felder hat als die häufigste Zahl (Dezimaltrenner, kein Trenner:
 *   `Wert\n1,5\n2,5`); mehr Felder im Kopf (ragged mit Leerfeldern) bleiben;
 * - höchste Konsistenz gewinnt, bei Gleichstand der frühere Kandidat.
 *
 * Bleibt keiner übrig, kommt ein Zeichen, das im Text nicht vorkommt (also
 * eine Spalte), sonst U+001F.
 *
 * @param {string} text
 * @returns {string} einzelnes Zeichen
 */
export function detectDelimiter(text) {
  const sep = stripSepLine(text);
  if (sep.delim) return sep.delim;
  const s = sep.text;
  const best = bestDelimiter(CANDIDATES.map(delimiter => ({
    delimiter,
    widths: readCsvRecords(s, { delimiter, maxRecords: DETECT_SAMPLE }).map(r => r.length),
  })));
  if (best) return best.delimiter;
  return CANDIDATES.find(c => !s.includes(c)) ?? '\u001F';
}

/**
 * @template {{ delimiter: string, widths: number[] }} Candidate
 * @param {Candidate[]} candidates
 * @returns {Candidate|null}
 */
function bestDelimiter(candidates) {
  let best = null;
  let bestConsistency = -1;
  for (const candidate of candidates) {
    const { widths } = candidate;
    if (!widths.length) continue;
    const freq = new Map();
    for (const width of widths) freq.set(width, (freq.get(width) || 0) + 1);
    let mode = 0;
    let modeFreq = 0;
    for (const [width, count] of freq) {
      if (count > modeFreq || (count === modeFreq && width > mode)) {
        mode = width;
        modeFreq = count;
      }
    }
    if (mode < 2) continue;
    const consistency = modeFreq / widths.length;
    if (consistency < 1 && widths[0] < mode) continue;
    if (consistency > bestConsistency) {
      best = candidate;
      bestConsistency = consistency;
    }
  }
  return best;
}

/** Dateiname ohne Pfad und Endung; Vorgabe `Sheet 1`. */
function basename(filename) {
  if (!filename) return 'Sheet 1';
  const noPath = filename.replace(/^.*[\\/]/, '');
  return noPath.replace(/\.[^.]+$/, '') || noPath;
}

function emptyError() {
  const e = new Error('Empty CSV file');
  e.code = 'errCsvEmpty';
  return e;
}

/**
 * Liest CSV-Text.
 *
 * @param {string} text
 * @param {CsvOptions} [opts]
 *   `delimiter`: `auto`, `comma`, `semicolon`, `tab`, `pipe` oder ein Zeichen;
 *   `detectTypes: false` lässt jede Zelle, wie sie in der Datei steht (Spaltentyp `text`);
 *   `textColumns`: columns taken as text;
 *   `hasHeader`: `'auto'` wertet die erste Zeile aus (Kopf, wenn nicht alle Felder Zahlen sind und Daten folgen)
 * @returns {{ format: 'csv', sheets: Array<{ name: string, rowCount: number, columns: Array<{ name: string, shortName: string } & import('./column-types.js').TypedColumn> }> }}
 * @throws {Error} mit `code: 'errCsvEmpty'`, wenn keine Datensätze übrig bleiben
 */
export function parseCsvText(text, opts = {}) {
  const skipRows = skippedRows(opts);
  const sep = stripSepLine(stripBom(String(text ?? '')));
  let s = normalizeEol(sep.text);
  if (skipRows > 0) s = s.split('\n').slice(skipRows).join('\n');
  if (!s.trim()) throw emptyError();

  const delimiter = explicitDelimiter(opts) || sep.delim || detectDelimiter(s);
  const rows = readCsvRecords(s, { delimiter });
  const colCount = rows.reduce((width, row) => Math.max(width, row.length), 0);
  return toCsvSheet(rows, colCount, opts);
}

/** @param {CsvOptions} opts */
function explicitDelimiter(opts) {
  const key = opts.delimiter;
  return key && key !== 'auto' ? (DELIMITER_MAP[key] ?? key) : '';
}

/** @param {CsvOptions} opts */
function skippedRows(opts) {
  return Math.max(0, Math.floor(Number(opts.skipRows) || 0));
}

/** @param {string[]} first @param {CsvOptions} opts */
function canBeHeader(first, opts) {
  return opts.hasHeader === 'auto' ? !first.every(v => parseNumeric(v) !== null) : opts.hasHeader !== false;
}

/** @param {string[][]} rows @param {number} colCount @param {CsvOptions} opts */
function toCsvSheet(rows, colCount, opts) {
  if (rows.length === 0) throw emptyError();
  const hasHeader = (opts.hasHeader !== 'auto' || rows.length > 1) && canBeHeader(rows[0], opts);
  const header = hasHeader ? rows[0] : null;
  const data = hasHeader ? rows.slice(1) : rows;

  const columns = [];
  for (let c = 0; c < colCount; c++) {
    const raw = data.map(r => {
      const v = c < r.length ? r[c].trim() : '';
      return v === '' ? null : v;
    });
    const name = header ? (header[c] || '').trim() : '';
    const shortName = `C${c + 1}`;
    columns.push({ name, shortName, ...typeFileColumn(raw, { sheet: 0, column: c, name: name || shortName }, opts) });
  }
  return { format: 'csv', sheets: [{ name: basename(opts.filename), rowCount: data.length, columns }] };
}

/**
 * Liest CSV-Bytes: dekodiert (Vorgabe UTF-8, unbekannte Kodierung fällt auf
 * UTF-8 zurück), entfernt das BOM und ruft `parseCsvText`.
 *
 * @param {ArrayBuffer} buffer
 * @param {CsvOptions} [opts]
 * @returns {Promise<ReturnType<typeof parseCsvText>>}
 */
export async function parseCsv(buffer, opts = {}) {
  return parseCsvText(stripBom(csvDecoder(opts.encoding).decode(buffer)), opts);
}

/** @param {string} [encoding] */
function csvDecoder(encoding) {
  try {
    return new TextDecoder(encoding || 'utf-8');
  } catch {
    return new TextDecoder('utf-8');
  }
}

/**
 * Follow CSV record boundaries in a file chunk. A detection scanner stores
 * widths only. A table scanner supplies complete records to Papa.
 * @param {string} delimiter
 * @param {CsvOptions} [opts]
 * @param {ImportBudget} [budget]
 */
function recordScanner(delimiter, opts, budget) {
  const parser = budget ? new Papa.Parser({ delimiter, newline: '\n' }) : null;
  /** @type {string[][]} */
  const rows = [];
  /** @type {number[]} */
  const widths = [];
  /** @type {string[]} */
  let parts = [];
  let maxWidth = 0;
  let header = opts?.hasHeader !== false;
  let width = 1;
  let chars = 0;
  let fieldStart = true;
  let quoted = false;
  let closing = false;
  let padding = 0;
  let paddingText = '';
  /** @type {ImportError|null} */
  let paddingFailure = null;
  let nonblank = false;
  let carry = '';

  /** @param {number} count @param {number} columns */
  function checkTable(count, columns) {
    budget.check('rows', count);
    budget.check('columns', columns);
    budget.check('cells', count * columns);
  }

  /** @param {string} ch @param {number} [extra] */
  function fieldChar(ch, extra = 0) {
    chars += 1 + extra;
    budget?.check('fieldChars', chars);
    nonblank ||= ch.trim() !== '';
  }

  /** @param {string} ch */
  function appendPadding(ch) {
    padding++;
    if (!budget || paddingFailure) return;
    try {
      budget.check('fieldChars', chars + 1 + padding);
      paddingText += ch;
    } catch (error) {
      if (!(error instanceof ImportError) || error.code !== 'limitExceeded') throw error;
      paddingFailure = error;
      paddingText = '';
    }
  }

  function clearPadding() {
    padding = 0;
    paddingText = '';
    paddingFailure = null;
  }

  function keepPadding() {
    if (paddingFailure) throw paddingFailure;
    if (paddingText) parts.push(paddingText);
    nonblank = true;
  }

  function endField() {
    quoted = closing = false;
    chars = 0;
    clearPadding();
    fieldStart = true;
  }

  function endRecord() {
    if (!parser) {
      if (width > 1 || nonblank) widths.push(width);
    } else {
      const row = parser.parse(parts.join('')).data[0];
      if (row && !isBlank(row)) {
        if (!rows.length) header = canBeHeader(row, opts);
        for (const cell of row) budget.check('fieldChars', cell.length);
        maxWidth = Math.max(maxWidth, row.length);
        checkTable(rows.length + 1 - Number(header), maxWidth);
        rows.push(row);
      }
    }
    parts = [];
    width = 1;
    nonblank = false;
    endField();
  }

  /** @param {string} chunk @param {boolean} [eof] */
  function scan(chunk, eof = false) {
    if (!parser && widths.length >= DETECT_SAMPLE) return;
    const text = carry + chunk;
    carry = '';
    let start = 0;
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      let separator = false;
      if ((!quoted || closing) && ch === delimiter[0]) {
        if (!eof && i + delimiter.length > text.length && delimiter.startsWith(text.slice(i))) {
          carry = text.slice(i);
          break;
        }
        separator = text.startsWith(delimiter, i);
      }
      if (quoted) {
        if (!closing) {
          if (ch === '"') closing = true;
          else fieldChar(ch);
          i++;
          continue;
        }
        if (!padding && ch === '"') {
          fieldChar(ch);
          closing = false;
          i++;
          continue;
        }
        if (!separator && ch !== '\n') {
          if (ch.trim() === '') {
            if (parser && start < i) parts.push(text.slice(start, i));
            appendPadding(ch);
            start = i + 1;
          } else {
            // A malformed closing quote and the following whitespace are
            // data. The next quote can still terminate the field.
            if (padding) keepPadding();
            const nextQuote = ch === '"';
            fieldChar('"', padding + Number(!nextQuote));
            closing = nextQuote;
            clearPadding();
          }
          i++;
          continue;
        }
      }
      if (separator) {
        width++;
        if (parser) checkTable(rows.length + 1 - Number(header), Math.max(width, maxWidth));
        endField();
        i += delimiter.length;
      } else if (ch === '\n') {
        i++;
        if (parser) parts.push(text.slice(start, i));
        endRecord();
        if (!parser && widths.length >= DETECT_SAMPLE) return;
        start = i;
      } else {
        if (fieldStart && ch === '"') quoted = true;
        else fieldChar(ch);
        fieldStart = false;
        i++;
      }
    }
    if (parser && start < i) parts.push(text.slice(start, i));
    if (eof) {
      if (padding) keepPadding();
      endRecord();
    }
  }

  return {
    delimiter, widths, scan,
    result() {
      scan('', true);
      const hasHeader = header && (opts.hasHeader !== 'auto' || rows.length > 1);
      checkTable(rows.length - Number(hasHeader && rows.length > 0), maxWidth);
      return toCsvSheet(rows, maxWidth, opts);
    },
  };
}

/**
 * Evaluate the legacy delimiter candidates using at most ten record widths
 * per candidate. An earlier consistent sample wins once the preceding
 * candidates can no longer tie it.
 * @param {string|null} known
 */
function delimiterProbe(known) {
  const candidates = known ? [] : CANDIDATES.map(key => recordScanner(key));
  const seen = new Set();
  let detected = known;

  function fallback() {
    return CANDIDATES.find(c => !seen.has(c)) ?? '\u001F';
  }

  return {
    get detected() { return detected; },
    /** @param {string} text */
    scan(text) {
      if (detected) return;
      for (const c of CANDIDATES) if (text.includes(c)) seen.add(c);
      for (const candidate of candidates) candidate.scan(text);

      let canTie = true;
      for (const { delimiter, widths } of candidates) {
        if (widths[0] >= 2 && widths.every(width => width === widths[0])) {
          if (canTie && widths.length === DETECT_SAMPLE) {
            detected = delimiter;
            return;
          }
          canTie = false;
        } else if (widths.length === 0) {
          canTie = false;
        }
      }
      if (candidates.every(c => c.widths.length === DETECT_SAMPLE)) {
        detected = bestDelimiter(candidates)?.delimiter ?? (seen.size === CANDIDATES.length ? fallback() : null);
      }
    },
    finish() {
      if (detected) return detected;
      for (const candidate of candidates) candidate.scan('', true);
      return bestDelimiter(candidates)?.delimiter ?? fallback();
    },
  };
}

/**
 * The optional sep line is at most eight UTF-16 code units with BOM and CRLF.
 * Keep enough input to identify it regardless of input chunk boundaries.
 * @param {(text: string, delim: string|null) => void} next
 */
function sepPrefix(next) {
  let prefix = '';
  let reading = true;
  return (text, eof = false) => {
    if (!reading) {
      next(text, null);
      return;
    }
    const take = 8 - prefix.length;
    prefix += text.slice(0, take);
    if (!eof && couldBeSepPrefix(prefix)) return;
    reading = false;
    const sep = stripSepLine(prefix);
    next(sep.text + text.slice(take), sep.delim);
    prefix = '';
  };
}

function couldBeSepPrefix(prefix) {
  const text = stripBom(prefix);
  if (text.length <= 4) return 'sep='.startsWith(text.toLowerCase());
  return /^sep=.\r?$/i.test(text) && !text.includes('\n');
}

/**
 * @template Result
 * @param {CsvOptions} opts
 * @param {(delimiter: string|null) => { scan(text: string): void, finish(): Result, detected?: string|null }} prepare
 */
function csvFileScanner(opts, prepare) {
  let skip = skippedRows(opts);
  let delimiter = explicitDelimiter(opts);
  let pendingCR = false;
  let boms = 2; // parseCsv and parseCsvText each strip a leading BOM.
  let nonblank = false;
  let recordBoms = 2; // readCsvRecords and Papa's string entry point each strip one.
  /** @type {ReturnType<typeof prepare>|undefined} */
  let records;

  const startRecords = sepPrefix((text, sep) => {
    records ??= prepare(delimiter || sep);
    while (recordBoms > 0 && text.charCodeAt(0) === 0xfeff) {
      recordBoms--;
      text = text.slice(1);
    }
    if (text) {
      recordBoms = 0;
      records.scan(text);
    }
  });
  const primary = sepPrefix((text, sep) => {
    delimiter ||= sep;
    if (text) {
      const startsAfterCR = pendingCR && text[0] === '\n';
      pendingCR = text.endsWith('\r');
      if (startsAfterCR) text = text.slice(1);
    }
    text = normalizeEol(text);
    let offset = 0;
    while (skip > 0) {
      const end = text.indexOf('\n', offset);
      if (end === -1) return;
      offset = end + 1;
      skip--;
    }
    const body = text.slice(offset);
    nonblank ||= body.trim() !== '';
    startRecords(body);
  });

  return {
    get detected() { return records?.detected; },
    /** @param {string} text */
    scan(text) {
      while (boms > 0 && text.charCodeAt(0) === 0xfeff) {
        boms--;
        text = text.slice(1);
      }
      if (text) {
        boms = 0;
        primary(text);
      }
    },
    finish() {
      primary('', true);
      if (!nonblank) throw emptyError();
      startRecords('', true);
      return records.finish();
    },
  };
}

/**
 * Read a CSV or TSV file incrementally with the same options as parseCsv.
 * @param {Pick<File, 'size'|'stream'>} file
 * @param {CsvOptions} opts
 * @param {{ budget: ImportBudget, signal?: AbortSignal,
 *   onProgress?: (progress: { readBytes: number, totalBytes: number }) => void }} context
 * @returns {Promise<ReturnType<typeof parseCsvText>>}
 */
export async function parseCsvFile(file, opts = {}, { budget, signal, onProgress }) {
  function checkAborted() {
    if (signal?.aborted) throw new ImportError('cancelled');
  }

  checkAborted();
  budget.check('fileBytes', file.size);
  let highWater = 0;
  /** @param {{ scan(text: string): void, detected?: string|null }} scanner */
  async function read(scanner) {
    checkAborted();
    const decoder = csvDecoder(opts.encoding);
    const reader = file.stream().getReader();
    const cancel = () => reader.cancel().catch(() => {});
    signal?.addEventListener('abort', cancel, { once: true });
    let readBytes = 0;
    let nextYield = performance.now() + 16;
    let firstChunk = true;

    async function yieldToBrowser() {
      await new Promise(resolve => setTimeout(resolve, 0));
      checkAborted();
      nextYield = performance.now() + 16;
    }

    try {
      while (true) {
        checkAborted();
        const { value, done } = await reader.read();
        checkAborted();
        if (done) break;
        readBytes += value.byteLength;
        if (readBytes > highWater) budget.add('fileBytes', readBytes - highWater);
        // Browser File streams usually supply 64 KiB chunks. Limit individual
        // decoder and scanner calls for sources that produce larger chunks.
        for (let offset = 0; offset < value.length; offset += 64 * 1024) {
          scanner.scan(decoder.decode(value.subarray(offset, offset + 64 * 1024), { stream: true }));
          if (performance.now() >= nextYield) await yieldToBrowser();
          if (scanner.detected) break;
        }
        if (readBytes > highWater) {
          highWater = readBytes;
          onProgress?.({ readBytes, totalBytes: file.size });
        }
        checkAborted();
        if (firstChunk || performance.now() >= nextYield) await yieldToBrowser();
        firstChunk = false;
        if (scanner.detected) return;
      }
      scanner.scan(decoder.decode());
      await yieldToBrowser();
    } finally {
      signal?.removeEventListener('abort', cancel);
      await cancel();
      reader.releaseLock();
    }
  }

  let delimiter = explicitDelimiter(opts);
  if (!delimiter) {
    const probe = csvFileScanner(opts, delimiterProbe);
    await read(probe);
    delimiter = probe.detected ?? probe.finish();
  }
  const output = csvFileScanner({ ...opts, delimiter }, key => {
    const scanner = recordScanner(Papa.BAD_DELIMITERS.includes(key) ? ',' : key, opts, budget);
    return { scan: scanner.scan, finish: scanner.result };
  });
  await read(output);
  return output.finish();
}
