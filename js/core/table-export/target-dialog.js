/**
 * Target dialog of the table export to a worksheet: "New worksheet" first
 * and preselected, then "New sheet in …" for each worksheet of the project,
 * in project order. All texts are set via textContent, never as HTML.
 */
import { cloneTemplate } from '../dom.js';

/** Key of the inlined template (js/core/table-export/target-dialog.html). */
export const TARGET_DIALOG_TEMPLATE = 'js/core/table-export/target-dialog.html';

const RADIO = 'input[type="radio"][name="table-export-target"]';

/**
 * Ask where a table goes: into a new worksheet or as a new sheet of an
 * existing one.
 * @param {{ dialog: { form: (opts: object) => Promise<true|false|'deleted'> },
 *   instances: { list: (filter: { modules: string[] }) => { instanceId: string, title?: string }[] },
 *   i18n: { t: (key: string, params?: object) => string },
 *   tableTitle: string, accepts?: (instanceId: string) => boolean,
 *   fields?: HTMLElement, title?: string, confirmLabel?: string }} args
 *   `accepts`: which worksheets are offered, by default all; `fields`: further fields of the caller, above the target
 * @returns {Promise<{ kind: 'new' } | { kind: 'sheet', instanceId: string } | null>}
 *   `null` when cancelled.
 */
export async function chooseWorksheetTarget({ dialog, instances, i18n, tableTitle, accepts = () => true, fields, title, confirmLabel }) {
  const content = document.createElement('div');
  content.append(...cloneTemplate(TARGET_DIALOG_TEMPLATE));
  if (fields) content.prepend(fields);
  const fieldset = /** @type {HTMLFieldSetElement} */ (content.querySelector('fieldset'));
  /** @type {HTMLElement} */ (fieldset.querySelector('legend')).textContent = tableTitle;
  const first = /** @type {HTMLLabelElement} */ (fieldset.querySelector('label'));
  setLabel(first, i18n.t('common.tableExport.target.new.label'));

  for (const ws of instances.list({ modules: ['worksheet'] })) {
    if (!accepts(ws.instanceId)) continue;
    const option = /** @type {HTMLLabelElement} */ (first.cloneNode(true));
    const radio = /** @type {HTMLInputElement} */ (option.querySelector(RADIO));
    radio.value = ws.instanceId;
    radio.removeAttribute('checked');
    radio.checked = false;
    option.setAttribute('data-help-key', 'common.tableExport.target.sheet.help');
    const name = ws.title || i18n.t('modules.worksheet.name');
    setLabel(option, i18n.t('common.tableExport.target.sheet.label', { name }));
    fieldset.append(option);
  }

  /** @type {{ kind: 'new' } | { kind: 'sheet', instanceId: string } | null} */
  let target = null;
  const ok = await dialog.form({
    title: title ?? i18n.t('common.tableExport.target.title'),
    content,
    confirmLabel: confirmLabel ?? i18n.t('common.tableExport.target.confirm'),
    onConfirm(/** @type {HTMLElement} */ body) {
      const checked = /** @type {HTMLInputElement|null} */ (body.querySelector(`${RADIO}:checked`));
      const value = checked?.value ?? 'new';
      target = value === 'new' ? { kind: 'new' } : { kind: 'sheet', instanceId: value };
    },
  });
  return ok === true ? target : null;
}

/** @param {HTMLElement} option @param {string} text */
function setLabel(option, text) {
  /** @type {HTMLElement} */ (option.querySelector('.table-export-target__label')).textContent = text;
}
