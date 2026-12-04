/**
 * Build gate: one display locale per app language. Only `js/core/locale.js`
 * names a locale; everything else calls `localeOf(lang)`. A locale written as
 * text, or a date formatted without one (browser language), is an error.
 * Lines that start with `//` or `*` do not count.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE = 'js/core/locale.js';
const PATTERNS = [/['"`](?:de|en)-[A-Z]{2}['"`]/g, /toLocale(?:Date|Time)?String\(\s*(?:\)|undefined\b|['"`](?:de|en)['"`])/g];

/** Fixed locales whose output is taken apart by code, never shown. */
const ALLOWED = {
  'js/modules/unit-converter/domain/convert.js': 2,
  'js/modules/unit-converter/viewmodel/present.js': 2,
};

/**
 * @param {string} appDir root of app/dev
 * @param {Record<string, number>} [allowed] hits allowed per file
 * @returns {string[]} one message per file with too many hits
 */
export function localeErrors(appDir, allowed = ALLOWED) {
  const errors = [];
  for (const e of readdirSync(join(appDir, 'js'), { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !/\.(js|html)$/.test(e.name) || /\.min\.|\.generated\.js$/.test(e.name)) continue;
    const path = join(e.parentPath, e.name);
    const rel = relative(appDir, path).split('\\').join('/');
    if (rel === SOURCE || /\/(chunks|vendor)\//.test(rel)) continue;
    const code = readFileSync(path, 'utf8').split('\n').filter((line) => !/^\s*(\/\/|\/?\*)/.test(line)).join('\n');
    const hits = PATTERNS.flatMap((p) => code.match(p) ?? []);
    if (hits.length > (allowed[rel] ?? 0)) errors.push(`${rel}: ${hits.join(', ')} — use localeOf(lang) from core/locale.js`);
  }
  return errors;
}
