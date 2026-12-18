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

import { readItem, storageKeys } from './storage/local-store.js';
import { VERSION } from './version.js';
import { stripPatch, compareVersions } from './version-utils.js';

const VERSIONED_KEY_RE = /^dmike_v(\d+)\.(\d+)_/;
const LEGACY_KEY_RE = /^dmike_(?!v\d)/; // pre-0.2 keys (no version segment)
/** Unversioned keys the current app writes itself; never legacy data. */
const OWN_UNVERSIONED_PREFIXES = ['dmike_nightly_'];
const CURRENT_MM = stripPatch(VERSION);

/**
 * @typedef {Object} OtherVersion
 * @property {string}  versionMM      e.g. '0.1' or '0.2'
 * @property {string}  label          e.g. 'v0.1' (UI label)
 * @property {number}  projectCount   how many projects are stored
 * @property {boolean} legacy         true for pre-0.2 (no version segment)
 */

/**
 * Find all D.Mike versions older than the current one that have data
 * in this browser. Sorted newest-first. Newer versions (an old tag opened
 * after an update) are left out: they are neither a takeover source nor
 * data this version may delete.
 * @returns {OtherVersion[]}
 */
export function findOtherVersions() {
  /** @type {Map<string, OtherVersion>} */
  const versions = new Map();

  // Versioned data (v0.2+)
  for (const key of storageKeys()) {
    const m = key.match(VERSIONED_KEY_RE);
    if (!m) continue;
    const mm = `${m[1]}.${m[2]}`;
    if (compareVersions(`${mm}.0`, `${CURRENT_MM}.0`) >= 0) continue;
    if (!versions.has(mm)) {
      versions.set(mm, { versionMM: mm, label: `v${mm}`, projectCount: 0, legacy: false });
    }
  }

  // Legacy data (pre-0.2: keys like dmike_projects, dmike_p_…)
  // Only count if at least one legacy non-versioned key exists.
  const hasLegacy = storageKeys().some(k => LEGACY_KEY_RE.test(k));
  if (hasLegacy && CURRENT_MM !== '0.1') {
    versions.set('0.1', { versionMM: '0.1', label: 'v0.1', projectCount: 0, legacy: true });
  }

  // Count projects per detected version
  for (const v of versions.values()) {
    const prefix = v.legacy ? 'dmike_' : `dmike_v${v.versionMM}_`;
    const projectsRaw = readItem(`${prefix}projects`);
    if (projectsRaw) {
      try { v.projectCount = JSON.parse(projectsRaw).length; } catch { /* ignore */ }
    }
  }

  return [...versions.values()]
    .filter(v => v.projectCount > 0)
    .sort((a, b) => compareVersions(`${b.versionMM}.0`, `${a.versionMM}.0`));
}

/**
 * Build an importable JSON snapshot from another version's storage.
 * Reads localStorage (per-project metadata) and IndexedDB (module states).
 * @param {string} versionMM - e.g. '0.1' or '0.2'
 * @returns {Promise<object>} export-shaped object (multi-project)
 */
export async function buildSnapshotFromVersion(versionMM) {
  const legacy = versionMM === '0.1' && !readItem(`dmike_v0.1_projects`);
  const lsPrefix = legacy ? 'dmike_' : `dmike_v${versionMM}_`;
  const dbName = legacy ? 'dmike' : `dmike_v${versionMM}`;

  const settings = _readJSON(`${lsPrefix}settings`, {});
  const projectsList = _readJSON(`${lsPrefix}projects`, []);

  const moduleStatesByProject = await _readModuleStatesFromDB(dbName);

  // Every per-project key LocalAdapter.saveProjectMeta() writes must be read
  // here — a key left out is silently lost on the takeover (the 1.6 → 1.8
  // upgrades lost all chart editor settings that way).
  const projects = projectsList.map(proj => {
    const p = `${lsPrefix}p_${proj.id}_`;
    // A project that was never saved has only its registry entry, which
    // still knows its cycle and timestamps.
    const projectMeta = _readJSON(`${p}projectMeta`, _metaFromEntry(proj));
    const phases = _readJSON(`${p}phases`, {});
    const phaseAchievement = _readJSON(`${p}phaseAchievement`, {});
    // History was only persisted from v0.3 on — older versions yield {} here.
    const phaseAchievementHistory = _readJSON(`${p}phaseAchievementHistory`, {});
    const models = _readJSON(`${p}models`, {});
    const optimizations = _readJSON(`${p}optimizations`, {});
    const chartEdits = _readJSON(`${p}chartEdits`, {});
    const dashboard = _readJSON(`${p}dashboard`, null);
    const moduleStates = moduleStatesByProject.get(proj.id) || {};

    return {
      id: proj.id,
      status: proj.status || 'active',
      version: `${versionMM}.0`,
      projectMeta,
      phases,
      phaseAchievement,
      phaseAchievementHistory,
      models,
      optimizations,
      chartEdits,
      dashboard,
      moduleStates,
    };
  });

  return {
    appVersion: `${versionMM}.0`,
    exportedAt: new Date().toISOString(),
    settings,
    projects,
  };
}

/**
 * End-to-end takeover: build snapshot from another version, push it
 * through importAllJSON which runs the migration chain. A project that cannot
 * be read does not hold up the others; it stays in the old version's storage.
 * @param {string} versionMM
 * @param {import('./state-manager.js').StateManager} stateManager
 * @returns {Promise<string[]>} names of the projects left out
 */
