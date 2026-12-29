/**
 * DMAIC.io — Examples Registry (examples-registry.js)
 *
 * Central registry for example data. Loads `examples/index.json` and
 * `examples/shared/scenarios.json` at startup and serves catalog entries to
 * modules.
 *
 * Beispiele der Module in neuer Form stehen in `resources/examples/examples.json`
 * ihres Besitzers; `EXAMPLES`/`EXAMPLE_REFS` aus dem Katalog nennen Besitzer und
 * Nutzer. Geladen wird die Datei über `ModuleResources.url`, ohne das Modul zu
 * laden. `get`, `getForModule`, `load` sind `async`; Szenarien synchron.
 *
 * Every example file is read once per page and kept in memory (`load` hands
 * out a copy). `prefetch()` reads them all after boot, on idle, so an example
 * loads offline even without a service worker.
 *
 * The files are written in German; `load` translates their texts into the
 * active language with the table next to them (example-texts.js). What is
 * loaded belongs to the user: a later language switch leaves it as it is.
 *
 * Three entry types:
 *   - dataset:   tabular data shipped as CSV/JSON file
 *   - project:   pre-filled module-state snapshot (passes through to setState)
 *   - generator: synthetic data generated at runtime with reproducible seed
 */

import { uid } from './uid.js';
import { parseCsvText, readCsvRecords } from './parser/csv.js';
import { withoutSchema } from './json-file.js';
import { rewriteColumnRefs, activeContext } from './model.js';
import { loadModel } from './initial-model.js';
import { EXAMPLES, EXAMPLE_REFS } from '../modules/catalog.generated.js';
import { onIdle, warmEach } from './idle-warm.js';
import { translateTexts, EXAMPLE_SOURCE_LANGUAGE, EXAMPLE_TEXT_LANGUAGES } from './example-texts.js';

const CATALOG_URL = './examples/index.json';
const BASE_PATH = './examples/';
const SCENARIOS_URL = './examples/shared/scenarios.json';

/**
 * Split a scenario item into example id, optional explicit module and optional
 * target phase (without it the module's default phase applies).
 * `"ex-b#histogram@improve"` → `{ exampleId: 'ex-b', moduleId: 'histogram', phase: 'improve' }`.
 * @param {string} item
 * @returns {{ exampleId: string, moduleId: string|null, phase: string|null }}
 */
export function parseScenarioItem(item) {
  const [target, phase] = String(item).split('@');
  const [exampleId, moduleId] = target.split('#');
  return { exampleId, moduleId: moduleId || null, phase: phase || null };
}

/**
 * Eine Katalogdatei holen; ein Fehlschlag ist nicht fatal (Warnung, null).
 * @param {string} url
 * @returns {Promise<object|null>}
 */
async function fetchCatalogFile(url) {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('[ExamplesRegistry] Could not load', url, err.message);
    return null;
  }
}

/** Registry of the example data: loads the example and scenario catalogs at startup and serves their entries to the modules. */
export class ExamplesRegistry {
  /**
   * @param {object} [opts]
   * @param {{ url(id: string, file: string): string|undefined } | null} [opts.resources]  ModuleResources
   * @param {{ examples: Record<string, string>, exampleRefs: Record<string, string[]> }} [opts.catalog]
   * @param {() => string} [opts.language]  active language, asked on every `load`
   */
  constructor({
    resources = null, catalog = { examples: EXAMPLES, exampleRefs: EXAMPLE_REFS },
    language = () => EXAMPLE_SOURCE_LANGUAGE,
  } = {}) {
    this._language = language;
    /** @type {Map<string, Promise<any>>} url → parsed JSON or CSV text of an example file */
    this._files = new Map();
    /** @type {object[]} */
    this._examples = [];
    /** @type {object[]} */
    this._scenarios = [];
    /** @type {boolean} */
    this._initialized = false;
    this._resources = resources;
    this._catalog = catalog;
    /** @type {Map<string, Promise<object[]>>} Besitzer → laufendes oder fertiges Laden */
    this._owned = new Map();
    /** @type {Map<string, object>} geladene Modulbeispiele (für peek) */
    this._loaded = new Map();
  }

  /**
   * `modules` eines Eintrags um die Nutzer aus exampleRefs ergänzen.
   * @param {object} entry @param {string[]} modules @returns {object}
   */
  _withRefs(entry, modules) {
    const refs = Object.hasOwn(this._catalog.exampleRefs, entry.id) ? this._catalog.exampleRefs[entry.id] : [];
    return refs.length ? { ...entry, modules: [...new Set([...modules, ...refs])] } : { ...entry, modules };
  }

