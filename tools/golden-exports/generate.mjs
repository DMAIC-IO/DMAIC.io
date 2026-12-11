/**
 * D.Mike — generate golden exports in the form a release really wrote.
 *
 *   node tools/golden-exports/generate.mjs --distinct tests/fixtures/exports   # every v2 form, one file each
 *   node tools/golden-exports/generate.mjs --tag v2.3.0 --out <file>           # one release
 *   node tools/golden-exports/generate.mjs --tag v2.3.0 --signature            # its form signature only
 *
 * Extracts `js/` of the given release tag (`git archive`) into a temporary
 * directory and builds one single-project export with that release's own code:
 *
 * - one instance per module directory (`js/modules/<id>/domain/model.js`),
 *   placed in the module's DMAIC phase from its `module.js` (`extras` without one);
 * - the state is the release's model serialised by its own `toJSON()` after
 *   `setModelName` — the form `template-module.js` persists (`_schema: { name,
 *   version }`, then the schema fields). Input is the first bundled example that
 *   loads strictly (no repair) and refers to no worksheet; date offsets
 *   (`-16d`) resolve as `loadExample()` would, against the fixed day
 *   OFFSET_DAY so all releases share the same data. Otherwise the model's
 *   default (`new Model(context)`);
 * - the envelope comes from the release's `StateManager.exportJSON()`; only the
 *   timestamps are pinned to the tag date. Defaults that call `uid()` (the
 *   empty worksheet's column ids) differ between runs; everything else is stable.
 *
 * `--distinct <dir>` walks every `v2.*` tag in release order and writes
 * `<tag>_schema_project.json` only for a tag whose form signature (see
 * `signature`) differs from the previous tag's: one golden per distinct form,
 * named after the first release that wrote it. Existing files are kept.
 *
 * Without a module registry `exportJSON()` does not redact; no generated state
 * carries a secret (rest-api starts empty).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, existsSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Day the example date offsets resolve against (local time). */
const OFFSET_DAY = new Date(2026, 5, 1);

class MemoryStorage {
  get length() { return Object.keys(this).length; }
  key(i) { return Object.keys(this)[i] ?? null; }
  getItem(k) { return Object.hasOwn(this, String(k)) ? this[String(k)] : null; }
  setItem(k, v) { this[String(k)] = String(v); }
  removeItem(k) { delete this[String(k)]; }
  clear() { for (const k of Object.keys(this)) delete this[k]; }
}
globalThis.localStorage ??= new MemoryStorage();
globalThis.sessionStorage ??= new MemoryStorage();

/** @param {string[]} argv @returns {{ tag: string, out?: string, signature: boolean, distinct?: string }} */
function parseArgs(argv) {
  const opts = { tag: '', out: undefined, signature: false, distinct: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tag') opts.tag = argv[++i];
    else if (argv[i] === '--out') opts.out = argv[++i];
    else if (argv[i] === '--signature') opts.signature = true;
    else if (argv[i] === '--distinct') opts.distinct = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  if (!opts.tag && !opts.distinct) throw new Error('--tag <release tag> or --distinct <dir> is required');
  return opts;
}

/** @param {string} tag @returns {{ tree: string, date: string }} */
function extract(tag) {
  const tree = mkdtempSync(join(tmpdir(), `golden-${tag}-`));
  const tar = execFileSync('git', ['-C', APP, 'archive', '--format=tar', tag, 'js'], { maxBuffer: 1 << 30 });
  execFileSync('tar', ['-x', '-C', tree], { input: tar });
  // Vendored wrappers import npm packages; resolve them from this checkout.
  symlinkSync(join(APP, 'node_modules'), join(tree, 'node_modules'), 'dir');
  const date = execFileSync('git', ['-C', APP, 'log', '-1', '--format=%cI', tag], { encoding: 'utf8' }).trim();
  return { tree, date: new Date(date).toISOString() };
}

/**
 * Date offsets like `loadExample()` resolves them, against a fixed day.
 * @param {any} v @param {Date} now @returns {any}
 */
function resolveOffsets(v, now) {
  if (Array.isArray(v)) return v.map((x) => resolveOffsets(x, now));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveOffsets(x, now)]));
  if (typeof v !== 'string') return v;
  const m = v.match(/^([+-])(\d+)([dM])$/);
  if (!m) return v;
  const n = (m[1] === '-' ? -1 : 1) * parseInt(m[2], 10);
  const d = m[3] === 'd'
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
    : new Date(now.getFullYear(), now.getMonth() + n + 1, 0);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** True when the value points into a worksheet (`{ instanceId|sheetId|columnId: '…' }`). @param {any} v @returns {boolean} */
function refersToWorksheet(v) {
  if (Array.isArray(v)) return v.some(refersToWorksheet);
  if (!v || typeof v !== 'object') return false;
  for (const [k, x] of Object.entries(v)) {
    if (['instanceId', 'sheetId', 'columnId', 'exampleWorksheetId', 'worksheetId'].includes(k) && typeof x === 'string' && x) return true;
    if (refersToWorksheet(x)) return true;
  }
  return false;
}

/**
 * The defineModel class a module's `domain/model.js` exports (`State`, or the
 * only other one, e.g. `WorksheetModel`).
 * @param {Record<string, any>} mod @returns {any}
 */
export function modelClass(mod) {
  const classes = Object.values(mod).filter((x) => typeof x === 'function' && x.schema && typeof x.fromJSON === 'function');
  return mod.State && classes.includes(mod.State) ? mod.State : classes[0];
}

