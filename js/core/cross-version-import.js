/**
 * D.Mike — Cross-Version Browser Import (cross-version-import.js)
 *
 * D.Mike versions deployed under the same domain (e.g. /v0.2/, /v0.3/)
 * keep their data fully isolated by namespacing localStorage and
 * IndexedDB per MAJOR.MINOR. This module bridges that isolation:
 * it detects when another version's data is present in the current
 * browser and offers a one-click takeover that funnels the data
 * through `migrateToLatest()` into the current version.
 *
 * Public API:
 *   findOtherVersions()             → list of versions with data
 *   buildSnapshotFromVersion(mm)    → JSON-string snapshot ready to import
 *   importFromVersion(mm, sm)       → end-to-end takeover
 *   pickTakeoverSource()            → the one version the takeover offers
 *   deleteVersionData(mm)           → remove another version's data
 *   measureVersionBytes(mm)         → bytes another version occupies
 */

import { readItem, storageKeys, writeAll } from './storage/local-store.js';
import { openLegacyDB, openRevisionedSourceDB, REVISIONED_PREFIX } from './idb-store.js';
import { createRevisionedStore, revisionedProjectDoc } from './storage/revisioned-idb.js';
import { readRevisionedSettings } from './storage/revisioned-settings.js';
import { ImportError } from './import-file.js';
import { DEFAULT_CYCLE, getPhaseIds } from './cycles/cycles.js';
import { migrateToLatest } from './migrations.js';
import { adoptProjectModels } from './project-models.js';
import { VERSION } from './version.js';
import { stripPatch, compareVersions } from './version-utils.js';

const VERSIONED_KEY_RE = /^dmike_v(\d+\.\d+)_/;
const REVISIONED_DB_RE = /^dmike_revisioned_v(\d+\.\d+)$/;
const LEGACY_KEY_RE = /^dmike_(?!v\d|revisioned_)/; // pre-0.2 keys (no version segment)
/** Unversioned keys the current app writes itself; never legacy data. */
const OWN_UNVERSIONED_PREFIXES = ['dmike_nightly_'];
const CURRENT_MM = stripPatch(VERSION);
/** @typedef {{ versionMM: string, dbName: string, lsPrefix: string }} VersionStorage */
/** @typedef {ReturnType<typeof createRevisionedStore>} RevisionedStore */
/** @typedef {string | Pick<OtherVersion, 'versionMM'|'legacy'|'revisioned'>} VersionSelection */

/**
 * @typedef {Object} OtherVersion
 * @property {string}  versionMM      e.g. '0.1' or '0.2'
 * @property {string}  label          e.g. 'v0.1' (UI label)
 * @property {number}  projectCount   how many projects are stored
 * @property {boolean} legacy         true for pre-0.2 (no version segment)
 * @property {boolean} [revisioned]   source uses a revisioned database
 * @property {boolean} [hasContent]   whether the revisioned source has more than a placeholder
 */

/**
 * Find all D.Mike versions older than the current one that have data
 * in this browser. Sorted newest-first. Newer versions (an old tag opened
 * after an update) are left out: they are neither a takeover source nor
 * data this version may delete.
 * @returns {Promise<OtherVersion[]>}
 */
export async function findOtherVersions() {
  /** @type {Map<string, OtherVersion>} */
  const versions = new Map();

  const keys = storageKeys();
  // Versioned data (v0.2+)
  for (const key of keys) {
    const m = key.match(VERSIONED_KEY_RE);
    if (!m) continue;
    const mm = m[1];
    if (!_isOlder(mm)) continue;
    if (!versions.has(mm)) {
      versions.set(mm, { versionMM: mm, label: `v${mm}`, projectCount: 0, legacy: false });
    }
  }

  // Legacy data (pre-0.2: keys like dmike_projects, dmike_p_…)
  // A pre-0.2 namespace has no version segment.
  const hasLegacy = keys.some(_versionStorage('0.1', true).belongs);
  if (hasLegacy && CURRENT_MM !== '0.1') {
    versions.set('0.1', { versionMM: '0.1', label: 'v0.1', projectCount: 0, legacy: true });
  }

  // Count projects per detected version
  for (const v of versions.values()) {
    const { lsPrefix: prefix } = _versionStorage(v.versionMM, v.legacy);
    const projectsRaw = readItem(`${prefix}projects`);
    if (projectsRaw) {
      try { v.projectCount = JSON.parse(projectsRaw).length; } catch { /* ignore */ }
    }
  }

  for (const entry of await _findRevisionedVersions(keys)) {
    const legacy = versions.get(entry.versionMM);
    if (entry.hasContent || !legacy?.projectCount) versions.set(entry.versionMM, entry);
  }

  return [...versions.values()]
    .filter(v => v.projectCount > 0)
    .sort((a, b) => compareVersions(`${b.versionMM}.0`, `${a.versionMM}.0`));
}

