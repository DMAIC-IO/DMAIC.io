/**
 * Benefit tracking: the mounted module (real viewmodel, real template).
 * Amounts and totals, missing entries, rejections at the field, adding lines
 * and the texts of the project charter.
 */
import { suite, test, assertDeepEqual, assertEqual, assertTrue, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { registerReader } from '../../js/core/source.js';
import { bumpWorksheetRevision } from '../../js/core/source-revisions.js';
import mod from '../../js/modules/benefit-tracking/viewmodel/viewmodel.js';
import { COSTS, FULL, GOAL, bookings, withCost, withLine } from './benefit-tracking/fixtures.js';

const ID = 'benefit-tracking';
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
  return mountNext(model, 'bt-1', over);
}

/**
 * Mount without removing the instances already there.
 * @param {object|null} model @param {string} instanceId
 * @param {any} [over] context parts; `charters`: goals per project charter, read live, 'unread' while its module is not loaded
 */
async function mountNext(model, instanceId, { charters = {}, ...over } = {}) {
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
  const stateManager = {
    getModuleState: (id) => states[id] ?? null,
    setModuleState: (id, s) => { states[id] = s; },
    getProjectCycle: () => 'dmaic',
    get: (path) => (path === 'phases' ? { define: Object.keys(charters).map((id) => ({ instanceId: id, moduleId: 'project-charter' })) } : undefined),
    getChartEdits: () => null,
    setChartEdit: () => {},
  };
  registerReader(stateManager, (id) => {
    if (charters[id] === 'unread') throw Object.assign(new Error('not_loaded'), { code: 'not_loaded' });
    return { goals: charters[id] ?? [] };
  }, async () => false);
  const context = {
    instanceId,
    instances: { list: ({ modules } = {}) => (modules?.includes('project-charter') ? Object.keys(charters).map((id) => ({ instanceId: id, title: `Charter ${id}` })) : []), read: async () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager,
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

const cell = (/** @type {string} */ id, /** @type {string} */ name) => `[data-benefit="${id}"] [data-cell="${name}"]`;
const field = (/** @type {string} */ id, /** @type {string} */ name) => `[data-benefit="${id}"] [data-field="${name}"]`;
const total = (/** @type {string} */ kind, /** @type {string} */ name) => `[data-total="${kind}"] [data-cell="${name}"]`;
const type = (/** @type {any} */ el, /** @type {string} */ value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };
/** Intl puts a no-break space before the sign. @param {string|undefined} s */
const plain = (s) => s?.replace(/\u00a0/g, ' ');

suite('benefit-tracking view — amounts', () => {
  test('lines, totals and key figures in the app language', async () => {
    const h = await mount(FULL);
    assertEqual(plain(h.text(cell('scrap', 'planned'))), '10.000,00 €');
    assertEqual(plain(h.text(cell('scrap', 'share'))), '80,0 %');
    assertEqual(h.text(cell('calls', 'planned')), '–');
    assertEqual(plain(h.text(cell('calls', 'share'))), '75,0 %');
    assertEqual(plain(h.text(total('hard', 'realized'))), '23.300,00 €');
    assertEqual(h.text(total('soft', 'realized')), '–');
    assertEqual(plain(h.text('[data-kpi="share"]')), '99,1 %');
    assertEqual(h.text('[data-kpi="incomplete"]'), '0');
    assertEqual(h.text('[data-message="unvalued"]'), tr('unvalued', { n: 1 }));
    unmountAll();
  });

  test('typing a quantity updates amount and total; clearing it leaves it open, not 0', async () => {
    const h = await mount(FULL);
    const input = h.$(field('scrap', 'realizedQuantity'));
    type(input, '4000');
    await until(() => plain(h.text(cell('scrap', 'realized'))) === '10.000,00 €', 'amount');
    assertEqual(plain(h.text(total('hard', 'realized'))), '25.300,00 €');
    type(input, '');
    await until(() => h.text(cell('scrap', 'realized')) === '–', 'open');
    assertEqual(h.vm().model.benefits[0].realizedQuantity, null);
    assertEqual(h.text(total('hard', 'share')), '–');
    assertEqual(h.text('[data-message="incomplete"]'), tr('incomplete', { n: 1 }));
    unmountAll();
  });

  test('a negative plan is refused at the field, a negative result is not', async () => {
    const h = await mount(FULL);
    const planned = h.$(field('scrap', 'plannedQuantity'));
    type(planned, '-5');
    planned.dispatchEvent(new Event('change', { bubbles: true }));
    assertEqual(planned.getAttribute('aria-invalid'), 'true');
    assertEqual(h.vm().model.benefits[0].plannedQuantity, 4000);
    type(h.$(field('scrap', 'realizedQuantity')), '-400');
    await until(() => plain(h.text(cell('scrap', 'realized')))?.includes('1.000,00') === true, 'loss');
    assertEqual(h.vm().model.benefits[0].realizedQuantity, -400);
    unmountAll();
  });

  test('a line that turns soft moves to the other total', async () => {
    const h = await mount(withLine('calls', { unitValue: 10 }));
    const kind = h.$(field('rework', 'kind'));
    kind.value = 'soft';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => plain(h.text(total('hard', 'planned'))) === '10.000,00 €', 'hard');
    assertEqual(plain(h.text(total('soft', 'planned'))), '25.500,00 €');
    unmountAll();
  });

  test('the currency changes the sign and converts nothing', async () => {
    const h = await mount(FULL);
    const select = h.$('[data-ref="currency"]');
    select.value = 'USD';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => plain(h.text(cell('scrap', 'planned'))) === '10.000,00 $', 'dollar');
    unmountAll();
  });
});

suite('benefit-tracking view — lines', () => {
  test('without lines a sentence says what to do; adding one focuses its name', async () => {
    const h = await mount(null);
    assertEqual(h.text('[data-empty]'), tr('emptyState'));
    h.$('[data-action="add-benefit"]').click();
    await until(() => document.activeElement?.getAttribute('data-field') === 'name', 'focus');
    assertEqual(h.vm().model.benefits.length, 1);
    await until(() => h.$('[data-empty]') === null, 'sentence gone');
    unmountAll();
  });

  test('at the limit the button is locked and says why', async () => {
    const h = await mount({ currency: 'EUR', benefits: Array.from({ length: 50 }, (_, i) => ({ ...FULL.benefits[0], id: `b${i}` })) });
    const add = h.$('[data-action="add-benefit"]');
    assertEqual(add.disabled, true);
    assertEqual(add.title, tr('maxBenefits'));
    unmountAll();
  });
});

suite('benefit-tracking view — costs and payback', () => {
  const costField = (/** @type {string} */ id, /** @type {string} */ name) => `[data-cost="${id}"] [data-field="${name}"]`;
  const costTotal = (/** @type {string} */ row, /** @type {string} */ name) => `[data-cost-total="${row}"] [data-cell="${name}"]`;

  test('sums per kind and the payback of both sides, no sentence when nothing is missing', async () => {
    const h = await mount({ ...FULL, costs: COSTS });
    assertEqual(plain(h.text(costTotal('once', 'actual'))), '12.780,00 €');
    assertEqual(plain(h.text(costTotal('yearly', 'planned'))), '2.000,00 €');
    assertEqual(h.text(costTotal('payback', 'planned')), '6,6');
    assertEqual(h.text(costTotal('payback', 'actual')), '7,2');
    assertEqual(h.$('[data-payback-reason]'), null);
    unmountAll();
  });

  test('a cleared amount leaves the payback open and says why; entering it brings it back', async () => {
    const h = await mount({ ...FULL, costs: COSTS });
    type(h.$(costField('scale', 'actual')), '');
    await until(() => h.text(costTotal('payback', 'actual')) === '–', 'open');
    assertEqual(h.text(costTotal('payback', 'planned')), '6,6');
    assertEqual(h.text('[data-payback-reason="realized"]'), `${tr('paybackSide_realized')}: ${tr('paybackReason_costsIncomplete')}`);
    assertEqual(h.$('[data-payback-reason="planned"]'), null);
    type(h.$(costField('scale', 'actual')), '11000');
    await until(() => h.$('[data-payback-reason]') === null, 'back');
    unmountAll();
  });

  test('every reason has a text', async () => {
    const h = await mount({ ...FULL, benefits: [], costs: withCost('service', { planned: 1 }) });
    assertEqual(h.container.querySelectorAll('[data-payback-reason]').length, 2);
    for (const s of ['noCosts', 'costsIncomplete', 'noBenefit', 'benefitIncomplete', 'notCovered']) {
      assertTrue(tr(`paybackReason_${s}`) !== `paybackReason_${s}`, s);
    }
    unmountAll();
  });

  test('without costs a sentence says what they are for; adding one focuses its name', async () => {
    const h = await mount(FULL);
    assertEqual(h.text('[data-empty-costs]'), tr('emptyCosts'));
    h.$('[data-action="add-cost"]').click();
    await until(() => document.activeElement?.closest('[data-cost]') !== null, 'focus');
    assertEqual(document.activeElement?.getAttribute('data-field'), 'name');
    assertEqual(h.vm().model.costs.length, 1);
    unmountAll();
  });
});

suite('benefit-tracking view — bookings per month', () => {
  const bookingField = (/** @type {string} */ id, /** @type {string} */ name) => `[data-booking="${id}"] [data-field="${name}"]`;
  const choose = (/** @type {any} */ el, /** @type {string} */ value) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); };

  /** @param {HTMLElement} el @returns {boolean} */
  const shown = (el) => el.style.display !== 'none';

  test('a booked quantity replaces the yearly entry, clearing it brings the entry back', async () => {
    const h = await mount(FULL);
    assertEqual(h.$('[data-action="add-booking"]'), null);
    choose(h.$('[data-ref="booking-benefit"]'), 'scrap');
    await until(() => h.$('[data-action="add-booking"]') !== null, 'button');
    assertEqual(h.text('[data-booking-result]'), tr('bookingsNone'));
    h.$('[data-action="add-booking"]').click();
    await until(() => document.activeElement?.closest('[data-booking]') !== null, 'focus');
    assertEqual(document.activeElement?.getAttribute('data-field'), 'quantity');
    assertTrue(shown(h.$(field('scrap', 'realizedQuantity'))), 'an empty month changes nothing');
    type(document.activeElement, '300');
    await until(() => h.text('[data-booked-quantity]') === '3.600', 'projected quantity');
    await until(() => !shown(h.$(field('scrap', 'realizedQuantity'))), 'the yearly field is gone');
    assertEqual(plain(h.text(cell('scrap', 'realized'))), '9.000,00 €');
    assertEqual(plain(h.text('[data-booking] [data-cell="amount"]')), '750,00 €');
    assertEqual(h.text('[data-message="projected"]'), tr('projected', { n: 1 }));
    type(h.$('[data-booking] [data-field="quantity"]'), '');
    await until(() => shown(h.$(field('scrap', 'realizedQuantity'))), 'yearly entry');
    assertEqual(h.$(field('scrap', 'realizedQuantity')).value, '3200');
    assertEqual(plain(h.text(cell('scrap', 'realized'))), '8.000,00 €');
    unmountAll();
  });

  test('a month booked twice is refused at the field with the reason', async () => {
    const h = await mount(withLine('scrap', { bookings: bookings([2026, 1, 300], [2026, 2, 200]) }));
    choose(h.$('[data-ref="booking-benefit"]'), 'scrap');
    await until(() => h.$(bookingField('m2', 'month'))?.value === '2', 'months');
    assertEqual(h.$(bookingField('m2', 'month')).selectedOptions[0].textContent, 'Februar');
    choose(h.$(bookingField('m2', 'month')), '1');
    assertEqual(h.$(bookingField('m2', 'month')).getAttribute('aria-invalid'), 'true');
    assertEqual(h.vm().model.benefits[0].bookings[1].month, 2);
    unmountAll();
  });

  test('a whole new list from an agent takes bookings away and brings them', async () => {
    const h = await mount(withLine('scrap', { bookings: bookings([2026, 1, 300]) }));
    h.vm().model.benefits = structuredClone(FULL.benefits);
    await until(() => shown(h.$(field('scrap', 'realizedQuantity'))), 'yearly entry');
    h.vm().model.benefits = withLine('scrap', { bookings: bookings([2026, 1, 200]) }).benefits;
    await until(() => !shown(h.$(field('scrap', 'realizedQuantity'))) && h.text('[data-booked-quantity]') === '2.400', 'booked');
    unmountAll();
  });

  test('the sentence names months, sum and projection; a removed line closes the table', async () => {
    const h = await mount(withLine('scrap', { bookings: bookings([2026, 1, 300], [2026, 2, 200], [2026, 3, 400]) }));
    choose(h.$('[data-ref="booking-benefit"]'), 'scrap');
    await until(() => h.$('[data-booking-result]') !== null, 'sentence');
    assertEqual(h.text('[data-booking-result]'), tr('bookingsProjected', { n: 3, from: '01/2026', to: '03/2026', booked: '900', perYear: '3.600', unit: 'pcs' }));
    h.vm().model.removeBenefit({ benefitId: 'scrap' });
    await until(() => h.$('[data-booking]') === null && h.$('[data-ref="booking-benefit"]').value === '', 'closed');
    unmountAll();
  });
});

