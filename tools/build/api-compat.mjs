/**
 * D.Mike — API compatibility gate (api-compat.mjs)
 *
 * A call of `instance.set` or `instance.call` that was valid in the last release
 * stays valid. `readApiSurface` reads what the API accepts now, `compareSurfaces`
 * reports everything the snapshot of the last release (`api-baseline.json`)
 * accepted and the current app rejects. Wider forms pass.
 *
 * Not covered: the content of functions (`check`, `run`, an existing invariant),
 * results and read fields, and the meaning of a value.
 *
 * Model fields and commands come from `Model.schema`. Commands and tasks of the
 * viewmodel cannot be loaded in Node (Alpine, DOM); their `params` are read from
 * the source and evaluated with what the file imports for them.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { ALL_PHASE_IDS, mayBeMissing } from '../../js/core/model.js';
import { writableByApi } from '../../js/core/api/api-schema.js';
import { collectModelFiles, loadModelSchema } from './model-types.mjs';
import { keyOf, parseJs } from './template-scan.mjs';

/**
 * @typedef {Record<string, any>} Form what a value must look like: `kind` plus the options that reject values
 * @typedef {{ fields: Record<string, Form>, commands: Record<string, Record<string, Form>>, invariants: Record<string, string[]> }} ModuleSurface
 * @typedef {{ version: string, ops: Record<string, Record<string, { type: string, required: boolean }>>, modules: Record<string, ModuleSurface> }} Surface
 * @typedef {{ id: string, remedy: string }} Finding
 */

// ─── What a spec accepts ────────────────────────────────────

/** Per kind the options that decide which values pass; copied into the form as they are. */
const COMPARED = {
  text: ['nonEmpty', 'format'],
  number: ['min', 'max', 'exclusiveMin', 'exclusiveMax', 'integer'],
  boolean: [],
  oneOf: ['values'],
  index: ['path', 'existing', 'afterRemovalFrom'],
  idOf: ['path', 'key'],
  list: ['minCount', 'maxCount'],
  record: ['keys'],
  map: [],
  object: ['variantKey'],
  date: ['empty'],
  time: ['step'],
  phase: [],
  columnRef: [],
  datasets: ['multi'],
  richText: ['maxLength'],
  cell: [],
  unchecked: [],
};

/** Options that hold specs or that `acceptedForm` translates. */
const STRUCTURE = ['kind', 'nullable', 'optional', 'fill', 'item', 'key', 'value', 'shape', 'slots', 'extension', 'check', 'trim'];

/** Options that never reject a value. A new option belongs here or in COMPARED. */
const IGNORED = [
  'default', 'bulk', 'bulkKind', 'omitOnRead', 'apiWrite', 'unique', 'sorted', 'colors', 'types', 'required', 'group',
  'editable', 'repairKeys', 'chartSettings', 'helpLabel', 'seriesEdits', 'keysOf',
];

/** The same for options that do reject values of another kind. */
const IGNORED_FOR = { number: ['step'], columnRef: ['minCount', 'maxCount'], unchecked: ['type'] };

const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v, k)]));

/**
 * What a spec accepts, as plain JSON: its kind and the options that reject values.
 * @param {any} spec of a field, key or parameter
 * @param {{ phases?: readonly string[] }} [opts] the phases of the app the spec belongs to
 * @returns {Form}
 * @throws {Error} for a kind or an option the gate does not know, so that nothing is left out silently
 */
export function acceptedForm(spec, { phases = ALL_PHASE_IDS } = {}) {
  const { kind } = spec;
  const compared = COMPARED[kind];
  if (!compared) throw new Error(`api-compat: unknown kind ${JSON.stringify(kind)}; add it to COMPARED in tools/build/api-compat.mjs`);
  const known = [...compared, ...STRUCTURE, ...IGNORED, ...(IGNORED_FOR[kind] ?? [])];
  const unknown = Object.keys(spec).find((k) => !known.includes(k));
  if (unknown) {
    throw new Error(`api-compat: unknown option of ${kind}: ${unknown}; add it to COMPARED (rejects values) or IGNORED in tools/build/api-compat.mjs`);
  }
  const form = (s) => acceptedForm(s, { phases });
  const out = { kind };
  if (spec.nullable === true) out.nullable = true;
  if (mayBeMissing(spec)) out.optional = true;
  for (const k of compared) if (spec[k] !== undefined && spec[k] !== false) out[k] = Array.isArray(spec[k]) ? [...spec[k]] : spec[k];
  if (spec.nonEmpty === true && spec.trim === true) out.nonEmpty = 'after trim';
  if (spec.check !== undefined) out.check = true;
  if (kind === 'phase') out.values = [...phases];
  if (spec.item) out.item = form(spec.item);
  if (kind === 'map') out.key = form(spec.key);
  if (spec.value) out.value = form(spec.value);
  if (spec.shape) out.shape = mapValues(spec.shape, form);
  if (spec.slots) out.slots = mapValues(spec.slots, form);
  if (spec.extension) out.extension = mapValues(spec.extension.shape, form);
  return out;
}

