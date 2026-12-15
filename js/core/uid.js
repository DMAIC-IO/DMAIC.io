/**
 * D.Mike — unique id helper (uid.js)
 *
 * `crypto.randomUUID` is gated behind a **secure context**: over plain http on
 * anything but localhost the browser does not expose it at all, and calling it
 * throws `TypeError: crypto.randomUUID is not a function`. The app is served
 * over https in production, but a dev or nightly host reached over http is an
 * ordinary situation — and there the throw took down every code path that
 * creates something, starting with opening a module.
 *
 * `crypto.getRandomValues` carries no such gate, so the fallback below is a
 * real v4 UUID from real random bytes, not a weaker id. `Math.random` is the
 * last resort for an environment that has no `crypto` object whatsoever.
 *
 * `uids(n)` is the bulk form for many ids at once (row ids of a 100 000-row
 * sheet): one `crypto.randomUUID` call costs ~1 µs in Chromium, so 100 000 of
 * them took ~90 ms. `uids` fills the random bytes in batches and formats them
 * through a byte → hex table instead; the ids are the same v4 UUIDs.
 */

/** Format 16 random bytes as a v4 UUID. */
function _format(bytes) {
  bytes[6] = (bytes[6] & 0x0f) | 0x40;   // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80;   // variant 10xx
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Generate a v4 UUID — in every context, secure or not.
 * @returns {string}
 */
export function uid() {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    if (typeof crypto.getRandomValues === 'function') {
      return _format(crypto.getRandomValues(new Uint8Array(16)));
    }
  }
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return _format(bytes);
}

/** Byte → two lowercase hex digits. */
const HEX = Array.from({ length: 256 }, (_, b) => b.toString(16).padStart(2, '0'));

/** `crypto.getRandomValues` fills at most 65 536 bytes per call: 4096 ids. */
const BATCH_IDS = 4096;

/**
 * Fill `bytes` with random bytes: `crypto.getRandomValues` where it exists,
 * else `Math.random` (the same last resort as `uid()`).
 * @param {Uint8Array} bytes
 */
function _fillRandom(bytes) {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return;
  }
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
}

/**
 * Generate `count` v4 UUIDs at once — the same ids as `count` calls of `uid()`,
 * for bulk use (one id per row of a large table).
 * @param {number} count number of ids (an integer >= 0)
 * @returns {string[]}
 */
export function uids(count) {
  const out = new Array(count);
  const bytes = new Uint8Array(Math.min(count, BATCH_IDS) * 16);
  for (let start = 0; start < count; start += BATCH_IDS) {
    const n = Math.min(BATCH_IDS, count - start);
    const b = n * 16 === bytes.length ? bytes : bytes.subarray(0, n * 16);
    _fillRandom(b);
    for (let k = 0, o = 0; k < n; k++, o += 16) {
      out[start + k] = HEX[b[o]] + HEX[b[o + 1]] + HEX[b[o + 2]] + HEX[b[o + 3]] + '-'
        + HEX[b[o + 4]] + HEX[b[o + 5]] + '-'
        + HEX[(b[o + 6] & 0x0f) | 0x40] + HEX[b[o + 7]] + '-'
        + HEX[(b[o + 8] & 0x3f) | 0x80] + HEX[b[o + 9]] + '-'
        + HEX[b[o + 10]] + HEX[b[o + 11]] + HEX[b[o + 12]] + HEX[b[o + 13]] + HEX[b[o + 14]] + HEX[b[o + 15]];
    }
  }
  return out;
}