suite('benefit-tracking view — cautious value', () => {
  const LINK = { instanceId: 'pc', goalId: 'g1' };
  const cautious = (/** @type {string} */ id, /** @type {string} */ name) => `[data-cautious-line="${id}"] [data-cell="${name}"]`;
  const select = (/** @type {string} */ id) => `[data-cautious-line="${id}"] [data-field="goal"]`;
  const choose = (/** @type {any} */ el, /** @type {string} */ value) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); };
  const labels = (/** @type {any} */ el) => [...el.options].map((o) => o.textContent.trim());

  test('without a goal in a charter the section says what is needed', async () => {
    const h = await mount(FULL);
    assertEqual(h.text('[data-no-goals]'), tr('cautiousNoGoals'));
    assertEqual(h.$('[data-cautious] table'), null);
    const empty = await mount(null);
    assertEqual(empty.$('[data-cautious]'), null);
    unmountAll();
  });

  test('choosing a goal shows limit, share and amount; removing it takes them away', async () => {
    const h = await mount({ ...FULL, benefits: FULL.benefits.slice(0, 1) }, { charters: { pc: [GOAL] } });
    assertEqual(h.$('[data-cautious-total]'), null);
    assertDeepEqual(labels(h.$(select('scrap'))), [tr('noGoal'), 'Shorter delivery time']);
    choose(h.$(select('scrap')), JSON.stringify(['pc', 'g1']));
    await until(() => plain(h.text(cautious('scrap', 'amount'))) === '3.200,00 €', 'amount');
    assertDeepEqual(['baseline', 'current', 'limit', 'quantity'].map((c) => h.text(cautious('scrap', c))), ['38', '33', '36', '1.280']);
    assertEqual(plain(h.text(cautious('scrap', 'factor'))), '40,0 %');
    assertEqual(plain(h.text('[data-cautious-total="hard"] [data-cell="amount"]')), '3.200,00 €');
    assertEqual(plain(h.text(total('hard', 'realized'))), '8.000,00 €');
    assertEqual(h.container.querySelectorAll('[data-assumptions] li').length, 4);
    choose(h.$(select('scrap')), '');
    await until(() => h.text(cautious('scrap', 'amount')) === '–', 'removed');
    assertEqual('goal' in h.vm().model.toJSON().benefits[0], false);
    unmountAll();
  });

  test('a stored link is selected; a missing interval is named and follows the charter', async () => {
    const charters = { pc: [{ ...GOAL, confidenceInterval: '' }] };
    const h = await mount(withLine('scrap', { goal: LINK }), { charters });
    assertEqual(h.$(select('scrap')).selectedOptions[0].textContent.trim(), 'Shorter delivery time');
    assertEqual(h.text('[data-cautious-note="scrap"]'), `Less scrap: ${tr('cautiousReason_valuesMissing', { entries: tr('goalValue_interval') })}`);
    assertEqual(h.text(cautious('scrap', 'amount')), '–');
    assertEqual(h.text('[data-message="cautious-open"]'), tr('cautiousOpen', { n: 2 }));
    charters.pc = [{ ...GOAL }];
    bumpWorksheetRevision('pc');
    await until(() => plain(h.text(cautious('scrap', 'amount'))) === '3.200,00 €', 'live');
    assertEqual(h.$('[data-cautious-note]'), null);
    assertEqual(h.text('[data-message="cautious-open"]'), tr('cautiousOpen', { n: 1 }));
    unmountAll();
  });

  test('a deleted goal keeps an option of its own and is named', async () => {
    const h = await mount(withLine('scrap', { goal: LINK }), { charters: { pc: [] } });
    assertEqual(h.$(select('scrap')).selectedOptions[0].textContent.trim(), tr('goalGone'));
    assertEqual(h.text('[data-cautious-note="scrap"]'), `Less scrap: ${tr('cautiousReason_goalMissing')}`);
    unmountAll();
  });

  test('while the charter is not loaded the link stays selected and is called loading, not gone', async () => {
    const charters = { pc: /** @type {any} */ ('unread') };
    const h = await mount(withLine('scrap', { goal: LINK }), { charters });
    const chosen = () => h.$(select('scrap')).selectedOptions[0].textContent.trim();
    assertEqual(chosen(), tr('goalUnread'));
    assertEqual(h.$(select('scrap')).value, JSON.stringify(['pc', 'g1']));
    assertEqual(h.text('[data-cautious-note="scrap"]'), `Less scrap: ${tr('cautiousReason_goalUnread')}`);
    charters.pc = [GOAL];
    bumpWorksheetRevision('pc');
    await until(() => chosen() === 'Shorter delivery time', 'loaded');
    charters.pc = [];
    bumpWorksheetRevision('pc');
    await until(() => chosen() === tr('goalGone'), 'deleted');
    unmountAll();
  });

  test('an unproven improvement is said; several charters are told apart; an unnamed line has its placeholder', async () => {
    const h = await mount(withLine('scrap', { goal: LINK, name: '' }), { charters: { pc: [{ ...GOAL, confidenceInterval: '[27; 39]' }], other: [{ ...GOAL, description: '', metric: '' }] } });
    assertEqual(h.text('[data-cautious-note="scrap"]'), `${tr('unnamedBenefit', { n: 1 })}: ${tr('cautiousUnproven')}`);
    assertEqual(h.text('[data-cautious-line="scrap"] td'), tr('unnamedBenefit', { n: 1 }));
    assertDeepEqual(labels(h.$(select('rework'))), [tr('noGoal'), 'Charter pc: Shorter delivery time', `Charter other: ${tr('unnamedGoal', { n: 1 })}`]);
    unmountAll();
  });
});

