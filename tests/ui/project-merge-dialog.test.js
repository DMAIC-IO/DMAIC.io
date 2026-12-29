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

  async function setupComparison(moduleId, paths, deps = {}) {
    await inlineTileTemplate(DIALOG_TEMPLATE);
    const i18n = deps.i18n ?? { t: (key, params) => Object.values(params ?? {}).join(' ') || key, getLanguage: () => 'en' };
    const dialog = createDialogService({ i18n });
    const eventBus = new EventBus();
    const conflicts = paths.map(({ path, base, local, remote }, index) => ({
      id: String(index), paths: [path], base, local, remote,
    }));
    const stand = side => {
      if (moduleId === null) return conflicts[0][side];
      const result = {};
      for (const { paths: [path], ...unit } of conflicts) {
        const parent = path.slice(0, -1).reduce((object, key) => (object[key] ??= {}), result);
        parent[path.at(-1)] = unit[side];
      }
      return result;
    };
    const entry = {
      moduleId, intent: { base: { value: stand('base') }, local: stand('local') },
      remote: { value: stand('remote') }, choices: new Map(),
      result: { value: stand('remote'), conflicts, changes: [] },
    };
    const merge = {
      getConflict: () => ({ canConfirm: false, entries: new Map([['instance', entry]]) }),
      choose(_id, _entry, unit) {
        entry.choices.set(unit, 'local');
        entry.result.value = stand('local');
        eventBus.emit('project:conflict', { projectId: 'p' });
      },
    };
    const wiring = connectProjectMergeDialog({
      merge, stateManager: { getActiveProjectId: () => 'p', ...deps.stateManager }, eventBus, dialog, i18n, notify,
    });
    const panel = document.querySelector('[data-ref="project-merge"]');
    const find = (ref, index = 0) => panel.querySelectorAll(`[data-ref="${ref}"]`)[index];
    return { wiring, panel, find, refresh: () => eventBus.emit('project:conflict', { projectId: 'p' }) };
  }

  test('previews the same divergent worksheet cell and formula in both versions', async () => {
    const sheet = (cells, formula) => ({
      id: 'sheet_7', name: 'Measurements', columns: [{ id: 'length', name: 'Length' }],
      data: { rowCount: cells.length, columns: [cells] }, formulas: { length: { 1: formula } },
    });
    const fx = await setupComparison('worksheet', [{
      path: ['sheets'],
      base: [sheet(['old first', 'old second'], '=1')],
      local: [sheet(['shared first', 'local second'], '=2')],
      remote: [sheet(['shared first', 'saved second'], '=3')],
    }]);
    try {
      for (const [side, text, formula] of [
        ['local', 'local second', '=2'], ['remote', 'saved second', '=3'], ['result', 'saved second', '=3'],
      ]) {
        const preview = fx.find(`merge-${side}`).textContent;
        assertEqual(preview.includes(text), true);
        assertEqual(preview.includes(formula), true);
        assertEqual(preview.includes('shared first'), false);
      }
    } finally { fx.wiring.dispose(); }
  });

  test('shows competing worksheet headers and types at the same column position', async () => {
    const sheet = (name, type, extra = false) => ({
      id: 'sheet_7', name: 'Measurements',
      columns: [{ id: 'internal-id', name, type }, ...(extra ? [{ id: 'extra-id', name: 'Mass', type: 'numeric' }] : [])],
      data: { rowCount: 1, columns: extra ? [[3], [null]] : [[3]] }, formulas: {},
    });
    const types = { 'modules.worksheet.typeNumeric': 'Numeric', 'modules.worksheet.typeCurrency': 'Currency' };
    const i18n = { t: (key, params) => types[key] ?? (Object.values(params ?? {}).join(' ') || key),
      exists: key => Object.hasOwn(types, key), getLanguage: () => 'en' };
    for (const [local, remote, own, saved] of [
      [sheet('<Width>', 'numeric'), sheet('Height', 'numeric'), '<Width>', 'Height'],
      [sheet('Length', 'numeric', true), sheet('Length', 'numeric'), 'Mass', 'app.projectMerge.missing'],
      [sheet('Length', 'currency'), sheet('Length', 'numeric'), 'Currency', 'Numeric'],
    ]) {
      const fx = await setupComparison('worksheet', [{
        path: ['sheets'], base: [sheet('Length', 'numeric')], local: [local], remote: [remote],
      }], { i18n });
      try {
        assertEqual(fx.find('merge-local').textContent.includes(own), true);
        assertEqual(fx.find('merge-local').querySelector('width'), null);
        assertEqual(fx.find('merge-remote').textContent.includes(saved), true);
        assertEqual(fx.find('merge-result').textContent.includes(saved), true);
        fx.find('merge-use-local').click();
        assertEqual(fx.find('merge-result').textContent.includes(own), true);
        assertEqual(fx.find('merge-result').textContent.includes('internal-id'), false);
      } finally { fx.wiring.dispose(); }
    }
  });

  test('distinguishes row reordering even when worksheet cells and dimensions are identical', async () => {
    const sheet = (...rowIds) => ({
      id: 'sheet_7', name: 'Measurements', columns: [{ id: 'measure', name: 'Length', type: 'numeric' }],
      data: { rowCount: 3, columns: [[1, 1, 1]], rowIds }, formulas: {},
    });
    const i18n = { t: (key, params) => {
      if (key === 'app.projectMerge.sheetRowPosition') return `row ${params.row} from row ${params.original}`;
      return Object.values(params ?? {}).join(' ') || key;
    }, getLanguage: () => 'en' };
    const fx = await setupComparison('worksheet', [{ path: ['sheets'], base: [sheet('row-a', 'row-b', 'row-c')],
      local: [sheet('row-b', 'row-a', 'row-c')], remote: [sheet('row-c', 'row-b', 'row-a')] }], { i18n });
    try {
      assertEqual(fx.find('merge-local').textContent.includes('row 1 from row 2'), true);
      assertEqual(fx.find('merge-remote').textContent.includes('row 1 from row 3'), true);
      assertEqual(fx.find('merge-result').textContent.includes('row 1 from row 3'), true);
      assertEqual(fx.find('merge-local').textContent.includes('row-b'), false);
    } finally { fx.wiring.dispose(); }
  });

  test('summarizes an unreadable legacy worksheet base without throwing', async () => {
    const base = { id: 'sheet_7', name: 'Measurements', state: { rowCount: 1 } };
    const sheet = cell => ({ id: base.id, name: base.name, columns: [{ name: 'Width' }],
      data: { rowCount: 1, columns: [[cell]] }, formulas: {} });
    const fx = await setupComparison('worksheet', [{ path: ['sheets'], base: [base], local: [sheet(2)], remote: [sheet(3)] }]);
    try {
      assertEqual(fx.find('merge-base').textContent.includes('Measurements'), true);
      assertEqual(fx.find('merge-local').textContent.includes('Width 1 2'), true);
    } finally { fx.wiring.dispose(); }
  });

  async function mergeTranslations(language) {
    const file = new URL(`../../i18n/${language}.json`, import.meta.url);
    const dictionary = await (await fetch(file)).json();
    const lookup = key => key.split('.').reduce((value, part) => value?.[part], dictionary);
    return { getLanguage: () => language, exists: key => typeof lookup(key) === 'string',
      t: (key, params = {}) => (lookup(key) ?? key).replace(/\{(\w+)\}/g, (_, name) => params[name] ?? '') };
  }

  test('shows the same phase with each version’s actual completion percentage', async () => {
    const structure = completion => ({ projectMeta: { name: 'Project' }, phases: {},
      phaseAchievement: { measure: 99, define: completion } });
    for (const [language, phase] of [['de', 'Define'], ['en', 'Define']]) {
      const i18n = await mergeTranslations(language);
      const fx = await setupComparison(null, [{ path: ['structure'], base: structure(10),
        local: structure(20), remote: structure(40) }], { i18n });
      try {
        for (const [side, percent] of [['local', 20], ['remote', 40], ['result', 40], ['base', 10]]) {
          const preview = fx.find(`merge-${side}`).textContent;
          assertEqual(preview.includes(phase), true);
          assertEqual(preview.includes(String(percent)), true);
          assertEqual(preview.includes('99'), false);
        }
        fx.find('merge-use-local').click();
        assertEqual(fx.find('merge-result').textContent.includes('20'), true);
      } finally { fx.wiring.dispose(); }
    }
  });

  test('shows the same worksheet column and format property with each version’s value', async () => {
    const sheet = decimals => ({ id: 'sheet_7', name: 'Measurements',
      columns: [{ id: 'width', name: 'Width', type: 'numeric', format: { decimals, currencySymbol: '<unrelated>' } }],
      data: { rowCount: 1, columns: [[99]] }, formulas: {} });
    for (const [language, label] of [['de', 'Dezimalstellen'], ['en', 'Decimal places']]) {
      const i18n = await mergeTranslations(language);
      const fx = await setupComparison('worksheet', [{ path: ['sheets'], base: [sheet(0)],
        local: [sheet(2)], remote: [sheet(4)] }], { i18n });
      try {
        for (const [side, decimals] of [['local', 2], ['remote', 4], ['result', 4], ['base', 0]]) {
          const preview = fx.find(`merge-${side}`).textContent;
          assertEqual(preview.includes('Width'), true);
          assertEqual(preview.includes(`${label} → ${decimals}`), true);
          assertEqual(preview.includes('<unrelated>'), false);
        }
      } finally { fx.wiring.dispose(); }
    }
  });

  test('shows the changed property of a same-named list entry as text', async () => {
    const list = threshold => [{ name: 'Reading', settings: { threshold, untouched: 'not part of conflict' } }];
    const fx = await setupComparison('fixture', [{
      path: ['readings'], base: list('old'), local: list('<b>own</b>'), remote: list('saved'),
    }]);
    try {
      assertEqual(fx.find('merge-local').textContent.includes('<b>own</b>'), true);
      assertEqual(fx.find('merge-remote').textContent.includes('saved'), true);
      assertEqual(fx.find('merge-local').textContent.includes('Reading'), true);
      assertEqual(fx.find('merge-local').textContent.includes('not part of conflict'), false);
      assertEqual(fx.find('merge-local').querySelector('b'), null);
    } finally { fx.wiring.dispose(); }
  });

  test('uses the localized label for each nested project charter date', async () => {
    for (const [language, expected] of [['de', 'Projektstart / Geplantes Ende'], ['en', 'Project start / Planned end']]) {
      const file = new URL(`../../js/modules/project-charter/resources/i18n/ui.${language}.json`, import.meta.url);
      const translations = await (await fetch(file)).json();
      const keyOf = key => key.replace('modules.project-charter.', '');
      const i18n = { t: key => translations[keyOf(key)] ?? key,
        exists: key => Object.hasOwn(translations, keyOf(key)), getLanguage: () => language };
      const fx = await setupComparison('project-charter', ['startDate', 'endDate'].map(field => ({
        path: ['header', field], base: '', local: '2027-01-02', remote: '2027-01-03',
      })), { i18n });
      try {
        assertEqual([...fx.panel.querySelectorAll('th[scope="rowgroup"]')].map(node => node.textContent).join(' / '),
          expected);
      } finally { fx.wiring.dispose(); }
    }
  });

  test('preserves scroll position and keeps the selected unit visible across renders', async () => {
    const style = document.createElement('style');
    style.textContent = '.project-merge__comparison { height: 190px; overflow: auto; } .project-merge__table td { height: 36px; }';
    document.head.append(style);
    const fx = await setupComparison('fixture', Array.from({ length: 20 }, (_, n) => ({
      path: [`field${n}`], base: 'base', local: 'local', remote: 'remote',
    })));
    try {
      fx.find('merge-use-local', 14).focus();
      const groups = () => fx.panel.querySelector('.project-merge__comparison');
      const scroll = groups().scrollTop;
      assertEqual(scroll > 0, true);
      fx.find('merge-use-local', 14).click();
      assertEqual(groups().scrollTop, scroll);
      assertEqual(document.activeElement, fx.find('merge-use-local', 14));
      fx.refresh();
      assertEqual(groups().scrollTop, scroll);
      const viewport = groups().getBoundingClientRect();
      const target = document.activeElement.getBoundingClientRect();
      assertEqual(target.top >= viewport.top && target.bottom <= viewport.bottom, true);
    } finally { fx.wiring.dispose(); style.remove(); }
  });

  test('announces export success, incomplete backup and failure inside the modal', async () => {
    let outcome = 'success';
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = () => {};
    const fx = await setupComparison('fixture', [], { stateManager: {
      async exportAllJSON() { if (outcome === 'failure') throw new Error('test export failure'); return '{}'; },
      isExportIncomplete: () => outcome === 'incomplete',
    } });
    try {
      for (const [next, message] of [
        ['success', 'app.projectMerge.exported'], ['incomplete', 'app.storage.exportIncomplete'], ['failure', 'common.exportFailed'],
      ]) {
        outcome = next;
        fx.find('merge-export').click();
        await Promise.resolve();
        const status = fx.find('merge-export-status');
        assertEqual(status?.textContent, message);
        assertEqual(status.getAttribute('role'), 'status');
        fx.refresh();
        assertEqual(fx.find('merge-export-status'), status);
      }
    } finally { fx.wiring.dispose(); HTMLAnchorElement.prototype.click = originalClick; }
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
