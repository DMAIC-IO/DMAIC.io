/**
 * Gate: no literal bounds on fields a module wires by hand.
 *
 * `x-field` and `x-param` check a value against the schema. A field with its own
 * handler has no such check, so a literal `min`/`max` in the template or a clamp
 * in the handler is a second source for the bound, and a clamp changes the
 * user's input instead of rejecting it.
 *
 * Comparisons (`n < 0`) and fallbacks (`|| 50`) are not checked: they look the
 * same in ordinary code.
 */
import ts from 'typescript';
import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { TAG, parseJs } from './template-scan.mjs';

const LITERAL_BOUND = /\s(?:min|max)\s*=/;
const SCHEMA_BOUND = /\sx-(?:field|param)\b/;

/**
 * Literal `min`/`max` on inputs that no schema checks.
 * @param {string} html
 * @returns {{ line: number, found: string }[]}
 */
export function scanTemplate(html) {
  // Blank out comments but keep their line breaks, so line numbers stay right.
  const text = html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  return [...text.matchAll(TAG)]
    .filter(([, name, attrs]) => name.toLowerCase() === 'input' && LITERAL_BOUND.test(withoutValues(attrs))
      && !SCHEMA_BOUND.test(withoutValues(attrs)))
    .map((m) => ({ line: text.slice(0, m.index).split('\n').length, found: m[0].replace(/\s+/g, ' ') }));
}

/** Attribute names only: a value may contain text that looks like an attribute. */
const withoutValues = (attrs) => attrs.replace(/"[^"]*"|'[^']*'/g, '""');

const isNumber = (n) => ts.isNumericLiteral(n) || (ts.isPrefixUnaryExpression(n) && ts.isNumericLiteral(n.operand));
const isProperty = (n, name) => ts.isPropertyAccessExpression(n) && n.name.text === name;
const isClamp = (n) => ts.isCallExpression(n) && /^Math\.(min|max)$/.test(n.expression.getText())
  && n.arguments.some(isNumber);

/**
 * Functions that read an input (`.target` and `.value`) and clamp with a number
 * literal. A nested function counts for itself only.
 * @param {string} js
 * @returns {{ line: number, found: string }[]}
 */
export function scanHandlers(js) {
  const sf = parseJs('handler.js', js);
  const out = [];
  const visitFunction = (fn) => {
    const seen = { target: false, value: false, clamp: null };
    const visit = (n) => {
      if (ts.isFunctionLike(n)) { visitFunction(n); return; }
      if (isProperty(n, 'target')) seen.target = true;
      if (isProperty(n, 'value') || isProperty(n, 'valueAsNumber')) seen.value = true;
      if (isClamp(n)) seen.clamp ??= n;
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(fn, visit);
    if (seen.target && seen.value && seen.clamp) {
      out.push({ line: sf.getLineAndCharacterOfPosition(seen.clamp.getStart()).line + 1, found: seen.clamp.getText() });
    }
  };
  visitFunction(sf);
  return out;
}

/**
 * Scan every module of an app directory.
 * @param {string} appDir
 * @returns {{ file: string, line: number, found: string }[]} `file` relative to js/modules
 */
export function scanModules(appDir) {
  const root = join(appDir, 'js', 'modules');
  return readdirSync(root, { recursive: true }).map(String).sort().flatMap((path) => {
    const file = path.split(sep).join('/');
    const scan = /\/resources\/[^/]+\.html$/.test(file) ? scanTemplate
      : /\/(?:viewmodel|interaction)\/.+\.js$/.test(file) ? scanHandlers : null;
    return scan ? scan(readFileSync(join(root, path), 'utf8')).map((hit) => ({ file, ...hit })) : [];
  });
}
