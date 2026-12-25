/**
 * FMEA structure and function analysis: the viewmodel in the browser with the
 * real module and template. Checks that a card without functions looks as
 * before, the structure table, starting and linking a risk, deleting with
 * undo, and the table exports. Also the risk list.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import Alpine from '../../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../../js/core/command-directives.js';
import { registerFieldDirective } from '../../../js/core/field-directive.js';
import { registerWidgetDirective } from '../../../js/core/widget-directive.js';
import { WIDGETS } from '../../../js/widgets/registry.js';
import { WIDGET_I18N } from '../../widget-i18n.js';
import mod from '../../../js/modules/fmea/viewmodel/viewmodel.js';

const ID = 'fmea';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
/** @type {HTMLElement[]} */
const mounted = [];
let prepared = false;
let UI = null;
let UI_EN = null;

/** Text des Moduls unter einem Punktpfad (Sprache `de`, sonst `en`); sonst der Pfad. */
function tr(path, lang = 'de') {
  const v = path.split('.').reduce((o, k) => (o == null ? o : o[k]), lang === 'en' ? UI_EN : UI);
  return typeof v === 'string' ? v : path;
}

async function prepare() {
  if (!prepared) {
    registerFieldDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerCommandDirectives(Alpine);
    if (!Alpine.version) Alpine.start();
    UI = await (await fetch(new URL(`../../../js/modules/${ID}/resources/i18n/ui.de.json`, import.meta.url), { cache: 'no-cache' })).json();
    UI_EN = await (await fetch(new URL(`../../../js/modules/${ID}/resources/i18n/ui.en.json`, import.meta.url), { cache: 'no-cache' })).json();
    prepared = true;
  }
  // Eine Seite, die die Vorlage schon mitbringt (unter Trusted Types), behält sie.
  if (document.querySelector(`template[data-tpl="${TPL_KEY}"]`)?.content.childElementCount) return;
  const html = await (await fetch(new URL(`../../../${TPL_KEY}`, import.meta.url), { cache: 'no-cache' })).text();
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


/**
 * Eine Instanz einhängen (eigene Kopie des Moduls wie in der Registry).
 * @param {string} instanceId @param {object|null} model @param {{ keep?: boolean, settings?: any }} [opts]
 */
async function mount(instanceId, model, { keep = false, settings } = {}) {
  await prepare();
  if (!keep) unmountAll();
  const states = { [instanceId]: model };
  /** @type {any[][]} */
  const notes = [];
  /** @type {any[]} */
  const dialogs = [];
  const handlers = [];
  const bus = {
    on: (n, fn) => handlers.push([n, fn]),
    off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
  };
  const context = {
    instanceId,
    instances: { list: () => [], read: async () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager: {
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: (k) => (k === 'settings.fmea' ? settings : undefined),
      getChartEdits: () => null,
      setChartEdit: () => {},
    },
    i18n: { t: (k) => k, tf: (_prefix, lang) => (lang ? (p) => tr(p, lang) : tr), getLanguage: () => 'de' },
    eventBus: bus,
    chartManager: { create: async (el, type, config) => { el.append(document.createElement('svg')); return { config }; }, update: (c, config) => { c.config = config; }, destroy: () => {} },
    notify: (...args) => { notes.push(args); },
    dialog: { confirm: async () => true, show: (o) => { dialogs.push(o); const node = o.content; const home = node.parentNode; const box = document.createElement('div'); document.body.append(box); box.append(node); const handle = { close: () => { home.append(node); box.remove(); o.onClose?.(); } }; o.handle = handle; return handle; } },
    theme: 'light',
    language: 'de',
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  const inst = { ...mod };
  await inst.init(container, context);
  await settle();
  const q = (sel) => container.querySelector(sel);
  const qa = (sel) => [...container.querySelectorAll(sel)];
  const card = (id) => q(`.fmea__risk-card[data-risk-id="${id}"]`);
  /** Wert setzen und das Feld verlassen (ein Feldbesuch). */
  const enter = async (el, value) => {
    el.focus();
    if (el.type === 'checkbox') el.checked = value; else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
    await settle();
  };
  return {
    inst, states, notes, dialogs, container, q, qa, card, enter,
    vm: () => Alpine.$data(container.querySelector('[x-data]')),
    badge: (id) => card(id).querySelector('[data-rpn-badge]').textContent,
    click: async (el) => { el.click(); await settle(); },
    undo: async () => { const ok = inst.historyStep('undo'); await settle(); return ok; },
    redo: async () => { const ok = inst.historyStep('redo'); await settle(); return ok; },
  };
}

const plain = (v) => JSON.parse(JSON.stringify(v));
const RISK = { id: 'r1', step: 'Mix', failureMode: 'Too dry', effect: '', cause: '', prevention: '', control: '',
  specialChar: '', justification: '', sev: 8, occ: 5, det: 6, actions: [] };
const FN = (id, text, requirement = '') => ({ id, text, requirement });
const ELEMENTS = [{ id: 'line', name: 'Line', parentId: '', functions: [] },
  { id: 'mix', name: 'Mixer', parentId: 'line', functions: [FN('f1', 'Knead', '24 °C'), FN('f2', 'Dose')] }];
const saved = (over = {}) => ({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'process', scales: {}, collapsed: [], risks: [RISK], ...over });
const shown = (el) => !!el && el.getClientRects().length > 0;

suite('fmea structure: view', () => {
  test('without elements: table closed, no function on the card, export unchanged', async () => {
    const h = await mount('st-1', saved());
    assertTrue(!shown(h.q('[data-ref="structure"]')), 'table');
    assertTrue(!shown(h.card('r1').querySelector('[name="functionId"]')), 'function');
    assertEqual(h.vm().structureTableExport(), null);
    h.vm().toggleStructure();
    await settle();
    assertTrue(shown(h.q('[data-ref="structure-empty"]')), 'empty text');
    assertTrue(!shown(h.q('.fmea__structure-table')), 'no empty table');
  });
  test('build the structure with the buttons and type into it', async () => {
    const h = await mount('st-2', saved());
    h.vm().toggleStructure();
    await settle();
    await h.click(h.q('[data-action="add-element"]'));
    await h.enter(h.q('[name="elementName"]'), 'Oven');
    await h.click(h.q('[data-action="add-sub-element"]'));
    assertDeepEqual(h.qa('.fmea__structure-table tbody').map((b) => b.dataset.level), ['0', '1']);
    await h.click(h.qa('[data-action="add-function"]')[1]);
    await h.enter(h.q('[name="functionText"]'), 'Hold the heat');
    await h.enter(h.q('[name="functionRequirement"]'), '280 °C');
    const [oven, sub] = plain(h.vm().model.elements);
    assertDeepEqual([oven.name, sub.parentId, sub.functions.map((f) => [f.text, f.requirement])], ['Oven', oven.id, [['Hold the heat', '280 °C']]]);
    assertTrue(shown(h.card('r1').querySelector('[name="functionId"]')), 'the card offers the function');
  });
  test('open from the start with elements; a new risk is linked, counted and has the cursor', async () => {
    const h = await mount('st-3', saved({ elements: ELEMENTS }));
    assertTrue(shown(h.q('[data-ref="structure"]')), 'open');
    const count = (id) => h.q(`[data-function-id="${id}"] [data-risk-count]`);
    assertDeepEqual([count('f1').textContent, count('f1').title], ['0', tr('noRiskYet')]);
    await h.click(h.q('[data-function-id="f1"] [data-action="add-risk-for"]'));
    const risk = h.vm().model.risks[1];
    assertDeepEqual([risk.functionId, risk.step], ['f1', 'Mixer']);
    assertDeepEqual([count('f1').textContent, count('f1').title, count('f2').textContent], ['1', '', '0']);
    assertEqual(document.activeElement, h.card(risk.id).querySelector('[name="failureMode"]'));
    assertEqual(h.card(risk.id).querySelector('[name="functionId"]').value, 'f1');
  });
  test('link and unlink on the card, with requirement and undo; the rating stays', async () => {
    const h = await mount('st-4', saved({ elements: ELEMENTS }));
    const select = () => h.card('r1').querySelector('[name="functionId"]');
    const requirement = h.card('r1').querySelector('[data-requirement]');
    const badge = h.badge('r1');
    assertDeepEqual([...select().options].map((o) => o.textContent), [tr('noFunction'), 'Mixer: Knead', 'Mixer: Dose']);
    assertEqual(select().value, '');
    await h.enter(select(), 'f1');
    assertEqual(h.vm().model.risks[0].functionId, 'f1');
    assertDeepEqual([shown(requirement), requirement.textContent, h.badge('r1')], [true, '24 °C', badge]);
    await h.enter(select(), 'f2');
    assertTrue(!shown(requirement), 'no requirement');
    await h.undo();
    assertDeepEqual([select().value, h.vm().model.risks[0].functionId], ['f1', 'f1']);
    await h.enter(select(), '');
    assertEqual(h.vm().model.risks[0].functionId, '');
  });
  test('deleting an element keeps the risk; undo brings element and link back', async () => {
    const h = await mount('st-5', saved({ elements: ELEMENTS, risks: [{ ...RISK, functionId: 'f1' }] }));
    h.vm().model.removeElement({ elementId: 'line' });
    await settle();
    assertDeepEqual([h.vm().model.elements.length, h.vm().model.risks.length, h.vm().model.risks[0].functionId], [0, 1, '']);
    await h.undo();
    assertDeepEqual(plain(h.vm().model.elements), ELEMENTS);
    assertEqual(h.card('r1').querySelector('[name="functionId"]').value, 'f1');
  });
  test('table export: one row per function, one for an element without functions', async () => {
    const h = await mount('st-6', saved({ elements: ELEMENTS, risks: [{ ...RISK, functionId: 'f1' }] }));
    assertDeepEqual(plain(h.vm().structureTableExport().rows), [['Line', '', '', null], ['Line > Mixer', 'Knead', '24 °C', 1], ['Line > Mixer', 'Dose', '', 0]]);
    unmountAll();
  });
});

suite('fmea risk list: view', () => {
  const ACTION = { id: 'a1', text: 'Add sensor', resp: '', date: '', done: false, deltaS: 0, deltaO: 3, deltaD: 4 };
  const RATED = { ...RISK, det: 7, actions: [ACTION] };
  const cells = (h) => h.qa('.fmea__risk-table tbody tr').map((tr) => [...tr.cells].filter(shown).map((c) => c.textContent));

  test('closed at first; opened it shows the ratings of the cards and follows them', async () => {
    const h = await mount('rl-1', saved({ risks: [RATED, { ...RISK, id: 'r2', step: 'Bake', det: null }] }));
    assertTrue(!shown(h.q('[data-ref="risk-table"]')), 'closed');
    h.vm().toggleRiskTable();
    await settle();
    assertDeepEqual(cells(h), [['R-001', 'Mix', 'Too dry', '', '', '280', 'H', '48', 'L'], ['R-002', 'Bake', 'Too dry', '', '', '—', '—', '—', '—']]);
    assertEqual(h.badge('r1'), 'AP H');
    await h.enter(h.card('r1').querySelector('[name="det"]'), '2');
    assertDeepEqual(cells(h)[0].slice(5), ['80', 'M', '16', 'L']);
    assertDeepEqual([h.badge('r1'), h.vm().riskTableExport().link], ['AP M', { table: 'risks', params: {} }]);
  });
  test('FMEA-MSR shows no RPN; without risks a sentence stands there', async () => {
    const msr = await mount('rl-2', saved({ fmeaType: 'msr', risks: [RATED] }));
    msr.vm().toggleRiskTable();
    await settle();
    assertDeepEqual(cells(msr), [['R-001', 'Mix', 'Too dry', '', '', '—', '—']]);
    const empty = await mount('rl-3', saved({ risks: [] }));
    empty.vm().toggleRiskTable();
    await settle();
    assertDeepEqual([shown(empty.q('[data-ref="risk-table-empty"]')), shown(empty.q('.fmea__risk-table')), empty.vm().riskTableExport()], [true, false, null]);
    unmountAll();
  });
});