  /**
   * Beispiele eines Besitzers aus seiner examples.json — einmal je Besitzer,
   * ein Fehlschlag wird nicht gespeichert.
   * @param {string} owner
   * @returns {Promise<object[]>}
   */
  _ownedBy(owner) {
    let pending = this._owned.get(owner);
    if (!pending) {
      const url = this._resources?.url(owner, 'examples/examples.json');
      pending = !url ? Promise.resolve([]) : fetch(url, { cache: 'no-cache' })
        .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
        .then((file) => (withoutSchema(file)?.examples ?? []).map((e) => {
          const entry = this._withRefs(e, [owner]);
          this._loaded.set(entry.id, entry);
          return entry;
        }));
      pending.catch(() => this._owned.delete(owner));
      this._owned.set(owner, pending);
    }
    return pending;
  }

  /**
   * Besitzer eines Modulbeispiels der neuen Form, sonst null.
   * @param {string} id @returns {string|null}
   */
  _ownerOf(id) {
    return Object.hasOwn(this._catalog.examples, id) ? this._catalog.examples[id] : null;
  }

  /**
   * Ids der Modulbeispiele, die ein Modul besitzt oder per exampleRefs nutzt.
   * @param {string} moduleId @returns {string[]}
   */
  _catalogIdsFor(moduleId) {
    const { examples, exampleRefs } = this._catalog;
    return [
      ...Object.keys(examples).filter((id) => examples[id] === moduleId),
      ...Object.keys(exampleRefs).filter((id) => exampleRefs[id].includes(moduleId)),
    ];
  }

  /**
   * URL einer Datei unter resources/examples/ eines Moduls.
   * @param {string} owner @param {string} file @returns {string}
   */
  _moduleUrl(owner, file) {
    const url = this._resources?.url(owner, `examples/${file}`);
    if (!url) throw new Error(`[ExamplesRegistry] ${owner}: examples/${file} fehlt in #module-resources`);
    return url;
  }

  /**
   * URL and dedup key of an example file. A path under `shared/` is relative to
   * `examples/` for every entry, so a worksheet example and the projects built on
   * the same file get the same key; any other path of a module example is
   * relative to `resources/examples/` of its owner.
   * @param {string|null} owner @param {string} file
   * @returns {{ url: string, key: string }}
   */
  _source(owner, file) {
    if (!owner || file.startsWith('shared/')) return { url: `${BASE_PATH}${file}`, key: file };
    return { url: this._moduleUrl(owner, file), key: `modules/${owner}/${file}` };
  }