/**
 * LocalStorage can hint at database names on browsers without databases().
 * Counts and placeholder detection come from the source database.
 * @param {string[]} keys
 * @returns {Promise<OtherVersion[]>}
 */
async function _findRevisionedVersions(keys) {
  if (typeof indexedDB === 'undefined') return [];
  let names = keys.filter(key => key.endsWith('_projects')).map(key => key.slice(0, -'_projects'.length));
  try {
    if (typeof indexedDB.databases === 'function') names = (await indexedDB.databases()).map(db => db.name);
  } catch { /* use the browser hints */ }
  const sources = [...new Set(names)].map(name => REVISIONED_DB_RE.exec(name)?.[1]).filter(mm => mm && _isOlder(mm));
  const entries = await Promise.all(sources.map(async versionMM => {
    const source = _versionStorage(versionMM, false, true);
    try {
      return await _withRevisionedSource(source, async store => {
        const entries = await store.list();
        if (!entries.length) return null;
        const first = entries.length === 1 ? await store.read(entries[0].id) : null;
        const hasContent = entries.length > 1 || (first?.status === 'current'
          && (_phasesHaveContent(first.structure.value.phases) || Object.keys(first.unassignedStates ?? {}).length > 0));
        return { versionMM, label: `v${versionMM}`, legacy: false, revisioned: true, projectCount: entries.length, hasContent };
      });
    } catch { return null; }
  }));
  return entries.filter(Boolean);
}

/** @param {string} mm */
function _isOlder(mm) { return compareVersions(`${mm}.0`, `${CURRENT_MM}.0`) < 0; }

/**
 * Build an importable JSON snapshot from another version's storage.
 * Reads localStorage (per-project metadata) and IndexedDB (module states).
 * @param {VersionSelection} selected
 * @returns {Promise<object>} export-shaped object (multi-project)
 */
export async function buildSnapshotFromVersion(selected) {
  const source = _selectedStorage(selected);
  if (!source.revisioned) return _buildSnapshot(source);
  const snapshot = await _withRevisionedSource(source, async store => {
    const { entries, settingsImport } = await store.registry();
    const projects = await Promise.all(entries.map(async ({ id }) => {
      const current = await store.read(id);
      if (current.status !== 'current') return null;
      return { ...revisionedProjectDoc(current), id, status: current.writable ? 'active' : 'completed' };
    }));
    return { projects: projects.filter(Boolean), settings: readRevisionedSettings(source.lsPrefix, settingsImport).value ?? {} };
  });
  if (!snapshot?.projects.length) throw new ImportError('notExport');
  return { appVersion: `${source.versionMM}.0`, exportedAt: new Date().toISOString(), ...snapshot };
}

/**
 * @template T
 * @param {VersionStorage} source
 * @param {(store: RevisionedStore) => Promise<T>} work
 * @returns {Promise<T|null>}
 */
async function _withRevisionedSource(source, work) {
  const db = await openRevisionedSourceDB(source.dbName);
  if (!db) return null;
  try { return await work(createRevisionedStore(async () => db, source.lsPrefix)); }
  finally { db.close(); }
}

/**
 * @param {VersionStorage} source
 * @param {(key: string) => string|null} read
 * @param {boolean} strict
 */