suite('benefit-tracking view — texts of the charter', () => {
  /** @param {Record<string, any>} reads benefit per charter id; an error rejects */
  const project = (reads) => ({
    instances: {
      list: ({ modules }) => (modules.includes('project-charter') ? Object.keys(reads).map((instanceId) => ({ instanceId, title: `Charter ${instanceId}` })) : []),
      read: async (id) => { if (reads[id] instanceof Error) throw reads[id]; return { benefit: reads[id] }; },
    },
  });

  test('are shown, follow a change of the charter and go with it', async () => {
    const reads = { c1: { hardSavings: '40 000 €', softSavings: '' } };
    const h = await mount(FULL, project(reads));
    await until(() => h.text('[data-charter-hard]') === '40 000 €', 'shown');
    reads.c1 = { hardSavings: '50 000 €', softSavings: 'Fewer queries' };
    h.eventBus.emit('data:changed', 'module:c1');
    await until(() => h.text('[data-charter-hard]') === '50 000 €' && h.text('[data-charter-soft]') === 'Fewer queries', 'changed');
    delete reads.c1;
    h.eventBus.emit('module:removed', { moduleId: 'project-charter' });
    await until(() => h.$('[data-charter-texts]') === null, 'gone');
    unmountAll();
  });

  test('nothing is shown without a text; an unreadable charter does not hide the others', async () => {
    const empty = await mount(FULL, project({ c1: { hardSavings: '', softSavings: '' } }));
    assertEqual(empty.$('[data-charter-texts]'), null);
    const h = await mount(FULL, project({ c1: new Error('unreadable'), c2: { hardSavings: 'x', softSavings: '' } }));
    await until(() => h.container.querySelectorAll('[data-charter]').length === 1, 'the readable one');
    unmountAll();
  });

  test('are not stored', async () => {
    const h = await mount(FULL, project({ c1: { hardSavings: 'SECRET', softSavings: '' } }));
    await until(() => h.text('[data-charter-hard]') === 'SECRET', 'shown');
    assertTrue(!JSON.stringify(h.vm().model.toJSON()).includes('SECRET'), 'model');
    unmountAll();
  });
});

