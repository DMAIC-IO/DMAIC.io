/**
 * Solution selection: the mounted module (real viewmodel, real template).
 * Rating cells of both methods, rejections at the field, the reference,
 * excluded and unnamed solutions, messages without a ranking, sensitivity.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import mod from '../../js/modules/solution-selection/viewmodel/viewmodel.js';
import { W, P } from './solution-selection/fixtures.js';

const ID = 'solution-selection';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
/** Waits until `ok()` holds, at most two seconds, and fails otherwise. @param {() => boolean} ok @param {string} what */
async function until(ok, what) {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assertTrue(ok(), what);
}
/** @type {HTMLElement[]} */
const mounted = [];
let prepared = false;
/** @type {any} */
let UI = null;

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

/** @param {object|null} model stored state @param {object} [over] context parts */
async function mount(model, over = {}) {
  await prepare();
  unmountAll();
  return mountNext(model, 'ss-1', over);
}

/** Mount without removing the instances already there. @param {object|null} model @param {string} instanceId @param {object} [over] */
async function mountNext(model, instanceId, over = {}) {
  const states = { [instanceId]: model ? { _schema: { name: ID, version: '1.0' }, ...structuredClone(model) } : null };
  const handlers = [];
  const notes = [];
  const eventBus = {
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
      get: () => undefined,
      getChartEdits: () => null,
      setChartEdit: () => {},
    },
    i18n: { t: (k) => k, tf: () => tr, getLanguage: () => 'de' },
    eventBus,
    chartManager: fakeChartManager(),
    notify: (text, kind) => notes.push([text, kind]),
    dialog: { confirm: async () => true, show: () => ({ close() {}, setTitle() {} }) },
    theme: 'light',
    language: 'de',
    ...over,
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  const inst = { ...mod };
  await inst.init(container, context);
  await settle();
  const $ = (sel) => container.querySelector(sel);
  return { inst, container, $, notes, eventBus, vm: () => Alpine.$data($('[x-data]')), text: (sel) => $(sel)?.textContent.trim() };
}

const cell = (a, c) => `[data-cell="${a}:${c}"]`;
const result = (row, a) => `[data-result="${row}"] [data-for="${a}"]`;
const type = (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };

suite('solution-selection view — Pugh matrix', () => {
  test('counts, net and rank per solution; the reference shows a dash', async () => {
    const h = await mount(P);
    assertEqual(h.text(result('counts', 'B')), '2 / 0 / 0');
    assertEqual(h.text(result('counts', 'A')), '–');
    assertEqual(h.text(result('net', 'B')), '2');
    assertEqual(h.text(result('weightedNet', 'B')), '18');
    assertEqual(h.text(result('rank', 'B')), '1');
    assertEqual(h.text(result('rank', 'C')), tr('excluded'));
    assertEqual(h.text('[data-kpi="leader"]'), 'Solution B');
    assertEqual(h.text('[data-kpi="excluded"]'), '1');
    unmountAll();
  });

  test('a rating button sets the rating, pressing it again clears it', async () => {
    const h = await mount(P);
    const btn = (v) => h.$(`${cell('B', 'cost')} [data-rating="${v}"]`);
    assertEqual(btn(1).getAttribute('aria-pressed'), 'true');
    btn(-1).click();
    await until(() => btn(-1).getAttribute('aria-pressed') === 'true', 'worse is pressed');
    assertEqual(btn(1).getAttribute('aria-pressed'), 'false');
    assertEqual(h.vm().model.pughRatings['A:B:cost'], -1);
    btn(-1).click();
    await until(() => btn(-1).getAttribute('aria-pressed') === 'false', 'cleared');
    assertTrue(!('A:B:cost' in h.vm().model.pughRatings), 'no entry');
    unmountAll();
  });

  test('the reference has no rating buttons', async () => {
    const h = await mount(P);
    assertEqual(h.$(`${cell('A', 'cost')} [data-rating]`), null);
    assertTrue(!!h.$(`${cell('A', 'safety')} [data-check]`), 'but must checks');
    unmountAll();
  });

  test('must checks are set and cleared like ratings', async () => {
    const h = await mount(P);
    const btn = (v) => h.$(`${cell('C', 'safety')} [data-check="${v}"]`);
    btn('met').click();
    await until(() => btn('met').getAttribute('aria-pressed') === 'true', 'met');
    assertTrue(!h.$('th[data-alternative="C"]').classList.contains('solution-selection__col--excluded'), 'no longer excluded');
    btn('met').click();
    await until(() => btn('met').getAttribute('aria-pressed') === 'false', 'cleared');
    unmountAll();
  });

  test('an excluded solution is dimmed and stays editable', async () => {
    const h = await mount(P);
    assertTrue(h.$('th[data-alternative="C"]').classList.contains('solution-selection__col--excluded'), 'header');
    assertTrue(h.$(cell('C', 'cost')).classList.contains('solution-selection__col--excluded'), 'cell');
    h.$(`${cell('C', 'cost')} [data-rating="0"]`).click();
    await until(() => h.vm().model.pughRatings['A:C:cost'] === 0, 'rating written');
    unmountAll();
  });

  test('the reference select follows the model and writes it', async () => {
    const h = await mount(P);
    const select = h.$('[data-ref="datum"]');
    assertEqual(select.value, 'A');
    select.value = 'B';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => h.vm().model.datumId === 'B', 'written');
    await until(() => h.$(`${cell('B', 'cost')} [data-rating]`) === null, 'B is the reference column');
    h.vm().model.removeAlternative({ alternativeId: 'B' });
    await until(() => select.value === 'A', 'the select shows the promoted reference');
    unmountAll();
  });
});

