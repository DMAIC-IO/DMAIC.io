/**
 * D.Mike — Pin a table from the table menu (table-pin/pin-flow.js)
 *
 * Asks for the whole table or a single value and for a remembered state to compare with, lets the core task check it and
 * stores the pin. The dashboard places the tile when it is drawn next.
 */
import { rejectedText } from '../async-task.js';
import { stateLabel } from '../table-snapshot/compare-texts.js';
import { listSnapshots } from '../table-snapshot/snapshots.js';
import { PINS_PATH, pinId, pinsOf, rowName, samePin, valueChoices } from './pins.js';
import { pinFields } from './pin-fields.js';

/**
 * @param {{ ui: any, descriptor: import('../table-export/descriptor.js').TableDescriptor,
 *   link: import('../table-link/linkable.js').TableLink, refocus: () => void, isGone: () => boolean }} opts
 * @returns {Promise<void>}
 */
export async function pinTable({ ui, descriptor, link, refocus, isGone }) {
  const t = (/** @type {string} */ key, /** @type {object} */ params) => ui.i18n.t(`common.tableExport.pin.${key}`, params);
  const { coreTasks, stateManager } = ui.services;
  const choices = valueChoices(descriptor);
  /** @type {import('./pins.js').ValueChoice|null} */
  let choice = null;
  /** @type {string|null} */
  let compare = null;
  const states = listSnapshots(stateManager, ui.instanceId, link).map((s) => ({ id: s.id, label: stateLabel(s, ui.i18n.getLanguage()) }));
  // Without a single value or a state to choose, only the whole table is left: nothing to ask.
  if (choices || states.length) {
    const fields = pinFields({ title: descriptor.title, choices, states, i18n: ui.i18n });
    let ok;
    try {
      ok = await ui.dialog.form({
        title: t('title'), content: fields.node, confirmLabel: t('confirm'), onConfirm: () => { choice = fields.value(); compare = fields.compare(); },
      });
    } finally {
      if (!isGone()) refocus();
    }
    if (ok !== true || isGone()) return;
  }
  const out = await coreTasks.start('pinTable', { sourceInstanceId: ui.instanceId, link, lang: ui.i18n.getLanguage(), choice, ...(compare ? { compare } : {}) });
  if (isGone()) return;
  if (out.status === 'rejected') { ui.notify(rejectedText(ui.i18n, out), 'error'); return; }
  if (out.status !== 'done') return;
  if (stateManager.isCompleted?.()) { ui.notify(ui.i18n.t('common.tableExport.readOnly'), 'info'); return; }
  const pin = JSON.parse(JSON.stringify(out.value));
  const name = pin.value ? [rowName(pin.value.row), pin.value.label].filter(Boolean).join(' · ') : descriptor.title;
  const pins = pinsOf(stateManager);
  if (Object.values(pins).some((p) => samePin(p, pin))) { ui.notify(t('exists', { name }), 'info'); return; }
  stateManager.set(PINS_PATH, { ...pins, [pinId()]: pin });
  ui.notify(t('done', { name }), 'success');
}