// ─── Reading an app ─────────────────────────────────────────

/** Names used in an expression as variables (not as property names). @param {ts.Node} node @returns {Set<string>} */
function variablesOf(node) {
  const names = new Set();
  const visit = (n) => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isName = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n);
      if (!isName) names.add(n.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return names;
}

/**
 * Evaluates expressions of one source file: constants and functions of the file
 * and its relative imports are resolved when an expression names them.
 * @param {string} file
 */
function evaluatorOf(file) {
  const sf = parseJs(file, readFileSync(file, 'utf8'));
  const local = new Map();
  const imported = new Map();
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer) local.set(d.name.text, d.initializer);
    } else if (ts.isFunctionDeclaration(st) && st.name) local.set(st.name.text, st);
    else if (ts.isImportDeclaration(st) && st.moduleSpecifier.text.startsWith('.')) {
      const names = st.importClause?.namedBindings;
      if (names && ts.isNamedImports(names)) {
        for (const e of names.elements) imported.set(e.name.text, { from: resolve(dirname(file), st.moduleSpecifier.text), name: (e.propertyName ?? e.name).text });
      }
    }
  }
  const evaluate = async (node, open = []) => {
    const scope = {};
    const failed = [];
    for (const name of variablesOf(node)) {
      if (open.includes(name)) continue;
      try {
        if (local.has(name)) scope[name] = await evaluate(local.get(name), [...open, name]);
        else if (imported.has(name)) scope[name] = (await import(pathToFileURL(imported.get(name).from).href))[imported.get(name).name];
      } catch (err) {
        failed.push(`${name}: ${err.message}`);
      }
    }
    const names = Object.keys(scope);
    const text = node.getText(sf).replace(/^export\s+/, '');
    try {
      return vm.compileFunction(`"use strict"; return (${text}\n);`, names)(...names.map((n) => scope[n]));
    } catch (err) {
      throw new Error([err.message, ...failed].join('; '), { cause: err });
    }
  };
  return { sf, evaluate };
}

/**
 * Commands and tasks of a viewmodel that a caller may start, with their parameter specs.
 * @param {string} dir folder `viewmodel` of a module @param {string} id module
 * @returns {Promise<Record<string, Record<string, any>>>}
 * @throws {Error} when parameters cannot be evaluated
 */
