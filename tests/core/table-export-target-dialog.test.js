/**
 * Target dialog of the table export (core/table-export/target-dialog.js):
 * "New worksheet" first and preselected, then "New sheet in …" per worksheet.
 * Runs against the real template, inlined like the build does.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { chooseWorksheetTarget, TARGET_DIALOG_TEMPLATE } from '../../js/core/table-export/target-dialog.js';

/** Inline the real template as `<template data-tpl>` once. */
async function ensureTemplate() {
  if (document.querySelector(`template[data-tpl="${TARGET_DIALOG_TEMPLATE}"]`)) return;
  const html = await (await fetch(new URL(`../../${TARGET_DIALOG_TEMPLATE}`, import.meta.url), { cache: 'no-cache' })).text();
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', TARGET_DIALOG_TEMPLATE);
  tpl.innerHTML = html;
  document.body.append(tpl);
}

const i18n = {
  t: (key, params) => {
    const texts = {
      'common.tableExport.target.title': 'Ins Arbeitsblatt',
      'common.tableExport.target.new.label': 'Neues Arbeitsblatt',
      'common.tableExport.target.sheet.label': 'Neues Blatt in „{name}“',
      'common.tableExport.target.confirm': 'Übernehmen',
      'modules.worksheet.name': 'Arbeitsblatt',
    };
    return (texts[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params?.[k] ?? ''));
  },
};

/**
 * A fake `dialog.form`: mounts the content into a body, calls `onMount`,
 * lets `act(body)` decide, and runs `onConfirm` on `true`.
 * @param {(body: HTMLElement) => boolean} act
 */
function fakeDialog(act) {
  const seen = { opts: null, body: null };
  return {
    seen,
    form(opts) {
      seen.opts = opts;
      const body = document.createElement('div');
      body.append(opts.content);
      seen.body = body;
      opts.onMount?.(body, { confirm() {}, cancel() {} });
      const ok = act(body);
      if (ok && opts.onConfirm && opts.onConfirm(body) === false) return Promise.resolve(false);
      return Promise.resolve(ok);
    },
  };
}

const instancesWith = (list) => ({ list: (o) => { assertDeepEqual(o, { modules: ['worksheet'] }); return list; } });
const radios = (body) => [...body.querySelectorAll('input[type="radio"][name="table-export-target"]')];

suite('table-export-target-dialog', () => {
  test('no worksheet shows only the default', async () => {
    await ensureTemplate();
    const dialog = fakeDialog(() => true);
    const out = await chooseWorksheetTarget({ dialog, instances: instancesWith([]), i18n, tableTitle: 'Statistik' });
    const rs = radios(dialog.seen.body);
    assertEqual(rs.length, 1);
    assertEqual(rs[0].value, 'new');
    assertTrue(rs[0].checked, 'default checked');
    assertDeepEqual(out, { kind: 'new' });
    assertEqual(dialog.seen.opts.title, 'Ins Arbeitsblatt');
    assertEqual(dialog.seen.opts.confirmLabel, 'Übernehmen');
  });

  test('two worksheets give three options in project order', async () => {
    await ensureTemplate();
    const dialog = fakeDialog(() => false);
    await chooseWorksheetTarget({
      dialog, i18n, tableTitle: 'Statistik',
      instances: instancesWith([{ instanceId: 'ws1', title: 'Rohdaten' }, { instanceId: 'ws2', title: '' }]),
    });
    const rs = radios(dialog.seen.body);
    assertDeepEqual(rs.map((r) => r.value), ['new', 'ws1', 'ws2']);
    const labels = rs.map((r) => r.closest('label'));
    assertDeepEqual(labels.map((l) => l.textContent.trim()), ['Neues Arbeitsblatt', 'Neues Blatt in „Rohdaten“', 'Neues Blatt in „Arbeitsblatt“']);
    assertDeepEqual(labels.map((l) => l.getAttribute('data-help-key')),
      ['common.tableExport.target.new.help', 'common.tableExport.target.sheet.help', 'common.tableExport.target.sheet.help']);
    assertEqual(rs.filter((r) => r.checked).length, 1);
  });

  test('confirm with second option returns sheet target', async () => {
    await ensureTemplate();
    const dialog = fakeDialog((body) => {
      radios(body).find((r) => r.value === 'ws2').checked = true;
      return true;
    });
    const out = await chooseWorksheetTarget({
      dialog, i18n, tableTitle: 'Statistik',
      instances: instancesWith([{ instanceId: 'ws1', title: 'A' }, { instanceId: 'ws2', title: 'B' }]),
    });
    assertDeepEqual(out, { kind: 'sheet', instanceId: 'ws2' });
  });

  test('offers only accepted worksheets', async () => {
    await ensureTemplate();
    const dialog = fakeDialog(() => false);
    await chooseWorksheetTarget({
      dialog, i18n, tableTitle: 'Statistik', accepts: (id) => id === 'ws2',
      instances: instancesWith([{ instanceId: 'ws1', title: 'A' }, { instanceId: 'ws2', title: 'B' }]),
    });
    assertDeepEqual(radios(dialog.seen.body).map((r) => r.value), ['new', 'ws2']);
  });

  test('cancel returns null', async () => {
    await ensureTemplate();
    const dialog = fakeDialog(() => false);
    const out = await chooseWorksheetTarget({ dialog, instances: instancesWith([{ instanceId: 'ws1', title: 'A' }]), i18n, tableTitle: 'S' });
    assertEqual(out, null);
  });

  test('labels are text, not HTML', async () => {
    await ensureTemplate();
    const dialog = fakeDialog(() => false);
    await chooseWorksheetTarget({ dialog, instances: instancesWith([{ instanceId: 'ws1', title: '<b>x</b>' }]), i18n, tableTitle: '<i>t</i>' });
    const body = dialog.seen.body;
    assertEqual(body.querySelector('b'), null);
    assertEqual(body.querySelector('i'), null);
    assertTrue(body.textContent.includes('Neues Blatt in „<b>x</b>“'), body.textContent);
  });
});
