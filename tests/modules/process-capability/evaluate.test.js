/**
 * Process capability: check of the distribution, suggestion, other evaluations
 * (domain/evaluate.js, domain/analyze.js, derivations, tables).
 */
import { suite, test, assertAlmostEqual, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { assertRelativeTime } from '../../helpers/time-budget.js';
import { State } from '../../../js/modules/process-capability/domain/model.js';
import { analyze, inputValues } from '../../../js/modules/process-capability/domain/analyze.js';
import { checkFit, suggest, fitRuns } from '../../../js/modules/process-capability/domain/evaluate.js';
import tables from '../../../js/modules/process-capability/domain/tables.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader, evaluateDerived } from '../../../js/core/derived.js';
import { sourceColumns } from '../../../js/core/source-columns.js';
import { analyze as normalAnalyze } from '../../../js/engines/process-capability-engine.js';
import { storedSource } from '../../helpers/stored-source.js';

/** Mulberry32: the same draws in every run. */
const seededRandom = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const draws = (n, seed, fn) => { const r = seededRandom(seed); return Array.from({ length: n }, (_, i) => fn(r, i)); };
const normalDraw = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

const SKEWED = draws(200, 3, (r) => 5 * (-Math.log(1 - r())) ** (1 / 1.5));
const NORMAL = draws(100, 5, (r) => 10 + normalDraw(r));
const twoStreams = (n) => draws(n, 11, (r, i) => (i % 2 ? 10 : 20) + 0.5 * normalDraw(r));

const UPPER = { lsl: null, usl: 30 };

const T = (k, p) => (p ? `${k}(${Object.values(p).join(',')})` : k);
const SRC = storedSource({});
const make = (params, values = SKEWED) => {
  const m = State.fromJSON({ _schema: { version: '1.0' }, embeddedValues: values });
  m.params = { ...m.params, ...params };
  return m;
};
const derived = (m, src = SRC) => evaluateDerived(m, src, undefined, T);
const analysis = (params, values) => derived(make(params, values)).analysis;

suite('process-capability: evaluation normal stays as it was', () => {
  test('a stored project without the new fields opens as normal with the same figures', () => {
    const m = State.fromJSON({ _schema: { version: '1.0' }, params: {
      name: '', unit: 'mm', lsl: 1, target: null, usl: 12, confidence: 95, subgroupMode: 'size', subgroupSize: 1,
      withinMethod: '', unbiased: true, mrSpan: 2,
    }, embeddedValues: SKEWED });
    assertEqual(m.params.evaluation, 'normal');
    assertEqual(m.params.boxcoxLambda, null);
    const { result } = derived(m).analysis;
    const engine = normalAnalyze({ lsl: 1, usl: 12, target: null, withinMethod: 'averageMR' }, SKEWED);
    for (const k of Object.keys(engine)) assertDeepEqual(result[k], engine[k], k);
    assertDeepEqual([result.evaluation, result.basis, result.lslNatural, result.quantiles, result.fitParams, result.transformed],
      ['normal', 'cpk', false, null, null, null]);
  });
  test('all evaluations have the same result keys', () => {
    const keys = (evaluation) => Object.keys(analysis({ evaluation, lsl: 1, usl: 12 }).result).sort();
    assertDeepEqual(keys('weibull'), keys('normal'));
    assertDeepEqual(keys('boxcox'), keys('normal'));
  });
});

suite('process-capability: check of the distribution', () => {
  test('normal data: ok, no warning, no suggestion', () => {
    const a = analysis({ usl: 15 }, NORMAL);
    assertEqual(a.check.test, 'anderson-darling');
    assertEqual(a.check.status, 'ok');
    assertTrue(a.check.p >= 0.05);
    assertEqual(a.warning, null);
    assertEqual(a.suggestion, null);
  });
  test('fewer than 8 values: not testable, no warning', () => {
    const a = analysis({ usl: 100 }, [1, 1, 1, 1, 1, 1, 50]);
    assertDeepEqual(a.check, { test: 'anderson-darling', statistic: null, p: null, status: 'notTestable' });
    assertEqual(a.warning, null);
    assertTrue(a.result !== null);
  });
  test('skewed data: warning with a fitting distribution, the figures stay', () => {
    const a = analysis({ usl: 12 });
    assertEqual(a.check.status, 'violated');
    assertTrue(['weibull', 'gamma'].includes(a.suggestion), a.suggestion);
    assertEqual(a.warning, `warnNormal suggestDistribution(evaluationNames.${a.suggestion})`);
    assertTrue(a.result.Cpk > 0);
    assertTrue(checkFit(SKEWED, a.suggestion, null).p >= 0.05);
  });
  test('two mixed streams: no method is suggested', () => {
    assertEqual(suggest(twoStreams(200), UPPER), 'none');
    assertEqual(analysis({ usl: 30 }, twoStreams(200)).warning, 'warnNormal suggestNone');
  });
  test('above 10,000 values Box-Cox is only named, not tried', () => {
    // Fits are remembered per series of values, so every round needs another series.
    let n = 10001;
    // Measured: about 4 × the reference work; trying Box-Cox would add more than 25.
    assertRelativeTime('suggestion', 14, (values) => assertEqual(suggest(values, UPPER), 'tryBoxcox'), { prepare: () => twoStreams(n++) });
  });
  test('values at or below 0 rule the other evaluations out', () => {
    assertEqual(suggest([...SKEWED, 0], UPPER), 'notPositive');
  });
  test('limits that rule the other evaluations out: no method is suggested', () => {
    for (const limits of [{ lsl: 0 }, { lsl: -3 }, { lsl: -3, usl: 0 }]) {
      const a = analysis(limits);
      assertEqual(a.suggestion, 'limits');
      assertEqual(a.warning, 'warnNormal suggestLimits');
      assertTrue(a.result !== null);
    }
  });
  test('a suggested evaluation can be applied with the limits given', () => {
    for (const limits of [{ usl: 12 }, { lsl: 0.01 }, { lsl: 0, usl: 12 }, { lsl: 0.01, usl: 12 }]) {
      const { suggestion } = analysis(limits);
      assertTrue(['lognormal', 'weibull', 'gamma'].includes(suggestion), suggestion);
      assertTrue(analysis({ ...limits, evaluation: suggestion }).result !== null);
    }
  });
  test('coarsely rounded measurements: a suggestion only if it fits', () => {
    const rounded = draws(30, 9, (r) => Math.round((10 + 0.15 * normalDraw(r)) * 10) / 10);
    const a = analysis({ usl: 11 }, rounded);
    if (['lognormal', 'weibull', 'exponential', 'gamma'].includes(a.suggestion)) {
      assertTrue(checkFit(rounded, a.suggestion, null).p >= 0.05);
    }
    assertTrue(a.result !== null);
  });
  test('a chosen distribution that does not fit is named', () => {
    const a = analysis({ evaluation: 'exponential', usl: 30 }, twoStreams(200));
    assertEqual(a.check.test, 'kolmogorov-smirnov');
    assertEqual(a.warning, 'warnDistribution(evaluationNames.exponential)');
    assertEqual(a.suggestion, null);
  });
  test('Box-Cox that does not help is named', () => {
    assertEqual(analysis({ evaluation: 'boxcox', usl: 30 }, twoStreams(200)).warning, 'warnBoxcox');
  });
});

suite('process-capability: other evaluations', () => {
  test('Weibull: Ppk from the fitted quantiles, verdict from Ppk', () => {
    const { result: r } = analysis({ evaluation: 'weibull', usl: 12 });
    assertEqual(r.basis, 'ppk');
    assertEqual(r.Cpk, null);
    assertAlmostEqual(r.Ppk, (12 - r.quantiles.median) / (r.quantiles.high - r.quantiles.median), 1e-12);
    assertTrue(r.fitParams.k > 1.2 && r.fitParams.k < 1.8);
  });
  test('Box-Cox: estimated and fixed lambda', () => {
    const free = analysis({ evaluation: 'boxcox', usl: 12 });
    assertEqual(free.result.transformed.lambda, free.lambda);
    assertEqual(free.check.status, 'ok');
    const fixed = analysis({ evaluation: 'boxcox', boxcoxLambda: 0, usl: 12 });
    assertEqual(fixed.lambda, 0);
    assertEqual(fixed.result.transformed.usl, Math.log(12));
    assertEqual(analysis({ usl: 12 }).lambda, null);
  });
  test('only the keys that have an effect are active; the others keep their values', () => {
    const settings = { subgroupSize: 5, withinMethod: 'rbar', unbiased: false, confidence: 90, boxcoxLambda: 0.5 };
    const m = make({ ...settings, evaluation: 'weibull', usl: 12 });
    assertDeepEqual(derived(m).activeParams, ['name', 'lsl', 'target', 'usl', 'unit', 'evaluation']);
    for (const [k, v] of Object.entries(settings)) assertEqual(m.params[k], v, k);
    m.params = { ...m.params, evaluation: 'boxcox' };
    const active = derived(m).activeParams;
    for (const k of ['boxcoxLambda', 'subgroupSize', 'withinMethod', 'confidence']) assertTrue(active.includes(k), k);
    m.params = { ...m.params, evaluation: 'normal' };
    assertEqual(derived(m).activeParams.includes('boxcoxLambda'), false);
    assertEqual(derived(m).analysis.method, 'rbar');
  });
  test('subgroups from a column: a distribution counts every number, with or without an ID', () => {
    const src = storedSource({ w: { sheets: [{ id: 's', name: 'S', state: { rowCount: 10, columns: [
      { id: 'c', name: 'C', values: SKEWED.slice(0, 10) },
      { id: 'g', name: 'G', type: 'text', values: ['a', 'a', 'b', 'b', '', '', '', '', '', ''] },
    ] } }] } });
    const at = (columnId) => ({ instanceId: 'w', sheetId: 's', columnId });
    const m = State.fromJSON({ _schema: { version: '1.0' }, columnRef: at('c'), subgroupColumnRef: at('g') });
    m.params = { ...m.params, subgroupMode: 'column', usl: 12, evaluation: 'weibull' };
    assertEqual(derived(m, src).analysis.result.n, 10);
    assertEqual(inputValues(m, sourceColumns(src)).length, 10);
    assertDeepEqual(derived(m, src).activeColumnSlots, ['value']);
    m.subgroupColumnRef = null;
    assertEqual(derived(m, src).analysis.hint, null);
    m.params = { ...m.params, evaluation: 'boxcox' };
    assertEqual(derived(m, src).analysis.hint, 'subgroupColumnMissing()');
  });
});

suite('process-capability: an evaluation that cannot be applied', () => {
  const reason = (params, values) => {
    const a = analysis(params, values);
    assertEqual(a.result, null);
    assertEqual(a.warning, null);
    return a.hint;
  };
  test('values at or below 0, with their count', () => {
    assertEqual(reason({ evaluation: 'weibull', usl: 12 }, [...SKEWED, 0, -1]), 'errNotPositive(2)');
    assertEqual(reason({ evaluation: 'boxcox', usl: 12 }, [...SKEWED, 0]), 'errNotPositive(1)');
  });
  test('fewer than 5 values', () => {
    assertEqual(reason({ evaluation: 'gamma', usl: 12 }, [1, 2, 3, 4]), 'errTooFewForEvaluation(4)');
  });
  test('no upper limit above 0', () => {
    assertEqual(reason({ evaluation: 'weibull', lsl: 0 }), 'errLimitNotPositive()');
    assertEqual(reason({ evaluation: 'boxcox', lsl: -2, usl: 0 }), 'errLimitNotPositive()');
  });
  test('a lambda that leaves no distinguishable values', () => {
    const large = SKEWED.map((v) => 100000 + v);
    assertEqual(reason({ evaluation: 'boxcox', boxcoxLambda: -3, usl: 100020 }, large), 'errPrecision()');
  });
  test('Box-Cox takes measurements far from 0: the spread is judged on the transformed scale', () => {
    for (const [at, scale] of [[500, 10], [1000, 20], [10000, 500]]) {
      const values = SKEWED.map((v) => at + (scale * v) / 5);
      for (const boxcoxLambda of [null, -3]) {
        const a = analysis({ evaluation: 'boxcox', boxcoxLambda, usl: at + 6 * scale }, values);
        assertEqual(a.hint, null);
        assertTrue(Number.isFinite(a.result?.Cpk) && a.result.transformed.sigmaWithin > 0, `${at} ± ${scale}, λ = ${boxcoxLambda}`);
      }
    }
  });
  test('Box-Cox with a median moving range of 0 still names the estimator', () => {
    const steps = Array.from({ length: 30 }, (_, i) => (i < 20 ? 500 : 510));
    assertEqual(reason({ evaluation: 'boxcox', boxcoxLambda: -1, usl: 600, withinMethod: 'medianMR' }, steps), 'errNoWithinSpread()');
  });
  test('equal values: the message of the normal evaluation', () => {
    assertEqual(reason({ evaluation: 'weibull', usl: 12 }, [3, 3, 3, 3, 3, 3]), 'errNoSpread()');
  });
  test('nearly equal values: a result with finite numbers or a reason', () => {
    for (const evaluation of ['lognormal', 'weibull', 'exponential', 'gamma', 'boxcox']) {
      const a = analysis({ evaluation, usl: 12 }, [3, 3, 3, 3, 3, 3, 3 + 1e-12]);
      assertTrue(a.result === null ? !!a.hint : Number.isFinite(a.result.Ppk), evaluation);
    }
  });
});

suite('process-capability: cost', () => {
  test('a new limit does not fit again', () => {
    const m = make({ usl: 12 }, SKEWED.map((v) => v + 0.001));
    derived(m);
    const before = fitRuns();
    m.params = { ...m.params, usl: 13, lsl: 1 };
    assertEqual(derived(m).analysis.result.usl, 13);
    assertEqual(fitRuns(), before);
  });
  test('two instances in turn do not fit again', () => {
    const a = make({ usl: 12, evaluation: 'weibull' }, SKEWED.map((v) => v + 0.002));
    const b = make({ usl: 12, evaluation: 'boxcox' }, SKEWED.map((v) => v + 0.003));
    derived(a); derived(b);
    const before = fitRuns();
    derived(a); derived(b); derived(a);
    assertEqual(fitRuns(), before);
  });
});

suite('process-capability: tables of the evaluations', () => {
  const build = (params, name) => {
    const m = make(params);
    return checkTableDescriptor(tables[name]({ model: m, d: derivedReader(m, SRC, T), src: SRC, t: T, params: {} }));
  };
  const keys = (params) => build(params, 'stats').columns.map((c) => c.key);
  test('normal keeps its columns', () => {
    assertDeepEqual(keys({ usl: 12 }), ['n', 'mean', 'sigmaWithin', 's', 'min', 'max', 'usl']);
  });
  test('a distribution adds quantiles and parameters, without sigma within', () => {
    assertDeepEqual(keys({ usl: 12, evaluation: 'weibull' }),
      ['n', 'mean', 's', 'min', 'max', 'usl', 'quantileLow', 'quantileMedian', 'quantileHigh', 'k', 'lambda']);
    assertDeepEqual(build({ usl: 12, evaluation: 'weibull' }, 'ppm').rows.map((r) => r[0]), ['ppmRowObserved', 'ppmRowOverall']);
  });
  test('Box-Cox adds lambda and the transformed values', () => {
    assertDeepEqual(keys({ usl: 12, evaluation: 'boxcox' }),
      ['n', 'mean', 's', 'min', 'max', 'usl', 'boxcoxLambda', 'meanTransformed', 'sigmaWithinTransformed', 'sTransformed', 'uslTransformed']);
    assertEqual(build({ usl: 12, evaluation: 'boxcox' }, 'ppm').rows.length, 3);
  });
});

suite('process-capability: analyze without a model', () => {
  test('raw analyze names check, stability, suggestion and lambda', () => {
    const a = analyze(make({ usl: 12 }), sourceColumns(SRC));
    assertDeepEqual(Object.keys(a).sort(), ['check', 'empty', 'hint', 'lambda', 'method', 'methods', 'result', 'stability', 'suggestion']);
  });
});