async function _buildSnapshot({ versionMM, dbName, lsPrefix }, read = readItem, strict = false) {
  const json = (key, fallback) => _readJSON(key, fallback, read, strict);
  const settings = json(`${lsPrefix}settings`, {});
  const projectsList = json(`${lsPrefix}projects`, []);
  if (!Array.isArray(projectsList)) throw new Error('Invalid browser project registry');

  // Every per-project key LocalAdapter.saveProjectMeta() writes must be read
  // here — a key left out is silently lost on the takeover (the 1.6 → 1.8
  // upgrades lost all chart editor settings that way).
  const projects = projectsList.map(proj => {
    if (strict && (typeof proj?.id !== 'string' || !proj.id)) throw new Error('Invalid browser project ID');
    const p = `${lsPrefix}p_${proj.id}_`;
    // A project that was never saved has only its registry entry, which
    // still knows its cycle and timestamps.
    const projectMeta = { ..._metaFromEntry(proj), ...json(`${p}projectMeta`, {}) };
    const phases = json(`${p}phases`, {});
    const phaseAchievement = json(`${p}phaseAchievement`, {});
    // History was only persisted from v0.3 on — older versions yield {} here.
    const phaseAchievementHistory = json(`${p}phaseAchievementHistory`, {});
    const models = json(`${p}models`, {});
    const optimizations = json(`${p}optimizations`, {});
    const chartEdits = json(`${p}chartEdits`, {});
    const dashboard = json(`${p}dashboard`, null);
    const experiments = json(`${p}experiments`, {});

    return {
      id: proj.id,
      status: proj.status || 'active',
      version: read(`${p}version`) || `${versionMM}.0`,
      projectMeta,
      phases,
      phaseAchievement,
      phaseAchievementHistory,
      models,
      optimizations,
      chartEdits,
      dashboard,
      experiments,
    };
  });

  /** @type {Map<string, Record<string, object>>} */
  let moduleStatesByProject = new Map();
  if (projects.length) {
    try { moduleStatesByProject = await _readModuleStatesFromDB(dbName); }
    catch (error) { if (strict) throw error; }
  }

  return {
    appVersion: `${versionMM}.0`,
    exportedAt: new Date().toISOString(),
    settings,
    projects: projects.map(proj => ({ ...proj, moduleStates: moduleStatesByProject.get(proj.id) ?? {} })),
  };
}

/**
 * Build the startup hook for the revisioned browser adapter. Register module
 * definitions before constructing the adapter, since it starts initialization
 * immediately and orphan models need the source project's default phases.
 * @param {{
 *   moduleRegistry: Pick<import('./module-registry.js').ModuleRegistry, 'get'>,
 *   source?: VersionStorage,
 *   targetPrefix?: string
 * }} options
 * @returns {(target: RevisionedStore) => Promise<void>}
 */
export function createRevisionedMigration({
  moduleRegistry,
  source = _versionStorage(CURRENT_MM, false),
  targetPrefix = REVISIONED_PREFIX,
}) {
  return async target => {
    let metadata = await target.migration();
    if (metadata === null) {
      // Unreadable browser storage must not produce an empty, final marker.
      const read = key => localStorage.getItem(key);
      const snapshot = await _buildSnapshot(source, read, true);
      const { projects } = migrateToLatest(snapshot, VERSION);
      const items = projects.map(({ id, status, ...doc }) => {
        const { name, cycle = DEFAULT_CYCLE, created, modified } = doc.projectMeta;
        const entry = { id, status, name, cycle, created, modified };
        /** @param {string} moduleId */
        const phaseFor = moduleId => moduleRegistry.get(moduleId)?.cycles?.[cycle]?.phase
          ?? getPhaseIds(cycle)[0] ?? null;
        return { id, entry, doc: adoptProjectModels(doc, { phaseFor }).doc };
      });
      const browserMetadata = _migrationMetadata(source.lsPrefix, targetPrefix, items.map(item => item.id));
      metadata = await target.migrate(items, browserMetadata);
    }

    // IndexedDB holds the winning metadata for a restart between its commit and
    // this projection. After projection, missing keys may be intentional.
    const projected = `${targetPrefix}migrationProjected`;
    if (readItem(projected) !== null) return;
    try {
      const missing = metadata.filter(([key]) => localStorage.getItem(key) === null);
      writeAll([...missing, [projected, '1']]);
    } catch { /* Browser metadata is best effort; a later startup can retry. */ }
  };
}

/**
 * Read the browser-only fields of the opening snapshot. Project metadata is
 * scoped to the installed IDs so an existing project keeps its own route.
 * @param {string} source
 * @param {string} target
 * @param {string[]} ids
 * @returns {Array<[string, string, string?]>}
 */