async function viewmodelCalls(dir, id) {
  const out = {};
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js')).sort()) {
    const { sf, evaluate } = evaluatorOf(join(dir, f));
    const calls = [];
    const visit = (n) => {
      if (ts.isPropertyAssignment(n) && ts.isCallExpression(n.initializer) && ['command', 'asyncTask'].includes(n.initializer.expression.getText(sf))) {
        const def = n.initializer.arguments[0];
        if (def && ts.isObjectLiteralExpression(def)) calls.push({ name: keyOf(n), def });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    for (const { name, def } of calls) {
      const prop = (key) => def.properties.find((p) => p.name && keyOf(p) === key);
      const isLiteral = (key, kind) => prop(key)?.initializer?.kind === kind;
      if (isLiteral('api', ts.SyntaxKind.FalseKeyword) || isLiteral('auto', ts.SyntaxKind.TrueKeyword)) continue;
      const params = prop('params');
      try {
        const specs = params ? await evaluate(ts.isShorthandPropertyAssignment(params) ? params.name : params.initializer) : {};
        if (Object.values(specs).every(writableByApi)) out[name] = specs;
      } catch (err) {
        throw new Error(`api-compat: cannot read the parameters of ${id}!${name} (viewmodel/${f}): ${err.message}`, { cause: err });
      }
    }
  }
  return out;
}

/**
 * What the API of an app accepts.
 * @param {string} appDir root of the app
 * @returns {Promise<Surface>}
 */
export async function readApiSurface(appDir) {
  const load = (path) => import(pathToFileURL(join(appDir, path)).href);
  const [{ VERSION }, { OPS }, { ALL_PHASE_IDS: phases }] = await Promise.all(
    ['js/core/version.js', 'js/core/api/api-contract.js', 'js/core/model.js'].map(load));
  const forms = (specs) => mapValues(specs, (s) => acceptedForm(s, { phases }));
  const modules = {};
  for (const { id, file } of collectModelFiles(appDir)) {
    const { schema } = await loadModelSchema(file);
    const callable = Object.entries(schema.commands)
      .filter(([, def]) => def.api !== false && Object.values(def.params).every(writableByApi))
      .map(([name, def]) => [name, def.params]);
    const calls = { ...Object.fromEntries(callable), ...await viewmodelCalls(join(appDir, 'js/modules', id, 'viewmodel'), id) };
    modules[id] = {
      fields: forms(Object.fromEntries(Object.entries(schema.fields).filter(([, s]) => writableByApi(s)))),
      commands: mapValues(calls, forms),
      invariants: Object.fromEntries(Object.entries(schema.invariants).filter(([, inv]) => !inv.onLoad).map(([n, inv]) => [n, [...inv.fields]])),
    };
  }
  return { version: VERSION, ops: mapValues(OPS, (op) => mapValues(op.params, ({ type, required }) => ({ type, required }))), modules };
}

// ─── Comparing ──────────────────────────────────────────────

const REMEDY = {
  added: 'give it `optional: true` (readers cope with a missing value) or, on an object key, `fill: true`',
  removed: 'keep accepting it',
  tighter: 'keep accepting what the last release accepted',
};

/** The stricter of a closed and an open limit as [value, open], or null. `sign` 1 for lower, -1 for upper limits. */
function limitOf(form, closed, open, sign) {
  const limits = [[form[closed], false], [form[open], true]].filter(([v]) => v !== undefined);
  return limits.sort((a, b) => sign * (b[0] - a[0]) || Number(b[1]) - Number(a[1]))[0] ?? null;
}

/** Tighter limits of a number. @param {Form} a @param {Form} b @returns {string[]} */
function tighterLimits(a, b) {
  const out = [];
  for (const [closed, open, sign] of [['min', 'exclusiveMin', 1], ['max', 'exclusiveMax', -1]]) {
    const was = limitOf(a, closed, open, sign);
    const is = limitOf(b, closed, open, sign);
    if (is && (!was || sign * (is[0] - was[0]) > 0 || (is[0] === was[0] && is[1] && !was[1]))) {
      const key = is[1] ? open : closed;
      out.push(`${key} ${a[key] ?? 'none'} → ${is[0]}`);
    }
  }
  return out;
}

/** Whether option `key` of `b` rejects a value that `a` accepts. */
const TIGHTER = {
  minCount: (a, b) => b !== undefined && b > (a ?? 0),
  maxCount: (a, b) => b !== undefined && b < (a ?? Infinity),
  maxLength: (a, b) => b !== undefined && b < (a ?? Infinity),
  nonEmpty: (a, b) => b !== undefined && a !== b && a !== 'after trim',
  step: (a, b) => b !== undefined && (a === undefined || a % b !== 0),
  // A wider form has the option: an empty date, more than one row.
  empty: (a, b) => a === true && b !== true,
  multi: (a, b) => a === true && b !== true,
  path: (a, b) => a !== b,
  key: (a, b) => a !== b,
};
const LIMITS = ['min', 'max', 'exclusiveMin', 'exclusiveMax'];
const ofValues = ['values', 'keys'];

/** What `b` rejects of the plain options of `a` (same kind). @param {Form} a @param {Form} b @returns {string[]} */
function tighterOptions(a, b) {
  const out = a.kind === 'number' ? tighterLimits(a, b) : [];
  for (const k of COMPARED[a.kind].filter((o) => !LIMITS.includes(o) && !ofValues.includes(o))) {
    if (a.kind === 'index' && k === 'afterRemovalFrom' && (a.existing || b.existing)) continue;
    const isTighter = TIGHTER[k] ?? ((was, is) => is !== undefined && was !== is);
    if (isTighter(a[k], b[k])) out.push(`${k} ${a[k] ?? 'none'} → ${b[k] ?? 'none'}`);
  }
  return out;
}

/**
 * Everything the forms `was` accepted and the forms `now` reject.
 * @param {Surface} was snapshot of the last release @param {Surface} now
 * @returns {Finding[]}
 */
export function compareSurfaces(was, now) {
  const out = [];
  const add = (path, what, remedy) => out.push({ id: `${path}: ${what}`, remedy: REMEDY[remedy] });

  /** Keys of an object, parameters of a command; `noun` names them in the finding. */
  const compareKeys = (a, b, at, noun) => {
    for (const k of Object.keys(a)) {
      if (!b[k]) add(at(k), 'removed', 'removed');
      else {
        if (a[k].optional && !b[k].optional) add(at(k), 'now required', 'added');
        compareForm(a[k], b[k], at(k));
      }
    }
    for (const k of Object.keys(b)) if (!a[k] && !b[k].optional) add(at(k), `new required ${noun}`, 'added');
  };
  /** Rows of `datasets`: a missing slot or extension key always gets its default. */
  const compareRows = (a, b, path) => {
    const rowOf = (f) => mapValues({ ...f.slots, ...f.extension }, (s) => ({ ...s, optional: true }));
    compareKeys(rowOf(a), rowOf(b), (k) => `${path}[].${k}`, 'key');
  };
  const recordShape = (f) => Object.fromEntries(f.keys.map((k) => [k, f.value]));
  const compareForm = (a, b, path) => {
    if (b.kind === 'unchecked') return;
    if (a.nullable && !b.nullable) add(path, 'null no longer accepted', 'tighter');
    if (a.kind !== b.kind) { add(path, `kind ${a.kind} → ${b.kind}`, 'tighter'); return; }
    for (const what of tighterOptions(a, b)) add(path, what, 'tighter');
    if (b.check && !a.check) add(path, 'new rule (check)', 'tighter');
    for (const v of a.values ?? []) if (!b.values.includes(v)) add(path, `value removed: ${JSON.stringify(v)}`, 'removed');
    if (a.kind === 'list') compareForm(a.item, b.item, `${path}[]`);
    if (a.kind === 'map') { compareForm(a.key, b.key, `${path}{key}`); compareForm(a.value, b.value, `${path}{}`); }
    if (a.kind === 'record') compareKeys(recordShape(a), recordShape(b), (k) => `${path}.${k}`, 'key');
    if (a.kind === 'object') compareKeys(a.shape, b.shape, (k) => `${path}.${k}`, 'key');
    if (a.kind === 'datasets') compareRows(a, b, path);
  };

  const opForm = (params) => mapValues(params, (p) => ({ kind: p.type, ...(p.required ? {} : { optional: true }) }));
  for (const [name, params] of Object.entries(was.ops)) {
    if (!now.ops[name]) { add(`op ${name}`, 'removed', 'removed'); continue; }
    const [a, b] = [opForm(params), opForm(now.ops[name])];
    for (const k of Object.keys(a)) {
      const at = `op ${name}.${k}`;
      if (!b[k]) add(at, 'removed', 'removed');
      else if (a[k].kind !== b[k].kind) add(at, `kind ${a[k].kind} → ${b[k].kind}`, 'tighter');
      else if (a[k].optional && !b[k].optional) add(at, 'now required', 'added');
    }
    for (const k of Object.keys(b)) if (!a[k] && !b[k].optional) add(`op ${name}.${k}`, 'new required param', 'added');
  }
  for (const [id, a] of Object.entries(was.modules)) {
    const b = now.modules[id];
    if (!b) { add(id, 'removed', 'removed'); continue; }
    for (const [f, form] of Object.entries(a.fields)) {
      if (b.fields[f]) compareForm(form, b.fields[f], `${id}/${f}`);
      else add(`${id}/${f}`, 'removed', 'removed');
    }
    for (const [c, params] of Object.entries(a.commands)) {
      if (b.commands[c]) compareKeys(params, b.commands[c], (k) => `${id}!${c}.${k}`, 'param');
      else add(`${id}!${c}`, 'removed', 'removed');
    }
    for (const [name, fields] of Object.entries(b.invariants)) {
      if (!a.invariants[name] && fields.every((f) => a.fields[f])) add(id, `new rule ${name} (${fields.join(', ')})`, 'tighter');
    }
  }
  return out;
}

/**
 * The gate: findings without an exemption, exemptions that are not needed, a snapshot of another version.
 * @param {{ baseline: Surface, current: Surface, exemptions: Array<{ id: string, reason: string }> }} input
 * @returns {string[]} empty = green
 */
export function checkCompat({ baseline, current, exemptions }) {
  const out = [];
  if (baseline.version !== current.version) {
    out.push(`api-baseline.json holds ${baseline.version}, the app is ${current.version} — run npm run api:baseline (docs/VERSIONING.md, release process)`);
  }
  const found = compareSurfaces(baseline, current);
  const exempt = new Set(exemptions.map((e) => e.id));
  for (const f of found) if (!exempt.has(f.id)) out.push(`${f.id} — valid in ${baseline.version}, rejected now; ${f.remedy}`);
  for (const { id, reason } of exemptions) {
    if (!found.some((f) => f.id === id)) out.push(`${id}: exempt, but no finding — remove it from api-compat-exemptions.mjs`);
    if (typeof reason !== 'string' || reason.trim() === '') out.push(`${id}: exempt without a reason`);
  }
  return out;
}

// ─── The snapshot file ──────────────────────────────────────

/** Shorter forms are written out: a reference would not be shorter. */
const MIN_SHARED = 80;
const isForm = (v) => Boolean(v) && typeof v === 'object' && typeof v.kind === 'string';

/** A copy of `node` in which `replace` may stand in for a form; it returns undefined to go on below. */
function mapForms(node, replace) {
  if (!node || typeof node !== 'object') return node;
  const own = replace(node);
  if (own !== undefined) return own;
  return Array.isArray(node) ? node.map((v) => mapForms(v, replace)) : mapValues(node, (v) => mapForms(v, replace));
}

/**
 * The surface with forms that occur more than once stored in `defs`. A def is
 * named after its content, so an unrelated change does not rename it.
 * @param {Surface} surface
 * @returns {{ version: string, ops: object, defs: Record<string, any>, modules: Record<string, any> }}
 */
export function packSurface({ version, ops, modules }) {
  const seen = new Map();
  const isShared = (n) => isForm(n) && seen.get(JSON.stringify(n)) > 1;
  mapForms(modules, (n) => {
    if (!isForm(n)) return undefined;
    const text = JSON.stringify(n);
    if (text.length < MIN_SHARED) return n;
    seen.set(text, (seen.get(text) ?? 0) + 1);
    return seen.get(text) > 1 ? n : undefined;
  });
  const defs = {};
  const refer = (n) => {
    if (!isShared(n)) return undefined;
    const name = createHash('sha256').update(JSON.stringify(n)).digest('hex').slice(0, 10);
    defs[name] ??= mapValues(n, (v) => mapForms(v, refer));
    return { $def: name };
  };
  const packed = mapForms(modules, refer);
  return { version, ops, defs: Object.fromEntries(Object.entries(defs).sort(([a], [b]) => (a < b ? -1 : 1))), modules: packed };
}

/** @param {ReturnType<typeof packSurface>} packed @returns {Surface} */
export function unpackSurface({ version, ops, defs, modules }) {
  const expand = (n) => {
    if (typeof n.$def !== 'string') return undefined;
    if (!defs[n.$def]) throw new Error(`api-baseline.json: unknown def ${n.$def}`);
    return mapForms(defs[n.$def], expand);
  };
  return { version, ops, modules: mapForms(modules, expand) };
}

/** The text of `api-baseline.json`: one line per def and module, so a diff shows what changed. @param {Surface} surface @returns {string} */
export function renderBaseline(surface) {
  const { version, ops, defs, modules } = packSurface(surface);
  const lines = (obj) => Object.entries(obj).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  return `{\n"version": ${JSON.stringify(version)},\n"ops": {\n${lines(ops)}\n},\n"defs": {\n${lines(defs)}\n},\n"modules": {\n${lines(modules)}\n}\n}\n`;
}

/** @param {string} text of `api-baseline.json` @returns {Surface} */
export const parseBaseline = (text) => unpackSurface(JSON.parse(text));