  /**
   * An example file, read once; a failure is not kept, the next call reads
   * again. JSON comes back as a fresh copy on every call — `load` hands it to
   * the module, which may change it.
   * @param {string} url
   * @param {'json'|'text'} as
   * @returns {Promise<any>}
   */
  async _read(url, as) {
    let pending = this._files.get(url);
    if (!pending) {
      pending = fetch(url, { cache: 'no-cache' }).then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
        return as === 'json' ? res.json() : res.text();
      });
      pending.catch(() => this._files.delete(url));
      this._files.set(url, pending);
    }
    const value = await pending;
    return as === 'json' ? structuredClone(value) : value;
  }

  /**
   * URL of the text table for a file: the owner's, or the one of `examples/`
   * for shared files and entries without an owner. Undefined = no table.
   * @param {string|null} owner @param {string} file @param {string} lang
   * @returns {string|undefined}
   */
  _textsUrl(owner, file, lang) {
    if (!EXAMPLE_TEXT_LANGUAGES.includes(lang)) return undefined;
    if (!owner || file.startsWith('shared/')) return `${BASE_PATH}texts.${lang}.json`;
    return this._resources?.url(owner, `examples/texts.${lang}.json`);
  }

  /**
   * Example content in the given language. Without a readable table it stays
   * German — an example in the other language beats none.
   * @param {any} data @param {string|null} owner @param {string} file @param {string} lang
   * @returns {Promise<any>}
   */
  async _localize(data, owner, file, lang) {
    const url = this._textsUrl(owner, file, lang);
    if (!url) return data;
    try {
      return translateTexts(data, (await this._read(url, 'json')).texts ?? {});
    } catch (err) {
      console.warn(`[ExamplesRegistry] No example texts from ${url}:`, err.message);
      return data;
    }
  }

  /**
   * Read every example file on idle — the examples.json of each owner, each
   * entry's file, the worksheet file a project refers to and the text tables — so that `load`
   * needs no network afterwards. Failures are dropped (`load` reads again);
   * once everything settled `data-examples-prefetched="1"` is set on <html>.
   * @param {{ schedule?: (fn: () => void) => void, concurrency?: number, doc?: Document }} [opts]
   *   schedule: when to start (default: requestIdleCallback);
   *   concurrency: files in flight at once (default 4)
   * @returns {Promise<void>}
   */
  prefetch({ schedule = onIdle, concurrency = 4, doc = globalThis.document } = {}) {
    return new Promise((resolve) => schedule(async () => {
      const owners = [...new Set(Object.values(this._catalog.examples))];
      await warmEach(owners, (owner) => this._ownedBy(owner), concurrency);
      const entries = [...this._examples, ...this._loaded.values()]
        .filter((e) => e.type !== 'generator' && typeof e.file === 'string');
      await warmEach(entries, (meta) => this._warmFiles(meta), concurrency);
      const tables = EXAMPLE_TEXT_LANGUAGES.flatMap((lang) => [null, ...owners].map((owner) => this._textsUrl(owner, '', lang)));
      await warmEach(tables.filter((url) => url !== undefined), (url) => this._read(/** @type {string} */ (url), 'json'), concurrency);
      if (doc?.documentElement) doc.documentElement.dataset.examplesPrefetched = '1';
      resolve();
    }));
  }

  /**
   * Read the file of one example and, for a project, the worksheet file it refers to.
   * @param {object} meta
   * @returns {Promise<void>}
   */
  async _warmFiles(meta) {
    const owner = this._ownerOf(meta.id);
    const { url } = this._source(owner, meta.file);
    if (meta.format !== 'json') { await this._read(url, 'text'); return; }
    const data = await this._read(url, 'json');
    if (data && typeof data.sourceWorksheetFile === 'string') {
      await this._read(this._source(owner, data.sourceWorksheetFile).url, 'json');
    }
  }

  /**
   * Load the example catalog. Called once at app bootstrap.
   * Failures are non-fatal — the registry just stays empty.
   * @returns {Promise<void>}
   */
  async init() {
    const [index, shared] = await Promise.all([fetchCatalogFile(CATALOG_URL), fetchCatalogFile(SCENARIOS_URL)]);
    this.setCatalog({
      examples: Array.isArray(index?.examples) ? index.examples : [],
      scenarios: Array.isArray(shared?.scenarios) ? shared.scenarios : [],
    });
    this._initialized = true;
  }

  /**
   * Katalog setzen (init, Tests). Einträge mit `type: 'scenario'` unter
   * `examples` (alte Form) zählen als Szenarien.
   * @param {{ examples?: object[], scenarios?: object[] }} catalog
   */
  setCatalog({ examples = [], scenarios = [] } = {}) {
    this._examples = examples.filter((e) => e.type !== 'scenario').map((e) => this._withRefs(e, e.modules ?? []));
    this._scenarios = [...scenarios, ...examples.filter((e) => e.type === 'scenario')];
  }

  /** @returns {boolean} */
  isInitialized() {
    return this._initialized;
  }

  /**
   * Beispiele eines Moduls: aus examples/index.json, aus der eigenen
   * examples.json und über exampleRefs — ohne Szenarien, ohne Doppel.
   * @param {string} moduleId
   * @returns {Promise<object[]>}
   */
  async getForModule(moduleId) {
    if (!moduleId) return [];
    const out = this._examples.filter((e) => Array.isArray(e.modules) && e.modules.includes(moduleId));
    const seen = new Set(out.map((e) => e.id));
    const ids = this._catalogIdsFor(moduleId).filter((id) => !seen.has(id));
    const loaded = await Promise.all(ids.map((id) => this.get(id).catch((err) => {
      console.warn(`[examples] ${id} (${moduleId}) übersprungen: ${err.message}`);
      return null;
    })));
    for (const entry of loaded) {
      if (entry && !seen.has(entry.id)) { out.push(entry); seen.add(entry.id); }
    }
    return out;
  }

  /**
   * All scenario entries, optionally filtered by cycle.
   * @param {{ cycle?: string }} [opts]
   * @returns {object[]}
   */
  getScenarios({ cycle } = {}) {
    return this._scenarios.filter(e => !cycle || e.cycle === cycle);
  }

  /**
   * All scenarios whose `items` reference the given example id (the optional
   * `#module` suffix is ignored when matching).
   * @param {string} exampleId
   * @returns {object[]}
   */
  getScenariosForExample(exampleId) {
    if (!exampleId) return [];
    return this.getScenarios().filter(s =>
      (s.items || []).some(item => parseScenarioItem(item).exampleId === exampleId));
  }

  /**
   * Ein Szenario (synchron — Szenarien stehen nach init() vollständig bereit).
   * @param {string} scenarioId
   * @returns {object|undefined}
   */
  getScenario(scenarioId) {
    return this._scenarios.find(s => s.id === scenarioId);
  }

  /**
   * Ein schon bekannter Eintrag (Beispiel oder Szenario), ohne zu laden —
   * für synchrone Stellen wie Modal-Titel. Ein noch nicht geladenes
   * Modulbeispiel liefert undefined.
   * @param {string} id
   * @returns {object|undefined}
   */
  peek(id) {
    return this._examples.find(e => e.id === id) ?? this.getScenario(id) ?? this._loaded.get(id);
  }

  /**
   * Ob ein Modul Beispiele hat, ohne zu laden.
   * @param {string} moduleId
   * @returns {boolean}
   */
  hasExamples(moduleId) {
    return this._examples.some(e => Array.isArray(e.modules) && e.modules.includes(moduleId))
      || this._catalogIdsFor(moduleId).length > 0;
  }

  /**
   * Ein Eintrag (Beispiel oder Szenario); ein Beispiel der neuen Form wird
   * dafür aus der examples.json seines Besitzers geladen.
   * @param {string} exampleId
   * @returns {Promise<object|undefined>}
   */
  async get(exampleId) {
    const known = this.peek(exampleId);
    if (known) return known;
    const owner = this._ownerOf(exampleId);
    if (!owner) return undefined;
    return (await this._ownedBy(owner)).find((e) => e.id === exampleId);
  }

  /**
   * Load an example's payload. Fetches & parses the file for `dataset`/`project`,
   * or generates synthetic data for `generator` entries. Texts come in the
   * active language.
   *
   * @param {string} exampleId
   * @returns {Promise<{ meta: object, data: any, worksheetKey: string|null }>}
   */
  async load(exampleId) {
    const lang = this._language();
    const meta = await this.get(exampleId);
    if (!meta) throw new Error(`Unknown example id: ${exampleId}`);
    const owner = this._ownerOf(exampleId);

    if (meta.type === 'generator') {
      const data = await this._localize(this._runGenerator(meta.generator), owner, '', lang);
      return { meta, data, worksheetKey: null };
    }

    if (!meta.file) throw new Error(`Example "${exampleId}" has no file`);

    const { url, key: fileKey } = this._source(owner, meta.file);

    if (meta.format === 'json') {
      const data = await this._localize(await this._read(url, 'json'), owner, meta.file, lang);
      // Resolve sourceWorksheetFile reference → inline as sourceWorksheetData.
      // Lets multiple project snapshots share one worksheet definition. The
      // worksheet file path doubles as the dedup key for scenario loads. It
      // is returned on the envelope, never on `data` — modules pass `data`
      // straight into setState().
      let worksheetKey = null;
      if (data && typeof data.sourceWorksheetFile === 'string') {
        const { url: wsUrl, key } = this._source(owner, data.sourceWorksheetFile);
        worksheetKey = key;
        try {
          data.sourceWorksheetData = await this._localize(await this._read(wsUrl, 'json'), owner, data.sourceWorksheetFile, lang);
        } catch (err) {
          console.warn(`[ExamplesRegistry] Failed to fetch worksheet file ${wsUrl}:`, err.message);
        }
        delete data.sourceWorksheetFile;
      } else if (Array.isArray(meta.modules) && meta.modules.includes('worksheet')) {
        // A worksheet example IS the data collection — key it by its own file.
        worksheetKey = fileKey;
      }
      return { meta, data, worksheetKey };
    }

    // Default: CSV — the source file is the dedup key.
    const text = await this._read(url, 'text');
    const data = await this._localize(parseCsv(text), owner, meta.file, lang);
    return { meta, data, worksheetKey: fileKey };
  }

  // ─── Generators ─────────────────────────────────────────────

  _runGenerator(spec) {
    if (!spec || typeof spec !== 'object') throw new Error('Generator spec missing');
    const { algorithm, params = {}, seed = 0 } = spec;
    const rng = mulberry32(seed >>> 0);
    switch (algorithm) {
      case 'normal':
        return generateNormal(rng, params);
      default:
        throw new Error(`Unknown generator algorithm: ${algorithm}`);
    }
  }
}

