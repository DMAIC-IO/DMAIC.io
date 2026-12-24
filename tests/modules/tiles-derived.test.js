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
import todoTile from '../../js/modules/todo/tile/tile.js';
import { State as TodoState } from '../../js/modules/todo/domain/model.js';
import vocTile from '../../js/modules/voc-ctx-tree/tile/tile.js';
import { State as VocState } from '../../js/modules/voc-ctx-tree/domain/model.js';
import raciTile from '../../js/modules/raci-matrix/tile/tile.js';
import { State as RaciState } from '../../js/modules/raci-matrix/domain/model.js';
import stakeholderTile from '../../js/modules/stakeholder-analysis/tile/tile.js';
import { State as StakeholderState } from '../../js/modules/stakeholder-analysis/domain/model.js';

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

  test('the category bar and the status legend are the derived categoryCounts and statusCounts', () => {
    const { categoryCounts, statusCounts } = derivedOf(IshikawaState, STATE);
    const vm = vmOf(ishikawaTile, STATE);
    const count = (x) => (x.title ?? x.text).split(': ').pop();
    assertDeepEqual(vm.segments.map((x) => [x.key, count(x)]),
      Object.entries(categoryCounts).filter(([k, n]) => k !== 'none' && n > 0).map(([k, n]) => [k, String(n)]));
    assertDeepEqual(vm.statusLegend.map((x) => [x.key, count(x)]),
      Object.entries(statusCounts).filter(([, n]) => n > 0).map(([k, n]) => [k, String(n)]));
    assertDeepEqual(vm.segments.map((x) => x.key), ['man', 'machine', 'material']);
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

  test('stage names and labels follow the window of the last points', () => {
    const cols = { d: [8, 12, 10, 3, 5, 4], s: ['a', 'b', 'b', 'c', 'c', 'c'] };
    const sheet = withStoredWorksheetReader({
      getModuleState: (id) => (id === 'w' ? { sheets: [{ id: 's', name: 'S', state: { rowCount: 6, columns:
        Object.entries(cols).map(([id2, values]) => ({ id: id2, name: id2, type: id2 === 'd' ? 'numeric' : 'text', values })) } }] } : null),
      get: (p) => (p === 'phases' ? { control: [{ instanceId: 'w', moduleId: 'worksheet' }] } : null),
    });
    const at = (columnId) => ({ ...REF, columnId });
    const vm = vmOf(attrTile, { _schema: { version: '1.4' }, chartTypeId: 'c', defectsRef: REF, stageRef: at('s'), labelRef: at('s') },
      { stateManager: sheet, settings: { ...resolveSettings(validateSchema(attrTile.settings), {}), lastN: 4 } });
    assertDeepEqual([vm.chart.stageBoundaries, vm.chart.stageNames, vm.chart.labels], [[1], ['b', 'c'], ['b', 'c', 'c', 'c']]);
    assertEqual(vm.stageNote, 'modules.attribute-control-chart.stageNoteNamed');
  });
});

suite('tiles read derived: stakeholder-analysis', () => {
  const sh = (id, name, power, interest, support, role = '') => ({ id, name, role, power, interest, support, category: 'intern', notes: '' });
  const STATE = { stakeholders: [
    sh('a', 'Anna', 5, 5, 'critic', 'CFO'), sh('b', 'Ben', 5, 1, 'supporter'), sh('c', 'Cleo', 2, 5, 'neutral'),
    sh('d', 'Dan', 1, 1, 'resistor'), sh('e', 'Eva', 4, 4, 'critic'), sh('f', 'Finn', 4, 5, 'supporter'),
  ] };

  test('the matrix counts are the derived quadrantCounts', () => {
    const { quadrantCounts } = derivedOf(StakeholderState, STATE);
    const cells = vmOf(stakeholderTile, STATE).quadCells;
    assertDeepEqual(cells.map((c) => [c.quadrant, c.count]), Object.entries(quadrantCounts).map(([q, n]) => [q, String(n)]));
    assertDeepEqual(cells.map((c) => c.count), ['3', '1', '1', '1']);
  });

  test('the attitude counts are the derived supportCounts; other only when present', () => {
    const { supportCounts } = derivedOf(StakeholderState, STATE);
    const shown = vmOf(stakeholderTile, STATE).support;
    assertDeepEqual(shown.map((x) => [x.key, x.count]), Object.entries(supportCounts).map(([k, n]) => [k, String(n)]));
    assertDeepEqual(shown.map((x) => x.count), ['2', '1', '2', '1']);
    const plain = { stakeholders: STATE.stakeholders.filter((x) => x.support !== 'resistor') };
    assertDeepEqual(vmOf(stakeholderTile, plain).support.map((x) => x.key), ['supporter', 'neutral', 'critic']);
  });

  test('the critics list follows the derived keyCriticIds', () => {
    const { keyCriticIds } = derivedOf(StakeholderState, STATE);
    assertDeepEqual(keyCriticIds, ['a', 'e']);
    assertDeepEqual(vmOf(stakeholderTile, STATE).critics, [{ name: 'Anna', role: 'CFO' }, { name: 'Eva', role: null }]);
  });
});

