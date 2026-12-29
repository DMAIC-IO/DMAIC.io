/**
 * D.Mike — Remembered states of tables (table-snapshot/snapshots.js)
 *
 * A state lies at the record of its instance in `phases`, next to
 * `customName`, so it is exported, imported, moved and removed with it. Each
 * table and selection (`params`) has a list of states.
 *
 * 2.14.0 kept one state per table, as an object instead of a list. It is read
 * as a list of one and joins a list when the user next changes the states of
 * that table.
 */
import { checkTableDescriptor } from '../table-export/descriptor.js';
import { rowKeys, stableText } from '../table-pin/pins.js';
import { uid } from '../uid.js';

/**
 * @typedef {import('../table-link/linkable.js').TableLink} TableLink
 * @typedef {import('../table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {{ id: string, name?: string, table: string, params: object, suffix?: string, lang: string, date: string }
 *   & TableDescriptor & { rowId: string[] }} TableSnapshot
 *   `name`: name or comment of the user; `date`: ISO time; `rowId`: the naming columns, resolved
 */

/** Key at the instance record. */
export const SNAPSHOTS_KEY = 'tableSnapshots';

/** Id of the state that 2.14.0 stored without one. */
export const LEGACY_ID = 'first';

/** Longest name or comment. */
export const MAX_NAME = 120;

/**
 * Most characters all states of a project may hold. They share localStorage
 * (about 5 million characters for all projects) with the project structure, and
 * once that is full nothing is saved any more: a tenth leaves room for several
 * projects. The number of states has no limit of its own, most are small.
 */
export const MAX_CHARS = 500_000;

/** Languages of the app; a table cannot be evaluated in another one. */
const LANGUAGES = ['de', 'en'];

/** @param {any} v @returns {boolean} */
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @param {TableLink} link @returns {string} */
const snapshotId = ({ table, params }) => (Object.keys(params ?? {}).length ? `${table}:${stableText(params)}` : table);

/**
 * Where an instance stands in the project.
 * @param {any} stateManager
 * @param {string} instanceId
 * @returns {{ path: string, items: any[], record: any }|null}
 */
function placeOf(stateManager, instanceId) {
  for (const [phase, items] of Object.entries(stateManager?.get?.('phases') ?? {})) {
    const record = Array.isArray(items) ? items.find((r) => r?.instanceId === instanceId) : null;
    if (record) return { path: `phases.${phase}`, items, record };
  }
  return null;
}

/** @param {any} record @returns {Record<string, any>} */
const statesOf = (record) => (isObject(record?.[SNAPSHOTS_KEY]) ? record[SNAPSHOTS_KEY] : {});

/**
 * The stored states of a table as a list, damaged entries included.
 * @param {any} record
 * @param {TableLink} link
 * @returns {any[]}
 */
function rawList(record, link) {
  const states = statesOf(record);
  const id = snapshotId(link);
  const raw = Object.hasOwn(states, id) ? states[id] : null;
  if (Array.isArray(raw)) return raw;
  return isObject(raw) ? [{ id: LEGACY_ID, ...raw }] : [];
}

/**
 * @param {any} raw
 * @returns {TableSnapshot|null} null when the entry is malformed (edited file)
 */
function checked(raw) {
  if (!isObject(raw) || typeof raw.id !== 'string' || !LANGUAGES.includes(raw.lang)) return null;
  if (typeof raw.date !== 'string' || Number.isNaN(Date.parse(raw.date))) return null;
  try {
    const table = checkTableDescriptor(raw);
    if (!table.rowId) return null;
    const { name, ...rest } = raw;
    return { ...rest, ...(typeof name === 'string' && name ? { name } : {}), ...table };
  } catch {
    return null;
  }
}

/** @param {any} v @returns {number} */
const chars = (v) => JSON.stringify(v).length;

/** @param {any} stateManager @returns {number} characters of all states of the project */
function charsInProject(stateManager) {
  return Object.values(stateManager.get('phases') ?? {})
    .flatMap((items) => (Array.isArray(items) ? items : []))
    .reduce((sum, record) => sum + (record?.[SNAPSHOTS_KEY] ? chars(record[SNAPSHOTS_KEY]) : 0), 0);
}

/**
 * Replace the states of one table.
 * @param {any} stateManager
 * @param {{ path: string, items: any[], record: any }} place
 * @param {TableLink} link
 * @param {any[]} list
 * @returns {void}
 */
