/**
 * Morphological box: the table export of the consistency matrix
 * (viewmodel/viewmodel.js `matrixTableExport`) with the real module and the
 * real template — the matrix sits in an `x-table-export` host, one row per
 * row option, a boolean per pair cell, `null` outside the lower triangle.
 */
import { suite, test, assertEqual, assertDeepEqual, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import mod from '../../js/modules/morphological-box/viewmodel/viewmodel.js';

const ID = 'morphological-box';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
/** @type {HTMLElement[]} */
const mounted = [];
let prepared = false;
/** @type {any} */
let UI = null;
const plain = (v) => JSON.parse(JSON.stringify(v));

/** Module text under a dotted path, `{name}` filled in; else the path. */
function tr(path, params) {
  const v = path.split('.').reduce((o, k) => (o == null ? o : o[k]), UI);
  if (typeof v !== 'string') return path;
  return v.replace(/\{(\w+)\}/g, (m, k) => (params && k in params ? String(params[k]) : m));
}

async function prepare() {
  if (!prepared) {
    registerCommandDirectives(Alpine);
    registerFieldDirective(Alpine, { i18n: { t: (k) => k, getLanguage: () => 'de' } });
    if (!Alpine.version) Alpine.start();
    UI = await (await fetch(new URL(`../../js/modules/${ID}/resources/i18n/ui.de.json`, import.meta.url), { cache: 'no-cache' })).json();
    prepared = true;
  }
  if (document.querySelector(`template[data-tpl="${TPL_KEY}"]`)?.content.childElementCount) return;
  const html = await (await fetch(new URL(`../../${TPL_KEY}`, import.meta.url), { cache: 'no-cache' })).text();
  let tpl = document.querySelector(`template[data-tpl="${TPL_KEY}"]`);
  if (!tpl) {
    tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', TPL_KEY);
    document.body.append(tpl);
  }
  tpl.innerHTML = html;
}

function unmountAll() {
  while (mounted.length) {
    const old = mounted.pop();
    Alpine.destroyTree(old);
    old.remove();
  }
}

/** @param {object|null} model stored state @returns {Promise<{ container: HTMLElement, vm: () => any }>} */
async function mount(model) {
  await prepare();
  unmountAll();
  const states = { 'mb-1': model };
  const handlers = [];
  const context = {
    instanceId: 'mb-1',
    instances: { list: () => [], read: async () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager: {
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: () => undefined,
      getChartEdits: () => null,
      setChartEdit: () => {},
    },
    i18n: { t: (k) => k, tf: () => tr, getLanguage: () => 'de' },
    eventBus: {
      on: (n, fn) => handlers.push([n, fn]),
      off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
      emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
    },
    chartManager: fakeChartManager(),
    notify: () => {},
    dialog: { confirm: async () => true, show: () => ({ close() {}, setTitle() {} }) },
    theme: 'light',
    language: 'de',
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  await { ...mod }.init(container, context);
  await settle();
  return { container, vm: () => Alpine.$data(container.querySelector('[x-data]')) };
}

/** Three parameters (2 × 3 × 2 options), one conflict a1–b2, one unnamed option. */
const BOX = {
  _schema: { name: ID, version: '1.0' },
  parameters: [
    { id: 'p1', name: 'Antrieb', options: [{ id: 'a1', label: 'Elektro' }, { id: 'a2', label: 'Benzin' }] },
    { id: 'p2', name: 'Fahrzeug', options: [{ id: 'b1', label: 'E-Bike' }, { id: 'b2', label: 'Roller' }, { id: 'b3', label: '' }] },
    { id: 'p3', name: 'Box', options: [{ id: 'c1', label: 'Thermo' }, { id: 'c2', label: 'Beheizt' }] },
  ],
  conflicts: [['a1', 'b2'], ['b3', 'c2']],
  view: 'consistency',
};

suite('morphological-box table export', () => {
  test('the matrix sits in the export host', async () => {
    const h = await mount(BOX);
    const table = h.container.querySelector('table.morphological-box__matrix');
    assertEqual(table?.closest('[x-table-export]')?.getAttribute('x-table-export'), 'matrixTableExport');
    unmountAll();
  });

  test('one row per row option, booleans in the lower triangle, null elsewhere', async () => {
    const h = await mount(BOX);
    const d = plain(h.vm().matrixTableExport());
    assertEqual(d.title, tr('view_consistency'));
    const col = (parameter, option) => ({ label: tr('matrixColumn', { parameter, option }), type: 'text' });
    assertDeepEqual(d.columns, [
      { label: tr('headingParameter'), type: 'text' }, { label: tr('optionLabel'), type: 'text' },
      col('Antrieb', 'Elektro'), col('Antrieb', 'Benzin'),
      col('Fahrzeug', 'E-Bike'), col('Fahrzeug', 'Roller'), col('Fahrzeug', tr('unnamedOption')),
    ]);
    assertDeepEqual(d.rows, [
      ['Fahrzeug', 'E-Bike', false, false, null, null, null],
      ['Fahrzeug', 'Roller', true, false, null, null, null],
      ['Fahrzeug', tr('unnamedOption'), false, false, null, null, null],
      ['Box', 'Thermo', false, false, false, false, false],
      ['Box', 'Beheizt', false, false, false, false, true],
    ]);
    unmountAll();
  });

  test('null without a matrix: no parameters or a single parameter', async () => {
    const empty = await mount(null);
    assertEqual(empty.vm().matrixTableExport(), null);
    const one = await mount({ ...BOX, parameters: [BOX.parameters[0]], conflicts: [] });
    assertEqual(one.vm().matrixTableExport(), null);
    unmountAll();
  });
});

suite('morphological-box concept conflicts', () => {
  test('two conflicts with the same text both show (loop key rule 2)', async () => {
    const h = await mount({
      _schema: { name: ID, version: '1.0' },
      parameters: [
        { id: 'p1', name: 'Antrieb', options: [{ id: 'a1', label: 'Elektro' }] },
        { id: 'p2', name: 'Fahrzeug', options: [{ id: 'b1', label: '' }] },
        { id: 'p3', name: 'Box', options: [{ id: 'c1', label: '' }] },
      ],
      conflicts: [['a1', 'b1'], ['a1', 'c1']],
      concepts: [{ id: 'k1', name: 'K', picks: { p1: 'a1', p2: 'b1', p3: 'c1' } }],
      activeConceptId: 'k1',
      view: 'box',
    });
    const texts = [...h.container.querySelectorAll('[data-concept-conflict]')].map((el) => el.textContent);
    const line = `Elektro ↔ ${tr('unnamedOption')}`;
    assertDeepEqual(texts, [line, line]);
    unmountAll();
  });
});
