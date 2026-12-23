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
  /** @type {any[]} open dialogs */
  const forms = [];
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
    dialog: {
      confirm: async () => true,
      show: () => ({ close() {}, setTitle() {} }),
      // The content stays in its holder; confirm and cancel work as in the service.
      form: (o) => new Promise((resolve) => {
        const end = (v) => { const i = forms.indexOf(f); if (i >= 0) { forms.splice(i, 1); resolve(v); } };
        const f = { o, confirm: () => { if (o.onConfirm(o.content) !== false) end(true); }, cancel: () => end(false) };
        forms.push(f);
        o.onMount?.(o.content, f);
      }),
    },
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
  return { inst, container, $, notes, forms, eventBus, vm: () => Alpine.$data($('[x-data]')), text: (sel) => $(sel)?.textContent.trim() };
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

  test('a score refused while typing gives the old one back, also where a prefix was valid', async () => {
    const h = await mount(W);
    const input = h.$(`${cell('A', 'cost')} [data-score]`);
    const press = (text) => { for (let i = 1; i <= text.length; i++) type(input, text.slice(0, i)); };
    for (const [bad, leave] of [['11', 'blur'], ['7,5', 'blur'], ['11', 'change']]) {
      press(bad);
      assertEqual(input.getAttribute('aria-invalid'), 'true', bad);
      input.dispatchEvent(new Event(leave));
      assertEqual(h.vm().model.scores['A:cost'], 5, `${bad} ${leave}`);
      assertEqual(input.value, '5', `${bad} ${leave}`);
      input.dispatchEvent(new FocusEvent('blur'));
    }
    press('10');
    input.dispatchEvent(new Event('change'));
    input.dispatchEvent(new FocusEvent('blur'));
    assertEqual(h.vm().model.scores['A:cost'], 10);
    unmountAll();
  });

  test('a decimal typed key by key is refused at every step and never becomes another whole number', async () => {
    const h = await mount(W);
    const input = h.$(`${cell('A', 'cost')} [data-score]`);
    const redrawn = () => new Promise((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); });
    for (const bad of ['1,', '1.', '1,0', '1.0', '0,5', '1e1', '+1']) {
      input.value = '';
      for (const key of bad) {
        type(input, input.value + key);
        await redrawn();
      }
      assertEqual(input.value, bad, 'the field keeps what was typed');
      assertEqual(input.getAttribute('aria-invalid'), 'true', bad);
      input.dispatchEvent(new FocusEvent('blur'));
      await redrawn();
      assertEqual(h.vm().model.scores['A:cost'], 5, bad);
      assertEqual(input.value, '5', bad);
    }
    unmountAll();
  });

  test('a refused score leaves an open rating open', async () => {
    const h = await mount({ ...W, scores: {} });
    const input = h.$(`${cell('A', 'cost')} [data-score]`);
    type(input, '1');
    type(input, '11');
    input.dispatchEvent(new FocusEvent('blur'));
    assertDeepEqual({ ...h.vm().model.scores }, {});
    assertEqual(input.value, '');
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

/** A project with other instances. @param {Record<string, { module: string, title?: string, read?: any }>} others @param {any} [answer] of `interact` */
function project(others, answer = { ok: false, results: [] }) {
  const calls = [];
  return {
    calls,
    instances: {
      list: ({ modules }) => Object.entries(others).filter(([, o]) => modules.includes(o.module))
        .map(([instanceId, o]) => ({ instanceId, moduleId: o.module, phase: 'define', title: o.title ?? '' })),
      read: async (id) => structuredClone(others[id].read),
      interact: async (stack) => { calls.push(JSON.parse(JSON.stringify(stack))); return answer; },
    },
  };
}
const CLOSED = {
  getModuleState: () => ({ _schema: { name: ID, version: '1.0' }, ...structuredClone(W), decision: { alternativeId: 'B', reason: '' } }),
  setModuleState: () => {}, getProjectCycle: () => 'dmaic', get: () => undefined, getChartEdits: () => null, setChartEdit: () => {},
  isCompleted: () => true,
};

suite('solution-selection view — taking over concepts', () => {
  const BOX = {
    parameters: [{ id: 'p', name: 'Drive', options: [{ id: 'm', label: 'Motor' }, { id: 'h', label: 'Hand' }] }],
    concepts: [
      { id: 'k1', name: 'Fast', picks: { p: 'm' } },
      { id: 'k2', name: '', picks: {} },
      { id: 'k3', name: 'Clash', picks: { p: 'h' } },
    ],
    conceptChecks: [
      { id: 'k1', complete: true, conflicts: [] },
      { id: 'k2', complete: false, conflicts: [] },
      { id: 'k3', complete: true, conflicts: [{}] },
    ],
  };
  const btn = (h) => h.$('[data-action="import-concepts"]');
  const box = (h, id) => h.$(`[data-concept="box:${id}"] input`);

  test('without a morphological box the button is disabled with the reason, until one is added', async () => {
    const others = {};
    const h = await mount(null, { instances: project(others).instances });
    assertEqual(btn(h).disabled, true);
    assertEqual(btn(h).title, tr('conceptsNoSource'));
    others.box = { module: 'morphological-box', read: BOX };
    h.eventBus.emit('module:added', {});
    await until(() => !btn(h).disabled, 'enabled');
    unmountAll();
  });

  test('in a closed project both import buttons are disabled with the reason', async () => {
    const h = await mount(null, { stateManager: CLOSED, instances: project({ box: { module: 'morphological-box', read: BOX }, pc: { module: 'pairwise-comparison', read: {} } }).instances });
    for (const a of ['import-concepts', 'import-criteria']) {
      assertEqual(h.$(`[data-action="${a}"]`).disabled, true, a);
      assertEqual(h.$(`[data-action="${a}"]`).title, 'app.projectReadOnly', a);
    }
    unmountAll();
  });

  test('incomplete and conflicting concepts are marked and not preselected; the choice is appended in one step', async () => {
    const others = { box: { module: 'morphological-box', read: BOX } };
    const h = await mount(null, { instances: project(others).instances });
    btn(h).click();
    await until(() => h.forms.length === 1 && !!box(h, 'k3'), 'dialog');
    assertDeepEqual(['k1', 'k2', 'k3'].map((k) => box(h, k).checked), [true, false, false]);
    assertTrue(h.text('[data-concept="box:k2"]').includes(tr('conceptIncomplete')), 'incomplete');
    assertTrue(h.text('[data-concept="box:k2"]').includes(tr('unnamedConcept', { n: 2 })), 'placeholder');
    assertTrue(h.text('[data-concept="box:k3"]').includes(tr('conceptConflict')), 'conflict');
    box(h, 'k3').click();
    await settle();
    h.forms[0].confirm();
    await until(() => h.vm().model.alternatives.length === 2, 'imported');
    assertEqual(h.forms.length, 0);
    assertDeepEqual(h.vm().model.alternatives.map((a) => [a.name, a.note, a.origin.conceptId]), [['Fast', 'Drive: Motor', 'k1'], ['Clash', 'Drive: Hand', 'k3']]);
    // The source goes away: the copy stays, no error.
    delete others.box;
    h.eventBus.emit('module:removed', {});
    await until(() => btn(h).disabled, 'no source left');
    assertEqual(h.vm().model.alternatives.length, 2);
    assertDeepEqual(h.notes.filter(([, kind]) => kind === 'error'), []);
    assertTrue(h.inst.historyStep('undo'), 'undo');
    assertEqual(h.vm().model.alternatives.length, 0);
    unmountAll();
  });

  test('a concept taken over before is disabled', async () => {
    const h = await mount({ ...W, scores: {}, alternatives: [{ id: 'A', name: 'x', note: '', origin: { instanceId: 'box', conceptId: 'k1' } }] },
      { instances: project({ box: { module: 'morphological-box', read: BOX } }).instances });
    btn(h).click();
    await until(() => h.forms.length === 1 && !!box(h, 'k1'), 'dialog');
    assertEqual(box(h, 'k1').disabled, true);
    assertEqual(box(h, 'k1').checked, false);
    assertTrue(h.text('[data-concept="box:k1"]').includes(tr('conceptKnown')), 'marked');
    h.forms[0].cancel();
    unmountAll();
  });

  test('more than 12 solutions: the dialog stays open and says why', async () => {
    const concepts = Array.from({ length: 13 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, picks: { p: 'm' } }));
    const read = { ...BOX, concepts, conceptChecks: concepts.map(({ id }) => ({ id, complete: true, conflicts: [] })) };
    const h = await mount(null, { instances: project({ box: { module: 'morphological-box', read } }).instances });
    btn(h).click();
    await until(() => h.forms.length === 1 && !!box(h, 'c12'), 'dialog');
    h.forms[0].confirm();
    assertEqual(h.forms.length, 1);
    assertEqual(h.vm().model.alternatives.length, 0);
    assertDeepEqual(h.notes, [[`modules.${ID}.maxAlternatives`, 'error']]);
    h.forms[0].cancel();
    unmountAll();
  });

  test('boxes without concepts: a notice instead of an empty dialog; an unreadable box: an error', async () => {
    const h = await mount(null, { instances: project({ box: { module: 'morphological-box', read: { parameters: [], concepts: [], conceptChecks: [] } } }).instances });
    btn(h).click();
    await until(() => h.notes.length === 1, 'notice');
    assertDeepEqual(h.notes[0], [tr('conceptsNone'), 'info']);
    assertEqual(h.forms.length, 0);
    const warn = console.warn;
    console.warn = () => {};
    try {
      const h2 = await mount(null, { instances: { ...project({ box: { module: 'morphological-box', read: {} } }).instances, read: async () => { throw new Error('broken'); } } });
      btn(h2).click();
      await until(() => h2.notes.length === 1, 'error');
      assertDeepEqual(h2.notes[0], [tr('importFailed'), 'error']);
    } finally { console.warn = warn; }
    unmountAll();
  });
});

suite('solution-selection view — taking over criteria', () => {
  const done = {
    criteria: [
      { text: ' time ', nodeId: null, path: '' }, { text: 'Safety', nodeId: null, path: '' },
      { text: 'Taste', nodeId: 'n1', path: 'Guest › hot' }, { text: 'Taste', nodeId: 'n2', path: 'Guest › fresh' },
    ],
    result: { scores: [4, 2, 0, 2], maxScore: 4, ranking: [] },
  };
  const OTHERS = {
    open: { module: 'pairwise-comparison', read: { criteria: done.criteria, result: null } },
    done: { module: 'pairwise-comparison', title: 'Workshop', read: done },
  };
  const btn = (h) => h.$('[data-action="import-criteria"]');
  const row = (h, i) => h.$(`[data-import-criterion="${i}"]`);

  test('without a comparison the button is disabled with the reason', async () => {
    const h = await mount(P);
    assertEqual(btn(h).disabled, true);
    assertEqual(btn(h).title, tr('criteriaNoSource'));
    unmountAll();
  });

  test('unfinished comparisons are disabled; weights, paths and must matches are shown; one step', async () => {
    const h = await mount({ ...P, criteria: P.criteria.map((c) => (c.id === 'time' ? { ...c, weight: 5 } : c)) }, { instances: project(OTHERS).instances });
    btn(h).click();
    await until(() => h.forms.length === 1 && !!row(h, 3), 'dialog');
    assertEqual(h.$('[data-comparison="open"] input').disabled, true);
    assertTrue(h.text('[data-comparison="open"]').includes(tr('comparisonOpen')), 'why');
    assertEqual(h.$('[data-comparison="done"] input').checked, true);
    assertTrue(h.text('[data-comparison="done"]').includes('Workshop'), 'title');
    assertTrue(h.text('[data-import-criterion="0"]').includes('5 → 10'), 'old and new weight');
    assertEqual(row(h, 1).querySelector('input').disabled, true);
    assertTrue(h.text('[data-import-criterion="1"]').includes(tr('criterionIsMust')), 'must');
    assertTrue(h.text('[data-import-criterion="2"]').includes('Guest › hot'), 'path');
    assertTrue(h.text('[data-import-criterion="3"]').includes('Guest › fresh'), 'path');
    h.forms[0].confirm();
    await until(() => h.vm().model.criteria.length === 5, 'imported');
    assertDeepEqual(h.vm().model.criteria.map((c) => [c.name, c.weight]), [['Safety', 5], ['Cost', 8], ['Time', 10], ['Taste', 1], ['Taste', 6]]);
    assertTrue(h.inst.historyStep('undo'), 'undo');
    assertEqual(h.vm().model.criteria.length, 3);
    assertEqual(h.inst.historyCan('undo'), false);
    unmountAll();
  });

  test('with only unfinished comparisons nothing can be taken over', async () => {
    const h = await mount(P, { instances: project({ open: OTHERS.open }).instances });
    btn(h).click();
    await until(() => h.forms.length === 1 && !!h.$('[data-comparison="open"]'), 'dialog');
    assertEqual(row(h, 0), null);
    h.forms[0].confirm();
    assertEqual(h.vm().model.criteria.length, 3);
    unmountAll();
  });
});

suite('solution-selection view — decision and hand-over', () => {
  const button = (h) => h.$('[data-action="hand-over"]');
  const decided = (/** @type {string} */ alternativeId) => ({ ...P, decision: { alternativeId, reason: 'why' } });
  const hint = (h) => h.text('[data-decision-hint]') ?? '';

  test('the select decides, the empty choice takes it back, the reason stays', async () => {
    const h = await mount({ ...P, decision: { alternativeId: null, reason: 'why' } });
    const select = h.$('[data-ref="decision"]');
    assertEqual(select.value, '');
    select.value = 'B';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => h.vm().model.decision.alternativeId === 'B', 'decided');
    assertEqual(h.$('[data-ref="reason"]').value, 'why');
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => h.vm().model.decision.alternativeId === null, 'taken back');
    assertEqual(h.vm().model.decision.reason, 'why');
    h.vm().model.decide({ alternativeId: 'C' });
    await until(() => select.value === 'C', 'the select follows the model');
    unmountAll();
  });

  test('an excluded or non-leading solution shows a hint, the leader does not', async () => {
    assertEqual(hint(await mount(decided('C'))), tr('decisionExcluded'));
    assertEqual(hint(await mount(decided('A'))), tr('decisionNotLeading'));
    assertEqual(hint(await mount(decided('B'))), '');
    assertEqual(hint(await mount(P)), '');
    unmountAll();
  });

  test('without a leader only an excluded solution shows the hint', async () => {
    const open = { ...decided('B'), pughRatings: {} };
    assertEqual(hint(await mount(open)), '');
    assertEqual(hint(await mount({ ...open, decision: { alternativeId: 'A', reason: '' } })), '');
    assertEqual(hint(await mount({ ...open, decision: { alternativeId: 'C', reason: '' } })), tr('decisionExcluded'));
    unmountAll();
  });

  test('blocked without a decision and in a closed project', async () => {
    let h = await mount(P);
    assertEqual(button(h).disabled, true);
    assertEqual(button(h).title, tr('handoverNeedsDecision'));
    h = await mount(null, { stateManager: CLOSED });
    assertEqual(button(h).disabled, true);
    assertEqual(button(h).title, 'app.projectReadOnly');
    unmountAll();
  });

  test('adds a task list with the task and opens it', async () => {
    const p = project({}, { ok: true, results: [{ result: { instanceId: 'new' } }, { result: { value: 't' } }, {}] });
    const h = await mount(decided('B'), { instances: p.instances });
    const opened = [];
    h.eventBus.on('module:activated', (x) => opened.push(x));
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertDeepEqual({ ...opened[0] }, { instanceId: 'new' });
    assertDeepEqual(p.calls[0].map((op) => op.op), ['module.add', 'instance.call', 'instance.call']);
    assertEqual(p.calls[0][2].args[0].text, tr('taskText', { name: 'Solution B' }));
    unmountAll();
  });

  test('uses the first task list; an unnamed solution goes over with its placeholder', async () => {
    const p = project({ list: { module: 'todo' } }, { ok: true, results: [{ result: { value: 't' } }, {}] });
    const h = await mount({ ...decided('B'), alternatives: P.alternatives.map((a) => ({ ...a, name: '' })) }, { instances: p.instances });
    const opened = [];
    h.eventBus.on('module:activated', (x) => opened.push(x));
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertEqual(opened[0].instanceId, 'list');
    assertDeepEqual(p.calls[0].map((op) => op.op), ['instance.call', 'instance.call']);
    assertEqual(p.calls[0][1].args[0].text, tr('taskText', { name: tr('unnamedAlternative', { n: 2 }) }));
    unmountAll();
  });

  test('a failed stack is reported in the app language and opens nothing', async () => {
    const h = await mount(decided('B'), { instances: project({}).instances });
    const opened = [];
    h.eventBus.on('module:activated', (x) => opened.push(x));
    const { warn, error } = console;
    console.warn = () => {};
    console.error = () => {};
    try {
      button(h).click();
      await until(() => h.notes.length === 1, 'message');
    } finally { Object.assign(console, { warn, error }); }
    assertTrue(h.notes[0][0].includes(tr('handoverFailed')), h.notes[0][0]);
    assertEqual(h.notes[0][1], 'error');
    assertEqual(opened.length, 0);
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

  test('the fields show their own entry after adding, moving and removing', async () => {
    const h = await mount(null);
    const shown = (attr) => [...h.container.querySelectorAll(`[data-${attr}]`)].map((el) => el.value).join();
    const names = (list) => list.map((x) => x.name).join();
    const { model } = h.vm();
    const same = (what) => until(() => shown('alternative-name') === names(model.alternatives) && shown('criterion-name') === names(model.criteria)
      && shown('criterion-weight') === model.criteria.map((c) => c.weight).join(), what);
    for (const [i, n] of ['A', 'B', 'C'].entries()) {
      model.addAlternative({});
      model.addCriterion({});
      await settle();
      model.alternatives[i].name = n;
      model.criteria[i].name = `K${n}`;
      model.criteria[i].weight = i + 1;
      await settle();
    }
    await same('added');
    model.moveAlternative({ alternativeId: model.alternatives[0].id, to: 1 });
    model.moveCriterion({ criterionId: model.criteria[0].id, to: 2 });
    await same('moved');
    h.inst.historyStep('undo');
    await same('undone');
    model.removeAlternative({ alternativeId: model.alternatives[0].id });
    model.removeCriterion({ criterionId: model.criteria[0].id });
    await same('removed');
    // The fields write to the entry they show.
    const last = h.container.querySelectorAll('[data-alternative-name]')[1];
    type(last, 'C2');
    assertEqual(model.alternatives[1].name, 'C2');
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