/**
 * Remove a previously example-provisioned Worksheet instance. Modules that
 * own such an instance should call this before re-provisioning so reloads
 * don't pile up duplicate sheets in the column picker.
 *
 * Looks up the instance across all phases; emits `module:removed`
 * with `silent: true` to keep workspace focus stable.
 *
 * @param {object} context — must expose stateManager + eventBus
 * @param {string} instanceId
 * @returns {boolean} true if a sheet was actually removed
 */
export function removeProvisionedWorksheet(context, instanceId) {
  if (!instanceId) return false;
  const sm = context.stateManager;
  if (sm.isCompleted?.() || sm.hasProjectConflict?.()) return false;
  const allPhases = Object.keys(sm.get('phases') || {});
  for (const phase of allPhases) {
    const list = sm.get(`phases.${phase}`) ?? [];
    const idx = list.findIndex(i => i.instanceId === instanceId);
    if (idx === -1) continue;
    const next = list.slice(0, idx).concat(list.slice(idx + 1));
    sm.set(`phases.${phase}`, next);
    sm.removeModuleState?.(instanceId);
    context.eventBus?.emit?.('module:removed', {
      moduleId: 'worksheet', phase, instanceId, silent: true,
    });
    return true;
  }
  return false;
}

/**
 * Legt eine neue Modul-Instanz in der angegebenen Phase an und setzt ihren
 * Modul-State. Emittiert `module:added` mit `silent: true`, damit der Workspace
 * den Reiter ergänzt, ohne den Fokus vom aktiven Modul zu nehmen.
 *
 * Generisches Gegenstück zu `provisionWorksheet` (die feste `moduleId:
 * 'worksheet'`/`phase: 'data'`-Variante), herausgezogen für Aufrufer, die
 * eine andere Modul-Instanz (z. B. `voc-ctx-tree`) provisionieren müssen.
 *
 * @param {object} context Modul-Kontext (braucht stateManager + eventBus)
 * @param {{ moduleId: string, phase: string, state: object, customName?: string }} spec
 *   `customName` wird als Reiter-Name gesetzt; ohne ihn zeigt der Reiter den Modulnamen.
 * @returns {string|null} Instanz-ID der neuen Instanz, null bei fehlenden Angaben
 */
