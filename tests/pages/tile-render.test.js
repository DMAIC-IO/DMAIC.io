import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { renderTileSafely, disposeTile, tileSource } from '../../js/pages/dashboard/tile-render.js';

import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { defineWidget, text } from '../../js/core/model.js';

const i18n = { t: (k) => k, getLanguage: () => 'en' };

function silenced(fn) {
  return async () => {
    const original = console.error;
    console.error = () => {};
    try { await fn(); } finally { console.error = original; }
  };
}

/** Inline (or replace) a test template under `key`, like the build does for js/**\/*.html. */
function inline(key, html) {
  let tpl = document.querySelector(`template[data-tpl="${key}"]`);
  if (!tpl) {
    tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', key);
    document.head.append(tpl);
  }
  tpl.innerHTML = html;
}

inline('test/scope.html', '<p class="a" x-text="vm.title"></p><ul><template x-for="item in vm.items"><li x-text="item"></li></template></ul>');
inline('test/blank.html', '<div class="w">\n  <span x-text="vm.a"></span>\n  <span> </span>\n  <template x-if="vm.on">\n    <b>on</b>\n  </template>\n</div>\n');
inline('test/slot.html', '<template x-if="vm.on"><div data-tile-slot="chart"></div></template>');

const scopeTile = (vm) => ({ template: 'test/scope.html', viewModel: () => vm });

suite('renderTileSafely: contract', () => {
  test('a tile with only render() is not called and shows the error placeholder', silenced(async () => {
    const body = document.createElement('div');
    let called = false;
    const ok = await renderTileSafely({ render: () => { called = true; } }, body, { tileId: 't' }, i18n);
    assertEqual(ok, false);
    assertEqual(called, false);
    assertEqual(body.querySelector('.dashboard-area__tile-error').textContent, 'dashboard.tileSettings.renderError');
  }));
});

suite('renderTileSafely: template + viewModel', () => {
  test('mounts the template with vm as scope on every top-level element, no wrapper', async () => {
    const body = document.createElement('div');
    const ok = await renderTileSafely(scopeTile({ title: 'T', items: ['x', 'y'] }), body, { tileId: 't' }, i18n);
    assertTrue(ok);
    assertDeepEqual([...body.children].map(e => e.tagName), ['P', 'UL']);
    assertEqual(body.querySelector('.a').textContent, 'T');
    assertDeepEqual([...body.querySelectorAll('li')].map(e => e.textContent), ['x', 'y']);
  });

  test('passes args to viewModel and vm + args to mount', async () => {
    const body = document.createElement('div');
    const seen = {};
    const tile = {
      template: 'test/scope.html',
      viewModel: async (args) => { seen.vmArgs = args; return { title: 'T', items: [] }; },
      mount: (root, vm, args) => { seen.root = root; seen.vm = vm; seen.mountArgs = args; },
    };
    const args = { tileId: 't', settings: { topN: 2 } };
    await renderTileSafely(tile, body, args, i18n);
    assertTrue(seen.vmArgs === args);
    assertTrue(seen.root === body);
    assertEqual(seen.vm.title, 'T');
    assertTrue(seen.mountArgs === args);
  });

  test('strips whitespace-only text nodes, keeps NBSP, also inside x-if templates', async () => {
    const body = document.createElement('div');
    await renderTileSafely({ template: 'test/blank.html', viewModel: () => ({ a: 'A', on: true }) }, body, { tileId: 't' }, i18n);
    const w = body.querySelector('.w');
    assertTrue([...w.childNodes].every(n => n.nodeType === Node.ELEMENT_NODE), 'no text nodes between children');
    assertEqual(w.textContent, 'A on');
    assertEqual(body.childNodes.length, 1);
  });

  test('a slot inside x-if is present when mount runs', async () => {
    const body = document.createElement('div');
    let slot = null;
    await renderTileSafely({ template: 'test/slot.html', viewModel: () => ({ on: true }),
      mount: (root) => { slot = root.querySelector('[data-tile-slot="chart"]'); } }, body, { tileId: 't' }, i18n);
    assertTrue(slot !== null);
  });

  test('a throwing viewModel shows the error placeholder', silenced(async () => {
    const body = document.createElement('div');
    const ok = await renderTileSafely({ template: 'test/scope.html', viewModel: () => { throw new Error('boom'); } },
      body, { tileId: 't' }, i18n);
    assertEqual(ok, false);
    assertEqual(body.querySelector('.dashboard-area__tile-error').textContent, 'dashboard.tileSettings.renderError');
  }));

  test('a throwing mount shows the placeholder and disposes the tile', silenced(async () => {
    const body = document.createElement('div');
    const disposed = [];
    const ok = await renderTileSafely({ ...scopeTile({ title: 'T', items: [] }),
      mount: async () => { throw new Error('boom'); },
      dispose: (host, { tileId }) => disposed.push([host, tileId]) }, body, { tileId: 't' }, i18n);
    assertEqual(ok, false);
    assertTrue(body.querySelector('.dashboard-area__tile-error') !== null);
    assertEqual(body.querySelector('.a'), null);
    assertEqual(disposed.length, 1);
    assertTrue(disposed[0][0] === body);
    assertEqual(disposed[0][1], 't');
  }));

  test('an unknown template shows the error placeholder', silenced(async () => {
    const body = document.createElement('div');
    const ok = await renderTileSafely({ template: 'test/missing.html', viewModel: () => ({}) }, body, { tileId: 't' }, i18n);
    assertEqual(ok, false);
    assertTrue(body.querySelector('.dashboard-area__tile-error') !== null);
  }));

  test('a re-render destroys the old Alpine scopes', async () => {
    const body = document.createElement('div');
    await renderTileSafely(scopeTile({ title: 'old', items: ['x'] }), body, { tileId: 't' }, i18n);
    const old = body.querySelector('.a');
    assertTrue(old._x_marker !== undefined, 'initialised by Alpine');
    await renderTileSafely(scopeTile({ title: 'new', items: ['y', 'z'] }), body, { tileId: 't' }, i18n);
    assertEqual(old._x_marker, undefined);
    assertEqual(body.querySelector('.a').textContent, 'new');
    assertEqual(body.querySelectorAll('li').length, 2);
  });

  test('a second Alpine.initTree does not duplicate x-for rows', async () => {
    const body = document.createElement('div');
    await renderTileSafely(scopeTile({ title: 'T', items: ['x', 'y'] }), body, { tileId: 't' }, i18n);
    for (const el of body.children) Alpine.initTree(el);
    assertEqual(body.querySelectorAll('li').length, 2);
  });

  test('an attached body is not initialised twice by the mutation observer', async () => {
    if (!Alpine.version) Alpine.start();
    const body = document.createElement('div');
    document.body.append(body);
    try {
      await renderTileSafely(scopeTile({ title: 'T', items: ['x', 'y'] }), body, { tileId: 't' }, i18n);
      await new Promise(r => setTimeout(r, 20));
      assertEqual(body.querySelectorAll('li').length, 2);
      assertEqual(body.querySelector('.a').textContent, 'T');
    } finally {
      disposeTile(null, body, { tileId: 't' });
      body.remove();
    }
  });

  test('an older render whose viewModel resolves late is dropped', async () => {
    const body = document.createElement('div');
    let release = null;
    const tile = {
      template: 'test/scope.html',
      viewModel: (args) => (args.slow
        ? new Promise(r => { release = () => r({ title: 'old', items: [] }); })
        : { title: 'new', items: [] }),
    };
    const first = renderTileSafely(tile, body, { tileId: 't', slow: true }, i18n);
    assertTrue(await renderTileSafely(tile, body, { tileId: 't' }, i18n));
    release();
    assertEqual(await first, false);
    assertEqual(body.querySelector('.a').textContent, 'new');
  });
});

