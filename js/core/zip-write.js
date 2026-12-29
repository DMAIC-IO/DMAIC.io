/**
 * D.Mike — Minimal ZIP writer (core/zip-write.js)
 *
 * Packs text files into one archive for a download; the counterpart of the
 * reader core/parser/zip.js. Entries are stored without compression, names
 * are UTF-8 and flagged as such, so umlauts survive in every unpacker.
 *
 * Does NOT support: compression, folders of their own, ZIP64. More than
 * 65,534 entries or 4 GB are refused.
 */

const SIG_LFH = 0x04034b50; // local file header
const SIG_CD = 0x02014b50; // central directory entry
const SIG_EOCD = 0x06054b50; // end of central directory record
const VERSION = 20; // ZIP 2.0
const FLAG_UTF8 = 0x0800;
// 0xFFFF and 0xFFFFFFFF announce ZIP64.
const MAX_ENTRIES = 0xFFFE;
const MAX_SIZE = 0xFFFFFFFE;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** @param {Uint8Array} bytes @returns {number} CRC-32 as ZIP uses it */
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** @param {Date} d @returns {{ time: number, date: number }} local time in DOS form, two-second steps */
function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * Pack text files into a ZIP archive.
 * @param {ReadonlyArray<{ name: string, content: string }>} files unique names (`uniqueFileNames`)
 * @param {Date} [now] time stamp of all entries
 * @returns {Uint8Array<ArrayBuffer>} the archive
 * @throws {Error} on a doubled name, too many entries or an archive of 4 GB and more
 */
export function buildZip(files, now = new Date()) {
  if (files.length > MAX_ENTRIES) throw new Error(`zip: ${files.length} entries, at most ${MAX_ENTRIES}`);
  if (new Set(files.map((f) => f.name)).size !== files.length) throw new Error('zip: entry names must be unique');
  const encoder = new TextEncoder();
  const stamp = dosTime(now);
  const entries = files.map((f) => {
    const data = encoder.encode(f.content);
    return { name: encoder.encode(f.name), data, crc: crc32(data) };
  });
  const directory = entries.reduce((sum, e) => sum + 46 + e.name.length, 0);
  const total = entries.reduce((sum, e) => sum + 30 + e.name.length + e.data.length, directory + 22);
  if (total > MAX_SIZE) throw new Error('zip: archive too large');

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let pos = 0;
  const u16 = (/** @type {number} */ v) => { view.setUint16(pos, v, true); pos += 2; };
  const u32 = (/** @type {number} */ v) => { view.setUint32(pos, v, true); pos += 4; };
  const raw = (/** @type {Uint8Array} */ b) => { out.set(b, pos); pos += b.length; };
  /** The fields both headers share, from "version needed" to the extra length. @param {typeof entries[number]} e */
  const common = (e) => {
    u16(VERSION); u16(FLAG_UTF8); u16(0); // stored
    u16(stamp.time); u16(stamp.date);
    u32(e.crc); u32(e.data.length); u32(e.data.length);
    u16(e.name.length); u16(0);
  };

  const offsets = entries.map((e) => {
    const offset = pos;
    u32(SIG_LFH); common(e); raw(e.name); raw(e.data);
    return offset;
  });
  const start = pos;
  entries.forEach((e, i) => {
    u32(SIG_CD); u16(VERSION); common(e);
    u16(0); u16(0); u16(0); u32(0); // comment length, disk, internal and external attributes
    u32(offsets[i]); raw(e.name);
  });
  u32(SIG_EOCD); u16(0); u16(0); u16(entries.length); u16(entries.length);
  u32(directory); u32(start); u16(0);
  return out;
}

/**
 * Number repeated file names before the extension (`a.html`, `a_2.html`).
 * Compared without case, as Windows and macOS do when unpacking.
 * @param {ReadonlyArray<string>} names
 * @returns {string[]} as many names, each once
 */
export function uniqueFileNames(names) {
  const taken = new Set();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${stem}_${n}${ext}`;
    taken.add(free.toLowerCase());
    return free;
  });
}
