/**
 * D.Mike — Remember and compare from the table menu (table-snapshot/snapshot-flow.js)
 */
import { rejectedText } from '../async-task.js';
import { compareView, dateText } from './compare-view.js';
import { createSnapshot, findSnapshot, removeSnapshot, storeSnapshot } from './snapshots.js';

/**
 * @typedef {{ ui: any, title: string, link: import('../table-link/linkable.js').TableLink, readOnly: () => boolean,
 *   refocus: () => void, isGone: () => boolean }} SnapshotFlow
 */

/** @param {SnapshotFlow} flow @returns {(key: string, params?: object) => string} */
const texts = ({ ui }) => (key, params) => ui.i18n.t(`common.tableExport.snapshot.${key}`, params);

/** @param {SnapshotFlow} flow @returns {string} */
const nameOf = ({ title, link }) => [title, link.suffix].filter(Boolean).join(' – ');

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
 * The text of the menu item.
 * @param {any} ui
 * @param {import('../table-link/linkable.js').TableLink} link
 * @returns {{ text: string, stored: boolean }}
 */
export function snapshotItem(ui, link) {
  const snapshot = findSnapshot(ui.services?.stateManager, ui.instanceId, link);
  const key = (/** @type {string} */ k) => `common.tableExport.snapshot.${k}`;
  return snapshot
    ? { text: ui.i18n.t(key('compare'), { date: dateText(snapshot.date, ui.i18n.getLanguage()) }), stored: true }
    : { text: ui.i18n.t(key('remember')), stored: false };
}

/**
 * Remember the table as it is now, instead of an earlier state.
 * @param {SnapshotFlow} flow
 * @returns {Promise<void>}
 */
export async function rememberTable(flow) {
  const { ui, link, readOnly } = flow;
  const t = texts(flow);
  const lang = ui.i18n.getLanguage();
  const descriptor = await tableNow(flow, lang);
  if (!descriptor) return;
  const { stateManager } = ui.services;
  if (readOnly()) { ui.notify(ui.i18n.t('common.tableExport.readOnly'), 'info'); return; }
  // A plain copy: the value of a task is reactive.
  const snapshot = createSnapshot({ link, lang, date: new Date().toISOString(), descriptor: JSON.parse(JSON.stringify(descriptor)) });
  const result = storeSnapshot(stateManager, ui.instanceId, snapshot);
  if (result === 'stored') ui.notify(t('done', { name: nameOf(flow) }), 'success');
  else if (result === 'tooLarge') ui.notify(t('tooLarge'), 'error');
}

/**
 * Show what has changed since the remembered state; replace or delete it there.
 * @param {SnapshotFlow} flow
 * @returns {Promise<void>}
 */
export async function compareTable(flow) {
  const { ui, link, readOnly, refocus, isGone } = flow;
  const t = texts(flow);
  const { stateManager } = ui.services;
  const snapshot = findSnapshot(stateManager, ui.instanceId, link);
  if (!snapshot) return;
  const now = await tableNow(flow, snapshot.lang);
  if (!now) return;

  const locked = readOnly();
  let replace = false;
  /** @type {() => void} */
  let closeDialog = () => {};
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn--secondary table-compare__replace';
  button.textContent = t('replace');
  button.addEventListener('click', async () => {
    replace = await ui.dialog.confirm({ message: t('replaceAsk', { date: dateText(snapshot.date, ui.i18n.getLanguage(), true) }), confirmLabel: t('replace') });
    if (replace) closeDialog();
  });

  let result;
  try {
    result = await ui.dialog.form({
      title: t('title', { name: nameOf(flow) }),
      content: compareView({ snapshot, now, i18n: ui.i18n }),
      size: 'wide',
      hideConfirm: true,
      cancelLabel: ui.i18n.t('common.close'),
      onMount: (/** @type {HTMLElement} */ _body, /** @type {{ cancel: () => void }} */ api) => { closeDialog = api.cancel; },
      ...(locked ? {} : { footerStart: button, deleteLabel: t('delete'), onDelete: () => {} }),
    });
  } finally {
    if (!isGone()) refocus();
  }
  if (isGone()) return;
  if (replace) { await rememberTable(flow); return; }
  if (result !== 'deleted') return;
  if (readOnly()) { ui.notify(ui.i18n.t('common.tableExport.readOnly'), 'info'); return; }
  removeSnapshot(stateManager, ui.instanceId, link);
  ui.notify(t('deleted', { name: nameOf(flow) }), 'success');
}
