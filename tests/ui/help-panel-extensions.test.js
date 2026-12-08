import { suite, test, assertEqual } from '../test-utils.js';
import { HelpPanel } from '../../js/ui/help-panel.js';

const i18n = { t: (key) => key, getLanguage: () => 'en' };

function withPanel(run) {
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
    run({ panel, container, trigger, sample });
  } finally {
    container.remove();
    trigger.remove();
  }
}

function press(element, key) {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

suite('help-panel: sidebar extensions', () => {
  test('an extension mounts once and shares mouse and keyboard navigation with built-in help', () => {
    withPanel(({ panel, container, trigger, sample }) => {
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
    withPanel(({ panel, container, trigger, sample }) => {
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
    withPanel(({ panel, container, trigger, sample }) => {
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
    withPanel(({ panel, container, trigger }) => {
      panel.openExtension('sample', trigger);
      panel.showWithTabs('Help', { helpNode: document.createTextNode('Built-in') });
      assertEqual(container.dataset.activeTab, 'help');
      assertEqual(container.querySelector('.help-panel__title').textContent, 'Help');
      assertEqual(container.querySelector('[data-pane="sample"]').hidden, true);
    });
  });
});
