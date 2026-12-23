/**
 * The signal list and its dialog (core/signal-notes-view.js,
 * core/signal-notes.view.part.html) in the browser, once per chart that uses
 * them, with the real module, its real template and texts: lines, start values,
 * saving, deleting with a confirmation, rejected calls and the "no signals" line.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import rareEvent from '../../js/modules/rare-event-chart/viewmodel/viewmodel.js';
import shortRun from '../../js/modules/short-run-chart/viewmodel/viewmodel.js';
import timeWeighted from '../../js/modules/time-weighted-chart/viewmodel/viewmodel.js';
import multivariate from '../../js/modules/multivariate-control-chart/viewmodel/viewmodel.js';
import transformed from '../../js/modules/transformed-imr-chart/viewmodel/viewmodel.js';
import { installWorksheetRevisions } from '../../js/core/worksheet-data.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { todayISO } from '../../js/core/local-date.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import { WIDGET_I18N } from '../widget-i18n.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';
import { fakeDialog } from '../helpers/fake-dialog.js';

const PART = 'js/core/signal-notes.view.part.html';
const plain = (v) => JSON.parse(JSON.stringify(v));
const text = (el) => el.textContent.trim();
const get = async (path) => (await fetch(new URL(`../../${path}`, import.meta.url), { cache: 'no-cache' })).text();
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
/** Waits until `ok()` holds (the transformed chart computes in a debounced task). */
const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); };

const BASE = [10, 12, 11, 9, 10, 12, 9, 11, 10, 8, 11, 10, 9, 12, 10, 11, 9, 10, 11, 10, 60, 10, 9, 11];
const CALM = BASE.map((v) => (v === 60 ? 10 : v));
const COLS = { x: BASE, calm: CALM, y: BASE.map((_, i) => 20 + ((i * 7) % 5)), part: BASE.map((_, i) => (i < 12 ? 1 : 2)) };
const SHEET = {
  sheets: [{
    id: 's1', name: 'S',
    state: { rowCount: BASE.length, columns: Object.entries(COLS).map(([id, values]) => ({ id, name: id, type: 'numeric', values })) },
  }],
};
const ref = (columnId) => ({ instanceId: 'ws1', sheetId: 's1', columnId });
const CHARTS = [
  { id: 'rare-event-chart', mod: rareEvent, state: (c) => ({ chartTypeId: 't', columnRef: ref(c) }), key: 'signalLimits' },
  { id: 'short-run-chart', mod: shortRun, state: (c) => ({ valuesRef: ref(c), groupsRef: ref('part') }), key: 'signalZ' },
  { id: 'time-weighted-chart', mod: timeWeighted, state: (c) => ({ columnRef: ref(c) }), key: 'signalEwma' },
  { id: 'multivariate-control-chart', mod: multivariate, state: (c) => ({ columnRefs: [ref(c), ref('y')] }), key: 'signalT2' },
  { id: 'transformed-imr-chart', mod: transformed, state: (c) => ({ columnRef: ref(c), lambdaMode: 'manual', lambdaManual: 0 }), key: 'signalIndividuals' },
];

let prepared = false;
let COMMON = null;
const mounted = [];

/** Mounts a chart with fake services; the worksheet is `ws1`. */
async function mount({ id, mod }, state) {
  if (!prepared) {
    registerFieldDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerCommandDirectives(Alpine);
    if (!Alpine.version) Alpine.start();
    COMMON = JSON.parse(await get('i18n/de.json')).common;
    prepared = true;
  }
  const ui = { ...JSON.parse(await get(`js/modules/${id}/resources/i18n/ui.de.json`)), common: COMMON };
  const tr = (key, params) => {
    const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), ui);
    return typeof v === 'string' ? v.replace(/\{(\w+)\}/g, (_, k) => (params && k in params ? String(params[k]) : `{${k}}`)) : key;
  };
  const key = `js/modules/${id}/resources/view.html`;
  const html = (await get(key)).replace(`<!-- @include ${PART} -->`, await get(PART));
  let tpl = document.querySelector(`template[data-tpl="${key}"]`);
  if (!tpl) {
    tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', key);
    document.body.append(tpl);
  }
  tpl.innerHTML = html;
  while (mounted.length) { const old = mounted.pop(); Alpine.destroyTree(old); old.remove(); }
  const states = { c1: state, ws1: SHEET };
  const bus = { on() {}, off() {}, emit() {} };
  installWorksheetRevisions(bus);
  const dialog = fakeDialog();
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  await mod.init(container, {
    instanceId: 'c1',
    instances: { list: () => [], read: async () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager: withStoredWorksheetReader({
      getModuleState: (i) => states[i] ?? null,
      setModuleState: (i, s) => { states[i] = s; },
      getProjectCycle: () => 'dmaic',
      get: (path) => (path === 'phases' ? { data: [{ instanceId: 'ws1', moduleId: 'worksheet' }] } : path === 'settings.userName' ? 'Anna' : undefined),
      getChartEdits: () => null,
      setChartEdit: () => {},
    }),
    i18n: { t: tr, tf: () => tr, getLanguage: () => 'de' },
    eventBus: bus,
    chartManager: { create: async (el, type, config) => ({ el, type, config: { ...config } }), update() {}, destroy() {} },
    notify: () => {},
    dialog,
    theme: 'light',
    language: 'de',
  });
  await settle();
  const vm = () => Alpine.$data(container.querySelector('[x-data]'));
  await until(() => vm().hasResult);
  await settle();
  return { vm, dialog, tr, q: (s) => container.querySelector(s), line: () => container.querySelector('[data-signal-index="20"]') };
}
const rejected = (fn) => { try { fn(); return null; } catch (e) { return e.param ?? String(e); } };

