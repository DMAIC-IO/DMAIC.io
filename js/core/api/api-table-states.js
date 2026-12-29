/**
 * D.Mike — Remembered table states on the api (api-table-states.js)
 *
 * The operations `tableState.*`: what "Remember state …" and "Compare with …"
 * do in the table menu, with the same stores, limits and rules. They are
 * operations and no commands of a module, because states lie at the instance
 * record and work the same for every module.
 *
 * Like the other operations they do not throw what a caller can cause; they
 * return an AXI error.
 */
import { ERRORS } from './api-contract.js';
import { axiError } from './api-errors.js';
import { buildInstanceList } from './api-catalog.js';
import { evaluateTable, offeredSelections } from '../table-link/evaluate.js';
import { rowKeys, stableText } from '../table-pin/pins.js';
import { compareTables } from '../table-snapshot/compare.js';
import { stateText } from '../table-snapshot/compare-texts.js';
import {
  createSnapshot, findSnapshot, listSnapshots, MAX_NAME, removeSnapshot, renameSnapshot, snapshotLinks, storeSnapshot,
} from '../table-snapshot/snapshots.js';

/** With more selections than this, `tableState.list` names their number only, unless the table is asked for. */
export const MAX_LISTED = 50;

/**
 * @typedef {import('../table-link/linkable.js').TableLink} TableLink
 * @typedef {import('../table-snapshot/snapshots.js').TableSnapshot} TableSnapshot
 * @typedef {{ instance: string, table: string, params?: object }} TableAction
 */

/**
 * A state without its rows.
 * @param {TableSnapshot} s
 * @returns {{ state: string, name: string|null, table: string, params: object, date: string, lang: string, title: string, rowCount: number }}
 */
const entryOf = (s) => ({
  state: s.id, name: s.name ?? null, table: s.table, params: s.params ?? {}, date: s.date, lang: s.lang, title: s.title, rowCount: s.rows.length,
});

/**
 * What has changed, without the cells that are the same.
 * @param {import('../table-snapshot/compare.js').Comparison} out
 * @param {string[]} rowId keys of the columns that name a row
 * @returns {Array<{ name: any[], state: 'changed'|'added'|'removed', cells: Array<{ column: string, before: any, after: any }> }>}
 */
function changedRows({ columns, rows }, rowId) {
  const naming = rowId.map((key) => columns.findIndex((c) => c.key === key));
  return rows.flatMap(({ state, cells }) => {
    const shown = cells.flatMap(({ before, after, changed }, i) => (
      changed || (state !== 'same' && !naming.includes(i) && (before !== null || after !== null)) ? [{ column: columns[i].key, before, after }] : []));
    if (state === 'same' && shown.length === 0) return [];
    return [{
      name: naming.map((i) => (state === 'removed' ? cells[i].before : cells[i].after)),
      state: state === 'same' ? /** @type {const} */ ('changed') : state,
      cells: shown,
    }];
  });
}

/**
 * @param {{ stateManager: any, moduleRegistry: any, moduleResources?: any, instances?: any, i18n: any,
 *   host: { isCompleted: () => boolean, confirmDelete?: (message: string) => Promise<boolean> } }} deps
 * @returns {Record<string, (action: any, opts?: { assertDispatch?: () => void }) => Promise<any>>}
 */
