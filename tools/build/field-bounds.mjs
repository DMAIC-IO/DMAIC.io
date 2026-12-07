/**
 * Gate: the schema is the only source of a field's bounds and default.
 *
 * `x-field` and `x-param` check a value against the schema. A field with its own
 * handler has no such check, so a literal `min`/`max` in the template, or a
 * clamp, comparison or fallback with a literal in the handler, is a second
 * source for the bound; a clamp or fallback changes the user's input instead
 * of rejecting it.
 *
 * The rules, kept narrow because a comparison or a fallback looks the same in
 * ordinary code:
 * - Template, input without `x-field`/`x-param`: no literal `min`/`max`.
 * - Template, input with `x-field="model.…"`/`"state.…"`: a literal `min`/`max`
 *   may narrow the schema bound (the range of a slider), but must not repeat or
 *   widen it; `x-field` sets the schema bound itself. A literal `step` is
 *   reported where the schema has a `step` (`time()`); otherwise `step` is the
 *   resolution of the control and stays in the template.
 * - Handler (viewmodel/interaction, a function that reads `.target` and
 *   `.value`): no `Math.min`/`Math.max` with a literal, and no comparison
 *   (`n < 1`) or fallback (`|| 50`, `?? 50`) with a literal on the value read
 *   from the input (the read itself, or a variable set from it, also through
 *   `parseInt`, `Number`, `.trim()` and the like).
 * - Any module code but migrations: no fallback `….name || <n>`/`?? <n>`
 *   where `name` is a field of the model, view or UI state that is not
 *   nullable and `<n>` is its schema default: the field always has a value,
 *   the fallback is a second copy of the default.
 *
 * Not checked: comparisons with schema bounds in domain code (validation of a
 * run's inputs); they cannot be told apart from comparisons with the same
 * number for another reason.
 */
import ts from 'typescript';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { TAG, parseJs } from './template-scan.mjs';
import { loadModelSchema, loadStateSchema } from './model-types.mjs';

const LITERAL_BOUND = /\s(?:min|max)\s*=/;
const SCHEMA_BOUND = /\sx-(?:field|param)\b/;

/**
 * The spec of a field path (`model.a.b`, `state.x`, `model.list[0].c`); null for
 * any other root, a path outside the schema, or a path through an `x-for` entry.
 * @param {{ fields: object, view?: object }} schema model schema
 * @param {{ fields: object }|null} stateSchema UI state schema
 * @param {string} path
 * @returns {object|null}
 */
export function specAt(schema, stateSchema, path) {
  const m = /^(model|state)\.(.+)$/.exec(path.trim());
  if (!m) return null;
  let spec = { kind: 'object', shape: m[1] === 'model' ? { ...schema.fields, ...schema.view } : stateSchema?.fields ?? {} };
  for (const step of m[2].split(/\.|(?=\[)/)) {
    if (step.startsWith('[')) spec = spec.kind === 'list' ? spec.item : spec.kind === 'map' ? spec.value : null;
    else if (spec.kind === 'object') spec = Object.hasOwn(spec.shape, step) ? spec.shape[step] : null;
    else if (spec.kind === 'record') spec = spec.keys.includes(step) ? spec.value : null;
    else spec = null;
    if (!spec) return null;
  }
  return spec;
}

/**
 * Why a literal bound of a schema-bound input is a second source, or null if it
 * narrows the schema (or the schema has no bound on that side).
 * @param {object} spec @param {'min'|'max'|'step'} key @param {number} value
 * @returns {string|null}
 */
function boundProblem(spec, key, value) {
  if (key === 'step') return spec.step !== undefined ? 'the schema has a step' : null;
  if (!Number.isFinite(value)) return null;
  const sign = key === 'min' ? 1 : -1;
  const own = spec[key];
  const open = spec[key === 'min' ? 'exclusiveMin' : 'exclusiveMax'];
  if (own !== undefined && sign * (value - own) <= 0) return value === own ? 'repeats the schema' : 'wider than the schema';
  if (open !== undefined && sign * (value - open) <= 0) return 'reaches the excluded schema bound';
  return null;
}

/**
 * Literal `min`/`max` on inputs that no schema checks, and literal `min`/`max`/`step`
 * on schema-bound inputs that repeat or widen the schema.
 * @param {string} html
 * @param {(path: string) => object|null} [specOf] spec of an `x-field`/`x-param` path; without it schema-bound inputs are not checked
 * @returns {{ line: number, found: string }[]}
 */
export function scanTemplate(html, specOf = () => null) {
  // Blank out comments but keep their line breaks, so line numbers stay right.
  const text = html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  const out = [];
  for (const m of text.matchAll(TAG)) {
    const [whole, name, attrs] = m;
    if (name.toLowerCase() !== 'input') continue;
    const line = text.slice(0, m.index).split('\n').length;
    const found = whole.replace(/\s+/g, ' ');
    if (!SCHEMA_BOUND.test(withoutValues(attrs))) {
      if (LITERAL_BOUND.test(withoutValues(attrs))) out.push({ line, found });
      continue;
    }
    const path = /\sx-(?:field|param)\s*=\s*"([^"]*)"/.exec(attrs)?.[1];
    const spec = path ? specOf(path) : null;
    if (!spec) continue;
    for (const [, key, raw] of attrs.matchAll(/\s(min|max|step)\s*=\s*"([^"]*)"/g)) {
      const why = boundProblem(spec, /** @type {any} */ (key), Number(raw));
      if (why) out.push({ line, found: `${key}="${raw}" ${why}: ${found}` });
    }
  }
  return out;
}

