/**
 * Golden exports in the form v2.x really wrote: every module state carries
 * `_schema: { name, version }` (core/model.js `toJSON`). One file per distinct
 * form, named after the first release that wrote it, generated from that
 * release's code by tools/golden-exports/generate.mjs (fixtures README).
 *
 * Each file goes the way a user's file goes: `readImportFile` (check and
 * project migration chain), then every instance is restored like
 * `createModule` does it (`setModelName`, `loadModel` in the project's
 * context). The restored state must be the saved state word for word when the
 * saved `_schema.version` is the current one (plus the defaults of fields a
 * release added without a version bump); an older version must come out as
 * the state the current release writes for the same input (newest golden).
 * All goldens share their input data, so this compares migration against a
 * real current save.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { readImportFile } from '../../js/core/import-file.js';
import { loadModel } from '../../js/core/initial-model.js';
import { setModelName, activeContext } from '../../js/core/model.js';
import { CONVERTED } from '../../js/modules/catalog.generated.js';
import { VERSION } from '../../js/core/version.js';

/** Every distinct v2 form, oldest first; the last one is the current form. */
const SCHEMA_GOLDENS = [
  'v2.0.0_schema_project.json',
  'v2.3.0_schema_project.json',
  'v2.4.0_schema_project.json',
  'v2.5.0_schema_project.json',
  'v2.5.3_schema_project.json',
  'v2.6.0_schema_project.json',
  'v2.7.0_schema_project.json',
  'v2.8.0_schema_project.json',
  'v2.9.0_schema_project.json',
  'v2.10.0_schema_project.json',
  'v2.11.0_schema_project.json',
  'v2.12.0_schema_project.json',
  'v2.13.0_schema_project.json',
  'v2.14.0_schema_project.json',
  'v2.15.0_schema_project.json',
  'v2.16.0_schema_project.json',
];
const CURRENT = SCHEMA_GOLDENS[SCHEMA_GOLDENS.length - 1];

/** @param {string} file @returns {Promise<string>} */
async function fetchText(file) {
  const res = await fetch(new URL(`../fixtures/exports/${file}`, import.meta.url), { cache: 'no-cache' });
  assertTrue(res.ok, `could not fetch ${file}: HTTP ${res.status}`);
  return res.text();
}

const models = new Map();
/** The module's model class, named as createModule names it. @param {string} id @returns {Promise<any>} */
async function modelOf(id) {
  if (!models.has(id)) {
    const mod = await import(`../../js/modules/${id}/domain/model.js`);
    const classes = Object.values(mod).filter((x) => typeof x === 'function' && x.schema && typeof x.fromJSON === 'function');
    const Model = mod.State && classes.includes(mod.State) ? mod.State : classes[0];
    assertTrue(Boolean(Model), `${id}: domain/model.js exports no model`);
    // Named like createModule names it, on a subclass: naming the shared class
    // would change toJSON() for every other suite in this run.
    const Named = class extends Model {};
    setModelName(Named, id);
    models.set(id, Named);
  }
  return models.get(id);
}

/** @param {any} doc @returns {{ instanceId: string, moduleId: string, saved: any }[]} */
function instances(doc) {
  return Object.values(doc.phases).flat().map((e) => ({ ...e, saved: doc.moduleStates[e.instanceId] }));
}

/**
 * Import the file and restore every instance.
 * @param {string} file
 * @returns {Promise<{ data: any, restored: Map<string, { saved: any, json: any, warnings: string[] }> }>}
 */
async function importAndRestore(file) {
  const { data, multi } = readImportFile(await fetchText(file));
  assertEqual(multi, false, `${file} is a single-project export`);
  const context = activeContext({ getProjectCycle: () => data.projectMeta.cycle, get: (p) => p.split('.').reduce((o, k) => o?.[k], data) });
  const restored = new Map();
  for (const { moduleId, saved } of instances(data)) {
    const Model = await modelOf(moduleId);
    const warnings = [];
    const warn = console.warn;
    console.warn = (...a) => warnings.push(a.join(' '));
    try {
      restored.set(moduleId, { saved, json: JSON.parse(JSON.stringify(loadModel(Model, saved, context).toJSON())), warnings });
    } finally { console.warn = warn; }
  }
  return { data, restored };
}

/**
 * Fields a release added without raising the module's schema version: an
 * older state lacks them and gets their default on load. Per module: the
 * releases that added them and the restored values.
 */