export function provisionInstance(context, { moduleId, phase, state, customName }) {
  if (!context?.stateManager || !moduleId || !phase) return null;
  const sm = context.stateManager;
  if (sm.isCompleted?.() || sm.hasProjectConflict?.()) return null;
  const instanceId = uid();
  const list = sm.get(`phases.${phase}`) ?? [];
  const record = { instanceId, moduleId, order: list.length, state: {} };
  if (customName) record.customName = customName;
  sm.set(`phases.${phase}`, [...list, record]);
  sm.setModuleState(instanceId, state);
  context.eventBus?.emit?.('module:added', { moduleId, phase, instanceId, silent: true });
  return instanceId;
}

/**
 * Provision a new Worksheet instance in the data phase, seeded with the
 * supplied module-state. Used by example-loading code paths that need a
 * fresh Datensammlung to back column references in the loaded module
 * state (e.g. regression colRefs, DoE source data).
 *
 * Emits `module:added` with `silent: true` so the workspace tab list
 * updates without stealing focus from the currently active module.
 *
 * Thin wrapper around `provisionInstance` — signature and return value
 * unchanged so existing callers (boxplot, histogram, regression, …) keep
 * working without modification.
 *
 * When `context.worksheetPool` (a Map) and `context.worksheetKey` are present,
 * an already-provisioned worksheet for that key is reused (scenario loading).
 *
 * @param {object} context — module context (must expose stateManager + eventBus)
 * @param {object} wsState — { sheets:[{id,name,state}], activeSheetId, sheetCounter }
 * @returns {{ instanceId: string, sheetId: string } | null}
 */
export function provisionWorksheet(context, wsState) {
  if (!wsState?.sheets?.length) return null;
  const sheetId = wsState.activeSheetId || wsState.sheets[0]?.id;
  if (!sheetId) return null;

  // Scenario loads pass a pool + key so several examples backed by the SAME
  // worksheet file share one data collection instead of piling up duplicates.
  const key = context?.worksheetKey;
  const pool = context?.worksheetPool;
  // Cache hit intentionally ignores this call's own `sheetId` — the cached
  // ref's `sheetId` wins even if the current wsState implies a different one.
  if (key && pool?.has(key)) return pool.get(key);

  // Without a name every example-provisioned tab reads "Datensammlung"; the
  // active sheet's name tells them apart.
  const sheetName = wsState.sheets.find(s => s.id === sheetId)?.name;
  const instanceId = provisionInstance(context, {
    moduleId: 'worksheet', phase: 'data', state: withSheetRowIds(wsState),
    customName: sheetName ? uniqueWorksheetTabName(context.stateManager, sheetName) : undefined,
  });
  if (!instanceId) return null;

  const ref = { instanceId, sheetId };
  if (key && pool) pool.set(key, ref);
  return ref;
}

/**
 * The worksheet state with one row id per row on every sheet: an example is new
 * content, so its rows get their ids in the write that stores it (worksheet
 * row ids). Old-form sheets (`state`) get `state.rowIds` (the migration
 * carries them), current-form sheets `data.rowIds`; ids already there stay.
 * The input stays unchanged.
 * @param {any} wsState
 * @returns {any}
 */
function withSheetRowIds(wsState) {
  const ids = (/** @type {number} */ n) => Array.from({ length: n }, () => uid());
  return {
    ...wsState,
    sheets: wsState.sheets.map((/** @type {any} */ sh) => {
      if (sh?.data && typeof sh.data === 'object' && Number.isInteger(sh.data.rowCount)) {
        return Array.isArray(sh.data.rowIds) ? sh : { ...sh, data: { ...sh.data, rowIds: ids(sh.data.rowCount) } };
      }
      const st = sh?.state;
      if (!st || typeof st !== 'object' || Array.isArray(st.rowIds)) return sh;
      const cols = Array.isArray(st.columns) ? st.columns : [];
      // Like the migration: without `rowCount` the longest column counts.
      const rowCount = Number.isFinite(st.rowCount) ? Math.max(0, Math.floor(st.rowCount))
        : Math.max(0, ...cols.map((/** @type {any} */ c) => (Array.isArray(c?.values) ? c.values.length : 0)));
      return { ...sh, state: { ...st, rowIds: ids(rowCount) } };
    }),
  };
}

/**
 * Return `baseName`, or `baseName 2`, `baseName 3`, … — the first one no
 * worksheet tab in the project carries yet.
 * @param {object} stateManager
 * @param {string} baseName
 * @returns {string}
 */
