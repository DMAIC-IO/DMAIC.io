#!/usr/bin/env node
/**
 * build — production bundle for app/dev.
 * Bundles js/app.js -> js/app.min.js + js/chunks/*.min.js (eval-free,
 * CSP-safe, minified); the chunk list goes into index.html as a manifest.
 *
 * CLI:
 *   node tools/build/build.mjs           # full build
 *   node tools/build/build.mjs --check   # exit 1 if any artifact is stale
 *   node tools/build/build.mjs --watch   # rebuild on change (dev daemon)
 */
import { build as esbuild } from 'esbuild';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync, existsSync, mkdirSync, mkdtempSync, rmSync, renameSync, readdirSync, realpathSync, statSync, watch } from 'node:fs';
import { tmpdir } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { renderIndexHtml } from '../build-templates/build.mjs';
import { collectLabData, renderLabDataModule } from './lab-data.mjs';
import { collectHelpIds, renderHelpRegistryModule } from './help-data.mjs';
import { collectReferenceIds, renderReferencesRegistryModule } from './references-data.mjs';
import { collectApiData, renderApiRegistryModule } from './api-data.mjs';
import { renderApiTypes } from './api-types.mjs';
import { collectModelFiles, loadModelSchema, renderModelTypes, collectStateFiles, loadStateSchema, renderStateTypes, collectFormFiles, loadFormSchemas, renderFormTypes, collectSettingsFiles, loadSettingsSchema, renderSettingsTypes, renderWidgetProps } from './model-types.mjs';
import { loadWidgetSchemas, bindingChecks } from './widget-gates.mjs';
import { parseDescriptor } from './module-gates.mjs';
import { CONVERTED_MODULES } from './converted-modules.mjs';
import { collectGlossaryData, renderGlossaryDataModule } from './glossary-data.mjs';
import { collectLicenseData, renderLicenseDataModule, renderLicenseText } from '../license-report/license-report.mjs';
import { writeModuleTemplates, writeModuleStyles, linkedModuleCss, collectModuleResources, buildModuleResourcesBlock, moduleResourceUrls } from './module-assets.mjs';
import {
  renderCatalogModule, collectExampleCatalog, collectCatalogTexts, renderCatalogTexts, catalogConflicts, moduleOrderDiff, readLegacyIds, withAdditionalModules, CATALOG_LANGS,
} from './catalog.mjs';
import { validateValue } from './json-schemas.mjs';
import { collectPrecache, collectShellPrecache, precacheVersion, bundleServiceWorker, bundleOfflineData } from './service-worker.mjs';
import { regroupStartupChunks } from './startup-chunks.mjs';

export const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_ENTRY = 'js/app.js';