/** Attribute names only: a value may contain text that looks like an attribute. */
const withoutValues = (attrs) => attrs.replace(/"[^"]*"|'[^']*'/g, '""');

const isNumber = (n) => ts.isNumericLiteral(n) || (ts.isPrefixUnaryExpression(n) && ts.isNumericLiteral(n.operand));
const isProperty = (n, name) => ts.isPropertyAccessExpression(n) && n.name.text === name;
const isClamp = (n) => ts.isCallExpression(n) && /^Math\.(min|max)$/.test(n.expression.getText())
  && n.arguments.some(isNumber);

const K = ts.SyntaxKind;
const RELATIONAL = new Set([K.LessThanToken, K.LessThanEqualsToken, K.GreaterThanToken, K.GreaterThanEqualsToken]);
const FALLBACK = new Set([K.BarBarToken, K.QuestionQuestionToken]);
/** Methods that keep a read value the same value: `el.value.trim()`. */
const SAME_VALUE_METHODS = new Set(['trim', 'trimStart', 'trimEnd', 'toString', 'valueOf']);

/** Without parentheses, type casts (`/** @type *\/ (x)`) and `!`. */
const unwrap = (n) => {
  while (ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression?.(n)) n = n.expression;
  return n;
};

/**
 * Whether an expression is the value read from the input: `.value`, a variable
 * set from it, or such a value passed through a call (`parseInt(v, 10)`,
 * `Number(v)`) or `.trim()`.
 * @param {ts.Node} n @param {Set<string>} fromInput names of variables set from the input
 */
function isInputValue(n, fromInput) {
  n = unwrap(n);
  if (isProperty(n, 'value') || isProperty(n, 'valueAsNumber')) return true;
  if (ts.isIdentifier(n)) return fromInput.has(n.text);
  if (ts.isCallExpression(n)) {
    const callee = unwrap(n.expression);
    if (ts.isPropertyAccessExpression(callee) && SAME_VALUE_METHODS.has(callee.name.text)) return isInputValue(callee.expression, fromInput);
    return !ts.isPropertyAccessExpression(callee) && n.arguments.length > 0 && isInputValue(n.arguments[0], fromInput);
  }
  return false;
}

/**
 * Functions that read an input (`.target` and `.value`) and clamp with a number
 * literal, or compare the read value with one or fall back to one. A nested
 * function counts for itself only.
 * @param {string} js
 * @returns {{ line: number, found: string }[]}
 */
export function scanHandlers(js) {
  const sf = parseJs('handler.js', js);
  const out = [];
  const visitFunction = (fn) => {
    const seen = { target: false, value: false, hits: [] };
    /** @type {Set<string>} */
    const fromInput = new Set();
    const visit = (n) => {
      if (ts.isFunctionLike(n)) { visitFunction(n); return; }
      if (isProperty(n, 'target')) seen.target = true;
      if (isProperty(n, 'value') || isProperty(n, 'valueAsNumber')) seen.value = true;
      if (isClamp(n) && !seen.hits.some((h) => isClamp(h))) seen.hits.push(n);
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && isInputValue(n.initializer, fromInput)) {
        fromInput.add(n.name.text);
      }
      if (ts.isBinaryExpression(n)) {
        const op = n.operatorToken.kind;
        const literalCompare = RELATIONAL.has(op) && ((isNumber(n.left) && isInputValue(n.right, fromInput))
          || (isNumber(n.right) && isInputValue(n.left, fromInput)));
        const literalFallback = FALLBACK.has(op) && isNumber(n.right) && isInputValue(n.left, fromInput);
        if (literalCompare || literalFallback) seen.hits.push(n);
      }
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(fn, visit);
    if (seen.target && seen.value) {
      for (const hit of seen.hits) out.push({ line: sf.getLineAndCharacterOfPosition(hit.getStart()).line + 1, found: hit.getText() });
    }
  };
  visitFunction(sf);
  return out.sort((a, b) => a.line - b.line);
}