function uniqueWorksheetTabName(stateManager, baseName) {
  const taken = new Set();
  for (const phase of Object.keys(stateManager.get('phases') || {})) {
    for (const inst of stateManager.get(`phases.${phase}`) ?? []) {
      if (inst?.moduleId === 'worksheet' && inst.customName) taken.add(inst.customName);
    }
  }
  if (!taken.has(baseName)) return baseName;
  let i = 2;
  while (taken.has(`${baseName} ${i}`)) i++;
  return `${baseName} ${i}`;
}

/**
 * Convert a CSV-shaped example payload (`{ columns:[{name,type,values}] }`)
 * into the worksheet state shape consumed by `provisionWorksheet()`. Used
 * by chart modules so a `dataset`/`csv` example can be loaded into them via
 * the same andock path as a `project`/`json` example.
 *
 * Column ids are assigned `c-0`, `c-1`, …; sheet id is `sheet-csv`.
 *
 * @param {{ columns: {name: string, type: string, values: any[]}[] }} csvData
 * @param {{ id?: string, title?: { de?: string, en?: string } }} [meta]
 * @param {string} [lang] language of the sheet name
 * @returns {{ sheets: object[], activeSheetId: string } | null}
 */
export function csvPayloadToWorksheetState(csvData, meta = {}, lang = EXAMPLE_SOURCE_LANGUAGE) {
  if (!csvData || !Array.isArray(csvData.columns) || csvData.columns.length === 0) return null;
  const sheetId = 'sheet-csv';
  const name = meta.title?.[lang] || meta.title?.de || meta.title?.en || meta.id || 'CSV';
  const columns = csvData.columns.map((c, i) => ({
    id: `c-${i}`,
    name: c.name,
    shortName: `C${i + 1}`,
    type: c.type || 'numeric',
    values: c.values,
  }));
  // datagrid.setState reads rowCount directly (no derivation from values),
  // so a sheet missing rowCount renders zero rows even when columns are set.
  // datagrid.setState reads rowCount directly (no derivation from values),
  // so a sheet missing rowCount renders zero rows even when columns are set.
  const rowCount = Math.max(0, ...columns.map(c => c.values.length));
  return {
    sheets: [{
      id: sheetId,
      name,
      state: {
        columns,
        rowCount,
        colWidths: {},
        sortCol: null,
        sortDir: null,
        selection: null,
      },
    }],
    activeSheetId: sheetId,
  };
}

/**
 * Den Platzhalter `from` in den Spaltenbezügen durch `to` ersetzen: über die
 * übergebene `rewriteRefs(data, from, to)` oder — bei einem Model aus
 * `defineModel` ohne eigene Funktion — über das Schema.
 * @param {any} Model
 * @param {((data: object, from: string, to: string) => object|void)|undefined} rewriteRefs
 * @param {object} data @param {string} from @param {string} to
 * @returns {object}
 */
function rewritePlaceholder(Model, rewriteRefs, data, from, to) {
  if (typeof rewriteRefs === 'function') return rewriteRefs(data, from, to) ?? data;
  if (Model?.schema) return rewriteColumnRefs(Model, data, from, to);
  throw new Error('example loader: rewriteRefs is required for models without a schema');
}

/**
 * Den aktuellen Stand als Model laden — für die Überschreib-Rückfrage und die
 * `exampleWorksheetId` des vorigen Beispiels. Ein Schema-Model lädt mit
 * Reparatur-Rückfall (`loadModel`), statt an einem kaputten Stand zu werfen.
 * @param {any} Model @param {object|null|undefined} json @returns {any}
 */
const currentModelOf = (Model, json, stateManager) => (json ? loadModel(Model, json, Model.schema ? activeContext(stateManager) : undefined) : null);

/**
 * Shared example-load flow for modules whose example data is backed by a
 * provisioned Worksheet (Datensammlung). Captures the common sequence used by
 * the chart modules (control-chart, run-chart, xy-plot, boxplot, …):
 *
 *   1. guard the payload,
 *   2. confirm before overwriting existing module content,
 *   3. optionally synthesize a worksheet from a CSV-shape payload,
 *   4. provision a fresh worksheet (cleaning up a prior example-provisioned
 *      one via the model's `exampleWorksheetId`), record the new id, and
 *      rewrite the module's `__source__` column reference(s) to the real
 *      instance id,
 *   5. apply the resulting state via the module's own `setState`, persist it,
 *      and emit the success toast.
 *
 * Per-module differences are parameterized through `options`:
 *   - `State`        — the module's model class (for the `hasContent` overwrite
 *                      gate and for reading the previous `exampleWorksheetId`).
 *   - `synthesizeFromCsv(data, meta)` — optional. For modules that also accept
 *                      a CSV-shape (`{ columns }`) dataset: return
 *                      `{ sourceWorksheetData, columnRef }` (or a falsy value to
 *                      skip). Called only when `data` has no `sourceWorksheetData`
 *                      and no `columnRef`.
 *   - `rewriteRefs(data, from, to)` — rewrite every `from` (`__source__`)
 *                      placeholder reference in `data` to the provisioned
 *                      instance id `to`. Receives the (shallow-cloned) data
 *                      object; returns the new data (or mutates it and returns
 *                      nothing). Optional for a `defineModel` model: its
 *                      `columnRef` fields are rewritten from the schema.
 *
 * The helper performs NO worksheet provisioning when the payload carries no
 * `sourceWorksheetData` (after optional synthesis) — it still applies the
 * remaining state, matching the prior per-module behaviour.
 *
 * @param {object} module — the module instance (provides `_context`, `getState`,
 *   `setState`). `module._context` must expose `i18n`, `stateManager`,
 *   `instanceId`, and may expose `dialog`/`notify`.
 * @param {{ meta: object, data: object }} payload
 * @param {{
 *   State: { fromJSON: (json: object) => any, schema?: object },
 *   synthesizeFromCsv?: (data: object, meta: object) => (object | null),
 *   rewriteRefs?: (data: object, from: string, to: string) => (object | void),
 *   confirmed?: boolean,
 * }} options
 * @returns {Promise<void>}
 */
