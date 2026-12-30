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
 * Follow the boundaries of quoted fields without accumulating an oversized
 * record. Papa still tokenizes complete records and supplies the field values.
 * During delimiter detection a rejected candidate retains only its sample widths.
 * @param {string} delimiter
 * @param {CsvOptions} opts
 * @param {ImportBudget} budget
 * @param {boolean} probing
 */
function recordScanner(delimiter, opts, budget, probing) {
  const parser = new Papa.Parser({ delimiter, newline: '\n' });
  /** @type {string[][]} */
  const rows = [];
  /** @type {number[]} */
  const widths = [];
  /** @type {string[]} */
  let parts = [];
  /** @type {ImportError|null} */
  let failure = null;
  let maxWidth = 0;
  let header = opts.hasHeader !== false;
  let width = 1;
  let chars = 0;
  let fieldStart = true;
  let quoted = false;
  let closing = false;
  let padding = 0;
  let nonblank = false;
  let carry = '';

  /** @param {import('../import-limits.js').ImportMetric} metric @param {number} actual */
  function check(metric, actual) {
    if (failure) return;
    try {
      budget.check(metric, actual);
    } catch (error) {
      if (!probing || !(error instanceof ImportError) || error.code !== 'limitExceeded') throw error;
      failure = error;
      parts = [];
      rows.length = 0;
    }
  }

  /** @param {number} count @param {number} columns */
  function checkTable(count, columns) {
    check('rows', count);
    check('columns', columns);
    check('cells', count * columns);
  }

  /** @param {string} ch @param {number} [extra] */
  function fieldChar(ch, extra = 0) {
    chars += 1 + extra;
    check('fieldChars', chars);
    nonblank ||= ch.trim() !== '';
  }

  function endField() {
    quoted = closing = false;
    padding = chars = 0;
    fieldStart = true;
  }

  function endRecord() {
    const sampled = widths.length < DETECT_SAMPLE;
    if (failure) {
      if (sampled && (width > 1 || nonblank)) widths.push(width);
    } else {
      const row = parser.parse(parts.join('')).data[0];
      if (row && !isBlank(row)) {
        if (sampled) widths.push(row.length);
        if (!rows.length) header = canBeHeader(row, opts);
        for (const cell of row) check('fieldChars', cell.length);
        maxWidth = Math.max(maxWidth, row.length);
        checkTable(rows.length + 1 - Number(header), maxWidth);
        if (!failure) rows.push(row);
      }
    }
    parts = [];
    width = 1;
    nonblank = false;
    endField();
  }

  /** @param {string} chunk @param {boolean} [eof] */
  function scan(chunk, eof = false) {
    if (failure && widths.length >= DETECT_SAMPLE) return;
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
            padding++;
          } else {
            // A malformed closing quote is data. After whitespace this
            // character can itself be the next closing quote.
            const nextQuote = ch === '"';
            fieldChar('"', padding + Number(!nextQuote));
            closing = nextQuote;
            padding = 0;
          }
          i++;
          continue;
        }
      }
      if (separator) {
        width++;
        checkTable(rows.length + 1 - Number(header), Math.max(width, maxWidth));
        endField();
        i += delimiter.length;
      } else if (ch === '\n') {
        i++;
        if (!failure) parts.push(text.slice(start, i));
        endRecord();
        if (failure && widths.length >= DETECT_SAMPLE) return;
        start = i;
      } else {
        if (fieldStart && ch === '"') quoted = true;
        else fieldChar(ch);
        fieldStart = false;
        i++;
      }
    }
    if (!failure && start < i) parts.push(text.slice(start, i));
    if (eof) endRecord();
  }

  return {
    delimiter, widths, scan,
    get failure() { return failure; },
    select() {
      if (failure) throw failure;
      probing = false;
    },
    result() {
      const hasHeader = header && (opts.hasHeader !== 'auto' || rows.length > 1);
      checkTable(rows.length - Number(hasHeader && rows.length > 0), maxWidth);
      if (failure) throw failure;
      return toCsvSheet(rows, maxWidth, opts);
    },
  };
}