/** @param {string} src @returns {string} the module's DMAIC phase */
function dmaicPhase(src) {
  const cyc = src.match(/dmaic:\s*\{\s*phase:\s*'([^']+)'/);
  if (cyc) return cyc[1];
  if (/^\s*phase:\s*'data'/m.test(src)) return 'data';
  return 'extras';
}

/**
 * @param {string} tree @param {string} id @param {any} Model @param {object} context @param {Date} now
 * @returns {{ state: object, source: string }}
 */
function stateFor(tree, id, Model, context, now) {
  const dir = join(tree, 'js/modules', id, 'resources/examples');
  const index = join(dir, 'examples.json');
  const examples = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')).examples ?? [] : [];
  for (const ex of examples) {
    if (ex.format !== 'json' || !ex.file) continue;
    const raw = JSON.parse(readFileSync(join(dir, ex.file), 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || refersToWorksheet(raw)) continue;
    const data = resolveOffsets(Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith('_') && k !== '$schema')), now);
    try {
      const m = Model.fromJSON(data, { context });
      return { state: m.toJSON(), source: ex.file };
    } catch { /* next example */ }
  }
  return { state: new Model(context).toJSON(), source: 'default' };
}

/** @param {string} tag @returns {Promise<{ json: string, sources: Record<string, string> }>} */
export async function generate(tag) {
  const { tree, date } = extract(tag);
  // The release's LocalAdapter opens IndexedDB, which node lacks; the module
  // cache that exportJSON() reads works without it.
  const error = console.error;
  console.error = (...a) => { if (!String(a[0]).startsWith('[LocalAdapter]')) error(...a); };
  try {
    const imp = (p) => import(pathToFileURL(join(tree, 'js', p)).href);
    const { StateManager } = await imp('core/state-manager.js');
    const { EventBus } = await imp('core/event-bus.js');
    const { setModelName, activeContext } = await imp('core/model.js');
    const sm = new StateManager(new EventBus());
    const context = activeContext(sm);
    const phases = sm.get('phases');
    const sources = {};
    for (const id of readdirSync(join(tree, 'js/modules')).sort()) {
      const file = join(tree, 'js/modules', id, 'domain/model.js');
      if (!existsSync(file)) continue;
      const Model = modelClass(await import(pathToFileURL(file).href));
      if (!Model) throw new Error(`${tag}: ${id} exports no model`);
      setModelName(Model, id);
      let phase = dmaicPhase(readFileSync(join(tree, 'js/modules', id, 'module.js'), 'utf8'));
      if (!phases[phase]) phase = 'extras';
      const instanceId = `g2-${id}`;
      const { state, source } = stateFor(tree, id, Model, context, OFFSET_DAY);
      phases[phase].push({ instanceId, moduleId: id });
      sm.setModuleState(instanceId, state);
      sources[id] = source;
    }
    sm.set('projectMeta', { ...sm.get('projectMeta'), name: `Goldene Fixture ${tag} — alle Module in der gespeicherten Form`, created: date, modified: date });
    const out = JSON.parse(sm.exportJSON());
    out.exportedAt = date;
    clearTimeout(sm._flushTimer); clearTimeout(sm._saveTimer);
    return { json: `${JSON.stringify(out, null, 2)}\n`, sources };
  } finally {
    console.error = error;
    rmSync(tree, { recursive: true, force: true });
  }
}

/**
 * The form of an export: the envelope's and each module state's key paths with
 * their JSON types (values left out) plus each `_schema`, so two releases whose
 * data differ (dates, generated ids) but whose form is equal share a signature.
 * @param {any} doc @returns {string}
 */
export function signature(doc) {
  const paths = (v, p, acc) => {
    const t = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
    acc.add(`${p}:${t}`);
    if (Array.isArray(v)) v.forEach((x) => paths(x, `${p}[]`, acc));
    else if (t === 'object') for (const [k, x] of Object.entries(v)) if (k !== '_schema') paths(x, `${p}.${k}`, acc);
    return acc;
  };
  const { moduleStates, ...envelope } = doc;
  const out = { envelope: [...paths(envelope, '', new Set())].sort() };
  for (const state of Object.values(moduleStates)) {
    out[state._schema.name] = [`_schema ${state._schema.version}`, ...[...paths(state, '', new Set())].sort()];
  }
  return JSON.stringify(out);
}

/** @returns {string[]} the v2 release tags in release order */
function v2Tags() {
  return execFileSync('git', ['-C', APP, 'tag', '--list', 'v2.*', '--sort=v:refname'], { encoding: 'utf8' })
    .split('\n').filter((t) => /^v2\.\d+\.\d+$/.test(t));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.distinct) {
    let previous = '';
    for (const tag of v2Tags()) {
      const { json, sources } = await generate(tag);
      const sig = signature(JSON.parse(json));
      if (sig === previous) { console.log(`${tag}: same form as the release before`); continue; }
      previous = sig;
      const file = join(opts.distinct, `${tag}_schema_project.json`);
      // A golden is history: never rewrite one (the worksheet's uid() ids would change).
      if (existsSync(file)) { console.log(`${tag}: new form, ${file} exists, kept`); continue; }
      writeFileSync(file, json);
      const fromExample = Object.values(sources).filter((s) => s !== 'default').length;
      console.log(`${tag}: new form -> ${file} (${Object.keys(sources).length} modules, ${fromExample} from an example)`);
    }
  } else {
    const { json, sources } = await generate(opts.tag);
    if (opts.signature) process.stdout.write(`${signature(JSON.parse(json))}\n`);
    else if (opts.out) { writeFileSync(opts.out, json); console.log(`${opts.out}: ${Object.keys(sources).length} modules`, JSON.stringify(sources)); }
    else process.stdout.write(json);
  }
  process.exit(0);
}