function write(stateManager, { path, items, record }, link, list) {
  const { [snapshotId(link)]: _old, ...others } = statesOf(record);
  const next = list.length ? { ...others, [snapshotId(link)]: list } : others;
  const { [SNAPSHOTS_KEY]: _states, ...rest } = record;
  const changed = Object.keys(next).length ? { ...rest, [SNAPSHOTS_KEY]: next } : rest;
  stateManager.set(path, items.map((r) => (r === record ? changed : r)));
}

/**
 * @param {{ link: TableLink, lang: string, date: string, name?: string, descriptor: TableDescriptor }} opts
 *   `descriptor`: the table in the language `lang`
 * @returns {TableSnapshot}
 */
export function createSnapshot({ link, lang, date, name, descriptor }) {
  const { title, columns, rows } = descriptor;
  return {
    id: `s${uid()}`, ...(name ? { name } : {}),
    table: link.table, params: link.params ?? {}, ...(link.suffix ? { suffix: link.suffix } : {}),
    lang, date, title, columns, rows, rowId: rowKeys(descriptor),
  };
}

/**
 * The remembered states of a table, newest first.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableLink} link
 * @returns {TableSnapshot[]} without malformed entries (edited file)
 */
export function listSnapshots(stateManager, instanceId, link) {
  /** @type {Map<string, TableSnapshot>} */
  const byId = new Map();
  for (const raw of rawList(placeOf(stateManager, instanceId)?.record, link)) {
    const snapshot = checked(raw);
    if (snapshot && !byId.has(snapshot.id)) byId.set(snapshot.id, snapshot);
  }
  return [...byId.values()].reverse().sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/**
 * The tables and selections of an instance that have remembered states.
 * @param {any} stateManager
 * @param {string} instanceId
 * @returns {TableLink[]} without those whose entries are all malformed (edited file)
 */
export function snapshotLinks(stateManager, instanceId) {
  return Object.entries(statesOf(placeOf(stateManager, instanceId)?.record)).flatMap(([id, raw]) => {
    const named = (Array.isArray(raw) ? raw : [raw])
      .find((s) => isObject(s) && typeof s.table === 'string' && isObject(s.params) && snapshotId(s) === id);
    if (!named) return [];
    const { table, params, suffix } = named;
    const link = { table, params, ...(typeof suffix === 'string' ? { suffix } : {}) };
    return listSnapshots(stateManager, instanceId, link).length ? [link] : [];
  });
}

/**
 * One remembered state of a table.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableLink} link
 * @param {string} id
 * @returns {TableSnapshot|null}
 */
export const findSnapshot = (stateManager, instanceId, link, id) => listSnapshots(stateManager, instanceId, link).find((s) => s.id === id) ?? null;

/**
 * Remember one more state.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableSnapshot} snapshot
 * @returns {'stored'|'tooLarge'|'refused'} `refused`: no such instance, or the project is completed
 */
export function storeSnapshot(stateManager, instanceId, snapshot) {
  const place = placeOf(stateManager, instanceId);
  if (!place || stateManager.isCompleted?.()) return 'refused';
  if (charsInProject(stateManager) + chars(snapshot) > MAX_CHARS) return 'tooLarge';
  write(stateManager, place, snapshot, [...rawList(place.record, snapshot), snapshot]);
  return 'stored';
}

/**
 * Give a state another name; an empty one removes it. Short enough to ignore the size limit.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableLink} link
 * @param {string} id
 * @param {string} name
 * @returns {boolean} false when there is no such state (any more) or the project is completed
 */
export function renameSnapshot(stateManager, instanceId, link, id, name) {
  const place = placeOf(stateManager, instanceId);
  if (!place || stateManager.isCompleted?.()) return false;
  const list = rawList(place.record, link);
  const at = list.findIndex((raw) => raw?.id === id);
  if (at === -1) return false;
  const { name: _old, ...rest } = list[at];
  write(stateManager, place, link, list.map((raw, i) => (i === at ? { ...rest, ...(name ? { name } : {}) } : raw)));
  return true;
}

/**
 * Forget one state of a table.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableLink} link
 * @param {string} id
 * @returns {void}
 */
export function removeSnapshot(stateManager, instanceId, link, id) {
  const place = placeOf(stateManager, instanceId);
  if (place) write(stateManager, place, link, rawList(place.record, link).filter((raw) => raw?.id !== id));
}