export async function importFromVersion(versionMM, stateManager) {
  const snapshot = await buildSnapshotFromVersion(versionMM);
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
 * @returns {OtherVersion|null}
 */
export function pickTakeoverSource(versions = findOtherVersions()) {
  return versions.find(_hasContent) || null;
}

/**
 * Delete everything another version stored in this browser: its IndexedDB,
 * then its localStorage keys. Resolves also when the database does not exist
 * or its deletion is blocked by a tab of that version still open (it then
 * completes once that tab lets go).
 * @param {string} versionMM e.g. '2.8', or '0.1' for the unversioned legacy data
 * @returns {Promise<void>}
 * @throws {Error} for the current version, or when the database cannot be deleted
 */
export async function deleteVersionData(versionMM) {
  if (versionMM === CURRENT_MM) throw new Error(`refusing to delete the current version ${versionMM}`);
  const { belongs, dbName } = _versionStorage(versionMM);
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
 * @param {string} versionMM - e.g. '2.8'
 * @returns {Promise<number>} bytes
 */
export async function measureVersionBytes(versionMM) {
  const { belongs, dbName } = _versionStorage(versionMM);
  let bytes = 0;
  for (const key of storageKeys().filter(belongs)) {
    bytes += (key.length + (readItem(key) || '').length) * 2;
  }
  return bytes + await _measureDB(dbName);
}

// ─── Internal ─────────────────────────────────────────────────

/**
 * Which localStorage keys and which database belong to a version.
 * @param {string} versionMM
 * @returns {{ belongs: (key: string) => boolean, dbName: string }}
 */
function _versionStorage(versionMM) {
  const legacy = versionMM === '0.1' && !readItem('dmike_v0.1_projects');
  const prefix = `dmike_v${versionMM}_`;
  const belongs = legacy
    ? (/** @type {string} */ k) => LEGACY_KEY_RE.test(k) && !OWN_UNVERSIONED_PREFIXES.some(p => k.startsWith(p))
    : (/** @type {string} */ k) => k.startsWith(prefix);
  return { belongs, dbName: legacy ? 'dmike' : `dmike_v${versionMM}` };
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
 * @returns {Promise<number>} bytes
 */
async function _measureDB(dbName) {
  if (typeof indexedDB === 'undefined') return 0;
  if (typeof indexedDB.databases === 'function') {
    try {
      const list = await indexedDB.databases();
      if (!list.some(d => d.name === dbName)) return 0;
    } catch { /* fall through and try to open */ }
  }
  return new Promise((resolve) => {
    let createdNew = false;
    const openReq = indexedDB.open(dbName);
    openReq.onupgradeneeded = () => { createdNew = true; };
    openReq.onerror = () => resolve(0);
    openReq.onsuccess = () => {
      const db = openReq.result;
      const stores = [...db.objectStoreNames];
      if (createdNew || stores.length === 0) {
        db.close();
        if (createdNew) indexedDB.deleteDatabase(dbName);
        resolve(0);
        return;
      }
      let bytes = 0;
      const tx = db.transaction(stores, 'readonly');
      for (const name of stores) {
        const cursorReq = tx.objectStore(name).openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          bytes += _valueBytes(String(cursor.key)) + _valueBytes(cursor.value);
          cursor.continue();
        };
      }
      tx.oncomplete = () => { db.close(); resolve(bytes); };
      tx.onerror = tx.onabort = () => { db.close(); resolve(bytes); };
    };
  });
}

/**
 * False only for the fresh-install placeholder: one project, every phase empty.
 * @param {OtherVersion} v
 * @returns {boolean}
 */
function _hasContent(v) {
  if (v.projectCount !== 1) return v.projectCount > 0;
  const prefix = v.legacy ? 'dmike_' : `dmike_v${v.versionMM}_`;
  const [project] = _readJSON(`${prefix}projects`, []);
  const phases = project ? _readJSON(`${prefix}p_${project.id}_phases`, {}) : {};
  return Object.values(phases || {}).some(arr => Array.isArray(arr) && arr.length > 0);
}

function _readJSON(key, fallback) {
  const raw = readItem(key);
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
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
 * @returns {Promise<Map<string, object>>}
 */
async function _readModuleStatesFromDB(dbName) {
  const result = new Map();

  // Skip if we know the DB doesn't exist (modern browsers).
  if (typeof indexedDB.databases === 'function') {
    try {
      const list = await indexedDB.databases();
      if (!list.some(d => d.name === dbName)) return result;
    } catch { /* fall through and try to open */ }
  }

  return new Promise((resolve) => {
    let createdNew = false;
    const openReq = indexedDB.open(dbName);
    openReq.onupgradeneeded = () => { createdNew = true; };
    openReq.onerror = () => resolve(result);
    openReq.onsuccess = () => {
      const db = openReq.result;
      if (createdNew || !db.objectStoreNames.contains('moduleStates')) {
        db.close();
        // If we accidentally created an empty DB, drop it.
        if (createdNew) indexedDB.deleteDatabase(dbName);
        resolve(result);
        return;
      }
      const tx = db.transaction('moduleStates', 'readonly');
      const cursorReq = tx.objectStore('moduleStates').openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) { db.close(); resolve(result); return; }
        const key = String(cursor.key);
        const sep = key.indexOf('::');
        if (sep > 0) {
          const projectId = key.slice(0, sep);
          const instanceId = key.slice(sep + 2);
          if (!result.has(projectId)) result.set(projectId, {});
          result.get(projectId)[instanceId] = cursor.value;
        }
        cursor.continue();
      };
      cursorReq.onerror = () => { db.close(); resolve(result); };
    };
  });
}
