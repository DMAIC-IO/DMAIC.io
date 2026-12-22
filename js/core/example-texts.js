/**
 * D.Mike — Example texts (example-texts.js)
 *
 * Example files are written in German. A table `texts.<lang>.json` next to
 * them (`resources/examples/` of a module, `examples/` for the shared files)
 * maps each German text to its translation; the ExamplesRegistry applies it
 * when an example is loaded. Pure functions, shared with the build gate.
 */

/** Language the example files themselves are written in. */
export const EXAMPLE_SOURCE_LANGUAGE = 'de';

/** Languages with a text table. */
export const EXAMPLE_TEXT_LANGUAGES = Object.freeze(['en']);

/**
 * Copy of a JSON value in which every string that is an entry of `texts` is
 * replaced by its translation. Only whole strings match, object keys stay.
 * @param {any} value
 * @param {Record<string, string>} texts
 * @returns {any}
 */
export function translateTexts(value, texts) {
  if (typeof value === 'string') return Object.hasOwn(texts, value) ? texts[value] : value;
  if (Array.isArray(value)) return value.map((v) => translateTexts(v, texts));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translateTexts(v, texts)]));
  }
  return value;
}