const ADDED_WITHOUT_BUMP = {
  'data-import': [{ since: '2.16.0', fields: { textColumns: [] } }],
  'attribute-capability': [{ since: '2.15.0', fields: { bayesView: false, bayesPrior: 'uniform', bayesChart: {} } }],
  'attribute-test': [{ since: '2.15.0', fields: { bayesView: false, bayesPrior: 'uniform', bayesChart: {} } }],
  brainwriting: [{ since: '2.14.0', fields: { pointsPerPerson: 5, groups: [], voterId: '', sort: 'entry' } }],
  'gage-run-chart': [{ since: '2.15.0', fields: { logY: false } }],
  'multi-vari': [{ since: '2.15.0', fields: { logY: false } }],
  fmea: [{ since: '2.14.0', fields: { elements: [] } }],
  'data-transformation': [{ since: '2.13.0', fields: { shiftRows: 1 } }],
  correlation: [{ since: '2.13.0', fields: { lagAnalysis: false, maxLag: null, ccfEdits: {} } }],
  'process-capability': [{ since: '2.13.0', fields: { locationChart: {}, dispersionChart: {} } }],
  'hypothesis-test': [
    { since: '2.13.0', fields: { spreadChart: {} } },
    { since: '2.15.0', fields: { permutationCheck: false, permutationB: 10000, permutationSeed: 42, permutationResult: null, bayesView: false, bayesPrior: 'weak', bayesSigma: null, bayesChart: {} } },
  ],
  'xy-plot': [{ since: '2.12.0', fields: { fitLine: false } }, { since: '2.16.0', fields: { showTotals: false } }],
  bar: [{ since: '2.16.0', fields: { showTotals: false } }],
  pareto: [{ since: '2.16.0', fields: { showTotals: false } }],
  'pie-chart': [{ since: '2.16.0', fields: { showTotals: false } }],
  heatmap: [{ since: '2.16.0', fields: { showTotals: false } }],
  mosaic: [{ since: '2.16.0', fields: { showTotals: false } }],
  'glm-regression': [{ since: '2.12.0', fields: { probabilityEdits: {} } }],
  'transformed-imr-chart': [{ since: '2.4.0', fields: { mrChart: {} } }],
  'distribution-fit': [{ since: '2.5.0', fields: { trials: null } }],
  'doe-planner': [
    { since: '2.12.0', fields: { tab: 'factors' } },
    { since: '2.14.0', fields: { evopGoal: 'max' } },
  ],
  'risk-register': [{ since: '2.14.0', fields: { handovers: [] } }],
  regression: [
    { since: '2.11.0', fields: { wholePlotRef: null } },
    { since: '2.12.0', fields: { effectsParetoEdits: {}, effectsNormalEdits: {}, centerPredictors: 'none', residualType: 'plain' } },
    { since: '2.15.0', fields: { blockRef: null } },
  ],
};

/**
 * Modules added since the newest golden, with the release that ships them.
 * Goldens come only from release tags, so such a module cannot be in one yet.
 * The exemption ends when VERSION reaches that release: from then on the
 * tests fail until its golden is generated and registered.
 * @type {Record<string, string>}
 */
const ADDED_SINCE_GOLDEN = {
  'affinity-diagram': '2.15.0',
  'project-closure': '2.15.0',
};

/** The modules the newest golden has to carry. @returns {string[]} */
const expectedInNewest = () => [...CONVERTED]
  .filter((id) => !(id in ADDED_SINCE_GOLDEN && cmp(VERSION, ADDED_SINCE_GOLDEN[id]) < 0))
  .sort();

/**
 * Schema bumps whose migration changes nothing but the version: the stored
 * form only gained optional fields or values an older state never holds (the
 * worksheet's `rowIds`, the row-keyed annotations of the control charts, the
 * step of a C&E input, two input types of the process map). Their restored state is
 * the saved one under the new version — compared against a newer golden it
 * could not be, since the worksheet's uid() column ids differ between runs.
 * Per module: the saved version each bump starts from.
 */
const VERSION_ONLY_BUMPS = {
  worksheet: ['1.0'],
  'ce-matrix': ['1.0'],
  'process-map': ['1.0'],
};

/** The point annotations of the charts without numbered rules. @param {any} saved @returns {any} */
const withAnnotationSets = (saved) => ({ ...saved, annotationSets: [] });