for (const c of CHARTS) {
  suite(`${c.id}: signal list and dialog`, () => {
    test('lists the signal; Enter opens the dialog with today and the user; saving shows the annotation', async () => {
      const h = await mount(c, c.state('x'));
      assertTrue(!!h.line(), 'line of point 21');
      assertEqual(text(h.line().querySelector('.signal-notes__idx')), '#21');
      assertTrue(text(h.line().querySelector('.signal-notes__signal')).includes(h.tr(c.key)));
      assertEqual(text(h.line().querySelector('.signal-notes__add')), '+ Annotation');
      h.line().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle();
      assertEqual(h.dialog.open.opts.title, 'Annotation für Punkt #21');
      assertEqual(h.dialog.open.opts.onDelete, undefined);
      const field = (n) => h.dialog.open.body.querySelector(`[data-ref="ann-${n}"]`);
      assertDeepEqual([field('comment').value, field('date').value, field('user').value], ['', todayISO(), 'Anna']);
      field('comment').value = 'lot on hold';
      field('comment').dispatchEvent(new Event('input', { bubbles: true }));
      h.dialog.open.api.confirm();
      await settle();
      assertEqual(h.dialog.open, null);
      assertEqual(text(h.line().querySelector('[data-ref="ann-text"]')), 'lot on hold');
      assertTrue(text(h.line().querySelector('[data-ref="ann-meta"]')).endsWith('· Anna'));
      const e = h.vm().read().signalLog.find((x) => x.index === 20);
      assertDeepEqual([e.comment, e.date, e.user, e.acknowledged], ['lot on hold', todayISO(), 'Anna', true]);
    });

    test('an annotated signal offers delete, which asks first', async () => {
      const h = await mount(c, c.state('x'));
      h.vm().setAnnotation({ index: 20, comment: 'x', date: '2026-01-02', user: 'Bo' });
      await settle();
      h.line().click();
      await settle();
      assertEqual(h.dialog.open.body.querySelector('[data-ref="ann-date"]').value, '2026-01-02');
      h.dialog.answer = false;
      h.dialog.open.api.del();
      await settle();
      assertEqual(h.dialog.confirms.length, 1);
      assertEqual(h.vm().model.annotationSets.length, 1, 'kept after No');
      h.dialog.answer = true;
      h.dialog.open.api.del();
      await settle();
      assertDeepEqual(plain(h.vm().model.annotationSets), []);
    });

    test('setAnnotation: only signals; a new point without a comment stores nothing', async () => {
      const h = await mount(c, c.state('x'));
      assertEqual(rejected(() => h.vm().setAnnotation({ index: 2, comment: 'x' })), 'index');
      h.vm().setAnnotation({ index: 20, comment: '', date: todayISO(), user: 'Anna' });
      assertDeepEqual(plain(h.vm().model.annotationSets), []);
      h.vm().setAnnotation({ index: 20, comment: 'x' });
      assertEqual(h.vm().model.annotationSets.length, 1);
    });

    test('a calm process says so and has no lines', async () => {
      const h = await mount(c, c.state('calm'));
      assertEqual(text(h.q('.signal-notes__none')), 'Keine Signale — Prozess ist stabil.');
      assertEqual(h.q('.signal-notes__row'), null);
    });
  });
}