suite('solution-selection view — weighted sum', () => {
  test('switching the tab keeps both rating sets', async () => {
    const h = await mount({ ...P, scores: { 'B:cost': 4 } });
    h.$('[data-tab="weighted"]').click();
    await until(() => h.$(`${cell('B', 'cost')} [data-score]`)?.value === '4', 'score shown');
    h.$('[data-tab="pugh"]').click();
    await until(() => h.$(`${cell('B', 'cost')} [data-rating="1"]`)?.getAttribute('aria-pressed') === 'true', 'rating kept');
    unmountAll();
  });

  test('sum, share and rank', async () => {
    const h = await mount(W);
    assertEqual(h.text(result('sum', 'B')), '156');
    assertEqual(h.text(result('share', 'B')), '67,8 %');
    assertEqual(h.text(result('rank', 'B')), '1');
    unmountAll();
  });

  test('a decimal or too large score is refused at the field, the old one stays', async () => {
    const h = await mount(W);
    const input = h.$(`${cell('A', 'cost')} [data-score]`);
    for (const bad of ['7,5', '11', '0', 'x']) {
      type(input, bad);
      assertEqual(input.getAttribute('aria-invalid'), 'true', bad);
      assertEqual(input.title, tr('scoreRejected'), bad);
      assertEqual(h.vm().model.scores['A:cost'], 5, bad);
    }
    input.dispatchEvent(new FocusEvent('blur'));
    assertEqual(input.value, '5');
    assertEqual(input.getAttribute('aria-invalid'), null);
    unmountAll();
  });

  test('a valid score is written, an empty field clears it', async () => {
    const h = await mount(W);
    const input = h.$(`${cell('A', 'cost')} [data-score]`);
    type(input, '10');
    assertEqual(h.vm().model.scores['A:cost'], 10);
    type(input, '');
    assertTrue(!('A:cost' in h.vm().model.scores), 'no entry');
    await until(() => h.text(result('rank', 'A')) === tr('missingRatings', { n: 1 }), 'open rating named');
    unmountAll();
  });

  test('the sensitivity names weights and leaders', async () => {
    const h = await mount(W);
    assertEqual(h.text('[data-sensitivity-summary]'), tr('sensitivityDepends', { n: 2 }));
    assertEqual(h.text('[data-sensitivity="time"] [data-flip="lower"]'), tr('flipText', { weight: 5, leaders: 'Solution C' }));
    assertEqual(h.text('[data-sensitivity="time"] [data-flip="higher"]'), '–');
    assertEqual(h.text('[data-sensitivity="effort"] [data-flip="higher"]'), tr('flipText', { weight: 8, leaders: 'Solution A' }));
    h.$('[data-tab="pugh"]').click();
    await until(() => h.$('[data-sensitivity-summary]') === null, 'only for the weighted sum');
    unmountAll();
  });
});