/**
 * `includeTotals`: on for a stored analysis with a chosen column, else off;
 * fields added before the bump have their defaults unless the state holds them.
 * @param {string} moduleId
 * @returns {(saved: any) => any}
 */
function withIncludedTotals(moduleId) {
  return (saved) => ({
    ...Object.assign({}, ...(ADDED_WITHOUT_BUMP[moduleId] ?? []).map((a) => a.fields)),
    ...saved,
    includeTotals: [...Object.values(saved.colRefs ?? {}), ...(saved.colRefsK ?? []), saved.colRef, saved.colRef1, saved.colRef2,
      saved.columnRef, saved.subgroupColumnRef, saved.countRef, saved.sizeRef, saved.measurement, ...(saved.factors ?? []).map((/** @type {any} */ f) => f.ref),
      ...(saved.datasets ?? []).flatMap((/** @type {any} */ d) => [d.x, d.y, d.z, d.value, d.valueRef, d.group, d.groupRef, d.group2, d.group3]), saved.yRef, saved.wholePlotRef, saved.blockRef, saved.trialsRef].some(Boolean),
  });
}

/**
 * Schema bumps that change the stored form, written down independently of the
 * migration: the state an older golden must come out as. Needed as long as
 * the newest golden (written at a release) predates the bump, and valid after.
 * Per module: the saved versions concerned and the expected state.
 */
