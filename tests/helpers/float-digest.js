/**
 * Digest of a list of doubles: FNV-1a over their bytes, so one flipped last
 * bit changes it.
 * @param {ArrayLike<number>|undefined} values
 * @returns {string|null} `<length>:<8 hex characters>`, null without values
 */
export function digest(values) {
  if (!values) return null;
  const bytes = new Uint8Array(Float64Array.from(values).buffer);
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  return `${values.length}:${(h >>> 0).toString(16).padStart(8, '0')}`;
}
