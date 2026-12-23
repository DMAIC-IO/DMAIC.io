/**
 * DoE Planner: the three tabs in the browser — the real module with the
 * real template: which section shows, what stands above the tabs, the
 * factor and response tables and the reason in place of a missing design.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { setFields } from '../../../js/core/model.js';
import { mount, ready, plan, threeFactors, settle, de } from './view-harness.js';

const TABS = ['factors', 'design', 'runs'];
const section = (h, id) => h.$(`.doe__tab--${id}`);
const shown = (h) => TABS.filter((id) => getComputedStyle(section(h, id)).display !== 'none');
const tab = (h, id) => h.$(`[role="tab"][data-tab="${id}"]`);

suite('doe-planner tabs: sections', () => {
  test('one section shows at a time; a click on a tab shows its section', async () => {
    const h = await ready(plan());
    assertDeepEqual(shown(h), ['factors']);
    for (const id of ['design', 'runs', 'factors']) {
      tab(h, id).click();
      await settle();
      assertDeepEqual(shown(h), [id]);
      assertEqual(h.vm().model.tab, id);
      assertDeepEqual(TABS.map((t) => tab(h, t).getAttribute('aria-selected')), TABS.map((t) => String(t === id)));
      assertDeepEqual(TABS.map((t) => tab(h, t).classList.contains('dmike-tab--active')), TABS.map((t) => t === id));
    }
  });

  test('project switch and summary stand outside the sections', async () => {
    const h = await ready(plan());
    for (const sel of ['.doe__project-check', '.doe__summary-card']) {
      assert(h.$(sel), sel);
      assertEqual(h.$(sel).closest('.doe__tab'), null, sel);
    }
  });

  test('each part stands on its tab', async () => {
    const h = await ready(plan());
    const at = (sel) => TABS.find((id) => section(h, id).querySelector(sel));
    assertEqual(at('.doe__name-input'), 'factors');
    assertEqual(at('.doe__factor-row'), 'factors');
    assertEqual(at('.doe__response-row'), 'factors');
    assertEqual(at('.doe__design-options'), 'design');
    assertEqual(at('.doe__replicates-input'), 'design');
    assertEqual(at('.doe__eval-region'), 'design');
    assertEqual(at('.doe__preview-wrap'), 'runs');
    assertEqual(at('.doe__datasheet-create-btn'), 'runs');
  });
});

suite('doe-planner tabs: tables', () => {
  test('one table row per factor; "hard to change" is named per factor', async () => {
    const h = await mount(plan({ factors: threeFactors() }));
    assertEqual(h.$$('.doe__factors-table tbody tr.doe__factor-row').length, 3);
    const names = h.$$('.doe__factor-hard-check').map((el) => el.getAttribute('aria-label'));
    assertDeepEqual(names, ['A', 'B', 'C'].map((f) => `${f}: ${de('factorHardToChange')}`));
    const levels = h.$$('.doe__factor-level-input').map((el) => el.getAttribute('aria-label'));
    assertDeepEqual(levels.slice(0, 2), [1, 2].map((n) => `A: ${de('colLevels')} ${n}`));
  });

  test('one table row per response', async () => {
    const h = await mount(plan({ responses: [{ name: 'Y', unit: '' }, { name: 'Z', unit: '' }] }));
    assertEqual(h.$$('.doe__responses-table tbody tr.doe__response-row').length, 2);
  });
});

suite('doe-planner tabs: missing design', () => {
  test('an open factor: both result tabs name it and lead to the factors', async () => {
    const h = await mount(plan({ tab: 'runs', factors: [plan().factors[0], { ...plan().factors[1], levels: ['', ''] }] }));
    for (const id of ['design', 'runs']) {
      assertEqual(section(h, id).querySelector('.doe__placeholder p').textContent, de('missing_factorLevels', { factor: 'B' }), id);
      assert(section(h, id).querySelector('.doe__go-factors-btn'), id);
    }
    section(h, 'runs').querySelector('.doe__go-factors-btn').click();
    await settle();
    assertDeepEqual(shown(h), ['factors']);
    assert(document.activeElement === tab(h, 'factors'), 'the focus goes along');
  });

  test('a missing choice of the design type gets no button', async () => {
    const h = await mount(plan({ designType: 'frac' }));
    assertEqual(section(h, 'design').querySelector('.doe__placeholder p').textContent, de('missing_noResolution'));
    assertEqual(h.$$('.doe__go-factors-btn').length, 0);
  });

  test('a plan that becomes invalid keeps its design below the reason', async () => {
    const h = await ready(plan());
    assertEqual(h.$$('.doe__placeholder').length, 0);
    setFields(h.vm().model, { responses: [{ name: '', unit: '' }] });
    await settle();
    for (const id of ['design', 'runs']) {
      assertEqual(section(h, id).querySelector('.doe__placeholder p').textContent, de('missing_unnamedResponse'), id);
    }
    assert(section(h, 'runs').querySelector('.doe__preview-wrap'), 'the run table stays');
    assert(section(h, 'design').querySelector('.doe__eval-region'), 'the evaluation stays');
  });

  test('a valid plan without a design: says that it is being made, and why it could not', async () => {
    const h = await mount(plan({ tab: 'runs' }));
    const texts = () => ['design', 'runs'].map((id) => section(h, id).querySelector('.doe__placeholder p')?.textContent);
    assertDeepEqual(texts(), [de('configReady'), de('configReady')]);
    h.vm().applyGenerated = () => { throw new Error('test: no design'); };
    await h.done();
    assertEqual(h.vm().model.design, null);
    assertDeepEqual(texts(), [de('generateFailed'), de('generateFailed')]);
    assertEqual(h.$$('.doe__go-factors-btn').length, 0);
  });
});
