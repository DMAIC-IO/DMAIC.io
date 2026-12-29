/**
 * D.Mike — Remember and compare from the table menu (table-snapshot/snapshot-flow.js)
 */
import { rejectedText } from '../async-task.js';
import { comparisonTable } from './compare-export.js';
import { dateText } from './compare-texts.js';
import { compareView } from './compare-view.js';
import { createSnapshot, findSnapshot, listSnapshots, removeSnapshot, renameSnapshot, storeSnapshot } from './snapshots.js';
import { askStateName, stateChoice } from './state-fields.js';

/**
 * @typedef {{ ui: any, title: string, link: import('../table-link/linkable.js').TableLink, readOnly: () => boolean,
 *   refocus: () => void, isGone: () => boolean,
 *   attachMenu: (host: HTMLElement, read: () => object|null, onWorksheet: () => void) => { destroy: () => void } }} SnapshotFlow
 *   `attachMenu` puts the table menu on the comparison; `onWorksheet` runs once it wrote the table to a worksheet
 */

/** @param {SnapshotFlow} flow @returns {(key: string, params?: object) => string} */
const texts = ({ ui }) => (key, params) => ui.i18n.t(`common.tableExport.snapshot.${key}`, params);

/** @param {SnapshotFlow} flow @returns {string} */
const nameOf = ({ title, link }) => [title, link.suffix].filter(Boolean).join(' – ');

/** @param {SnapshotFlow} flow @returns {boolean} whether nothing may be written; says so */
function refused({ ui, readOnly }) {
  if (!readOnly()) return false;
  ui.notify(ui.i18n.t('common.tableExport.readOnly'), 'info');
  return true;
}

/**
 * The table as it is now.
 * @param {SnapshotFlow} flow
 * @param {string} lang
 * @returns {Promise<import('../table-export/descriptor.js').TableDescriptor|null>} null after telling why not
 */
async function tableNow({ ui, link, isGone }, lang) {
  const out = await ui.services.coreTasks.start('snapshotTable', { sourceInstanceId: ui.instanceId, link, lang });
  if (isGone()) return null;
  if (out.status === 'rejected') ui.notify(rejectedText(ui.i18n, out), 'error');
  return out.status === 'done' ? out.value : null;
}

/**
 * The text of the menu item that compares.
 * @param {any} ui
 * @param {import('../table-link/linkable.js').TableLink} link
 * @returns {string|null} null without a state
 */
export function compareItem(ui, link) {
  const snapshots = listSnapshots(ui.services?.stateManager, ui.instanceId, link);
  if (snapshots.length === 0) return null;
  const t = (/** @type {string} */ key, /** @type {object} */ params) => ui.i18n.t(`common.tableExport.snapshot.${key}`, params);
  return snapshots.length > 1 ? t('compareMany') : t('compare', { date: dateText(snapshots[0].date, ui.i18n.getLanguage()) });
}

/**
 * Remember the table as it is now, under a name if the user gives one.
 * @param {SnapshotFlow} flow
 * @returns {Promise<void>}
 */
export async function rememberTable(flow) {
  const { ui, link, refocus, isGone } = flow;
  const t = texts(flow);
  let name;
  try {
    name = await askStateName({ ui, title: t('rememberTitle', { name: nameOf(flow) }), confirmLabel: t('rememberConfirm') });
  } finally {
    if (!isGone()) refocus();
  }
  if (name === null || isGone()) return;
  const lang = ui.i18n.getLanguage();
  const descriptor = await tableNow(flow, lang);
  if (!descriptor || refused(flow)) return;
  // A plain copy: the value of a task is reactive.
  const snapshot = createSnapshot({ link, lang, date: new Date().toISOString(), name, descriptor: JSON.parse(JSON.stringify(descriptor)) });
  const result = storeSnapshot(ui.services.stateManager, ui.instanceId, snapshot);
  if (result === 'stored') ui.notify(t('done', { name: nameOf(flow) }), 'success');
  else if (result === 'tooLarge') ui.notify(t('tooLarge'), 'error');
}

