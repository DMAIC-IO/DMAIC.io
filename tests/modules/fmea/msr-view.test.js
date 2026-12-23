/**
 * FMEA-MSR: the viewmodel in the browser with the real module and template.
 * Checks the type switch, the S/F/M fields and their scale titles, badges and
 * targets, the ΔF/ΔM columns, scale reference and matrix, the table exports,
 * and that switching the type or the method keeps every stored value.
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
const ACTION = { id: 'a1', text: 'Add sensor', resp: 'EE', date: '2026-04-01', done: false, deltaS: 3, deltaO: 2, deltaD: 1, deltaF: 1, deltaM: 1 };
/** A saved FMEA with one risk that carries S/O/D and S/F/M. */
const saved = (over = {}) => ({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'msr', scales: {}, collapsed: [],
  risks: [{ id: 'r1', step: 'Brake control', failureMode: 'No signal', effect: 'No braking', cause: 'Broken wire', prevention: '',
    control: 'Bench test', monitoring: 'Range check', systemResponse: 'Limp mode', specialChar: 'CC', justification: '',
    sev: 10, occ: 2, det: 1, freq: 4, mon: 2, actions: [{ ...ACTION }] }], ...over });
const shown = (el) => !!el && el.getClientRects().length > 0;
/** Names of the visible fields of a card. */
const fields = (card) => [...card.querySelectorAll('.fmea__risk-body [name]')].filter(shown).map((e) => e.getAttribute('name'));
const texts = (els) => els.filter(shown).map((e) => e.textContent.trim());

const SOD = ['failureMode', 'effect', 'cause', 'prevention', 'control', 'sev', 'occ', 'det', 'actionText', 'actionResp', 'actionDate', 'deltaS', 'deltaO', 'deltaD'];
const SFM = ['failureMode', 'effect', 'cause', 'prevention', 'monitoring', 'systemResponse', 'sev', 'freq', 'mon', 'actionText', 'actionResp', 'actionDate', 'deltaF', 'deltaM'];

