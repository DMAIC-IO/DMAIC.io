import { suite, test, assertEqual } from '../test-utils.js';
import { inlineTileTemplate } from '../modules/tile-test-utils.js';
import { notify } from '../../js/core/notify.js';
import { EventBus } from '../../js/core/event-bus.js';
import { createDialogService, DIALOG_TEMPLATE } from '../../js/ui/dialog/dialog.js';
import { connectProjectMergeDialog } from '../../js/ui/project-merge-dialog.js';

suite('project merge dialog', () => {
  test('restores focus to a persistent notice and isolates project switches and a failed save', async () => {
    await inlineTileTemplate(DIALOG_TEMPLATE);
    const i18n = { t: key => key, getLanguage: () => 'de' };
    const dialog = createDialogService({ i18n });
    const eventBus = new EventBus();
    const background = document.createElement('button');
    const toasts = document.createElement('div');
    toasts.id = 'toast-container';
    document.body.append(background, toasts);
    let active = 'p';
    const conflict = { canConfirm: true, saving: false, error: null, entries: new Map() };
    const removal = { deleted: true, canConfirm: false, saving: false, entries: new Map([
      ['gone', { moduleId: 'worksheet', deleted: true, intent: { local: { sheets: [] } }, result: null }],
    ]) };
    const conflicts = new Map([['p', conflict], ['q', removal]]);
    const publish = (projectId = active) => eventBus.emit('project:conflict', { projectId });
    const merge = {
      getConflict: id => conflicts.get(id),
      async confirm(id) {
        if (conflict.error) conflicts.delete(id);
        else conflict.error = 'unavailable';
        publish(id);
      },
      async discard(id) { conflicts.delete(id); publish(id); },
    };
    const wiring = connectProjectMergeDialog({
      merge, stateManager: { getActiveProjectId: () => active }, eventBus, dialog, i18n, notify,
    });
    const find = name => document.querySelector(`[data-ref="${name}"]`);
    const escape = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    try {
      assertEqual(background.inert, true);
      background.focus();
      assertEqual(document.activeElement, find('merge-overview'));
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      assertEqual(document.activeElement.closest('[role="dialog"]') !== null, true);
      publish('q');
      assertEqual(find('project-merge').querySelectorAll('table').length, 0);
      escape();
      assertEqual(background.inert, false);
      assertEqual(document.activeElement, find('merge-reopen'));
      active = 'q';
      eventBus.emit('project:active-changed', { projectId: active });
      assertEqual(find('merge-overview').textContent, 'app.projectMerge.removedProject');
      assertEqual(find('merge-remote').textContent, 'app.projectMerge.removedInstance');
      assertEqual(find('merge-confirm').disabled, true);
      find('merge-discard').click();
      assertEqual(conflicts.has('q'), true);
      find('merge-cancel-discard').click();
      assertEqual(conflicts.has('q'), true);
      active = 'p';
      eventBus.emit('project:active-changed', { projectId: active });
      find('merge-confirm').click();
      await Promise.resolve();
      assertEqual(find('merge-confirm').textContent, 'app.projectMerge.retry');
      assertEqual(find('project-merge').textContent.includes('app.projectMerge.errors.unavailable'), true);
      find('merge-confirm').click();
      await Promise.resolve();
      assertEqual(find('project-merge'), null);
    } finally {
      wiring.dispose();
      background.remove();
      toasts.remove();
    }
  });

  test('uses the worksheet ID to display a bounded preview and its chosen result', async () => {
    await inlineTileTemplate(DIALOG_TEMPLATE);
    const i18n = { t: (key, params) => Object.values(params ?? {}).join(' ') || key, getLanguage: () => 'en' };
    const dialog = createDialogService({ i18n });
    const eventBus = new EventBus();
    const sheet = values => ({ id: 'sheet_7', name: 'Measurements', columns: [{ name: 'Length' }],
      data: { rowCount: values.length, columns: [values] }, formulas: {} });
    const base = sheet(['before', 'other cell']);
    const local = sheet(['own value', 'other cell']);
    const remote = sheet(['saved value', 'other cell']);
    const unit = { id: 'sheet', paths: [['sheets', 'sheet_7']], base, local, remote };
    const result = { conflicts: [unit], changes: [], value: { sheets: [local] } };
    const entries = new Map([['data', {
      moduleId: 'worksheet', intent: { base: { value: { sheets: [base] } }, local: { sheets: [local] } },
      remote: { value: { sheets: [remote] } }, choices: new Map([['sheet', 'local']]), result,
    }]]);
    const wiring = connectProjectMergeDialog({
      merge: { getConflict: () => ({ canConfirm: true, entries }) },
      stateManager: { getActiveProjectId: () => 'p' }, eventBus, dialog, i18n, notify: () => {},
    });
    try {
      const value = ref => document.querySelector(`[data-ref="${ref}"]`).textContent;
      assertEqual(value('merge-local').includes('own value'), true);
      assertEqual(value('merge-result').includes('own value'), true);
      assertEqual(value('merge-remote').includes('saved value'), true);
      assertEqual(value('merge-remote').includes('other cell'), false);
      assertEqual(value('merge-remote').includes('sheet_7'), false);
    } finally { wiring.dispose(); }
  });

  test('opens immediately, previews the choice and pauses until reopened', async () => {
    await inlineTileTemplate(DIALOG_TEMPLATE);
    const i18n = { t: key => key, getLanguage: () => 'en' };
    const dialog = createDialogService({ i18n });
    const eventBus = new EventBus();
    const unit = { id: 'value', paths: [['label']], base: 'Original', local: '<Own>', remote: 'Other' };
    const entry = {
      moduleId: 'worksheet', intent: { base: { value: { label: 'Original' } }, local: { label: '<Own>' } },
      remote: { value: { label: 'Other' } }, choices: new Map(),
      result: { value: { label: 'Other' }, conflicts: [unit], changes: [] },
    };
    const conflict = { canConfirm: false, saving: false, entries: new Map([['first', entry]]) };
    const publish = () => eventBus.emit('project:conflict', { projectId: 'p' });
    const merge = {
      getConflict: () => conflict,
      choose(_projectId, _entryId, unitId, side) {
        entry.choices.set(unitId, side);
        entry.result.value.label = unit[side];
        conflict.canConfirm = true;
        publish();
      },
    };
    const wiring = connectProjectMergeDialog({
      merge, stateManager: { getActiveProjectId: () => 'p' }, eventBus, dialog, i18n, notify: () => {},
    });
    const panel = () => document.querySelector('[data-ref="project-merge"]');
    try {
      publish();
      const original = panel();
      assertEqual(original.querySelectorAll('th[scope="col"]').length, 3);
      assertEqual(original.querySelector('[data-ref="merge-confirm"]').disabled, true);
      const choice = original.querySelector('[data-ref="merge-use-local"]');
      choice.focus();
      choice.click();
      assertEqual(conflict.canConfirm, true);
      assertEqual(original.querySelector('[data-ref="merge-result"]').textContent.includes('<Own>'), true);
      assertEqual(document.activeElement.dataset.ref, 'merge-use-local');
      conflict.entries.set('second', entry);
      publish();
      assertEqual(panel(), original);
      assertEqual(panel().querySelectorAll('th[scope="col"]').length, 6);
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      assertEqual(panel(), null);
      publish();
      assertEqual(panel(), null);
      wiring.reopen('p');
      assertEqual(panel().querySelector('[data-ref="merge-confirm"]').disabled, false);
    } finally {
      wiring.dispose();
    }
  });
});