function _migrationMetadata(source, target, ids) {
  /** @type {Array<[string, string, string?]>} */
  const metadata = [];
  for (const key of ['settings', 'activeProject', 'crossVersionPromptDismissed']) {
    const value = localStorage.getItem(source + key);
    if (value !== null) metadata.push([target + key, value]);
  }
  const keys = Object.keys(localStorage);
  for (const id of ids) {
    const prefix = `p_${id}_`;
    for (const key of keys) {
      if (key !== `${source}${prefix}lastRoute` && !key.startsWith(`${source}${prefix}localMeta:`)) continue;
      const value = localStorage.getItem(key);
      if (value !== null) metadata.push([target + key.slice(source.length), value, id]);
    }
  }
  return metadata;
}

/**
 * End-to-end takeover: build snapshot from another version, push it
 * through importAllJSON which runs the migration chain. A project that cannot
 * be read does not hold up the others; it stays in the old version's storage.
 * @param {VersionSelection} selected
 * @param {import('./state-manager.js').StateManager} stateManager
 * @returns {Promise<string[]>} names of the projects left out
 */
export async function importFromVersion(selected, stateManager) {
  const snapshot = await buildSnapshotFromVersion(selected);
  const isReadable = (project) => {
    try { stateManager.checkAllJSON(JSON.stringify({ ...snapshot, projects: [project] })); return true; } catch { return false; }
  };
  const projects = snapshot.projects.filter(isReadable);
  // None at all: let the import report the reason.
  if (!projects.length) projects.push(...snapshot.projects);
  await stateManager.importAllJSON(JSON.stringify({ ...snapshot, projects }));
  return snapshot.projects.filter((p) => !projects.includes(p)).map((p) => p.projectMeta?.name || p.id);
}

/**
 * The version the takeover offers: the newest older version whose projects
 * hold something. A version whose only project is the empty fresh-install
 * placeholder is skipped, so an opened but unused version does not hide the
 * data of the one before it.
 * @param {OtherVersion[]} [versions] newest-first, as findOtherVersions() lists them
 * @returns {Promise<OtherVersion|null>}
 */
export async function pickTakeoverSource(versions) {
  return (versions ?? await findOtherVersions()).find(_hasContent) || null;
}

/**
 * Delete everything another version stored in this browser: its IndexedDB,
 * then its localStorage keys. Resolves also when the database does not exist
 * or its deletion is blocked by a tab of that version still open (it then
 * completes once that tab lets go).
 * @param {VersionSelection} selected
 * @returns {Promise<void>}
 * @throws {Error} for the current version, or when the database cannot be deleted
 */
export async function deleteVersionData(selected) {
  const { versionMM, belongs, dbName } = _selectedStorage(selected);
  if (versionMM === CURRENT_MM) throw new Error(`refusing to delete the current version ${versionMM}`);
  // The database first: if it cannot be deleted, the keys stay, so the
  // version stays listed and the user can try again.
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(dbName);
    req.onsuccess = req.onblocked = () => resolve();
    req.onerror = () => reject(req.error || new Error(`cannot delete ${dbName}`));
  });
  for (const key of storageKeys().filter(belongs)) {
    try { localStorage.removeItem(key); } catch { /* storage blocked: nothing to remove */ }
  }
}

/**
 * How many bytes another version occupies in this browser: its localStorage
 * keys and values plus the records of its IndexedDB, both counted as UTF-16
 * text like the footer does. An estimate — the browser's own overhead is not
 * visible to the page — but it is what deleting the version frees.
 * @param {VersionSelection} selected
 * @returns {Promise<number>} bytes
 */
export async function measureVersionBytes(selected) {
  const { belongs, dbName, revisioned } = _selectedStorage(selected);
  let bytes = 0;
  for (const key of storageKeys().filter(belongs)) {
    bytes += (key.length + (readItem(key) || '').length) * 2;
  }
  return bytes + await _measureDB(dbName, revisioned);
}

// ─── Internal ─────────────────────────────────────────────────

/** @param {VersionSelection} selected */
function _selectedStorage(selected) {
  return typeof selected === 'string' ? _versionStorage(selected)
    : _versionStorage(selected.versionMM, selected.legacy, selected.revisioned);
}

/**
 * Which localStorage keys and which database belong to a version.
 * @param {string} versionMM
 * @param {boolean} [legacy]
 * @param {boolean} [revisioned]
 * @returns {VersionStorage & { belongs: (key: string) => boolean, revisioned: boolean }}
 */
