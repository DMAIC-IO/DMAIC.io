/**
 * DoE Planner: the shown tab (view field `tab`) and the reason why there is
 * no design yet (viewmodel/tabs.js) — without a DOM.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { configCheckWith } from '../../../js/modules/doe-planner/domain/read.js';
import { tabsView, REASON_TABS } from '../../../js/modules/doe-planner/viewmodel/tabs.js';

const texts = async (lang) => (await fetch(new URL(`../../../js/modules/doe-planner/resources/i18n/ui.${lang}.json`, import.meta.url))).json();

const FACTORS = [
  { id: 1, name: 'Temp', unit: '', kind: 'continuous', levels: ['20', '40'] },
  { id: 2, name: 'Druck', unit: '', kind: 'continuous', levels: ['1', '5'] },
];

/** The view part over a stored state, with the German texts. @param {object} over */
async function view(over = {}) {
  const ui = await texts('de');
  const model = State.fromJSON({ ...new State().toJSON(), factors: FACTORS, responses: [{ name: 'Yield', unit: '' }], ...over });
  const { ok, reason } = configCheckWith(model, 0);
  const t = (key, params) => {
    assert(typeof ui[key] === 'string', `text ${key}`);
    return ui[key].replace(/\{(\w+)\}/g, (_, k) => String(params?.[k]));
  };
  const own = { model, valid: ok, invalidReason: reason, t };
  return Object.defineProperties(own, Object.getOwnPropertyDescriptors(tabsView(/** @type {any} */ ({}))));
}

suite('doe-planner tabs: stored tab', () => {
  test('a new planner opens on the factors', () => {
    assertEqual(new State().tab, 'factors');
  });

  test('a stored tab is kept, a missing or unknown one falls back to the factors', () => {
    const json = new State().toJSON();
    assertEqual(State.fromJSON({ ...json, tab: 'runs' }).tab, 'runs');
    assertEqual(State.fromJSON({ ...json, tab: 'x' }).tab, 'factors');
    const { tab: _tab, ...without } = json;
    assertEqual(State.fromJSON(without).tab, 'factors');
  });
});

suite('doe-planner tabs: tab bar', () => {
  test('only the shown tab is active, selected and a Tab stop', async () => {
    const v = await view({ tab: 'design' });
    assertDeepEqual(['factors', 'design', 'runs'].map((id) => v.isTab(id)), [false, true, false]);
    assertDeepEqual(['factors', 'design', 'runs'].map((id) => v.tabClass(id)), ['', 'dmike-tab--active', '']);
    assertDeepEqual(['factors', 'design', 'runs'].map((id) => v.tabSelected(id)), ['false', 'true', 'false']);
    assertDeepEqual(['factors', 'design', 'runs'].map((id) => v.tabIndex(id)), [-1, 0, -1]);
  });

  test('goToFactors shows the factors', async () => {
    const v = await view({ tab: 'runs' });
    v.goToFactors();
    assertEqual(v.model.tab, 'factors');
  });
});

suite('doe-planner tabs: what is missing', () => {
  test('a valid plan misses nothing', async () => {
    const v = await view();
    assertEqual(v.missingText, '');
    assertEqual(v.missingOnFactors, false);
  });

  test('a factor without a level is named by its letter; it is fixed on the factors tab', async () => {
    const v = await view({ factors: [FACTORS[0], { ...FACTORS[1], levels: ['1', ''] }] });
    assertEqual(v.missingText, 'Faktor B: Die erste und die letzte Stufe brauchen einen Wert.');
    assertEqual(v.missingOnFactors, true);
  });

  test('a factor without a name has its own text', async () => {
    const v = await view({ factors: [FACTORS[0], { ...FACTORS[1], name: ' ' }] });
    assertEqual(v.missingText, 'Faktor B braucht einen Namen.');
  });

  test('a missing resolution is chosen on the design tab', async () => {
    const v = await view({ designType: 'frac' });
    assertEqual(v.invalidReason, 'noResolution');
    assert(v.missingText.length > 0);
    assertEqual(v.missingOnFactors, false);
  });

  test('every reason has a tab and a text in both languages', async () => {
    const onFactors = ['tooFewFactors', 'duplicateFactorNames', 'incompleteFactor', 'noResponse', 'unnamedResponse', 'allFactorsHard'];
    const onDesign = ['noDesignType', 'twoLevelOnly', 'noResolution', 'noPBDesign', 'bbUnavailable', 'noTaguchiArray',
      'tooFewOptimalRuns', 'source-not-found', 'splitPlotDesignType', 'splitPlotCenterPoints', 'splitPlotSmallPlots'];
    assertDeepEqual({ ...REASON_TABS }, Object.fromEntries([...onFactors.map((r) => [r, 'factors']), ...onDesign.map((r) => [r, 'design'])]));
    const v = await view({ factors: [FACTORS[0], { ...FACTORS[1], name: '' }] });
    for (const lang of ['de', 'en']) {
      const ui = await texts(lang);
      v.t = (key) => ui[key];
      for (const reason of Object.keys(REASON_TABS)) {
        v.invalidReason = reason;
        assert(typeof v.missingText === 'string' && v.missingText !== '', `${lang}: ${reason}`);
      }
    }
  });
});