export async function loadExampleViaWorksheet(module, payload, options) {
  if (!payload || !payload.data) return;
  const { State, synthesizeFromCsv, rewriteRefs, confirmed = false } = options;
  const ctx = module._context;
  const t = (key) => ctx.i18n.t(key);

  const currentModel = currentModelOf(State, module.getState(), module._context?.stateManager);
  if (!confirmed && currentModel?.hasContent?.() && ctx?.dialog) {
    const ok = await ctx.dialog.confirm({ message: t('moduleHelp.confirmOverwrite'), danger: true });
    if (!ok) return;
  }

  let data = { ...payload.data };

  // Optional CSV-shape → worksheet synthesis (e.g. control-chart datasets).
  if (typeof synthesizeFromCsv === 'function'
      && !data.sourceWorksheetData && !data.columnRef && Array.isArray(data.columns)) {
    const synth = synthesizeFromCsv(data, payload.meta);
    if (synth) data = synth;
  }

  if (data.sourceWorksheetData) {
    const wsState = data.sourceWorksheetData;
    delete data.sourceWorksheetData;

    const prevId = currentModel?.exampleWorksheetId;
    if (prevId) removeProvisionedWorksheet(ctx, prevId);

    const ref = provisionWorksheet(ctx, wsState);
    if (ref) {
      data.exampleWorksheetId = ref.instanceId;
      data = rewritePlaceholder(State, rewriteRefs, data, '__source__', ref.instanceId);
      if (!(await stillCurrentAfterRead(module, ctx, ref.instanceId))) return;
    }
  }

  module.setState(data);

  const lang = ctx.i18n.getLanguage();
  const title = payload.meta?.title?.[lang] || payload.meta?.title?.en || payload.meta?.id || '';
  ctx.notify?.(t('moduleHelp.exampleLoaded').replace('{title}', title), 'success');
}

/**
 * Wartet auf das lesbare Arbeitsblatt (`whenWorksheetReadable`) und prüft
 * danach, ob dieser Ladevorgang noch der jüngste des Moduls ist. Ein zweites
 * Laden (Doppelklick) während des Wartens hat den Stand übernommen: das hier
 * angelegte Arbeitsblatt wäre verwaist und wird entfernt.
 * @param {any} mod Modul (Wrapper, stabil über setState)
 * @param {any} ctx Kontext
 * @param {string} instanceId angelegtes Arbeitsblatt
 * @returns {Promise<boolean>} ob setState folgen darf
 */
async function stillCurrentAfterRead(mod, ctx, instanceId) {
  const ticket = (mod._exampleLoadTicket ?? 0) + 1;
  mod._exampleLoadTicket = ticket;
  await whenWorksheetReadable(ctx, instanceId);
  if (mod._exampleLoadTicket === ticket) return true;
  removeProvisionedWorksheet(ctx, instanceId);
  return false;
}

/**
 * Wartet, bis das eben angelegte Arbeitsblatt über `ctx.source`/`readSync`
 * lesbar ist. Das Vorladen des Arbeitsblatt-Codes (`worksheet-preload.js`)
 * läuft erst nach `module:added` und asynchron; ein Modul, das in
 * `setState` sofort rechnet, läse sonst `not_loaded` — eine leere Spalte —
 * und bliebe bis zur nächsten Eingabe ohne Ergebnis. `instances.read` lädt
 * den Code und liest nur die Spaltenköpfe (`columns: []`). Ein Fehler beim
 * Lesen bleibt dem Leser überlassen: er meldet ihn selbst.
 * @param {any} ctx Modulkontext (`instances` fehlt in manchen Tests)
 * @param {string} instanceId das angelegte Arbeitsblatt
 * @returns {Promise<void>}
 */
async function whenWorksheetReadable(ctx, instanceId) {
  try {
    await ctx?.instances?.read?.(instanceId, { columns: [] });
  } catch (err) {
    console.warn('[ExamplesRegistry] worksheet not readable after provisioning:', err?.message ?? err);
  }
}

