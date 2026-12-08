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

function withWiredHelp(run) {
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
      initHeaderCoordinator({ eventBus }, { helpPanel: panel });
      initModuleHelp({ i18n, eventBus }, {
        helpPanel: panel,
        workspace: { getActiveModuleInfo: () => ({ moduleId: 'module-under-test', instance }) },
      });
      await run({ panel, container, trigger, sample, eventBus, helpButton, loaded, started });
    } finally {
      helpButton.remove();
      template.remove();
      dialogs.remove();
    }
  });
}

// Let the already-resolved references and the help population microtasks finish.
const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0));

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
});
