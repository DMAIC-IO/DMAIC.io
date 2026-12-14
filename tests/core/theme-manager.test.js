/** Tests for js/core/theme-manager.js — following the system theme. */
import { suite, test, assertDeepEqual } from '../test-utils.js';
import { EventBus } from '../../js/core/event-bus.js';
import { ThemeManager } from '../../js/core/theme-manager.js';

/** Runs `fn` with a fake system theme; its argument switches it. */
function withSystemTheme(fn) {
  const had = { window: globalThis.window, document: globalThis.document };
  let listener = null;
  const media = { matches: false, addEventListener: (_type, l) => { listener = l; } };
  const realMatch = had.window?.matchMedia;
  const realTheme = had.document?.documentElement.dataset.theme;
  if (had.window) had.window.matchMedia = () => media;
  else globalThis.window = { matchMedia: () => media };
  if (!had.document) globalThis.document = { documentElement: { dataset: {} } };
  try {
    fn((dark) => { media.matches = dark; listener({ matches: dark }); });
  } finally {
    if (had.window) had.window.matchMedia = realMatch; else delete globalThis.window;
    if (!had.document) delete globalThis.document;
    else if (realTheme === undefined) delete had.document.documentElement.dataset.theme;
    else had.document.documentElement.dataset.theme = realTheme;
  }
}

/** A started manager; `seen` collects the `theme:changed` payloads. */
function start(saved) {
  const bus = new EventBus();
  const seen = [];
  const stored = [];
  bus.on('theme:changed', (e) => seen.push(e));
  const manager = new ThemeManager({ get: () => saved, set: (k, v) => stored.push([k, v]) }, bus);
  manager.init();
  return { manager, seen, stored };
}

suite('ThemeManager — system theme', () => {
  test('a change of the system theme emits theme:changed', () => {
    withSystemTheme((change) => {
      const { manager, seen } = start(undefined);
      assertDeepEqual(seen, [], 'nothing on init');
      change(true);
      assertDeepEqual(seen, [{ theme: 'dark' }]);
      assertDeepEqual(manager.getTheme(), 'dark');
    });
  });

  test('with a theme of the user the system theme is ignored', () => {
    withSystemTheme((change) => {
      const { manager, seen } = start('light');
      change(true);
      assertDeepEqual(seen, []);
      assertDeepEqual(manager.getTheme(), 'light');
    });
  });

  test('no saved theme (null): starts with the system theme and follows it', () => {
    withSystemTheme((change) => {
      const { manager, seen } = start(null);
      assertDeepEqual(manager.getTheme(), 'light');
      change(true);
      assertDeepEqual(seen, [{ theme: 'dark' }]);
      assertDeepEqual(manager.getTheme(), 'dark');
    });
  });

  test('after setTheme the system theme is ignored', () => {
    withSystemTheme((change) => {
      const { manager, seen } = start(null);
      manager.setTheme('light');
      change(true);
      assertDeepEqual(seen, [{ theme: 'light' }]);
      assertDeepEqual(manager.getTheme(), 'light');
    });
  });
});

suite('ThemeManager — choice "System"', () => {
  test('getPreference: system without a saved theme, else the saved theme', () => {
    withSystemTheme(() => {
      assertDeepEqual(start(null).manager.getPreference(), 'system');
      assertDeepEqual(start(undefined).manager.getPreference(), 'system');
      assertDeepEqual(start('dark').manager.getPreference(), 'dark');
      const { manager } = start(null);
      manager.setTheme('light');
      assertDeepEqual(manager.getPreference(), 'light');
    });
  });

  test('followSystem stores null, applies the system theme and emits', () => {
    withSystemTheme((change) => {
      const { manager, seen, stored } = start('light');
      change(true);                     // ignored: light is the user's choice
      assertDeepEqual(manager.getTheme(), 'light');
      manager.followSystem();
      assertDeepEqual(stored, [['settings.theme', null]]);
      assertDeepEqual(manager.getTheme(), 'dark');
      assertDeepEqual(seen, [{ theme: 'dark' }]);
      assertDeepEqual(manager.getPreference(), 'system');
    });
  });

  test('after followSystem a change of the system theme is followed again', () => {
    withSystemTheme((change) => {
      const { manager, seen } = start('dark');
      manager.followSystem();
      change(true);
      change(false);
      assertDeepEqual(manager.getTheme(), 'light');
      assertDeepEqual(seen, [{ theme: 'light' }, { theme: 'dark' }, { theme: 'light' }]);
    });
  });
});