const CONTENT_BUMPS = {
  correlation: { from: ['1.0'], expected: withIncludedTotals('correlation') },
  regression: { from: ['1.0'], expected: withIncludedTotals('regression') },
  'glm-regression': { from: ['1.0'], expected: withIncludedTotals('glm-regression') },
  'hypothesis-test': {
    from: ['1.0', '1.1'],
    // 1.1 brought the bounds of the equivalence test.
    expected: (/** @type {any} */ saved) => withIncludedTotals('hypothesis-test')({
      equivHypothesis: 'interval', equivSymmetric: true, equivDelta: null, equivLower: null, equivUpper: null, equivChart: {}, ...saved,
    }),
  },
  'outlier-test': { from: ['1.0'], expected: withIncludedTotals('outlier-test') },
  'attribute-test': { from: ['1.0'], expected: withIncludedTotals('attribute-test') },
  resampling: { from: ['1.0', '1.1'], expected: withIncludedTotals('resampling') },
  'attribute-capability': { from: ['1.0'], expected: withIncludedTotals('attribute-capability') },
  'multi-vari': { from: ['1.0'], expected: withIncludedTotals('multi-vari') },
  // The steps to 1.1 and 1.2 change nothing in the states of the goldens; `goal` came without a bump.
  'contour-plot': { from: ['1.0', '1.1', '1.2'], expected: (/** @type {any} */ saved) => withIncludedTotals('contour-plot')({ goal: 'max', ...saved }) },
  'distribution-fit': { from: ['1.0'], expected: withIncludedTotals('distribution-fit') },
  // The step before, for the row ids, changes nothing in the states of the goldens.
  boxplot: { from: ['1.0', '1.1'], expected: withIncludedTotals('boxplot') },
  histogram: { from: ['2.0', '2.1'], expected: withIncludedTotals('histogram') },
  'dot-plot': { from: ['1.0'], expected: withIncludedTotals('dot-plot') },
  'individual-value-plot': { from: ['1.0', '1.1'], expected: withIncludedTotals('individual-value-plot') },
  'probability-plot': { from: ['1.0', '1.1'], expected: withIncludedTotals('probability-plot') },
  'project-charter': {
    from: ['1.0'],
    expected: (/** @type {any} */ saved) => ({
      ...saved,
      header: { number: '', area: '', process: '', customers: '', startDate: '', endDate: '' },
      suitability: { significant: '', processBased: '', repeated: '', solutionUnknown: '' },
      benefit: { hardSavings: '', softSavings: '' },
      barriers: '',
      approvals: [],
      goals: saved.goals.map((/** @type {any} */ goal) => ({ ...goal, baseline: '', currentValue: '', confidenceInterval: '' })),
    }),
  },
  'control-plan': {
    from: ['1.0'],
    expected: (/** @type {any} */ saved) => ({
      ...saved,
      rows: saved.rows.map((/** @type {any} */ row) => ({
        ...row, steps: row.steps.map((/** @type {any} */ step) => ({ ...step, kind: 'action', noTo: null })),
      })),
    }),
  },
  todo: {
    from: ['1.0'],
    expected: (/** @type {any} */ saved) => ({
      ...saved,
      items: saved.items.map((/** @type {any} */ item) => ({ ...item, priority: '', kind: '', created: '' })),
    }),
  },
  fmea: {
    from: ['1.0'],
    expected: (/** @type {any} */ saved) => ({
      ...saved,
      elements: [],
      risks: saved.risks.map((/** @type {any} */ risk) => ({
        ...risk,
        monitoring: '',
        systemResponse: '',
        freq: null,
        mon: null,
        actions: risk.actions.map((/** @type {any} */ action) => ({ ...action, deltaF: 0, deltaM: 0 })),
      })),
    }),
  },
  'pairwise-comparison': {
    from: ['1.0'],
    expected: (/** @type {any} */ saved) => ({
      ...saved,
      criteria: saved.criteria.map((/** @type {string} */ text) => ({ text, nodeId: null, path: '' })),
      source: { instanceId: null, level: 'need' },
    }),
  },
  'sample-size': {
    from: ['1.0', '1.1'],
    expected: (/** @type {any} */ saved) => ({
      ...saved,
      effect: {
        ...saved.effect,
        // Proportions and rates came with 1.1; a 1.1 state keeps its own.
        proportionOne: saved.effect.proportionOne ?? { p0: null, p1: null },
        proportionTwo: saved.effect.proportionTwo ?? { p1: null, p2: null },
        rateOne: saved.effect.rateOne ?? { rate0: null, rate1: null },
        rateTwo: saved.effect.rateTwo ?? { rate1: null, rate2: null },
        paired: { delta: null, sigma: null },
        anova: { groups: null, delta: null, sigma: null },
        factorial: { factors: null, fraction: 0, terms: 'full', delta: null, sigma: null },
      },
    }),
  },
  'multivariate-control-chart': {
    from: ['1.0', '1.1'],
    expected: (/** @type {any} */ saved) => ({ covarianceMethod: 'sample', ...saved, annotationSets: [] }),
  },
  'run-chart': { from: ['1.0'], expected: (/** @type {any} */ saved) => ({ ...saved, labelRef: null }) },
  'control-chart': {
    from: ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5'],
    expected: (/** @type {any} */ saved) => ({ subgroupAnnotations: {}, annotationColumn: null, columnAnnotations: [], historicalMean: null, historicalSigma: null, ...saved, stageRef: null, labelRef: null }),
  },
  'rare-event-chart': { from: ['1.0'], expected: withAnnotationSets },
  'short-run-chart': { from: ['1.0'], expected: withAnnotationSets },
  'time-weighted-chart': { from: ['1.0'], expected: withAnnotationSets },
  'transformed-imr-chart': { from: ['1.0'], expected: (/** @type {any} */ saved) => withAnnotationSets({ mrChart: {}, ...saved }) },
  'attribute-control-chart': {
    from: ['1.0', '1.1', '1.2', '1.3'],
    expected: (/** @type {any} */ saved) => ({ annotations: {}, annotationPair: null, pairAnnotations: [], stagesText: '', historicalP: null, historicalC: null, historicalU: null, ...saved, stageRef: null, labelRef: null }),
  },
  'process-capability': {
    from: ['1.0', '1.1'],
    // 1.1 brought the evaluation and the probability plot.
    expected: (/** @type {any} */ saved) => withIncludedTotals('process-capability')({
      probabilityPlot: {}, ...saved, params: { evaluation: 'normal', boxcoxLambda: null, ...saved.params },
    }),
  },
};

/**
 * Order of two schema versions (`major.minor`, numerically per part).
 * @param {string} a @param {string} b @returns {number}
 */
const cmpSchema = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return (x[0] - y[0]) || ((x[1] ?? 0) - (y[1] ?? 0));
};

/** @param {string} a @param {string} b @returns {number} */
const cmp = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

