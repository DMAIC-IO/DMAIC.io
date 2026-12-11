/**
 * Dashboard tiles read the derived of their model: what a tile shows equals
 * `evaluateDerived` on the same stored state (lessons-learned `stats`,
 * ishikawa `paretoItems`, fmea `stats`, attribute-control-chart `result`).
 * The gate "tile reads derived" (tools/build/module-gates.mjs) keeps tiles
 * from importing the domain function behind a derived; these suites check
 * the numbers are unchanged. control-chart: tests/modules/control-chart/tile.test.js.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { validateSchema, resolveSettings } from '../../js/pages/dashboard/tile-settings.js';
import { readModel } from '../../js/core/model.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { createSource, NO_SOURCE } from '../../js/core/source-reader.js';
import { formatNumber } from '../../js/core/number-format.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';
import lessonsTile from '../../js/modules/lessons-learned/tile/tile.js';
import { State as LessonsState } from '../../js/modules/lessons-learned/domain/model.js';
import ishikawaTile from '../../js/modules/ishikawa/tile/tile.js';
import { State as IshikawaState } from '../../js/modules/ishikawa/domain/model.js';
import fmeaTile from '../../js/modules/fmea/tile/tile.js';
import { State as FmeaState } from '../../js/modules/fmea/domain/model.js';
import { rating, rpn } from '../../js/modules/fmea/domain/rating.js';
import attrTile from '../../js/modules/attribute-control-chart/tile/tile.js';
import { State as AttrState } from '../../js/modules/attribute-control-chart/domain/model.js';

const i18n = { t: (k) => k, getLanguage: () => 'en' };

/** Tile scope the way the host builds it. */
function vmOf(tile, state, extra = {}) {
  const settings = resolveSettings(validateSchema(tile.settings), {});
  return tile.viewModel({ tileId: 't', instanceId: 'i', state, settings, i18n, theme: 'light',
    chartManager: null, stateManager: null, ...extra });
}

/** The model's derived for a stored state, without a mount. */
const derivedOf = (Model, state, src = NO_SOURCE) => evaluateDerived(readModel(Model, state), src);

suite('tiles read derived: lessons-learned', () => {
  const STATE = { lessons: [
    { id: 'a', title: 'Scope creep', category: 'problem', impact: 'high', actions: [{ text: 'x', done: false }, { text: 'y', done: true }] },
    { id: 'b', title: 'Daily standup', category: 'success', impact: 'medium', actions: [] },
    { id: 'c', title: 'Data access', category: 'improve', impact: 'high', actions: [{ text: 'x', done: false }] },
    { id: 'd', title: 'Kickoff', category: 'success', impact: 'low', actions: [] },
  ] };

  test('category counts and open actions are the derived stats', () => {
    const { stats } = derivedOf(LessonsState, STATE);
    const items = vmOf(lessonsTile, STATE).statItems;
    assertDeepEqual(items.map((i) => [i.key, i.value]),
      ['success', 'problem', 'improve', 'openActions'].map((k) => [k, String(stats[k])]));
    assertDeepEqual(items.map((i) => i.value), ['2', '1', '1', '2']);
  });
});

suite('tiles read derived: ishikawa', () => {
  const STATE = {
    problem: 'Scrap rate',
    experts: [{ id: 1, name: 'Anna', color: '#6366f1' }, { id: 2, name: 'Ben', color: '#22c55e' }],
    rows: [
      { id: 1, parentId: null, name: 'A', category: 'man', status: 'open', ratings: { 1: 5, 2: 4 } },
      { id: 2, parentId: null, name: 'B', category: 'machine', status: 'testing', ratings: { 1: 2 } },
      { id: 3, parentId: 2, name: 'B1', category: 'machine', status: 'open', ratings: { 1: 3, 2: 5 } },
      { id: 4, parentId: null, name: 'D', category: 'material', status: 'open', ratings: {} },
    ],
  };

  test('the top list follows the derived paretoItems', () => {
    const model = readModel(IshikawaState, STATE);
    const { paretoItems } = evaluateDerived(model, NO_SOURCE);
    const names = new Map(model.rows.map((r) => [r.stableId, r.name]));
    const top = vmOf(ishikawaTile, STATE).top;
    assertDeepEqual(top.map((t) => [t.name, t.score]),
      paretoItems.slice(0, top.length).map((p) => [names.get(p.stableId), formatNumber(p.score, 'en', { decimals: 1 })]));
    assertDeepEqual(top.map((t) => t.name), ['A', 'B1', 'B']);
  });
});

