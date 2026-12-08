import { suite, test, assertEqual } from '../test-utils.js';
import { EventBus } from '../../js/core/event-bus.js';
import { I18n } from '../../js/core/i18n.js';
import { initModuleHelp } from '../../js/frame/header/module-help.js';
import { initHeaderCoordinator } from '../../js/frame/header/overlay-menu.js';
import { HelpPanel } from '../../js/ui/help-panel.js';

const i18n = new I18n('en');

async function withPanel(run) {
  const container = document.createElement('div');
  const trigger = document.createElement('button');
  const sample = { available: true, label: 'Sample', mounts: 0, shows: 0, refreshes: 0 };
  document.body.append(container, trigger);
  try {
    const panel = new HelpPanel(container, i18n, [{
      id: 'sample',
      label: () => sample.label,
      available: () => sample.available,
      mount(pane) {
        sample.mounts++;
        pane.textContent = 'sample content';
        return {
          show() { sample.shows++; },
          refresh() { pane.textContent = `refresh ${++sample.refreshes}`; },
        };
      },
    }]);
    panel.render();
    await run({ panel, container, trigger, sample });
  } finally {
    container.remove();
    trigger.remove();
  }
}

function press(element, key) {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function withWiredHelp(run, { examplesRegistry, glossaryRegistry } = {}) {
  return withPanel(async ({ panel, container, trigger, sample }) => {
    container.id = 'help-panel';
    const helpButton = document.createElement('button');
    helpButton.id = 'module-help-btn';
    // The real Help controller prewarms an unrelated dialog. Give it a
    // minimal inline template and an isolated host, as in the built app.
    const dialogs = document.createElement('div');
    dialogs.id = 'app-dialogs';
    const template = document.createElement('template');
    template.dataset.tpl = 'js/dialogs/scenario-confirm/scenario-confirm.html';
    template.content.append(document.createElement('div'));
    document.body.prepend(dialogs, template, helpButton);
    try {
      const eventBus = new EventBus();
      const loaded = Promise.withResolvers();
      const started = Promise.withResolvers();
      const instance = {
        references() {
          started.resolve();
          return loaded.promise;
        },
      };
      let info = { moduleId: 'module-under-test', instanceId: 'default-instance', instance };
      let projectId = 'project-a';
      initHeaderCoordinator({ eventBus }, { helpPanel: panel });
      initModuleHelp({
        i18n, eventBus, examplesRegistry, glossaryRegistry,
        stateManager: { getActiveProjectId: () => projectId },
      }, {
        helpPanel: panel,
        workspace: { getActiveModuleInfo: () => info },
      });
      await run({
        panel, container, trigger, sample, eventBus, helpButton, loaded, started,
        setInfo(value) { info = value; },
        setProject(value) { projectId = value; },
      });
    } finally {
      helpButton.remove();
      template.remove();
      dialogs.remove();
    }
  });
}

// Let the already-resolved references and the help population microtasks finish.
const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0));

function moduleInfo(moduleId, methods = {}) {
  return {
    moduleId, instanceId: `instance-${moduleId}`,
    instance: {
      help: async () => ({ sections: { introduction: { en: { title: `Handbook ${moduleId}` } } } }),
      loadExample: async () => {},
      ...methods,
    },
  };
}

function examplesForModules(load) {
  return {
    hasExamples: () => true,
    getForModule: async (id) => [{ id: `example-${id}`, title: { en: `Example ${id}` } }],
    getScenariosForExample: () => [],
    load,
  };
}