suite('benefit-tracking view — table menus', () => {
  const JAN = { id: 'm1', year: 2026, month: 1, quantity: 300 };

  test('every table is offered for linking; the bookings keep the benefit they were linked for', async () => {
    const h = await mount({ ...withLine('scrap', { name: '', bookings: [JAN], goal: { instanceId: 'pc', goalId: 'g1' } }), costs: COSTS });
    h.vm().state.bookingBenefitId = 'scrap';
    await settle();
    assertDeepEqual(h.vm().benefitTableExport().link, { table: 'benefits', params: {} });
    assertDeepEqual(h.vm().costTableExport().link, { table: 'costs', params: {} });
    assertDeepEqual(h.vm().cautiousTableExport().link, { table: 'cautious', params: {} });
    assertDeepEqual(h.vm().bookingTableExport().link, { table: 'bookings', params: { benefitId: 'scrap' }, suffix: tr('unnamedBenefit', { n: 1 }) });
    unmountAll();
  });

  test('the export names a line by its position, the linked form does not', async () => {
    const h = await mount(withLine('scrap', { name: '' }));
    const table = h.vm().benefitTableExport();
    assertEqual(table.rows[0][0], tr('unnamedBenefit', { n: 1 }));
    assertEqual(table.linked.rows[0][0], null);
    assertEqual(h.vm().costTableExport(), null);
    unmountAll();
  });
});
