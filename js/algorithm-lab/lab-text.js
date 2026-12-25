/**
 * Algorithm Lab — texts of the algorithm files in one language.
 */
import { stripTermTokens, stripRefTokens } from '../core/markdown-parser.js';

/**
 * A `{ de, en }` value in one language; plain text stays as it is.
 * @param {any} value @param {string} lang
 * @returns {string}
 */
export function locValue(value, lang) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return value[lang] ?? value.en ?? value.de ?? '';
  return String(value);
}

/**
 * Name of an algorithm as plain text: glossary and citation tokens become
 * their label.
 * @param {{ name?: any }|null|undefined} algo @param {string} lang
 * @returns {string}
 */
export function algoPlainName(algo, lang) {
  return stripRefTokens(stripTermTokens(locValue(algo?.name, lang)));
}
