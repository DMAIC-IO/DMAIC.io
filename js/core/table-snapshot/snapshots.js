/**
 * D.Mike — Remembered states of tables (table-snapshot/snapshots.js)
 *
 * A state lies at the record of its instance in `phases`, next to
 * `customName`, so it is exported, imported, moved and removed with it. There
 * is one per table and selection (`params`).
 */
import { checkTableDescriptor } from '../table-export/descriptor.js';
import { rowKeys, stableText } from '../table-pin/pins.js';

/**
 * @typedef {import('../table-link/linkable.js').TableLink} TableLink
 * @typedef {import('../table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {{ table: string, params: object, suffix?: string, lang: string, date: string } & TableDescriptor
 *   & { rowId: string[] }} TableSnapshot
 *   `date`: ISO time; `rowId`: the naming columns, resolved
 */

/** Key at the instance record. */
export const SNAPSHOTS_KEY = 'tableSnapshots';

/**
 * Most characters all states of a project may hold. They share localStorage
 * with the project structure, and once that is full nothing is saved any more.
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

/** @param {any} v @returns {number} */
const chars = (v) => JSON.stringify(v).length;

/** @param {any} stateManager @returns {number} characters of all states of the project */
function charsInProject(stateManager) {
  return Object.values(stateManager.get('phases') ?? {})
    .flatMap((items) => (Array.isArray(items) ? items : []))
    .reduce((sum, record) => sum + (record?.[SNAPSHOTS_KEY] ? chars(record[SNAPSHOTS_KEY]) : 0), 0);
}

/**
 * @param {any} stateManager
 * @param {{ path: string, items: any[], record: any }} place
 * @param {Record<string, any>} states
 * @returns {void}
 */
function write(stateManager, { path, items, record }, states) {
  const { [SNAPSHOTS_KEY]: _old, ...rest } = record;
  const next = Object.keys(states).length ? { ...rest, [SNAPSHOTS_KEY]: states } : rest;
  stateManager.set(path, items.map((r) => (r === record ? next : r)));
}

/**
 * @param {{ link: TableLink, lang: string, date: string, descriptor: TableDescriptor }} opts
 *   `descriptor`: the table in the language `lang`
 * @returns {TableSnapshot}
 */
export function createSnapshot({ link, lang, date, descriptor }) {
  const { title, columns, rows } = descriptor;
  return {
    table: link.table, params: link.params ?? {}, ...(link.suffix ? { suffix: link.suffix } : {}),
    lang, date, title, columns, rows, rowId: rowKeys(descriptor),
  };
}

/**
 * The remembered state of a table.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableLink} link
 * @returns {TableSnapshot|null} null without one, also when it is malformed (edited file)
 */
export function findSnapshot(stateManager, instanceId, link) {
  const states = statesOf(placeOf(stateManager, instanceId)?.record);
  const id = snapshotId(link);
  const raw = Object.hasOwn(states, id) ? states[id] : null;
  if (!isObject(raw) || !LANGUAGES.includes(raw.lang) || typeof raw.date !== 'string' || Number.isNaN(Date.parse(raw.date))) return null;
  try {
    const table = checkTableDescriptor(raw);
    if (!table.rowId) return null;
    return { ...raw, ...table };
  } catch {
    return null;
  }
}

/**
 * Remember a state; an earlier one of the same table is replaced.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableSnapshot} snapshot
 * @returns {'stored'|'tooLarge'|'refused'} `refused`: no such instance, or the project is completed
 */
export function storeSnapshot(stateManager, instanceId, snapshot) {
  const place = placeOf(stateManager, instanceId);
  if (!place || stateManager.isCompleted?.()) return 'refused';
  const states = statesOf(place.record);
  const next = { ...states, [snapshotId(snapshot)]: snapshot };
  if (charsInProject(stateManager) - chars(states) + chars(next) > MAX_CHARS) return 'tooLarge';
  write(stateManager, place, next);
  return 'stored';
}

/**
 * Forget the state of a table.
 * @param {any} stateManager
 * @param {string} instanceId
 * @param {TableLink} link
 * @returns {void}
 */
export function removeSnapshot(stateManager, instanceId, link) {
  const place = placeOf(stateManager, instanceId);
  if (!place) return;
  const { [snapshotId(link)]: _gone, ...rest } = statesOf(place.record);
  write(stateManager, place, rest);
}
