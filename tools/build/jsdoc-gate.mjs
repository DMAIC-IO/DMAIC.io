/**
 * Build gate JSDoc: every exported function and class in the app code has a
 * `/** … *\/` block directly above it (blank lines in between are allowed).
 *
 * Scope: every `.js` file in the subdirectories of `js/` (core, modules,
 * widgets, ui, engines, pages, …). Skipped: `vendor/`, `chunks/`, `*.min.*`,
 * `*.generated.js` and the files directly in `js/` (the bundle entry and the
 * jscpd clone fixtures `mod-a.js`/`mod-b.js`).
 *
 * An export counts when a line starts with `export [default] [async] function`,
 * `export [default] class` or `export const|let name = ` followed by a
 * function expression or an arrow function. Not checked: `export { … }`,
 * re-exports, constants and objects.
 *
 * A block does not count when it is a plain comment (`/* … *\/`), empty, or a
 * type declaration (`@typedef`, `@callback`, `@import`) — those document a
 * type, not the export below.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIPPED_DIRS = new Set(['vendor', 'chunks', 'node_modules']);
const DECLARATION = /^export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*|class\s+)([A-Za-z0-9_$]*)/;
const BINDING = /^export\s+(?:const|let)\s+([A-Za-z0-9_$]+)\s*=\s*/;
const TYPE_ONLY = /@(?:typedef|callback|import)\b/;

/**
 * Whether the text right after `=` starts a function expression or an arrow function.
 * @param {string} rest source from the initializer to the end of the file
 * @returns {boolean}
 */
function startsFunction(rest) {
  const s = rest.replace(/^async\s+/, '');
  if (/^function\b/.test(s)) return true;
  if (/^[A-Za-z0-9_$]+\s*=>/.test(s)) return true;
  if (s[0] !== '(') return false;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return /^\s*=>/.test(s.slice(i + 1));
  }
  return false;
}

/**
 * Whether the comment block ending on `lines[end]` is a JSDoc block that documents
 * the declaration below it.
 * @param {string[]} lines
 * @param {number} end index of the line that ends with `*\/`
 * @returns {boolean}
 */
function isDocBlock(lines, end) {
  let start = end;
  while (start >= 0 && !lines[start].includes('/*')) start--;
  if (start < 0 || !/^\s*\/\*\*(?!\*)/.test(lines[start].slice(lines[start].indexOf('/*')))) return false;
  const body = lines.slice(start, end + 1).join('\n')
    .replace(/^[\s\S]*?\/\*\*/, '').replace(/\*\/\s*$/, '').replace(/^\s*\*\s?/gm, '');
  return body.trim() !== '' && !TYPE_ONLY.test(body);
}

/**
 * Exported functions and classes of one source text without a JSDoc block.
 * @param {string} source
 * @returns {{line: number, name: string}[]} 1-based line numbers
 */
export function undocumentedInSource(source) {
  const lines = source.split('\n');
  const out = [];
  lines.forEach((text, i) => {
    let name = null;
    const decl = DECLARATION.exec(text);
    if (decl) name = decl[1] || 'default';
    else {
      const bind = BINDING.exec(text);
      if (bind && startsFunction([text.slice(bind[0].length), ...lines.slice(i + 1)].join('\n'))) name = bind[1];
    }
    if (name === null) return;
    let j = i - 1;
    while (j >= 0 && lines[j].trim() === '') j--;
    if (j >= 0 && /\*\/\s*$/.test(lines[j]) && isDocBlock(lines, j)) return;
    out.push({ line: i + 1, name });
  });
  return out;
}

function walk(dir, appDir, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIPPED_DIRS.has(e.name)) walk(join(dir, e.name), appDir, out);
    } else if (/\.js$/.test(e.name) && !/\.min\.|\.generated\.js$/.test(e.name)) {
      out.push(relative(appDir, join(dir, e.name)).split('\\').join('/'));
    }
  }
}

/**
 * Exported functions and classes without a JSDoc block in the subdirectories of `js/`.
 * @param {string} appDir root of app/dev
 * @returns {{file: string, line: number, name: string}[]} sorted by file and line
 */
export function findUndocumentedExports(appDir) {
  const files = [];
  const jsDir = join(appDir, 'js');
  for (const e of readdirSync(jsDir, { withFileTypes: true })) {
    if (e.isDirectory() && !SKIPPED_DIRS.has(e.name)) walk(join(jsDir, e.name), appDir, files);
  }
  files.sort();
  return files.flatMap((file) => undocumentedInSource(readFileSync(join(appDir, file), 'utf8'))
    .map((f) => ({ file, ...f })));
}