suite('solution-selection view — reordering', () => {
  const key = async (/** @type {HTMLElement} */ el, /** @type {string} */ k, init = {}) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
    await settle();
  };
  const ids = (h, attr) => [...h.container.querySelectorAll(`[data-${attr}]`)].map((el) => el.dataset[attr]);

  test('Alt+arrow moves a solution, its ratings go with it, one undo step', async () => {
    const h = await mount(P);
    const grip = h.$('th[data-alternative="B"] .solution-selection__col-grip');
    grip.focus();
    await key(grip, 'ArrowRight', { altKey: true });
    await until(() => ids(h, 'alternative').join() === 'A,C,B', 'moved right');
    assertEqual(h.$(`${cell('B', 'cost')} [data-rating="1"]`).getAttribute('aria-pressed'), 'true');
    assertEqual(h.text(result('rank', 'B')), '1');
    assertTrue(h.inst.historyStep('undo'), 'undo');
    await until(() => ids(h, 'alternative').join() === 'A,B,C', 'back');
    assertEqual(h.inst.historyCan('undo'), false);
    unmountAll();
  });

  test('Alt+arrow moves a criterion; the other axis does nothing', async () => {
    const h = await mount(P);
    const grip = h.$('tr[data-criterion="safety"] .solution-selection__row-grip');
    grip.focus();
    await key(grip, 'ArrowRight', { altKey: true });
    assertEqual(ids(h, 'criterion').join(), 'safety,cost,time');
    await key(grip, 'ArrowDown', { altKey: true });
    await until(() => ids(h, 'criterion').join() === 'cost,safety,time', 'moved down');
    unmountAll();
  });

  test('picked up with Space, Escape restores the order and removes the marker', async () => {
    const h = await mount(P);
    const grip = h.$('tr[data-criterion="safety"] .solution-selection__row-grip');
    grip.focus();
    await key(grip, ' ');
    await key(grip, 'ArrowDown');
    await until(() => h.vm().state.dropPreview?.index === 1, 'preview');
    assertTrue(h.$('tr[data-criterion="cost"]').classList.contains('solution-selection__row--drop-after'), 'marker at the target');
    await key(grip, 'Escape');
    await until(() => h.vm().state.dropPreview === null, 'preview cleared');
    assertEqual(ids(h, 'criterion').join(), 'safety,cost,time');
    assertEqual(h.inst.historyCan('undo'), false);
    unmountAll();
  });
});

suite('solution-selection view — names and messages', () => {
  test('an unrated matrix has no leader and says why', async () => {
    const h = await mount({ ...P, criteria: P.criteria.slice(1), mustChecks: {}, pughRatings: {} });
    assertEqual(h.text('[data-kpi="leader"]'), '–');
    assertEqual(h.text('[data-message]'), tr('reasons.notEnoughRated'));
    unmountAll();
  });

  test('each reason has its message', async () => {
    const failed = { 'A:safety': 'failed', 'B:safety': 'failed', 'C:safety': 'failed' };
    for (const [reason, m] of [
      ['allExcluded', { ...P, mustChecks: failed }],
      ['noWeighted', { ...P, criteria: P.criteria.slice(0, 1), pughRatings: {} }],
      ['tooFew', { ...P, alternatives: P.alternatives.slice(0, 1), mustChecks: { 'A:safety': 'met' }, pughRatings: {} }],
    ]) {
      const h = await mount(m);
      assertEqual(h.text('[data-message]'), tr(`reasons.${reason}`), reason);
    }
    unmountAll();
  });

  test('a ranking with open ratings is marked as provisional', async () => {
    const { 'C:time': _open, ...scores } = W.scores;
    const h = await mount({ ...W, scores });
    assertEqual(h.text('[data-message]'), tr('provisional', { n: 1 }));
    unmountAll();
  });

  test('a sole survivor is named as the only one left', async () => {
    const h = await mount({ ...P, mustChecks: { 'A:safety': 'failed', 'B:safety': 'met', 'C:safety': 'failed' } });
    assertEqual(h.text('[data-message]'), tr('soleSurvivor'));
    assertEqual(h.text('[data-kpi="leader"]'), 'Solution B');
    unmountAll();
  });

  test('a tie names all leaders', async () => {
    const h = await mount({ ...W, scores: { ...W.scores, 'A:cost': 7, 'A:time': 8, 'A:effort': 4 } });
    assertEqual(h.text('[data-kpi="leader"]'), 'Solution A, Solution B');
    unmountAll();
  });

  test('an unnamed solution shows its placeholder', async () => {
    const h = await mount({ ...W, alternatives: W.alternatives.map((a) => ({ ...a, name: '' })) });
    assertEqual(h.text('[data-kpi="leader"]'), tr('unnamedAlternative', { n: 2 }));
    assertEqual(h.$('th[data-alternative="B"] input').placeholder, tr('unnamedAlternative', { n: 2 }));
    unmountAll();
  });

  test('the empty module shows one sentence; adding focuses the new name', async () => {
    const h = await mount(null);
    assertEqual(h.text('[data-empty]'), tr('emptyState'));
    h.$('[data-action="add-criterion"]').click();
    await until(() => document.activeElement?.dataset.criterionName === h.vm().model.criteria[0]?.id, 'criterion name focused');
    h.$('[data-action="add-alternative"]').click();
    await until(() => document.activeElement?.dataset.alternativeName === h.vm().model.alternatives[0]?.id, 'solution name focused');
    unmountAll();
  });

  test('two instances do not influence each other', async () => {
    const one = await mount(P);
    const two = await mountNext(P, 'ss-2');
    two.$(`${cell('B', 'cost')} [data-rating="-1"]`).click();
    await until(() => two.vm().model.pughRatings['A:B:cost'] === -1, 'second changed');
    assertEqual(one.vm().model.pughRatings['A:B:cost'], 1);
    const ids = [...document.querySelectorAll('.solution-selection [id]')].map((el) => el.id);
    assertDeepEqual(ids.length, new Set(ids).size);
    unmountAll();
  });
});