function _versionStorage(versionMM, legacy = versionMM === '0.1' && !readItem('dmike_v0.1_projects'), revisioned = false) {
  const dbName = revisioned ? `dmike_revisioned_v${versionMM}` : legacy ? 'dmike' : `dmike_v${versionMM}`;
  const lsPrefix = `${dbName}_`;
  const belongs = legacy && !revisioned
    ? (/** @type {string} */ k) => LEGACY_KEY_RE.test(k) && !OWN_UNVERSIONED_PREFIXES.some(p => k.startsWith(p))
    : (/** @type {string} */ k) => k.startsWith(lsPrefix);
  return { versionMM, lsPrefix, dbName, belongs, revisioned };
}

/**
 * Size of one value as stored text: strings by length, blobs by size,
 * everything else as its JSON.
 * @param {unknown} value
 * @returns {number} bytes
 */
function _valueBytes(value) {
  if (typeof value === 'string') return value.length * 2;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return value.size;
  try { return (JSON.stringify(value) || '').length * 2; } catch { return 0; }
}

/**
 * Sum the records of every object store of a database. A database that does
 * not exist counts 0 and is not created.
 * @param {string} dbName
 * @param {boolean} revisioned
 * @returns {Promise<number>} bytes
 */
async function _measureDB(dbName, revisioned) {
  let db;
  try { db = await (revisioned ? openRevisionedSourceDB : openLegacyDB)(dbName); } catch { return 0; }
  if (!db) return 0;
  let bytes = 0;
  try {
    await _scanDB(db, [...db.objectStoreNames], (key, value) => {
      bytes += _valueBytes(key) + _valueBytes(value);
    });
  } catch { /* return bytes counted before the read failed */ }
  finally { db.close(); }
  return bytes;
}

/**
 * False only for the fresh-install placeholder: one project, every phase empty.
 * @param {OtherVersion} v
 * @returns {boolean}
 */
function _hasContent(v) {
  if (v.revisioned) return v.hasContent === true;
  if (v.projectCount !== 1) return v.projectCount > 0;
  const { lsPrefix: prefix } = _versionStorage(v.versionMM, v.legacy);
  const [project] = _readJSON(`${prefix}projects`, []);
  const phases = project ? _readJSON(`${prefix}p_${project.id}_phases`, {}) : {};
  return _phasesHaveContent(phases);
}

/** @param {object} phases */
function _phasesHaveContent(phases) {
  return Object.values(phases || {}).some(arr => Array.isArray(arr) && arr.length > 0);
}

function _readJSON(key, fallback, read = readItem, strict = false) {
  const raw = read(key);
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch (error) {
    if (strict) throw error;
    return fallback;
  }
}

/**
 * Project metadata recovered from a registry entry, for projects whose
 * projectMeta key was never written. Absent fields are left out so the
 * migration chain and importAllJSON can apply their own defaults.
 * @param {{name?: string, cycle?: string, created?: string, modified?: string}} entry
 * @returns {object}
 */
function _metaFromEntry(entry) {
  const meta = { name: entry.name };
  for (const key of ['cycle', 'created', 'modified']) {
    if (entry[key]) meta[key] = entry[key];
  }
  return meta;
}

/**
 * Read all module states from another version's IndexedDB.
 * Returns Map<projectId, { instanceId: state }>.
 *
 * If the DB doesn't exist or has no expected store, returns an empty map.
 * Never creates a new DB as a side-effect.
 * @param {string} dbName
 * @returns {Promise<Map<string, Record<string, object>>>}
 */
async function _readModuleStatesFromDB(dbName) {
  const result = new Map();
  const db = await openLegacyDB(dbName);
  if (!db) return result;
  try {
    await _scanDB(db, ['moduleStates'], (key, value) => {
      const sep = key.indexOf('::');
      if (sep <= 0) return;
      const projectId = key.slice(0, sep);
      const instanceId = key.slice(sep + 2);
      if (!result.has(projectId)) result.set(projectId, Object.create(null));
      result.get(projectId)[instanceId] = value;
    });
  } finally { db.close(); }
  return result;
}

/**
 * @param {IDBDatabase} db
 * @param {string[]} stores
 * @param {(key: string, value: any) => void} visit
 * @returns {Promise<void>}
 */
function _scanDB(db, stores, visit) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readonly');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Browser snapshot read aborted'));
    for (const store of stores) {
      const request = tx.objectStore(store).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        visit(String(cursor.key), cursor.value);
        cursor.continue();
      };
    }
  });
}