suite('disposeTile', () => {
  test('calls dispose before Alpine.destroyTree', async () => {
    const body = document.createElement('div');
    const calls = [];
    const tile = { ...scopeTile({ title: 'T', items: [] }), dispose: (host, { tileId }) => calls.push(`dispose:${tileId}`) };
    await renderTileSafely(tile, body, { tileId: 't' }, i18n);
    const original = Alpine.destroyTree;
    Alpine.destroyTree = (el) => { calls.push('destroy'); original(el); };
    try {
      disposeTile(tile, body, { tileId: 't' });
    } finally {
      Alpine.destroyTree = original;
    }
    assertDeepEqual(calls, ['dispose:t', 'destroy']);
  });

  test('a throwing dispose is logged and the tree is still destroyed', silenced(async () => {
    const body = document.createElement('div');
    const tile = { ...scopeTile({ title: 'T', items: [] }), dispose: () => { throw new Error('boom'); } };
    await renderTileSafely(tile, body, { tileId: 't' }, i18n);
    const el = body.querySelector('.a');
    disposeTile(tile, body, { tileId: 't' });
    assertEqual(el._x_marker, undefined);
  }));

  test('a render pending during disposeTile is dropped', async () => {
    const body = document.createElement('div');
    let release = null;
    const tile = { template: 'test/scope.html',
      viewModel: () => new Promise(r => { release = () => r({ title: 'late', items: [] }); }) };
    const pending = renderTileSafely(tile, body, { tileId: 't' }, i18n);
    disposeTile(tile, body, { tileId: 't' });
    release();
    assertEqual(await pending, false);
    assertEqual(body.childNodes.length, 0);
  });
});

inline('test/new-form.html', '<p class="n" x-text="label"></p><b class="m" x-text="model.title"></b>');