suite('fmea msr: view', () => {
  test('the MSR button switches the fields; switching back shows the old ones with their values', async () => {
    const h = await mount('msr-1', saved({ fmeaType: 'design' }));
    assertDeepEqual(fields(h.card('r1')), SOD);
    assertEqual(h.badge('r1'), 'AP L');
    await h.click(h.q('[data-fmea-type="msr"]'));
    assertEqual(h.vm().model.fmeaType, 'msr');
    assertDeepEqual(fields(h.card('r1')), SFM);
    assertEqual(h.badge('r1'), 'AP H');
    await h.click(h.q('[data-fmea-type="design"]'));
    assertDeepEqual(fields(h.card('r1')), SOD);
    assertEqual(h.card('r1').querySelector('[name="occ"]').value, '2');
    assertEqual(h.card('r1').querySelector('[name="control"]').value, 'Bench test');
    await h.undo();
    assertEqual(h.vm().model.fmeaType, 'msr');
  });
  test('rating F and M sets badge and target; O and D stay', async () => {
    const h = await mount('msr-2', saved());
    const card = h.card('r1');
    assertEqual(card.querySelector('[data-proj-rpn]').textContent, 'AP L');
    assertDeepEqual(['s', 'f', 'm'].map((k) => card.querySelector(`[data-proj-${k}]`).textContent), ['10', '3', '1']);
    await h.enter(card.querySelector('[name="mon"]'), '1');
    assertEqual(h.badge('r1'), 'AP M');
    await h.enter(card.querySelector('[name="freq"]'), '');
    assertEqual(h.badge('r1'), 'AP —');
    assertEqual(card.querySelector('[data-proj-f]').textContent, '—');
    const [r] = h.vm().model.risks;
    assertDeepEqual([r.sev, r.occ, r.det, r.freq, r.mon], [10, 2, 1, null, 1]);
    await h.undo();
    assertEqual(h.badge('r1'), 'AP M');
  });
  test('texts and reductions are stored', async () => {
    const h = await mount('msr-3', saved());
    const card = h.card('r1');
    await h.enter(card.querySelector('[name="monitoring"]'), 'New check');
    await h.enter(card.querySelector('[name="systemResponse"]'), 'Safe state');
    await h.enter(card.querySelector('[name="deltaF"]'), '2');
    await h.enter(card.querySelector('[name="deltaM"]'), '0');
    const [r] = h.vm().model.risks;
    assertDeepEqual([r.monitoring, r.systemResponse, r.actions[0].deltaF, r.actions[0].deltaM, r.actions[0].deltaS], ['New check', 'Safe state', 2, 0, 3]);
  });
  test('a risk without the MSR fields shows empty fields and takes entries', async () => {
    const h = await mount('msr-8', saved());
    const { monitoring: _m, systemResponse: _s, freq: _f, mon: _n, ...risk } = saved().risks[0];
    const { deltaF: _df, deltaM: _dm, ...action } = ACTION;
    h.vm().model.risks = [{ ...risk, id: 'r2', actions: [action] }];
    await settle();
    const field = (name) => h.card('r2').querySelector(`[name="${name}"]`);
    assertDeepEqual(['monitoring', 'systemResponse', 'freq', 'mon'].map((n) => field(n).value), ['', '', '', '']);
    assertDeepEqual(['deltaF', 'deltaM'].map((n) => field(n).selectedOptions[0]?.textContent), ['0', '0']);
    assertEqual(h.badge('r2'), 'AP —');
    assertDeepEqual(plain(h.vm().riskActionsTableExport(h.vm().model.risks[0]).rows[0].slice(4)), [0, 0]);
    await h.enter(field('monitoring'), 'Range check');
    await h.enter(field('freq'), '3');
    await h.enter(field('mon'), '5');
    await h.enter(field('deltaM'), '4');
    const [r] = h.vm().model.risks;
    assertDeepEqual([r.monitoring, r.freq, r.mon, r.actions[0].deltaM], ['Range check', 3, 5, 4]);
    assertEqual(h.badge('r2'), 'AP H');
  });
  test('no RPN in MSR; the method RPN shows S/O/D and hides the type', async () => {
    const h = await mount('msr-4', saved());
    assertTrue(!shown(h.q('[data-secondary-rpn]')), 'secondary RPN');
    await h.click(h.q('[data-method="rpn"]'));
    assertDeepEqual(fields(h.card('r1')), SOD);
    assertEqual(h.badge('r1'), 'RPN 20');
    assertTrue(!shown(h.q('[data-ref="fmea-type-switch"]')), 'type switch');
  });
  test('scale reference: S, F, M scales and the MSR matrix', async () => {
    const h = await mount('msr-5', saved());
    h.vm().toggleScale();
    await settle();
    assertDeepEqual(h.vm().apDims.map((d) => h.vm().apDimTitle(d)), ['scaleSeverity', 'scaleFrequency', 'scaleMonitoring']);
    assertTrue(shown(h.q('[data-scale="ap.msr.mon.10.criterion"]')), 'M scale');
    assertTrue(!shown(h.q('[data-ref="ap-matrix"]')), 'S/O/D matrix');
    const rows = h.qa('[data-ref="msr-matrix"] tbody tr').map((tr) => texts([...tr.children]));
    assertEqual(rows.length, 22);
    assertDeepEqual(rows[1], ['10', '4', '2–10', '1', '—']);
    assertDeepEqual(rows[21], ['1', '1–10', '—', '—', '1–10']);
    assertDeepEqual(plain(h.vm().msrMatrixTableExport().rows[1]), ['10', '4', '2–10', '1', '—']);
    const option = h.card('r1').querySelector('[name="mon"] option[value="10"]');
    assertEqual(option.title, `${tr('ap.msr.mon.10.meaning')} – ${tr('ap.msr.mon.10.criterion')}`);
  });
  test('process and design keep their matrix and secondary RPN', async () => {
    const h = await mount('msr-6', saved({ fmeaType: 'process' }));
    h.vm().toggleScale();
    await settle();
    assertTrue(shown(h.q('[data-ref="ap-matrix"]')) && !shown(h.q('[data-ref="msr-matrix"]')));
    assertTrue(shown(h.q('[data-secondary-rpn]')));
  });
  test('the action table export has ΔF and ΔM, otherwise ΔS, ΔO and ΔD', async () => {
    const h = await mount('msr-7', saved());
    const deltas = () => {
      const t = h.vm().riskActionsTableExport(h.vm().model.risks[0]);
      return [t.columns.slice(4).map((c) => c.label), plain(t.rows[0].slice(4))];
    };
    assertDeepEqual(deltas(), [['ΔF', 'ΔM'], [-1, -1]]);
    h.vm().model.fmeaType = 'design';
    assertDeepEqual(deltas(), [['ΔS', 'ΔO', 'ΔD'], [-3, -2, -1]]);
    unmountAll();
  });
});