suite('help-panel: sidebar extensions', () => {
  test('an extension mounts once and shares mouse and keyboard navigation with built-in help', () => {
    return withPanel(({ panel, container, trigger, sample }) => {
      panel.show('Help', document.createTextNode('Built-in'));
      panel.openExtension('sample', trigger);
      const tab = container.querySelector('[data-tab="sample"]');
      const helpTab = container.querySelector('[data-tab="help"]');
      const pane = container.querySelector('[data-pane="sample"]');
      const title = container.querySelector('.help-panel__title');
      assertEqual(tab.getAttribute('aria-selected'), 'true');
      assertEqual(document.activeElement, tab);
      assertEqual(tab.getAttribute('aria-controls'), pane.id);
      assertEqual(pane.getAttribute('aria-labelledby'), tab.id);
      assertEqual(pane.hidden, false);
      assertEqual(pane.textContent, 'sample content');
      assertEqual(title.textContent, 'Sample');

      press(tab, 'ArrowLeft');
      assertEqual(document.activeElement, helpTab);
      assertEqual(pane.hidden, true);
      assertEqual(title.textContent, 'Help');
      press(helpTab, 'End');
      assertEqual(document.activeElement, tab);
      press(tab, 'Home');
      assertEqual(document.activeElement, helpTab);
      tab.click();
      assertEqual(container.dataset.activeTab, 'sample');
      assertEqual(sample.mounts, 1);
      assertEqual(sample.shows, 3);

      tab.focus();
      press(tab, 'Escape');
      assertEqual(panel.isVisible(), false);
      assertEqual(document.activeElement, trigger);
    });
  });

  test('an unavailable extension does not open and the only available tab remains focusable', () => {
    return withPanel(({ panel, container, trigger, sample }) => {
      sample.available = false;
      panel.openExtension('sample', trigger);
      assertEqual(panel.isVisible(), false);

      sample.available = true;
      panel.openExtension('sample', trigger);
      const tab = container.querySelector('[data-tab="sample"]');
      assertEqual(container.querySelector('.help-panel__tabs').style.display, '');
      assertEqual(document.activeElement, tab);
      container.querySelector('#help-close-btn').click();
      assertEqual(panel.isVisible(), false);
      assertEqual(document.activeElement, trigger);
    });
  });

  test('refresh updates the active extension label and its existing pane', () => {
    return withPanel(({ panel, container, trigger, sample }) => {
      panel.openExtension('sample', trigger);
      const pane = container.querySelector('[data-pane="sample"]');
      sample.label = 'Translated';
      panel.refreshExtensions();
      assertEqual(container.querySelector('[data-tab="sample"]').textContent, 'Translated');
      assertEqual(container.querySelector('.help-panel__title').textContent, 'Translated');
      assertEqual(pane.textContent, 'refresh 1');
      assertEqual(sample.mounts, 1);
    });
  });

  test('opening built-in help explicitly takes over the visible extension', () => {
    return withPanel(({ panel, container, trigger }) => {
      panel.openExtension('sample', trigger);
      panel.showWithTabs('Help', { helpNode: document.createTextNode('Built-in') });
      assertEqual(container.dataset.activeTab, 'help');
      assertEqual(container.querySelector('.help-panel__title').textContent, 'Help');
      assertEqual(container.querySelector('[data-pane="sample"]').hidden, true);
    });
  });

  test('the tab-strip extension wins over delayed references and a later Help click still opens Help', () => {
    return withWiredHelp(async ({ panel, container, eventBus, helpButton, loaded, started }) => {
      panel.show('Previous module', document.createTextNode('Built-in'));
      eventBus.emit('module:activated', { instanceId: 'next-instance' });
      await started.promise;
      assertEqual(panel.isBusy(), true);

      container.querySelector('[data-tab="sample"]').click();
      loaded.resolve([]);
      await nextTurn();

      assertEqual(container.dataset.activeTab, 'sample');
      assertEqual(container.querySelector('[data-pane="sample"]').hidden, false);
      assertEqual(panel.isBusy(), false);

      helpButton.click();
      await nextTurn();
      assertEqual(container.dataset.activeTab, 'help');
      assertEqual(container.querySelector('.help-panel__title').textContent, 'modules.module-under-test.name');
    });
  });

  test('activating a contribution clears stale loading synchronously before module deactivation', () => {
    return withWiredHelp(async ({ panel, container, trigger, eventBus, helpButton, loaded, started }) => {
      helpButton.click();
      await started.promise;
      assertEqual(panel.isBusy(), true);

      panel.openExtension('sample', trigger);
      const busyAfterOpen = panel.isBusy();
      eventBus.emit('module:deactivated', { phase: 'extras' });
      loaded.resolve([]);
      await nextTurn();

      assertEqual(panel.isVisible(), true);
      assertEqual(container.dataset.activeTab, 'sample');
      assertEqual(busyAfterOpen, false);
    });
  });

  test('only an available contribution claims the shared overlay', () => {
    return withWiredHelp(({ panel, trigger, sample, eventBus }) => {
      let overlay = 'dashboard';
      eventBus.on('overlay:opened', (id) => { overlay = id; });
      sample.available = false;
      panel.openExtension('sample', trigger);
      assertEqual(overlay, 'dashboard');
      sample.available = true;
      panel.openExtension('sample', trigger);
      assertEqual(overlay, 'help-panel');
    });
  });

  test('the first contribution open prepares built-in tabs for the active module without moving focus', () => {
    return withWiredHelp(async ({ panel, container, trigger, setInfo }) => {
      setInfo(moduleInfo('alpha'));
      panel.openExtension('sample', trigger);
      await nextTurn();

      const sampleTab = container.querySelector('[data-tab="sample"]');
      assertEqual(document.activeElement, sampleTab);
      assertEqual(container.dataset.activeTab, 'sample');
      for (const id of ['help', 'examples', 'glossary']) {
        assertEqual(container.querySelector(`[data-tab="${id}"]`).style.display, '');
      }
      assertEqual(container.querySelector('[data-pane="help"] h3')?.textContent, 'Handbook alpha');
      assertEqual(container.querySelector('[data-pane="examples"] [data-example-id]')?.dataset.exampleId, 'example-alpha');
    }, {
      examplesRegistry: examplesForModules(),
      glossaryRegistry: { getForModule: () => [], get: async () => null },
    });
  });

  test('switching modules with a contribution selected replaces built-in context without selecting it', () => {
    return withWiredHelp(async ({ panel, container, trigger, helpButton, eventBus, setInfo }) => {
      setInfo(moduleInfo('alpha'));
      helpButton.click();
      await nextTurn();
      const betaReferences = Promise.withResolvers();

      panel.openExtension('sample', trigger);
      setInfo(moduleInfo('beta', { references: () => betaReferences.promise }));
      eventBus.emit('module:activated', { instanceId: 'instance-beta' });
      assertEqual(container.querySelector('[data-example-id="example-alpha"]'), null, 'old examples are removed during loading');
      assertEqual(container.querySelector('[data-pane="help"] h3'), null, 'the old handbook is removed during loading');
      assertEqual(container.dataset.activeTab, 'sample');
      betaReferences.resolve([]);
      await nextTurn();

      const sampleTab = container.querySelector('[data-tab="sample"]');
      assertEqual(document.activeElement, sampleTab);
      press(sampleTab, 'ArrowRight');
      assertEqual(container.dataset.activeTab, 'help');
      assertEqual(container.querySelector('.help-panel__title').textContent, 'modules.beta.name');
      assertEqual(container.querySelector('[data-pane="help"] h3')?.textContent, 'Handbook beta');
      assertEqual(container.querySelector('[data-pane="examples"] [data-example-id]')?.dataset.exampleId, 'example-beta');
    }, { examplesRegistry: examplesForModules() });
  });

  test('a stale example row cannot load into a different current module before the refresh event', () => {
    const fetched = [];
    return withWiredHelp(async ({ container, helpButton, setInfo }) => {
      setInfo(moduleInfo('alpha'));
      helpButton.click();
      await nextTurn();

      const oldRow = container.querySelector('[data-example-id="example-alpha"]');
      setInfo(moduleInfo('beta'));
      oldRow.click();
      await nextTurn();
      assertEqual(fetched.length, 0);
    }, { examplesRegistry: examplesForModules(async id => { fetched.push(id); return {}; }) });
  });

  test('project rehydration and deactivation update built-ins without closing a contribution', () => {
    return withWiredHelp(async ({ panel, container, trigger, eventBus, setInfo, setProject }) => {
      setInfo(moduleInfo('alpha'));
      panel.openExtension('sample', trigger);
      await nextTurn();

      setProject('project-b');
      setInfo(moduleInfo('beta'));
      eventBus.emit('project:rehydrated', { projectId: 'project-b' });
      await nextTurn();
      assertEqual(container.dataset.activeTab, 'sample');
      assertEqual(container.querySelector('[data-pane="help"] h3')?.textContent, 'Handbook beta');

      setInfo(null);
      eventBus.emit('module:deactivated', { phase: 'extras' });
      assertEqual(panel.isVisible(), true);
      assertEqual(container.dataset.activeTab, 'sample');
      assertEqual(container.querySelector('[data-pane="help"]').textContent, 'moduleHelp.noActiveModule');
      assertEqual(container.querySelector('[data-example-id]'), null);
    }, { examplesRegistry: examplesForModules() });
  });

  test('delayed built-in refresh cannot reopen the panel after switching overlays', () => {
    return withWiredHelp(async ({ panel, trigger, eventBus, helpButton, loaded, started }) => {
      panel.openExtension('sample', trigger);
      await started.promise;
      eventBus.emit('overlay:opened', 'dashboard');
      loaded.resolve([]);
      await nextTurn();
      assertEqual(panel.isVisible(), false);

      helpButton.click();
      await nextTurn();
      assertEqual(panel.isVisible(), true);
      assertEqual(panel.getActiveTab(), 'help');
    });
  });

  for (const change of ['module', 'project']) {
    test(`an in-flight example is not applied after changing the ${change}`, () => {
      const payload = Promise.withResolvers();
      const requested = Promise.withResolvers();
      const applied = [];
      return withWiredHelp(async ({ container, helpButton, setInfo, setProject }) => {
        setInfo(moduleInfo('alpha', { loadExample: async () => applied.push('alpha') }));
        helpButton.click();
        await nextTurn();
        container.querySelector('[data-example-id="example-alpha"]').click();
        await requested.promise;

        if (change === 'module') setInfo(moduleInfo('beta'));
        else setProject('project-b');
        payload.resolve({});
        await nextTurn();
        assertEqual(applied.length, 0);
      }, { examplesRegistry: examplesForModules(() => { requested.resolve(); return payload.promise; }) });
    });
  }
});