/**
 * Try the legacy delimiter candidates on complete records. An earlier
 * consistent sample wins once the preceding candidates can no longer tie it.
 * @param {string|null} delimiter @param {CsvOptions} opts @param {ImportBudget} budget
 */
function delimitedRecords(delimiter, opts, budget) {
  const fallback = '\u001F';
  let selected = delimiter
    ? recordScanner(Papa.BAD_DELIMITERS.includes(delimiter) ? ',' : delimiter, opts, budget, false)
    : null;
  let candidates = selected ? [] : [...CANDIDATES, fallback].map(key => recordScanner(key, opts, budget, true));
  const seen = new Set();

  /** @param {ReturnType<typeof recordScanner>} candidate */
  function pick(candidate) {
    candidate.select();
    selected = candidate;
    candidates = [];
  }

  /** @param {string} text */
  function scan(text) {
    if (selected) {
      selected.scan(text);
      return;
    }
    for (const c of CANDIDATES) if (text.includes(c)) seen.add(c);
    for (const candidate of candidates) candidate.scan(text);

    let canTie = true;
    const samples = candidates.slice(0, CANDIDATES.length);
    for (const candidate of samples) {
      const { widths } = candidate;
      if (widths[0] >= 2 && widths.every(width => width === widths[0])) {
        if (canTie && widths.length === DETECT_SAMPLE) {
          pick(candidate);
          return;
        }
        canTie = false;
      } else if (widths.length === 0) {
        canTie = false;
      }
    }
    if (samples.every(c => c.widths.length === DETECT_SAMPLE)) {
      const best = bestDelimiter(samples);
      if (best || seen.size === CANDIDATES.length) {
        pick(best ?? candidates[CANDIDATES.length]);
        return;
      }
    }
    if (candidates.every(c => c.failure)) throw (bestDelimiter(samples) ?? candidates[0]).failure;
  }

  return {
    scan,
    finish() {
      if (selected) {
        selected.scan('', true);
        return selected.result();
      }
      for (const candidate of candidates) candidate.scan('', true);
      const best = bestDelimiter(candidates.slice(0, CANDIDATES.length));
      const firstAbsent = CANDIDATES.findIndex(c => !seen.has(c));
      return (best ?? candidates[firstAbsent < 0 ? CANDIDATES.length : firstAbsent]).result();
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

/** @param {CsvOptions} opts @param {ImportBudget} budget */
function csvFileScanner(opts, budget) {
  let skip = skippedRows(opts);
  let delimiter = explicitDelimiter(opts);
  let pendingCR = false;
  let boms = 2; // parseCsv and parseCsvText each strip a leading BOM.
  let nonblank = false;
  let recordBoms = 2; // readCsvRecords and Papa's string entry point each strip one.
  /** @type {ReturnType<typeof delimitedRecords>|undefined} */
  let records;

  const startRecords = sepPrefix((text, sep) => {
    records ??= delimitedRecords(delimiter || sep, opts, budget);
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
  const decoder = csvDecoder(opts.encoding);
  const parser = csvFileScanner(opts, budget);
  const reader = file.stream().getReader();
  const cancel = () => reader.cancel().catch(() => {});
  let readBytes = 0;
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      checkAborted();
      const { value, done } = await reader.read();
      checkAborted();
      if (done) break;
      budget.add('fileBytes', value.byteLength);
      parser.scan(decoder.decode(value, { stream: true }));
      readBytes += value.byteLength;
      onProgress?.({ readBytes, totalBytes: file.size });
    }
    parser.scan(decoder.decode());
    return parser.finish();
  } finally {
    signal?.removeEventListener('abort', cancel);
    await cancel();
    reader.releaseLock();
  }
}