/**
 * Shared worksheet-backed example loader for chart modules.
 *
 * Captures the verbatim per-module `loadExample` flow used by the chart
 * cluster (bar, time-weighted-chart, run-chart, boxplot, …): examples ship a
 * full worksheet in `sourceWorksheetData` and use the literal placeholder
 * `__source__` as the column-ref instanceId. On load we provision a fresh
 * worksheet, rewrite the placeholder across the module's ref fields, then apply
 * state. If the payload carries no `sourceWorksheetData`, state is applied
 * directly without provisioning — matching prior behaviour.
 *
 * The only per-module variation is which ref fields carry `__source__`; that is
 * supplied via `rewriteRefs`: a function `(data, oldId, newId) => data` that
 * swaps the placeholder on those fields.
 *
 * @param {object} mod — module instance (provides `_context`, `getState`, `setState`).
 *   `mod._context` must expose `i18n`, `stateManager`, `instanceId`; may expose
 *   `dialog` and `notify`.
 * @param {{ meta: object, data: object }} payload
 * @param {{
 *   Model: { fromJSON: (json: object) => { hasContent: () => boolean, exampleWorksheetId?: string }, schema?: object },
 *   rewriteRefs?: (data: object, from: string, to: string) => (object | void),
 *   confirmed?: boolean,
 *   prevId?: string|null,
 *   prepare?: (data: object) => object,
 * }} options — `prepare` turns the rewritten data into the state to set (the module loader
 *   gives the datasets rows their ids there); `prevId` is the worksheet of the example being replaced, when the caller has
 *   already loaded the current state; `rewriteRefs` is optional for a `defineModel` model (its
 *   `columnRef` fields are rewritten from the schema); `confirmed` skips the
 *   overwrite question when the caller has already asked it.
 * @returns {Promise<void>}
 */
export async function loadWorksheetExample(mod, payload, { Model, rewriteRefs, confirmed = false, prevId: knownPrevId, prepare }) {
  if (!payload || !payload.data) return;
  const ctx = mod._context;
  const t = (key) => ctx.i18n.t(key);

  // Hat der Aufrufer den Stand schon geladen, kennt er auch das vorige Arbeitsblatt.
  const currentModel = knownPrevId === undefined
    ? currentModelOf(Model, mod.getState(), mod._context?.stateManager) : null;
  if (!confirmed && currentModel?.hasContent?.() && ctx?.dialog) {
    const ok = await ctx.dialog.confirm({ message: t('moduleHelp.confirmOverwrite'), danger: true });
    if (!ok) return;
  }

  let data = { ...payload.data };

  if (data.sourceWorksheetData) {
    const wsState = data.sourceWorksheetData;
    delete data.sourceWorksheetData;

    const prevId = knownPrevId ?? currentModel?.exampleWorksheetId;
    if (prevId) removeProvisionedWorksheet(ctx, prevId);

    const ref = provisionWorksheet(ctx, wsState);
    if (ref) {
      data.exampleWorksheetId = ref.instanceId;
      data = rewritePlaceholder(Model, rewriteRefs, data, '__source__', ref.instanceId);
      if (!(await stillCurrentAfterRead(mod, ctx, ref.instanceId))) return;
    }
  }

  mod.setState(typeof prepare === 'function' ? prepare(data) : data);

  const lang = ctx.i18n.getLanguage();
  const title = payload.meta?.title?.[lang] || payload.meta?.title?.en || payload.meta?.id || '';
  ctx.notify?.(t('moduleHelp.exampleLoaded').replace('{title}', title), 'success');
}

// ─── CSV parsing ───────────────────────────────────────────────

/**
 * Adapter for the example datasets shipped with the app: reads comma-separated
 * text with one header row through the central CSV parser.
 *
 * Returns an object: { columns: [{name, type, values:[]}, ...], rows: [[...]] }
 *
 * @param {string} text
 * @returns {{ columns: object[], rows: any[][] }}
 */
export function parseCsv(text) {
  const rows = readCsvRecords(text, { delimiter: 'comma' })
    .slice(1)
    .filter(r => r.some(c => c.length > 0));
  let sheet;
  try {
    sheet = parseCsvText(text, { delimiter: 'comma', hasHeader: true }).sheets[0];
  } catch (err) {
    if (err?.code === 'errCsvEmpty') return { columns: [], rows: [] };
    throw err;
  }
  const columns = sheet.columns.map(({ name, type, values }) => ({ name, type, values }));
  return { columns, rows };
}

// ─── Seeded PRNG + Normal distribution ─────────────────────────

function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate n normally distributed values via Box-Muller.
 * Returns { columns: [{ name, type:'numeric', values }], rows: [[v], ...] }
 * to match the shape produced by parseCsv.
 */
function generateNormal(rng, { n = 30, mu = 0, sigma = 1, name = 'value' } = {}) {
  const values = [];
  for (let i = 0; i < n; i++) {
    const u1 = Math.max(rng(), 1e-12);
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    values.push(mu + sigma * z);
  }
  return {
    columns: [{ name, type: 'numeric', values }],
    rows: values.map(v => [v]),
  };
}