suite('Golden exports v2 (_schema form) — files', () => {
  // A release golden holds the modules that release had: a module added later
  // cannot appear in an older one (cf. 4b2748d0 for PATCH releases). So the
  // newest golden carries exactly every current module (except those awaiting
  // their release, ADDED_SINCE_GOLDEN), and each older one only modules the next newer golden still has — no module ever disappears.
  test('cover every module, each state named after its module', async () => {
    /** @type {Set<string>|null} */
    let newer = null;
    for (const file of [...SCHEMA_GOLDENS].reverse()) {
      const doc = JSON.parse(await fetchText(file));
      const list = instances(doc);
      const ids = list.map((i) => i.moduleId).sort();
      assertEqual(new Set(ids).size, ids.length, `${file}: one instance per module`);
      if (newer === null) assertDeepEqual(ids, expectedInNewest(), `${file}: every current module`);
      else {
        const later = newer;
        assertDeepEqual(ids.filter((id) => !later.has(id)), [], `${file}: only modules the next release still has`);
      }
      for (const { moduleId, saved } of list) assertEqual(saved?._schema?.name, moduleId, `${file}: ${moduleId}`);
      newer = new Set(ids);
    }
  });

  test('named after the release that wrote them', async () => {
    for (const file of SCHEMA_GOLDENS) {
      const doc = JSON.parse(await fetchText(file));
      assertEqual(`v${doc.appVersion}_schema_project.json`, file);
    }
  });

  // Goldens are generated only from release tags (tools/golden-exports/generate.mjs),
  // so between a schema bump and the next release the newest golden is behind;
  // the release regenerates it. Guarded here: it is never AHEAD of the code and
  // it misses no released module (ADDED_SINCE_GOLDEN). The restore suite below checks the migration from the
  // golden form to the current one.
  test(`${CURRENT} is not newer than any module's schema and covers every module (regenerated at release)`, async () => {
    const doc = JSON.parse(await fetchText(CURRENT));
    // One golden per form, not per release: a release that keeps the form
    // (every PATCH) has none of its own, so the newest one may be older.
    assertTrue(cmp(doc.appVersion, VERSION) <= 0, 'newest golden is not newer than the app');
    const list = instances(doc);
    assertDeepEqual(list.map((i) => i.moduleId).sort(), expectedInNewest(), 'every registered module');
    for (const { moduleId, saved } of list) {
      const current = (await modelOf(moduleId)).schema.version;
      assertTrue(cmpSchema(saved._schema.version, current) <= 0, `${moduleId}: golden ${saved._schema.version} is newer than ${current}`);
    }
  });
});

suite('Golden exports v2 (_schema form) — import and restore', () => {
  for (const file of SCHEMA_GOLDENS) {
    test(`${file}: every module restores without repair, word for word`, async () => {
      const { data, restored } = await importAndRestore(file);
      assertEqual(data.appVersion, VERSION, 'went through the migration chain');
      const current = file === CURRENT ? null : JSON.parse(await fetchText(CURRENT)).moduleStates;
      const written = JSON.parse(await fetchText(file)).appVersion;
      for (const [moduleId, { saved, json, warnings }] of restored) {
        assertDeepEqual(warnings, [], `${file}: ${moduleId} loads strictly`);
        const Model = await modelOf(moduleId);
        if (saved._schema.version === Model.schema.version) {
          const added = (ADDED_WITHOUT_BUMP[moduleId] ?? []).filter((a) => cmp(written, a.since) < 0);
          const expected = Object.assign({}, saved, ...added.map((a) => a.fields));
          assertDeepEqual(json, expected, `${file}: ${moduleId} unchanged`);
          continue;
        }
        if (VERSION_ONLY_BUMPS[moduleId]?.includes(saved._schema.version)) {
          const expected = { ...saved, _schema: { ...saved._schema, version: Model.schema.version } };
          assertDeepEqual(json, expected, `${file}: ${moduleId} ${saved._schema.version}→${Model.schema.version} keeps the state`);
          continue;
        }
        const bump = CONTENT_BUMPS[moduleId];
        if (bump?.from.includes(saved._schema.version)) {
          const expected = { ...bump.expected(saved), _schema: { ...saved._schema, version: Model.schema.version } };
          assertDeepEqual(json, expected, `${file}: ${moduleId} ${saved._schema.version}→${Model.schema.version} in the new form`);
          continue;
        }
        // The newest golden may itself predate a version-only bump.
        // It may also predate a field added without a bump: the default of that field applies.
        const addedFields = (ADDED_WITHOUT_BUMP[moduleId] ?? []).map((a) => a.fields);
        const newest = Object.assign({}, ...addedFields, current[`g2-${moduleId}`]);
        const target = VERSION_ONLY_BUMPS[moduleId]?.includes(newest._schema.version)
          ? { ...newest, _schema: { ...newest._schema, version: Model.schema.version } }
          : newest;
        assertDeepEqual(json, target, `${file}: ${moduleId} ${saved._schema.version}→${Model.schema.version}`);
      }
    });
  }
});