export function createTableStateOps({ stateManager, moduleRegistry, moduleResources, instances, i18n, host }) {
  const services = { stateManager, moduleRegistry, moduleResources, instances, i18n };
  const t = (/** @type {string} */ key, /** @type {object} */ params) => i18n.t(key, params);
  const text = (/** @type {string} */ key, /** @type {object} */ params) => t(`common.tableExport.snapshot.${key}`, params);
  const failed = (/** @type {string} */ message) => axiError(ERRORS.OP_FAILED, message);
  const completed = () => (host.isCompleted() ? axiError(ERRORS.PROJECT_COMPLETED, t('app.projectReadOnly')) : null);

  /**
   * The module of the instance and its linkable tables.
   * @param {string} instance
   * @returns {Promise<{ module: string, tables: string[] } | { error: object }>}
   */
  async function sourceOf(instance) {
    const all = buildInstanceList({ stateManager, i18n });
    const found = all.find((i) => i.id === instance);
    if (!found) return { error: axiError(ERRORS.UNKNOWN_INSTANCE, t('api.errors.unknownInstance', { instance }), { available: all.map((i) => i.id) }) };
    return { module: found.module, tables: Object.keys(await moduleRegistry.loadTables(found.module) ?? {}) };
  }

  /** @param {string} instance @param {string} table @returns {Promise<TableLink[]>} what the table offers now */
  const offered = async (instance, table) => (await offeredSelections(services, { source: instance, table, lang: i18n.getLanguage() }))
    .map((s) => ({ table, ...s }));

  /**
   * The table and selection an action means: one that is offered now, or one
   * that has states. Without `params` it is the only one offered.
   * @param {TableAction} action
   * @returns {Promise<{ link: TableLink } | { error: object }>}
   */
  async function linkOf({ instance, table, params }) {
    const source = await sourceOf(instance);
    if ('error' in source) return source;
    if (!source.tables.includes(table)) {
      return { error: axiError(ERRORS.UNKNOWN_TABLE, t('api.errors.unknownTable', { module: source.module, table }), { available: source.tables }) };
    }
    const links = await offered(instance, table);
    if (params === undefined && links.length === 1) return { link: links[0] };
    const stored = snapshotLinks(stateManager, instance).filter((l) => l.table === table);
    const wanted = stableText(params ?? {});
    const link = [...links, ...stored].find((l) => stableText(l.params ?? {}) === wanted);
    if (link) return { link };
    const available = [...new Map([...links, ...stored].map((l) => [stableText(l.params), l.params])).values()];
    return { error: axiError(ERRORS.UNKNOWN_TABLE, t('api.errors.unknownSelection', { table }), { available: available.slice(0, MAX_LISTED) }) };
  }

  /** @param {string} instance @param {TableLink} link @param {string} state @returns {object} */
  const unknownState = (instance, link, state) => axiError(ERRORS.UNKNOWN_STATE, t('api.errors.unknownState', { state, table: link.table }),
    { available: listSnapshots(stateManager, instance, link).map((s) => s.id) });

  /**
   * The state an action names.
   * @param {TableAction & { state: string }} action
   * @returns {Promise<{ link: TableLink, snapshot: TableSnapshot } | { error: object }>}
   */
  async function stateOf(action) {
    const found = await linkOf(action);
    if ('error' in found) return found;
    const snapshot = findSnapshot(stateManager, action.instance, found.link, action.state);
    return snapshot ? { link: found.link, snapshot } : { error: unknownState(action.instance, found.link, action.state) };
  }

  /**
   * The table as it is now.
   * @param {string} instance @param {TableLink} link @param {string} lang
   * @returns {Promise<import('../table-export/descriptor.js').TableDescriptor|null>} null without a result
   */
  async function tableNow(instance, link, lang) {
    const { descriptor } = await evaluateTable(services, { id: '', source: instance, table: link.table, params: link.params ?? {}, lang });
    // A plain copy: a table of a mounted instance may be reactive.
    return descriptor?.rows.length ? JSON.parse(JSON.stringify(descriptor)) : null;
  }

  /** @param {string|undefined} name @returns {object|null} why the name is refused */
  const nameError = (name) => ((name ?? '').trim().length > MAX_NAME ? { ...failed(t('api.errors.stateNameTooLong', { max: MAX_NAME })), param: 'name' } : null);

  return {
    'tableState.list': async ({ instance, table }) => {
      const source = await sourceOf(instance);
      if ('error' in source) return source.error;
      if (table !== undefined && !source.tables.includes(table)) {
        return axiError(ERRORS.UNKNOWN_TABLE, t('api.errors.unknownTable', { module: source.module, table }), { available: source.tables });
      }
      const stored = snapshotLinks(stateManager, instance);
      const tables = [];
      for (const name of table === undefined ? source.tables : [table]) {
        const selections = (await offered(instance, name)).map(({ params, suffix }) => ({ params, name: suffix ?? null }));
        tables.push({
          table: name,
          selectionCount: selections.length,
          selections: table === undefined && selections.length > MAX_LISTED ? [] : selections,
          states: stored.filter((l) => l.table === name).flatMap((l) => listSnapshots(stateManager, instance, l)).map(entryOf),
        });
      }
      return { instanceId: instance, module: source.module, tables };
    },

    'tableState.compare': async (action) => {
      const found = await stateOf(action);
      if ('error' in found) return found.error;
      const { link, snapshot } = found;
      const now = await tableNow(action.instance, link, snapshot.lang);
      if (!now) return failed(text('noResult'));
      const out = compareTables(snapshot, { ...now, rowId: rowKeys(now) });
      if (!out) return failed(text('otherRows', { date: stateText(snapshot, i18n.getLanguage()) }));
      return {
        instanceId: action.instance, ...entryOf(snapshot),
        counts: out.counts, columns: out.columns, rows: changedRows(out, snapshot.rowId), ambiguous: out.ambiguous,
      };
    },

    'tableState.remember': async (action, { assertDispatch } = {}) => {
      const refused = completed() ?? nameError(action.name);
      if (refused) return refused;
      const found = await linkOf(action);
      if ('error' in found) return found.error;
      const lang = i18n.getLanguage();
      const descriptor = await tableNow(action.instance, found.link, lang);
      if (!descriptor) return failed(text('noResult'));
      assertDispatch?.();
      const snapshot = createSnapshot({ link: found.link, lang, date: new Date().toISOString(), name: action.name?.trim(), descriptor });
      const result = storeSnapshot(stateManager, action.instance, snapshot);
      if (result === 'tooLarge') return failed(text('tooLarge'));
      if (result === 'refused') return completed() ?? failed(text('missing'));
      return { instanceId: action.instance, ...entryOf(snapshot) };
    },

    'tableState.rename': async (action, { assertDispatch } = {}) => {
      const refused = completed() ?? nameError(action.name);
      if (refused) return refused;
      const found = await stateOf(action);
      if ('error' in found) return found.error;
      assertDispatch?.();
      renameSnapshot(stateManager, action.instance, found.link, action.state, action.name.trim());
      const renamed = findSnapshot(stateManager, action.instance, found.link, action.state);
      return renamed ? { instanceId: action.instance, ...entryOf(renamed) } : unknownState(action.instance, found.link, action.state);
    },

    'tableState.remove': async (action, { assertDispatch } = {}) => {
      const refused = completed();
      if (refused) return refused;
      const found = await stateOf(action);
      if ('error' in found) return found.error;
      const { link, snapshot } = found;
      const project = stateManager.getActiveProjectId();
      const agreed = await host.confirmDelete?.(t('api.confirm.removeState', {
        table: [snapshot.title, snapshot.suffix].filter(Boolean).join(' – '), state: stateText(snapshot, i18n.getLanguage()),
      }));
      if (agreed !== true) return axiError(ERRORS.USER_DECLINED, t('api.errors.userDeclined'));
      assertDispatch?.();
      // The question may have been open for long: everything is checked again.
      const late = completed();
      if (late) return late;
      if (stateManager.getActiveProjectId() !== project || !findSnapshot(stateManager, action.instance, link, action.state)) {
        return unknownState(action.instance, link, action.state);
      }
      removeSnapshot(stateManager, action.instance, link, action.state);
      return { instanceId: action.instance, state: action.state, removed: true };
    },
  };
}