/**
 * Show what has changed since a remembered state; choose, rename or delete it there.
 * @param {SnapshotFlow} flow
 * @returns {Promise<void>}
 */
export async function compareTable(flow) {
  const { ui, link, readOnly, refocus, isGone } = flow;
  const t = texts(flow);
  const { stateManager } = ui.services;
  const snapshots = listSnapshots(stateManager, ui.instanceId, link);
  if (snapshots.length === 0) return;
  let shown = snapshots[0];
  /** @type {Map<string, any>} today's table by language */
  const tables = new Map();
  const load = async (/** @type {string} */ lang) => {
    if (!tables.has(lang)) {
      const now = await tableNow(flow, lang);
      if (!now) return null;
      tables.set(lang, now);
    }
    return tables.get(lang);
  };
  if (!await load(shown.lang)) return;

  const content = document.createElement('div');
  const view = document.createElement('div');
  /** @type {{ destroy: () => void }|null} */
  let menu = null;
  /** @type {() => void} */
  let closeDialog = () => {};
  const clear = () => { menu?.destroy(); menu = null; view.replaceChildren(); };
  const show = () => {
    clear();
    const now = tables.get(shown.lang);
    const node = compareView({ snapshot: shown, now, i18n: ui.i18n });
    view.append(node);
    const table = comparisonTable({ snapshot: shown, now, title: t('title', { name: nameOf(flow) }), t });
    if (table) menu = flow.attachMenu(/** @type {HTMLElement} */ (node.querySelector('[data-ref="scroll"]')), () => table, () => closeDialog());
  };
  const choice = stateChoice({
    i18n: ui.i18n, snapshots,
    async onChoose(id) {
      const previous = shown;
      // Null when it was deleted in another tab meanwhile.
      const next = findSnapshot(stateManager, ui.instanceId, link, id);
      if (!next) ui.notify(t('missing'), 'info');
      else {
        shown = next;
        clear();
        const now = await load(next.lang);
        // Another state may have been chosen while the table was evaluated.
        if (shown !== next) return;
        if (!now) shown = previous;
      }
      choice.select(shown.id);
      show();
    },
  });
  if (snapshots.length > 1) content.append(choice.node);
  content.append(view);
  show();

  const rename = document.createElement('button');
  rename.type = 'button';
  rename.className = 'btn btn--secondary table-compare__rename';
  rename.textContent = t('rename');
  rename.addEventListener('click', async () => {
    const target = shown;
    const name = await askStateName({ ui, title: t('renameTitle'), confirmLabel: t('renameConfirm'), name: target.name });
    if (isGone()) return;
    if (rename.isConnected) rename.focus();
    if (name === null || name === (target.name ?? '') || refused(flow)) return;
    renameSnapshot(stateManager, ui.instanceId, link, target.id, name);
    const renamed = findSnapshot(stateManager, ui.instanceId, link, target.id);
    if (!renamed) { ui.notify(t('missing'), 'info'); return; }
    choice.relabel(renamed);
    if (shown === target) { shown = renamed; show(); }
    ui.notify(t('renamed'), 'success');
  });

  let result;
  try {
    result = await ui.dialog.form({
      title: t('title', { name: nameOf(flow) }),
      content,
      size: 'wide',
      hideConfirm: true,
      cancelLabel: ui.i18n.t('common.close'),
      // The worksheet then comes to the front, and the dialog would cover it.
      onMount: (/** @type {HTMLElement} */ _body, /** @type {{ cancel: () => void }} */ api) => { closeDialog = api.cancel; },
      ...(readOnly() ? {} : { footerStart: rename, deleteLabel: t('delete'), onDelete: () => {} }),
    });
  } finally {
    clear();
    if (!isGone()) refocus();
  }
  if (isGone() || result !== 'deleted' || refused(flow)) return;
  removeSnapshot(stateManager, ui.instanceId, link, shown.id);
  ui.notify(t('deleted', { name: nameOf(flow) }), 'success');
}
