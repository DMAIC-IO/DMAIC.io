/**
 * Minimal ZIP reader for the STORED and DEFLATE entries used in spreadsheets.
 * ZIP64, encryption and split archives are unsupported.
 */
import { ImportError } from '../import-errors.js';

const SIG_LFH = 0x04034b50;
const SIG_CD = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_DESCRIPTOR = 0x08074b50;

/** @typedef {ReturnType<import('../import-limits.js').createImportBudget>} ImportBudget */

/**
 * Read a ZIP archive. With `collect: false`, verify each entry and report its
 * name without retaining a copy of the expanded bytes.
 * @param {ArrayBuffer} buffer
 * @param {{ budget?: ImportBudget, signal?: AbortSignal, collect?: boolean, select?: (name: string, rawName: Uint8Array) => boolean, onEntry?: (name: string, rawName: Uint8Array) => void }} [options]
 * @returns {Promise<Map<string, Uint8Array>>} map from file names to expanded bytes
 */
export async function readZip(buffer, { budget, signal, collect = true, select, onEntry } = {}) {
  checkAborted(signal);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const end = findEnd(view);
  const entries = new Map();
  let offset = end.start;
  for (let i = 0; i < end.count; i++) {
    checkAborted(signal);
    if (offset + 46 > end.offset || view.getUint32(offset, true) !== SIG_CD) {
      throw new Error('zip: invalid central directory entry');
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const uncompSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const disk = view.getUint16(offset + 34, true);
    const localOffset = view.getUint32(offset + 42, true);
    const nameOffset = offset + 46;
    offset = nameOffset + nameLen + extraLen + commentLen;
    if (offset > end.offset || disk !== 0 || flags & 0x2041) throw new Error('zip: unsupported or truncated entry');
    validateExtra(view, nameOffset + nameLen, extraLen);
    const rawName = bytes.subarray(nameOffset, nameOffset + nameLen);
    // Minitab sometimes prefixes every entry with a slash.
    const name = bytesToText(rawName).replace(/^\/+/, '');
    const compressed = localData(view, bytes, end.start, { localOffset, flags, method, rawName, compSize, uncompSize });
    const keep = collect && name !== '' && !name.endsWith('/') && (!select || select(name, rawName));
    let entryBytes = 0;
    const measure = (size) => {
      entryBytes += size;
      budget?.check('entryBytes', entryBytes);
      budget?.add('expandedBytes', size);
      // A second ZIP reader may allocate according to the header. Require it
      // to describe the same data we measured, after checking the actual bytes.
      if (entryBytes > uncompSize) throw new Error('zip: uncompressed size mismatch');
    };
    let data;
    if (method === 0) {
      measure(compressed.byteLength);
      if (keep && entryBytes === uncompSize) data = new Uint8Array(compressed);
    } else if (method === 8) {
      data = await inflateRaw(compressed, keep, measure, signal);
    } else {
      throw new Error(`zip: unsupported compression method ${method}`);
    }
    if (entryBytes !== uncompSize) throw new Error('zip: uncompressed size mismatch');
    if (keep) entries.set(name, data);
    onEntry?.(name, rawName);
  }
  if (offset !== end.offset) throw new Error('zip: central directory size mismatch');
  return entries;
}

function checkAborted(signal) {
  if (signal?.aborted) throw new ImportError('cancelled');
}

/** Match the local header and its optional descriptor to the central directory. */
function localData(view, bytes, end, { localOffset, flags, method, rawName, compSize, uncompSize }) {
  if (localOffset + 30 > end || view.getUint32(localOffset, true) !== SIG_LFH) {
    throw new Error('zip: invalid local file header');
  }
  const nameLength = view.getUint16(localOffset + 26, true);
  const extraLength = view.getUint16(localOffset + 28, true);
  const nameStart = localOffset + 30;
  const dataStart = nameStart + nameLength + extraLength;
  const dataEnd = dataStart + compSize;
  if (dataEnd > end || nameLength !== rawName.length || rawName.some((b, i) => b !== bytes[nameStart + i])
      || view.getUint16(localOffset + 6, true) !== flags || view.getUint16(localOffset + 8, true) !== method) {
    throw new Error('zip: local file header mismatch');
  }
  validateExtra(view, nameStart + nameLength, extraLength);
  const localComp = view.getUint32(localOffset + 18, true);
  const localUncomp = view.getUint32(localOffset + 22, true);
  const descriptor = (flags & 8) !== 0;
  if ((localComp !== compSize && !(descriptor && localComp === 0))
      || (localUncomp !== uncompSize && !(descriptor && localUncomp === 0))) {
    throw new Error('zip: local file size mismatch');
  }
  if (descriptor) {
    let at = dataEnd;
    if (at + 12 > end) throw new Error('zip: truncated data descriptor');
    if (view.getUint32(at, true) === SIG_DESCRIPTOR) at += 4;
    if (at + 12 > end || view.getUint32(at + 4, true) !== compSize || view.getUint32(at + 8, true) !== uncompSize) {
      throw new Error('zip: data descriptor mismatch');
    }
  }
  return bytes.subarray(dataStart, dataEnd);
}

function validateExtra(view, start, length) {
  const end = start + length;
  for (let at = start; at < end;) {
    if (at + 4 > end) throw new Error('zip: truncated extra field');
    if (view.getUint16(at, true) === 1) throw new Error('zip: ZIP64 archives are not supported');
    at += 4 + view.getUint16(at + 2, true);
    if (at > end) throw new Error('zip: truncated extra field');
  }
}

/** Measure each output chunk before retaining it. */
async function inflateRaw(compressed, collect, measure, signal) {
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  signal?.addEventListener('abort', cancel, { once: true });
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      checkAborted(signal);
      const { value, done } = await reader.read();
      checkAborted(signal);
      if (done) break;
      measure(value.byteLength);
      total += value.byteLength;
      if (collect) chunks.push(value);
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    await cancel();
    reader.releaseLock();
  }
  if (!collect) return;
  if (chunks.length === 1) return chunks[0];
  const data = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

/** Locate the last end-of-central-directory record used by spreadsheet readers. */
function findEnd(view) {
  const end = view.byteLength;
  for (let offset = end - 4; offset >= Math.max(0, end - 22 - 65535); offset--) {
    if (view.getUint32(offset, true) !== SIG_EOCD) continue;
    if (offset + 22 > end || offset + 22 + view.getUint16(offset + 20, true) !== end) break;
    const count = view.getUint16(offset + 10, true);
    const size = view.getUint32(offset + 12, true);
    const start = view.getUint32(offset + 16, true);
    if (count === 0xffff || view.getUint16(offset + 4, true) !== 0
        || view.getUint16(offset + 6, true) !== 0 || view.getUint16(offset + 8, true) !== count
        || start + size !== offset) throw new Error('zip: unsupported central directory');
    return { offset, start, count };
  }
  throw new Error('zip: end-of-central-directory record not found');
}

/** Decode raw bytes as UTF-8 text. */
export function bytesToText(u8) {
  return new TextDecoder('utf-8').decode(u8);
}