/**
 * Fallbacks `….name || <n>` / `….name ?? <n>` where `<n>` is a schema default of `name`.
 * @param {string} js
 * @param {Map<string, Set<number>>} defaults field name → schema defaults of non-nullable fields
 * @returns {{ line: number, found: string }[]}
 */
export function scanFallbacks(js, defaults) {
  const sf = parseJs('module.js', js);
  const out = [];
  const visit = (n) => {
    if (ts.isBinaryExpression(n) && FALLBACK.has(n.operatorToken.kind) && isNumber(n.right)) {
      // `a || b.name || 2`: the literal falls back for the last operand.
      let left = unwrap(n.left);
      while (ts.isBinaryExpression(left) && FALLBACK.has(left.operatorToken.kind)) left = unwrap(left.right);
      const value = Number(n.right.getText());
      if (ts.isPropertyAccessExpression(left) && defaults.get(left.name.text)?.has(value)) {
        out.push({ line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, found: n.getText() });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/**
 * Schema defaults of the fields that always have a value (not nullable), by
 * field name, through objects; entries of lists and maps are not walked.
 * @param {...{ fields: object, view?: object }|null} schemas
 * @returns {Map<string, Set<number>>}
 */
export function schemaDefaults(...schemas) {
  /** @type {Map<string, Set<number>>} */
  const out = new Map();
  const visit = (name, spec) => {
    if (!spec || typeof spec !== 'object') return;
    if (spec.kind === 'object') { for (const [k, s] of Object.entries(spec.shape)) visit(k, s); return; }
    if (typeof spec.default === 'number' && !spec.nullable) {
      if (!out.has(name)) out.set(name, new Set());
      out.get(name).add(spec.default);
    }
  };
  for (const schema of schemas) {
    if (schema) for (const [k, s] of Object.entries({ ...schema.fields, ...schema.view })) visit(k, s);
  }
  return out;
}

/**
 * The model and UI state schema of a module; null where it has none.
 * @param {string} dir module directory
 * @returns {Promise<{ schema: object|null, stateSchema: object|null }>}
 */
async function moduleSchemas(dir) {
  const modelFile = join(dir, 'domain', 'model.js');
  const stateFile = join(dir, 'viewmodel', 'state.js');
  return {
    schema: existsSync(modelFile) ? (await loadModelSchema(modelFile)).schema : null,
    stateSchema: existsSync(stateFile) ? (await loadStateSchema(stateFile)).schema : null,
  };
}

/**
 * Scan every module of an app directory.
 * @param {string} appDir
 * @returns {Promise<{ file: string, line: number, found: string }[]>} `file` relative to js/modules
 */
export async function scanModules(appDir) {
  const root = join(appDir, 'js', 'modules');
  const out = [];
  for (const entry of readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const id = entry.name;
    const dir = join(root, id);
    const paths = readdirSync(dir, { recursive: true }).map(String).map((p) => p.split(sep).join('/')).sort();
    if (paths.length === 0) continue;
    const { schema, stateSchema } = await moduleSchemas(dir);
    const specOf = (path) => (schema ? specAt(schema, stateSchema, path) : null);
    const defaults = schemaDefaults(schema, stateSchema);
    for (const path of paths) {
      const file = `${id}/${path}`;
      const text = () => readFileSync(join(dir, path), 'utf8');
      if (/^resources\/[^/]+\.html$/.test(path)) out.push(...scanTemplate(text(), specOf).map((hit) => ({ file, ...hit })));
      if (!path.endsWith('.js') || /(?:^|\/)migrations\.js$|\.types\.js$/.test(path)) continue;
      if (/^(?:viewmodel|interaction)\//.test(path)) out.push(...scanHandlers(text()).map((hit) => ({ file, ...hit })));
      out.push(...scanFallbacks(text(), defaults).map((hit) => ({ file, ...hit })));
    }
  }
  return out;
}