suite('renderTileSafely: neue Form', () => {
  test('ein markierter Scope wird selbst gebunden, Getter sehen this', async () => {
    const body = document.createElement('div');
    const vm = { model: Object.freeze({ title: 'Brett' }), get label() { return `L:${this.model.title}`; } };
    Object.defineProperty(vm, '_templateTile', { value: true });
    const ok = await renderTileSafely({ template: 'test/new-form.html', viewModel: () => vm }, body, { tileId: 't' }, i18n);
    assertTrue(ok);
    assertEqual(body.querySelector('.n').textContent, 'L:Brett');
    assertEqual(body.querySelector('.m').textContent, 'Brett');
  });

  test('ohne Marke bleibt es bei { vm }', async () => {
    const body = document.createElement('div');
    await renderTileSafely(scopeTile({ title: 'Alt', items: [] }), body, { tileId: 't' }, i18n);
    assertEqual(body.querySelector('.a').textContent, 'Alt');
  });
});

suite('tileSource', () => {
  test('ensureLoaded: zeichnet die Kachel nur nach einem echten Nachladen neu', async () => {
    let redraws = 0;
    const inner = { read: (id) => ({ id }), list: () => [], ensureLoaded: async (id) => id === 'fresh' };
    const src = tileSource(inner, () => { redraws++; });
    assertEqual(await src.ensureLoaded('fresh'), true);
    assertEqual(redraws, 1);
    assertEqual(await src.ensureLoaded('known'), false);
    assertEqual(redraws, 1, 'schon geladen: kein Neuzeichnen');
    assertDeepEqual(src.read('x'), { id: 'x' });
    assertDeepEqual(src.list(), []);
  });

  test('ein gescheitertes Laden lehnt ab und zeichnet nicht neu', async () => {
    let redraws = 0;
    const inner = { read: () => ({}), list: () => [], ensureLoaded: async () => { throw Object.assign(new Error('unknown_instance'), { code: 'unknown_instance' }); } };
    const src = tileSource(inner, () => { redraws++; });
    let err = null;
    try { await src.ensureLoaded('x'); } catch (e) { err = e; }
    assertEqual(err?.code, 'unknown_instance');
    assertEqual(redraws, 0);
  });
});


inline('test/widget-tile.html', '<div x-widget="testing.tile" x-widget-label="vm.label"></div>');
inline('test/widget-view.html', '<button type="button" x-text="props.label"></button>');

suite('renderTileSafely: lazy widget hosts', () => {
  const tile = {
    template: 'test/widget-tile.html',
    viewModel: ({ state, settings }) => ({ label: state.items.slice(0, settings.topN).join(', ') }),
  };
  const state = { items: ['Flour', 'Water'] };
  const widget = {
    schema: defineWidget({ name: 'testing.tile', props: { label: text() } }),
    template: 'test/widget-view.html',
    mount() {},
  };
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));

  test('disposing a pending widget prevents late DOM and listener installation', async () => {
    const body = document.createElement('div');
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const target = new EventTarget();
    let loadCalls = 0;
    let mounts = 0;
    let events = 0;
    const listener = () => { events++; };
    registerWidgetDirective(Alpine, { i18n, widgets: {}, loadWidget: () => { loadCalls++; return pending; } });
    try {
      await renderTileSafely(tile, body, { tileId: 't', i18n, state, settings: { topN: 1 } }, i18n);
      assertEqual(loadCalls, 1);
      disposeTile(tile, body, { tileId: 't' });
      release({
        ...widget,
        mount() {
          mounts++;
          target.addEventListener('tick', listener);
          return { destroy: () => target.removeEventListener('tick', listener) };
        },
      });
      await tick();
      target.dispatchEvent(new Event('tick'));
      assertEqual(body.querySelector('.widget-root'), null);
      assertEqual(mounts, 0);
      assertEqual(events, 0);
    } finally {
      disposeTile(tile, body, { tileId: 't' });
      registerWidgetDirective(Alpine, { i18n, widgets: {} });
    }
  });

  test('two hosts use independent settings and dispose independently', async () => {
    const board = document.createElement('div');
    const preview = document.createElement('div');
    registerWidgetDirective(Alpine, { i18n, widgets: {}, loadWidget: async () => widget });
    try {
      await renderTileSafely(tile, board, { tileId: 't', i18n, state, settings: { topN: 1 } }, i18n);
      await renderTileSafely(tile, preview, { tileId: 't:preview', i18n, state, settings: { topN: 2 } }, i18n);
      await tick();
      assertEqual(board.querySelector('button').textContent, 'Flour');
      assertEqual(preview.querySelector('button').textContent, 'Flour, Water');
      disposeTile(tile, preview, { tileId: 't:preview' });
      assertEqual(preview.querySelector('button'), null);
      assertEqual(board.querySelector('button').textContent, 'Flour');
    } finally {
      disposeTile(tile, preview, { tileId: 't:preview' });
      disposeTile(tile, board, { tileId: 't' });
      registerWidgetDirective(Alpine, { i18n, widgets: {} });
    }
  });
});