suite('tiles read derived: fmea', () => {
  const RISKS = [
    { failureMode: 'Critical fail', sev: '10', occ: '8', det: '7' },
    { failureMode: 'High fail', sev: '7', occ: '5', det: '4' },
    { failureMode: 'Medium fail', sev: '5', occ: '4', det: '3' },
    { failureMode: 'Low fail', sev: '2', occ: '2', det: '2' },
    { failureMode: 'Severe', sev: '9', occ: '1', det: '1' },
    { failureMode: 'Unrated', sev: '', occ: '', det: '' },
  ];

  /** Category counts the way the tile counted before it read the derived. */
  const countedPerRisk = (model) => {
    const r = rating(model.method);
    const cats = { critical: 0, high: 0, medium: 0, low: 0, none: 0 };
    for (const risk of model.risks) cats[r.category(risk)]++;
    return cats;
  };

  for (const method of ['rpn', 'ap']) {
    test(`${method}: category counts come from the derived stats and match a count per risk`, () => {
      const state = { method, risks: RISKS };
      const model = readModel(FmeaState, state);
      const { stats } = evaluateDerived(model, NO_SOURCE);
      const vm = vmOf(fmeaTile, state);
      assertDeepEqual(vm.catCounts, countedPerRisk(model));
      for (const cat of ['high', 'medium', 'low']) assertEqual(vm.catCounts[cat], stats[cat], cat);
      assertEqual(vm.catCounts.none, model.risks.length - (method === 'ap' ? stats.rated
        : stats.critical + stats.high + stats.medium + stats.low));
    });
  }

  test('rpn: the largest RPN is the derived max', () => {
    const state = { method: 'rpn', risks: RISKS };
    const model = readModel(FmeaState, state);
    const { stats } = evaluateDerived(model, NO_SOURCE);
    const shown = vmOf(fmeaTile, state).summary[1].value;
    assertEqual(shown, String(stats.max));
    assertEqual(stats.max, Math.max(0, ...model.risks.map((r) => rpn(r))));
  });

  test('rpn without a rated risk: no largest RPN, every risk unrated', () => {
    const state = { method: 'rpn', risks: [{ failureMode: 'x', sev: '', occ: '', det: '' }] };
    const vm = vmOf(fmeaTile, state);
    assertEqual(vm.summary[1].value, '—');
    assertDeepEqual(vm.catCounts, { critical: 0, high: 0, medium: 0, low: 0, none: 1 });
  });
});

suite('tiles read derived: attribute-control-chart', () => {
  const REF = { instanceId: 'w', sheetId: 's', columnId: 'd' };
  const sm = withStoredWorksheetReader({
    getModuleState: (id) => (id === 'w' ? {
      sheets: [{ id: 's', name: 'S', state: { rowCount: 10, columns: [
        { id: 'd', name: 'd', type: 'numeric', values: [2, 2, 2, 2, 2, 2, 2, 2, 2, 30] },
      ] } }],
    } : null),
    get: (p) => (p === 'phases' ? { control: [{ instanceId: 'w', moduleId: 'worksheet' }] } : null),
  });

  test('the signal points are the derived result.signals', () => {
    const state = { chartTypeId: 'c', defectsRef: REF };
    const { result } = derivedOf(AttrState, state, createSource(sm));
    const vm = vmOf(attrTile, state, { stateManager: sm });
    assertDeepEqual(vm.signals, result.signals);
    assertDeepEqual(vm.signals, [9]);
    assertEqual(vm.metric.value, '1');
  });
});