suite('tiles read derived: todo', () => {
  const item = (id, status) => ({ id, text: id, owner: '', due: '', status, cal: false });
  const STATE = { items: [item('a', 'open'), item('b', 'done'), item('c', 'in-progress'), item('d', 'open'), item('e', 'blocked'), item('f', 'done')] };

  for (const showDone of [false, true]) {
    test(`counters and bar are the derived statusCounts (showDone ${showDone})`, () => {
      const { statusCounts } = derivedOf(TodoState, STATE);
      const settings = resolveSettings(validateSchema(todoTile.settings), { showDone });
      const vm = vmOf(todoTile, STATE, { settings });
      const shown = ['open', 'in-progress', 'done', 'blocked'].filter((s) => showDone || s !== 'done');
      assertDeepEqual(vm.summary.map((x) => [x.status, x.count]), shown.map((s) => [s, String(statusCounts[s])]));
      assertDeepEqual(vm.segments.map((x) => [x.key, x.title.split(': ').pop()]),
        shown.filter((s) => statusCounts[s] > 0).map((s) => [s, String(statusCounts[s])]));
    });
  }

  test('the counts themselves', () => {
    assertDeepEqual(derivedOf(TodoState, STATE).statusCounts, { open: 2, 'in-progress': 1, done: 2, blocked: 1 });
  });
});

suite('tiles read derived: voc-ctx-tree', () => {
  const drv = (id, type, reqs) => ({ id, text: id, type, requirements: Array.from({ length: reqs }, (_, i) => ({ id: `${id}r${i}`, text: 'r', target: '', measure: '' })) });
  const STATE = { vocs: [
    { id: 'v1', text: 'Cold', source: 'Survey', needs: [
      { id: 'n1', text: 'Hot', drivers: [drv('d1', 'ctq', 2), drv('d2', 'ctq', 0), drv('d3', 'ctd', 1)] },
      { id: 'n2', text: 'Fast', drivers: [drv('d4', 'ctc', 3)] },
    ] },
    { id: 'v2', text: 'Price', source: '', needs: [{ id: 'n3', text: 'Cheap', drivers: [] }] },
  ] };

  test('the four figures and the driver bar are the derived treeCounts', () => {
    const { treeCounts } = derivedOf(VocState, STATE);
    assertDeepEqual(treeCounts, { vocs: 2, needs: 3, drivers: 4, ctq: 2, ctd: 1, ctc: 1, requirements: 6 });
    const vm = vmOf(vocTile, STATE);
    assertDeepEqual(vm.stats.map((x) => x.value),
      [treeCounts.vocs, treeCounts.needs, treeCounts.drivers, treeCounts.requirements].map(String));
    assertDeepEqual(vm.segments.map((x) => [x.key, x.title.split(': ').pop()]),
      ['ctq', 'ctd', 'ctc'].map((k) => [k, String(treeCounts[k])]));
  });

  test('without voices: no figures, no bar', () => {
    const vm = vmOf(vocTile, { vocs: [] });
    assertDeepEqual([vm.stats, vm.segments, vm.legend], [[], [], null]);
  });
});

suite('tiles read derived: raci-matrix', () => {
  const STATE = {
    _schema: { name: 'raci-matrix', version: '1.0' },
    activities: [{ id: 'a1', name: 'Plan' }, { id: 'a2', name: 'Build' }, { id: 'a3', name: 'Ship' }],
    stakeholders: [{ id: 's1', name: 'Lead' }, { id: 's2', name: 'QA' }],
    assignments: { 'a1:s1': 'R', 'a1:s2': 'A', 'a2:s1': 'R', 'a3:s2': 'C' },
  };

  test('the coverage figure is the derived coverage', () => {
    const { coverage } = derivedOf(RaciState, STATE);
    const summary = vmOf(raciTile, STATE).summary;
    assertDeepEqual(summary.map((x) => x.value), ['3', '2', `${formatNumber(coverage.percent, 'en', { decimals: 0 })}%`]);
    assertEqual(summary[2].value, '67%');
  });

  test('the role bar is the derived roleCounts', () => {
    const { roleCounts } = derivedOf(RaciState, STATE);
    const segs = vmOf(raciTile, STATE).segments;
    assertDeepEqual(segs.map((x) => [x.key, x.title.split(': ').pop()]),
      Object.entries(roleCounts).filter(([, n]) => n > 0).map(([k, n]) => [k, String(n)]));
    assertDeepEqual(roleCounts, { R: 2, A: 1, C: 1, I: 0 });
  });
});