/** Throw if bundled output would violate the strict CSP (no eval / new Function). */
export function assertEvalFree(code) {
  if (/\beval\s*\(/.test(code)) throw new Error('bundle contains eval(');
  if (/\bnew\s+Function\b/.test(code)) throw new Error('bundle contains new Function');
}

/** Ordered stylesheet hrefs from index.html (rel="stylesheet" only, vendor/ excluded). */
export function readCssLinks(indexHtml) {
  const out = [];
  const re = /<link\b[^>]*>/gi;
  let m;
  while ((m = re.exec(indexHtml)) !== null) {
    const tag = m[0];
    if (!/\brel=["']stylesheet["']/i.test(tag)) continue;
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(tag);
    if (hrefMatch && !hrefMatch[1].startsWith('vendor/')) out.push(hrefMatch[1]);
  }
  return out;
}

/**
 * Bundle all stylesheets (in cascade order) into css/app.min.css. Returns {outfile, code}.
 * @param {string} appDir
 * @param {string[]} hrefs
 * @param {{ write?: boolean, writeOutput?: (path: string, contents: Uint8Array) => Promise<void> }} opts
 *   write:false → in-memory only, no file written; writeOutput → per-file writer (tests)
 */
/** Third-party CSS folded into the bundle from node_modules (single include). */
const VENDOR_CSS = [
  ['katex', 'dist', 'katex.min.css'],   // KaTeX (references KaTeX_*.woff2 fonts)
  ['prismjs', 'themes', 'prism.css'],   // Prism light theme (no url() assets)
];

export async function bundleCss(appDir = APP_DIR, hrefs, { write = true } = {}) {
  const outfile = join(appDir, 'css', 'app.min.css');
  // Own temp directory per run: a shared css/_bundle_entry.css was deleted by
  // whichever of two concurrent builds (DDEV build:watch + a test run's
  // build) finished first, while the other's esbuild still had to read it.
  // Outside css/ the entry also never triggers the watcher.
  const entryDir = mkdtempSync(join(tmpdir(), 'dmike-css-entry-'));
  const entryFile = join(entryDir, '_bundle_entry.css');
  // Temporary entry that @imports each app stylesheet in cascade order, then
  // the vendor CSS from node_modules. The @imports are absolute paths, so the
  // entry's location does not matter for resolution. esbuild resolves KaTeX's url(fonts/…)
  // and copies the font files to css/fonts/ (assetNames below), rewriting the
  // url() to a relative path that resolves next to app.min.css at runtime.
  const imports = [
    ...hrefs.map(href => `@import "${join(appDir, href)}";`),
    ...VENDOR_CSS.map(seg => `@import "${join(appDir, 'node_modules', ...seg)}";`),
  ].join('\n');
  writeFileSync(entryFile, imports, 'utf8');
  const opts = {
    entryPoints: [entryFile],
    bundle: true,
    minify: true,
    outfile,
    // Copy font assets deterministically (no content hash) so `--check`
    // produces byte-identical CSS across runs.
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
    assetNames: 'fonts/[name]',
  };
  let code;
  try {
    if (write) {
      await esbuild(opts);
      code = readFileSync(outfile, 'utf8');
    } else {
      const result = await esbuild({ ...opts, write: false });
      code = result.outputFiles.find(f => f.path.endsWith('.css')).text;
    }
  } finally {
    rmSync(entryDir, { recursive: true, force: true });
  }
  return { outfile, code };
}

/** 8-character hex content hash (SHA-256 truncated). */
export function hash8(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 8);
}

/**
 * Replace the content between <!-- name:START --> and <!-- name:END --> markers.
 * Markers themselves are preserved (including any leading whitespace/indentation).
 * Throws if markers are missing.
 */
export function rewriteBlock(html, name, replacement) {
  // Escape literal marker text for use inside RegExp, then allow optional leading whitespace
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startPat = `([ \\t]*${esc(`<!-- ${name}:START -->`)})`;
  const endPat   = `([ \\t]*${esc(`<!-- ${name}:END -->`)})`;
  const re = new RegExp(`${startPat}\\n[\\s\\S]*?\\n${endPat}`);
  if (!re.test(html)) throw new Error(`marker ${name} not found in index.html`);
  return html.replace(re, `$1\n${replacement}\n$2`);
}

/** Single hashed stylesheet link for the bundled CSS. */
export function buildStylesBlock(cssHref) {
  return `  <link rel="stylesheet" href="${cssHref}">`;
}

/** Single app-module bootstrap script (vendor libs are bundled into app.min.js). */
export function buildScriptsBlock(jsHref) {
  return [
    '  <!-- ── Application bootstrap ──────────────────────────────────── -->',
    `  <script type="module" src="${jsHref}"></script>`,
  ].join('\n');
}

/**
 * Benannte Einstiegspunkte eines umgestellten Moduls: das Viewmodel, dazu
 * die Kachel (`tile/tile.js`), wenn vorhanden. Ohne Namen hießen alle
 * Chunks `viewmodel-<hash>`.
 * @param {string} appDir
 * @param {string} id
 * @returns {{ in: string, out: string }[]}
 */
export function moduleEntryPoints(appDir, id) {
  const dir = join(appDir, 'js', 'modules', id);
  const out = [{ in: join(dir, 'viewmodel', 'viewmodel.js'), out: `chunks/${id}` }];
  const tile = join(dir, 'tile', 'tile.js');
  if (existsSync(tile)) out.push({ in: tile, out: `chunks/${id}-tile` });
  return out;
}

/**
 * esbuild options for the app bundle — shared by build, check and tests.
 * @param {string} [appDir]
 * @param {{ converted?: readonly string[], entry?: string, workerUrl?: string, importWorkerUrl?: string }} [opts] URLs of the bundled workers
 */
export function jsBuildOptions(appDir = APP_DIR, { converted = CONVERTED_MODULES, entry = DEFAULT_ENTRY, workerUrl = '', importWorkerUrl = '' } = {}) {
  return {
    define: {
      BUILD_RESAMPLING_WORKER_URL: JSON.stringify(workerUrl),
      BUILD_IMPORT_WORKER_URL: JSON.stringify(importWorkerUrl),
    },
    absWorkingDir: appDir,
    // Der App-Einstieg heißt bei esbuild app-<HASH>.min.js (entryNames gilt
    // für alle Einstiege); bundleJs benennt ihn in app.min.js um.
    entryPoints: [
      { in: join(appDir, entry), out: 'app' },
      ...converted.flatMap((id) => moduleEntryPoints(appDir, id)),
    ],
    bundle: true,
    splitting: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    sourcemap: true,
    legalComments: 'external',
    outdir: join(appDir, 'js'),
    entryNames: '[dir]/[name]-[hash].min',
    chunkNames: 'chunks/[name]-[hash].min',
    metafile: true,
    write: false,
  };
}

const RESAMPLING_WORKER = 'js/engines/resampling-worker.js';
const IMPORT_WORKER = 'js/core/parser/import-worker.js';

/**
 * Bundle the resampling worker into a self-contained, hash-named script.
 * @param {string} [appDir]
 */
export function bundleResamplingWorker(appDir = APP_DIR) {
  return bundleWorker(appDir, RESAMPLING_WORKER, 'resampling-worker');
}

/**
 * Bundle the import worker, including its parsers, for offline availability.
 * @param {string} [appDir]
 */
export function bundleImportWorker(appDir = APP_DIR) {
  return bundleWorker(appDir, IMPORT_WORKER, 'import-worker');
}

/** The worker is cached, precached and cleaned up like every other chunk. */
async function bundleWorker(appDir, path, name) {
  const source = join(appDir, ...path.split('/'));
  if (!existsSync(source)) return { url: '', outputFiles: [] };
  const { outputFiles } = await esbuild({
    ...jsBuildOptions(appDir),
    define: {},
    entryPoints: [{ in: source, out: `chunks/${name}` }],
    splitting: false,
    format: 'iife',
  });
  const script = outputFiles.find((f) => f.path.endsWith('.js'));
  return { url: `js/chunks/${basename(script.path)}`, outputFiles };
}

/**
 * Outputs reachable from the entry through static imports, and their inputs.
 * Dynamic imports (`import()`) end the walk — that is what splits.
 * @param {object} metafile  esbuild metafile (paths relative to absWorkingDir)
 * @param {string} [entryOut]
 * @returns {{ outputs: Set<string>, inputs: Set<string> }}
 */
export function staticClosure(metafile, entryOut = 'js/app.min.js') {
  const outputs = new Set();
  const inputs = new Set();
  const visit = (out) => {
    if (outputs.has(out) || !metafile.outputs[out]) return;
    outputs.add(out);
    for (const input of Object.keys(metafile.outputs[out].inputs)) inputs.add(input);
    for (const imp of metafile.outputs[out].imports) {
      if (imp.kind === 'import-statement' && !imp.external) visit(imp.path);
    }
  };
  visit(entryOut);
  return { outputs, inputs };
}

/**
 * Bundle the app entry into js/app.min.js plus js/chunks/*.min.js.
 * Every JS output is checked eval-free. With write:true new files are written
 * first and stale chunks removed afterwards, so the chunk set on disk is never
 * incomplete (a watcher-triggered rebuild during a test run).
 * @param {string} appDir
 * @param {{ write?: boolean, writeOutput?: typeof writeOutputAtomic, converted?: readonly string[], entry?: string }} opts
 *   write:false → in-memory only, no file written
 * @returns {Promise<{ outfile: string, code: string, chunks: string[], importWorkerUrl: string, metafile: object, outputFiles: object[] }>}
 */
export async function bundleJs(appDir = APP_DIR, { write = true, writeOutput = writeOutputAtomic, converted = CONVERTED_MODULES, entry } = {}) {
  const outfile = join(appDir, 'js', 'app.min.js');
  const [resampling, importer] = await Promise.all([bundleResamplingWorker(appDir), bundleImportWorker(appDir)]);
  const options = jsBuildOptions(appDir, { converted, entry, workerUrl: resampling.url, importWorkerUrl: importer.url });
  const split = await esbuild(options);
  const entryPath = Object.keys(split.metafile.outputs).find((path) => /^js\/app-[A-Z0-9]+\.min\.js$/.test(path));
  if (!entryPath) throw new Error('Missing app entry in esbuild output');
  const startup = staticClosure(split.metafile, entryPath).outputs;
  startup.delete(entryPath);
  const result = await regroupStartupChunks(appDir, split, options.entryPoints, startup);
  result.outputFiles.push(...resampling.outputFiles, ...importer.outputFiles);
  const chunkDir = join(appDir, 'js', 'chunks');
  const chunks = [];
  let code = '';
  for (const f of result.outputFiles) {
    if (!f.path.endsWith('.js')) continue;
    try { assertEvalFree(f.text); } catch (e) { throw new Error(`${f.path}: ${e.message}`, { cause: e }); }
    if (f.path === outfile) code = f.text;
    else if (dirname(f.path) === chunkDir) chunks.push(`js/chunks/${f.path.slice(chunkDir.length + 1)}`);
  }
  chunks.sort();
  if (write) {
    await mkdir(chunkDir, { recursive: true });
    // Chunks first, the entry (and its map) last: a page loading the new
    // entry mid-rebuild finds every chunk it imports already on disk.
    const isEntry = (p) => p === outfile || p === `${outfile}.map`;
    const ordered = [...result.outputFiles].sort((a, b) => isEntry(a.path) - isEntry(b.path));
    for (const f of ordered) await writeOutput(f.path, f.contents);
    const keep = new Set(result.outputFiles.map((f) => f.path));
    // A concurrent build (watcher plus a manual run) may own *.tmp files here
    // or already have removed the same stale chunk.
    for (const entry of readdirSync(chunkDir, { withFileTypes: true })) {
      const p = join(chunkDir, entry.name);
      if (entry.isDirectory() || keep.has(p) || entry.name.endsWith('.tmp')) continue;
      try { unlinkSync(p); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
  return { outfile, code, chunks, importWorkerUrl: importer.url, metafile: result.metafile, outputFiles: result.outputFiles };
}

/**
 * Write a build output via a temp file in the same directory plus rename, so
 * a reader never sees a half-written file. The watcher ignores `*.tmp`.
 * @param {string} path
 * @param {Uint8Array} contents
 * @returns {Promise<void>}
 */
export async function writeOutputAtomic(path, contents) {
  const tmpPath = `${path}.${process.pid}.tmp`;
  await writeFile(tmpPath, contents);
  renameSync(tmpPath, path);
}

/** Data-only manifest of every chunk (CSP-safe: not executable). */
export function buildChunkManifestBlock(chunks) {
  return `  <script type="application/json" id="chunk-manifest">${JSON.stringify(chunks)}</script>`;
}

/**
 * Write `text` to `path`; in check mode, record path if it would change.
 * @param {string} path
 * @param {string} text
 * @param {boolean} check
 * @param {string[]} changed
 */
function emit(path, text, check, changed) {
  const cur = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (cur === text) return;
  if (check) { changed.push(path); return; }
  writeFileSync(path, text);
}

/**
 * Write `text` through a process-unique temp file in the same directory plus
 * rename, so a concurrent reader (a test run, the watcher's twin) sees the
 * old or the new file, never half of one. A failed write leaves no temp file.
 * @param {string} path
 * @param {string} text
 */
export function writeFileAtomicSync(path, text) {
  const tmpPath = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmpPath, text);
    renameSync(tmpPath, path);
  } catch (err) {
    try { unlinkSync(tmpPath); } catch { /* never written or already gone */ }
    throw err;
  }
}

/** A source must resolve to a file inside the build tree, also through symlinks. */
function assertSourceFile(appDir, path, kind) {
  const inside = (root, file) => {
    const rel = relative(root, file);
    return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  };
  if (typeof path === 'string' && path && !isAbsolute(path)) {
    const file = resolve(appDir, path);
    if (inside(appDir, file) && existsSync(file)) {
      const actual = realpathSync(file);
      if (inside(realpathSync(appDir), actual) && statSync(actual).isFile()) return;
    }
  }
  throw new Error(`invalid build ${kind}: ${path}`);
}

/**
 * Full build orchestrator.
 *
 * Steps:
 *   0. build-templates: Shell aus index.dist.html + inlined *.html-Templates
 *      rendern — nur in den Speicher, index.html wird hier nicht angefasst
 *   1. lab-data.generated.js
 *   2. JS bundle (esbuild, split: entry + js/chunks/)
 *   3. CSS bundle (esbuild)
 *   4. index.html rewrite with content-hashed <script>/<link> and the chunk manifest
 *   5. sw.js (service worker with the precache list)
 *
 * In check mode (check:true): regenerates the git-ignored index.html, and compares
 * the build artifacts (app.min.js, js/chunks/*.min.js, app.min.css, generated modules)
 * without writing them; returns the list of stale committed artifacts.
 * `changed` is empty when there are no stale artifacts. The other fields
 * describe the resulting catalog, resource manifest and service worker inputs.
 *
 * @param {string} [appDir]
 * @param {{ check?: boolean, converted?: readonly string[], extraModuleIds?: readonly string[],
 *   entry?: string, extensionSources?: readonly string[] }} [opts]
 * @returns {Promise<{ changed: string[], moduleIds: string[], moduleResources: ReturnType<typeof collectModuleResources>,
 *   chunks: string[], precache: string[] }>}
 */
export async function runBuild(appDir = APP_DIR, {
  check = false, converted = CONVERTED_MODULES, extraModuleIds = [], entry, extensionSources = [],
} = {}) {
  const legacyIds = await readLegacyIds(appDir);
  const { allConverted, order } = withAdditionalModules(appDir, legacyIds, converted, extraModuleIds);
  const problems = [...catalogConflicts(legacyIds, allConverted), ...moduleOrderDiff(legacyIds, allConverted, order)];
  if (problems.length) throw new Error(problems.join('\n'));
  const hasAdditionalInputs = extraModuleIds.length || extensionSources.length;
  // The implicit entry on the standard build can be mirrored through a
  // symlink by existing consumers. An additional-input build must be staged.
  if (entry !== undefined || hasAdditionalInputs) {
    assertSourceFile(appDir, entry === undefined ? DEFAULT_ENTRY : entry, 'entry');
  }
  for (const source of extensionSources) assertSourceFile(appDir, source, 'extension source');
  const changed = [];

  // 0. templates — die fertige Shell NUR in den Speicher rendern. Geschrieben
  //    wird index.html erst in Schritt 4, in einem Rutsch: sonst liegt die
  //    Datei zwischendurch im Dev-Entry-Zustand (Script-Tag auf js/app.js mit
  //    blanken Specifiern) und ein parallel laufender Testlauf sieht eine tote
  //    App-Shell.
  let html = renderIndexHtml(appDir, { converted: allConverted });

  // 1. lab-data
  const labData = renderLabDataModule(await collectLabData(appDir));
  emit(join(appDir, 'js', 'algorithm-lab', 'lab-data.generated.js'), labData, check, changed);

  // 1b. help registry (eager static imports of every module handbook under
  //     js/modules/<id>/)
  const helpRegistry = renderHelpRegistryModule(collectHelpIds(appDir));
  emit(join(appDir, 'js', 'core', 'help-registry.generated.js'), helpRegistry, check, changed);

  // 1b2. references registry (eager static imports of every module's references)
  const referencesRegistry = renderReferencesRegistryModule(collectReferenceIds(appDir));
  emit(join(appDir, 'js', 'core', 'references-registry.generated.js'), referencesRegistry, check, changed);

  // 1b3. api registry (JSDoc-derived action/field schema per module)
  const apiData = await collectApiData(appDir, { converted: allConverted });
  const apiRegistry = renderApiRegistryModule(apiData);
  emit(join(appDir, 'js', 'core', 'api', 'api-registry.generated.js'), apiRegistry, check, changed);

  // 1b3a. Typkarte der API (Stapel für ctx.instances.interact, geprüft von `npm run typecheck`)
  const modelNames = {};
  for (const { id, file } of collectModelFiles(appDir)) modelNames[id] = (await loadModelSchema(file)).name;
  emit(join(appDir, 'js', 'core', 'api', 'api-types.generated.js'), renderApiTypes(apiData.modules, { modelNames }), check, changed);

  // 1b4. Typen je Modul mit deklarativem Model (domain/model.js → domain/model.types.js)
  for (const { file } of collectModelFiles(appDir)) {
    emit(join(dirname(file), 'model.types.js'), renderModelTypes(await loadModelSchema(file)), check, changed);
  }

  // 1b5. UI-State-Typen (viewmodel/state.js → viewmodel/state.types.js)
  for (const { id, file } of collectStateFiles(appDir)) {
    const { name: modelName } = await loadModelSchema(join(appDir, 'js', 'modules', id, 'domain', 'model.js'));
    emit(join(dirname(file), 'state.types.js'), renderStateTypes({ id, ...(await loadStateSchema(file)), modelName }), check, changed);
  }

  // 1b6. Formular-Typen (viewmodel/forms.js → viewmodel/forms.types.js)
  for (const { file } of collectFormFiles(appDir)) {
    emit(join(dirname(file), 'forms.types.js'), renderFormTypes({ forms: await loadFormSchemas(file) }), check, changed);
  }

  // 1b7. Kachel-Einstellungen (tile/settings.js → tile/settings.types.js)
  for (const { id, file } of collectSettingsFiles(appDir)) {
    const { name: modelName } = await loadModelSchema(join(appDir, 'js', 'modules', id, 'domain', 'model.js'));
    emit(join(dirname(file), 'settings.types.js'), renderSettingsTypes({ id, ...(await loadSettingsSchema(file)), modelName }), check, changed);
  }

  // 1b8. Typen der Widget-Eingaben (generische und deklarierte Modul-Widgets)
  // Absichtlich ohne Fang: ein kaputtes Widget-Schema bricht den Build hart ab; das Modul-Gate meldet es als Befund.
  const widgetSchemas = await loadWidgetSchemas(appDir, { parseModuleDescriptor: parseDescriptor });
  if (widgetSchemas.size > 0) emit(join(appDir, 'js', 'widgets', 'widget-props.types.js'), renderWidgetProps(widgetSchemas), check, changed);

  // 1b9. Prüfdateien der Widget-Bindungen auf Getter/computed (je Template der umgestellten Module)
  for (const id of allConverted) {
    for (const { out, text } of bindingChecks(appDir, id, widgetSchemas)) {
      if (text !== null) emit(out, text, check, changed);
      else if (existsSync(out)) { if (check) changed.push(out); else unlinkSync(out); }
    }
  }

  if (hasAdditionalInputs) {
    const { assertAdditionalModules } = await import('./variant-gates.mjs');
    await assertAdditionalModules(appDir, { ids: extraModuleIds, converted: allConverted, apiData, extensionSources });
  }

  // 1c. glossary data (catalog + all terms inlined; no runtime fetch)
  const glossaryData = renderGlossaryDataModule(collectGlossaryData(appDir));
  emit(join(appDir, 'js', 'core', 'glossary-data.generated.js'), glossaryData, check, changed);

  // 1d. license data + THIRD-PARTY-LICENSES.txt
  const licenseEntries = await collectLicenseData(appDir);
  mkdirSync(join(appDir, 'js', 'pages', 'licenses'), { recursive: true });
  emit(join(appDir, 'js', 'pages', 'licenses', 'licenses-data.generated.js'), renderLicenseDataModule(licenseEntries), check, changed);
  emit(join(appDir, 'THIRD-PARTY-LICENSES.txt'), renderLicenseText(licenseEntries), check, changed);

  // 1e. Modulkatalog: Registry-Einträge alt + neu,
  //     dazu je Sprache name/description/whenToUse der umgestellten Module.
  emit(join(appDir, 'js', 'modules', 'catalog.generated.js'), renderCatalogModule(allConverted, collectExampleCatalog(appDir, allConverted), order), check, changed);
  for (const lang of CATALOG_LANGS) {
    emit(join(appDir, 'js', 'modules', `catalog.${lang}.json`),
      renderCatalogTexts(collectCatalogTexts(appDir, allConverted, lang)), check, changed);
  }

  // 2. JS bundle (in check mode: in-memory only — compare, do not write)
  const { code: jsCode, chunks, importWorkerUrl, outputFiles, metafile } = await bundleJs(appDir, { write: !check, converted: allConverted, entry });
  if (check) {
    for (const f of outputFiles) {
      if (!f.path.endsWith('.js')) continue;
      const cur = existsSync(f.path) ? readFileSync(f.path, 'utf8') : null;
      if (cur !== f.text) changed.push(f.path);
    }
    const chunkDir = join(appDir, 'js', 'chunks');
    const expected = new Set(chunks.map((c) => join(appDir, c)));
    if (existsSync(chunkDir)) {
      for (const name of readdirSync(chunkDir)) {
        const p = join(chunkDir, name);
        if (name.endsWith('.min.js') && !expected.has(p)) changed.push(p);
      }
    }
  }

  // 3. CSS-Hrefs aus der in Schritt 0 gerenderten Shell lesen — nicht von der
  //    Platte. index.dist.html trägt immer die vollständige STYLES-Liste, also
  //    liefert readCssLinks die volle Quellliste, nie einen bereits ersetzten
  //    Bundle-Link.
  const indexPath = join(appDir, 'index.html');
  const hrefs = readCssLinks(html);
  const linked = linkedModuleCss(hrefs, allConverted);
  if (linked.length) throw new Error(linked.join('\n'));
  const minCssPath = join(appDir, 'css', 'app.min.css');
  let cssCode;
  ({ code: cssCode } = await bundleCss(appDir, hrefs, { write: !check }));

  if (check) emit(minCssPath, cssCode, true, changed);

  // 3b. Templates je umgestelltem Modul (js/chunks/templates/, gitignored —
  //     immer geschrieben, auch im Prüfmodus, nie in changed[]).
  const moduleTemplates = writeModuleTemplates(appDir, allConverted);

  // 3c. CSS je umgestelltem Modul (js/chunks/styles/, gitignored).
  const moduleStyles = await writeModuleStyles(appDir, allConverted);

  // 4. index rewrite with content hashes — always write (index.html is git-ignored).
  //    index.html is NOT a committed artifact; it is never added to changed[].
  const jsHref  = `js/app.min.js?v=${hash8(jsCode)}`;
  const cssHref = `css/app.min.css?v=${hash8(cssCode)}`;
  // i18n-version deckt die globalen Sprachdateien UND die Katalogtexte ab —
  // i18n.js holt beide mit demselben ?v=.
  const i18nHash = hash8(['i18n/de.json', 'i18n/en.json', 'js/modules/catalog.de.json', 'js/modules/catalog.en.json']
    .map((rel) => readFileSync(join(appDir, ...rel.split('/')), 'utf8')).join(''));
  const moduleResources = collectModuleResources(appDir, allConverted, { templates: moduleTemplates, styles: moduleStyles });
  // Die Liste ist keine Datei und trägt kein $schema — geprüft wird das Build-Ergebnis.
  const resourcesCheck = validateValue(moduleResources, 'module-resources');
  if (!resourcesCheck.ok) throw new Error(resourcesCheck.errors.map((e) => `module-resources: ${e}`).join('\n'));
  html = rewriteBlock(html, 'STYLES',  buildStylesBlock(cssHref));
  html = rewriteBlock(html, 'SCRIPTS', buildScriptsBlock(jsHref));
  html = rewriteBlock(html, 'CHUNKS',  buildChunkManifestBlock(chunks));
  html = rewriteBlock(html, 'MODULE_RESOURCES', buildModuleResourcesBlock(moduleResources));
  html = rewriteBlock(html, 'I18N_VERSION',
    `  <meta name="i18n-version" content="${i18nHash}">`);
  // Atomar schreiben: ein parallel laufender Testlauf sieht entweder die alte
  // oder die neue Shell, nie eine halb geschriebene. Der Temp-Name ist
  // prozess-eindeutig (Watcher und manueller Build laufen sonst auf dieselbe
  // Datei) und liegt im selben Verzeichnis — nur dann ist renameSync atomar.
  writeFileAtomicSync(indexPath, html);

  // 5. Service worker — git-ignored like index.html: written on every run,
  //    also in check mode, never added to changed[].
  const precache = collectPrecache(appDir, { jsHref, cssHref, cssCode, chunks, i18nHash, moduleUrls: moduleResourceUrls(moduleResources) });
  const shellOutputs = staticClosure(metafile).outputs;
  // Header JSON import is part of the shell and opens a separate worker.
  if (importWorkerUrl) shellOutputs.add(importWorkerUrl);
  // bootKernel awaits the REST API redactor even on an empty project.
  const redactor = Object.entries(metafile.outputs)
    .find(([, output]) => output.entryPoint === 'js/modules/rest-api/domain/redact.js');
  if (redactor) {
    for (const dep of staticClosure(metafile, redactor[0]).outputs) shellOutputs.add(dep);
  }
  const shell = collectShellPrecache(precache, shellOutputs);
  const data = bundleOfflineData(appDir, precache, shell);
  const dataPack = `js/chunks/offline/data-${hash8(data)}.json`;
  const dataDir = join(appDir, dirname(dataPack));
  mkdirSync(dataDir, { recursive: true });
  writeFileAtomicSync(join(appDir, dataPack), data);
  for (const name of readdirSync(dataDir)) {
    if (/^data-[a-f0-9]{8}\.json$/.test(name) && name !== dataPack.split('/').at(-1)) {
      try { unlinkSync(join(dataDir, name)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  const swCode = await bundleServiceWorker(appDir, {
    version: precacheVersion(appDir, [...precache, dataPack], { html, shell }),
    precache,
    shell,
    dataPack,
  });
  assertEvalFree(swCode);
  writeFileAtomicSync(join(appDir, 'sw.js'), swCode);

  return { changed, moduleIds: order, moduleResources, chunks, precache, shell };
}

/** Outputs of runBuild — changes to them must never retrigger the watcher. */
const WATCH_OUTPUTS = new Set(['index.html', 'sw.js','package.json', 'package-lock.json', 'THIRD-PARTY-LICENSES.txt', join('css', 'app.min.css'), join('css', '_bundle_entry.css')]);
const WATCH_SKIP_DIRS = ['node_modules', '.git', 'tests', 'tools', 'docs', 'vendor'];
/** Subtree of a skipped directory that runBuild still reads: the lab fixtures. */
const WATCH_FIXTURE_DIR = join('tests', 'fixtures');

/** Whether `relPath` lies inside the lab fixture tree. */
function inFixtureDir(relPath) {
  return relPath === WATCH_FIXTURE_DIR || relPath.startsWith(WATCH_FIXTURE_DIR + sep);
}

/**
 * Whether the watcher must not descend into the directory `relPath`. The
 * fixture tree and its ancestors stay armed; everything else below a skipped
 * name does not.
 *
 * @param {string} relPath  directory path relative to the app root
 * @returns {boolean}
 */
function isSkippedDir(relPath) {
  if (inFixtureDir(relPath) || WATCH_FIXTURE_DIR.startsWith(relPath + sep)) return false;
  if (relPath === join('js', 'chunks') || relPath.startsWith(join('js', 'chunks') + sep)) return true;
  return relPath.split(/[\\/]/).some((p) => WATCH_SKIP_DIRS.includes(p) || p.startsWith('.'));
}

/**
 * Whether a changed file needs a rebuild that esbuild's watcher cannot see.
 * esbuild only follows the JS import graph; templates (inlined into the shell),
 * stylesheets, i18n, glossary JSON and the lab fixtures under tests/fixtures/
 * are read by runBuild itself.
 *
 * @param {string} relPath  path relative to the app root
 * @returns {boolean}
 */
export function isWatchedSource(relPath) {
  if (!relPath || WATCH_OUTPUTS.has(relPath)) return false;
  // Lab fixtures are inlined into lab-data.generated.js.
  if (inFixtureDir(relPath)) return relPath.endsWith('.json');
  const parts = relPath.split(/[\\/]/);
  if (parts.some((p) => WATCH_SKIP_DIRS.includes(p) || p.startsWith('.'))) return false;
  if (/\.(generated|min)\./.test(relPath) || relPath.endsWith('.tmp')) return false;
  // js/chunks/ is esbuild/runBuild output (incl. per-module templates and
  // styles); reacting to it would make every build trigger the next one.
  if (parts[0] === 'js' && parts[1] === 'chunks') return false;
  // The worker sources are a separate bundle the watch context does not follow.
  if (parts[0] === 'js' && parts[1] === 'sw' && relPath.endsWith('.js')) return true;
  if ([RESAMPLING_WORKER, IMPORT_WORKER].includes(parts.join('/'))) return true;
  return /\.(html|css|json)$/.test(relPath);
}

/**
 * Watch every directory under `root` non-recursively and report changed paths.
 *
 * Node's `{ recursive: true }` watcher on Linux arms each file by inode, so a
 * file replaced by rename — an editor's atomic save, `git checkout` — falls
 * silent for good. A directory watch reports its entries by name and survives
 * that. Directories created later are armed when they appear.
 *
 * @param {string} root
 * @param {(relPath: string) => void} onChange  path relative to `root`
 * @returns {(() => void) & { dirs: () => string[] }}  closes all watchers;
 *   `dirs()` lists the watched directories relative to `root`
 */
export function watchSourceTree(root, onChange) {
  const watchers = new Map();

  const arm = (rel) => {
    if (watchers.has(rel)) return;
    const abs = join(root, rel);
    let w;
    try {
      w = watch(abs, (_event, name) => {
        if (!name) return;
        const child = rel ? join(rel, name) : String(name);
        if (!isSkippedDir(child)) {
          try { if (statSync(join(root, child)).isDirectory()) arm(child); } catch { /* gone again */ }
        }
        onChange(child);
      });
    } catch { return; }
    w.on('error', () => { w.close(); watchers.delete(rel); });
    watchers.set(rel, w);
    let entries = [];
    try { entries = readdirSync(abs, { withFileTypes: true }); } catch { /* removed meanwhile */ }
    for (const e of entries) {
      const child = rel ? join(rel, e.name) : e.name;
      if (e.isDirectory() && !isSkippedDir(child)) arm(child);
    }
  };

  arm('');
  const close = () => { for (const w of watchers.values()) w.close(); watchers.clear(); };
  close.dirs = () => [...watchers.keys()];
  return close;
}

/**
 * Run the full build in a new process. Node keeps imported modules for the life
 * of a process, so a watcher that builds itself would read the model schemas
 * with outdated imports.
 * @param {{ stdio?: import('node:child_process').StdioOptions }} [options]
 * @returns {Promise<void>} rejects when the build fails
 */
export function runBuildInChild({ stdio = 'inherit' } = {}) {
  return new Promise((done, failed) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { stdio });
    child.on('error', failed);
    child.on('close', (code) => (code === 0 ? done() : failed(new Error(`build failed (exit code ${code})`))));
  });
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--watch')) {
    const { context } = await import('esbuild');
    // Use write:false so the context does not write app.min.js directly;
    // the full build (runBuildInChild) owns all writes.
    const ctx = await context({
      entryPoints: [join(APP_DIR, 'js', 'app.js')],
      bundle: true,
      minify: true,
      format: 'esm',
      target: 'es2022',
      sourcemap: true,
      legalComments: 'none',
      write: false,
      plugins: [{
        name: 'full-rebuild',
        setup(b) {
          b.onEnd(async () => {
            try {
              await runBuildInChild();
              console.log('build: refreshed');
            } catch (e) {
              console.error(e.message);
            }
          });
        },
      }],
    });
    await ctx.watch();
    // Templates, CSS and JSON are outside the JS import graph: watch them
    // separately and route them through the same onEnd full rebuild.
    let timer = null;
    watchSourceTree(APP_DIR, (file) => {
      if (!isWatchedSource(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => ctx.rebuild().catch((e) => console.error(e.message)), 150);
    });
    console.log('build: watching…');
    return;
  }

  const res = await runBuild(APP_DIR, { check: args.includes('--check') });
  if (args.includes('--check') && res.changed.length) {
    console.error('build: stale artifacts:\n' + res.changed.join('\n'));
    process.exit(1);
  }
  console.log('build: done');
}

// Nur als CLI ausführen — nicht, wenn eine andere build.mjs dieses Modul
// importiert (ein endsWith('build.mjs')-Test würde dort mitfeuern).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
