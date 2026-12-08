/**
 * Course widgets: the Node-safe name list and the Alpine implementations must not drift apart.
 */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import { WIDGETS } from '../../../js/pages/training/widgets/index.js';
import { WIDGET_COMPONENTS } from '../../../js/pages/training/widgets/registry.js';

/**
 * Run `fn` with a counter as the source of the default seeds. Widgets show
 * rounded values, so two random seeds sometimes looked the same.
 * @param {() => void} fn
 */
function withCountedSeeds(fn) {
  let seed = 0;
  // An own property hides the method of the prototype until it is deleted.
  Object.defineProperty(crypto, 'getRandomValues', {
    configurable: true,
    value: (array) => { seed += 1; return array.fill(seed); },
  });
  try { fn(); } finally { delete crypto.getRandomValues; }
}

suite('course widgets', () => {
  test('every widget name has exactly one Alpine component and vice versa', () => {
    assertDeepEqual(Object.keys(WIDGET_COMPONENTS).sort(), [...WIDGETS].sort());
    for (const name of WIDGETS) {
      const impl = WIDGET_COMPONENTS[name];
      assertTrue(typeof impl.factory === 'function', `${name}: factory`);
      assertTrue(/^training[A-Z]/.test(impl.component), `${name}: component name`);
    }
    const components = Object.values(WIDGET_COMPONENTS).map((w) => w.component);
    assertEqual(new Set(components).size, components.length, 'component names unique');
  });

  test('sampling-distribution widget draws, reports cumulative counts and forwards summaries', () => {
    const ctx = { i18n: { t: (k) => k } };
    const sim = WIDGET_COMPONENTS['sampling-distribution'].factory(ctx);
    const results = [];
    const events = [];
    const root = { dispatchEvent: (e) => events.push(e) };
    sim.setup(root, { population: 'skewed', n: 5, lockPopulation: true }, {
      addResult: (pop, n, summary) => results.push({ pop, n, summary }),
    });
    sim.draw(100);
    sim.draw(50);
    assertEqual(sim.count, 150);
    assertEqual(results.length, 2);
    assertEqual(results[0].pop, 'skewed');
    assertEqual(results[0].n, 5);
    assertEqual(results[0].summary.count, 100);
    assertTrue(Number.isFinite(results[0].summary.mean) && Number.isFinite(results[0].summary.sd));
    const last = events[events.length - 1];
    assertEqual(last.type, 'training-sim-progress');
    assertEqual(last.bubbles, true);
    assertDeepEqual(last.detail, { count: 150, perN: { skewed: { 5: 150 } } });
    assertDeepEqual(sim.popOptions(), ['skewed'], 'a locked select offers only the fixed value');
    sim.lockPopulation = false;
    assertDeepEqual(sim.popOptions(), ['normal', 'uniform', 'skewed', 'bimodal']);
    sim.setPopulation({ target: { value: 'normal' } });
    assertEqual(sim.population, 'normal');
    assertEqual(sim.meansCount, 0, 'the drawn means belong to the old population');
  });

  test('sampling-distribution widget seeds per mount unless a seed is injected', () => {
    const run = (params) => {
      const sim = WIDGET_COMPONENTS['sampling-distribution'].factory({ i18n: { t: (k) => k } });
      const got = [];
      sim.setup({ dispatchEvent: () => {} }, params, { addResult: (p, n, s) => got.push(s.mean) });
      sim.draw(1);
      return got[0];
    };
    assertEqual(run({ seed: 42 }), run({ seed: 42 }), 'same injected seed, same draws');
    assertTrue(run({ seed: 42 }) !== run({ seed: 43 }), 'different seeds differ');
    withCountedSeeds(() => assertTrue(run({}) !== run({}), 'every mount draws its own seed'));
  });

  test('sampling-distribution widget releases every chart it created', async () => {
    const live = new Set();
    const chartManager = {
      create: async () => { const c = {}; live.add(c); return c; },
      update: () => {},
      destroy: (c) => live.delete(c),
    };
    const containers = {};
    const root = {
      querySelector: (sel) => (containers[sel] || (containers[sel] = {})),
      dispatchEvent: () => {},
    };
    const sim = WIDGET_COMPONENTS['sampling-distribution'].factory({ i18n: { t: (k) => k }, chartManager });
    await sim.setup(root, { trackN: true, showTheory: true }, { addResult: () => {}, results: () => ({}) });
    assertEqual(live.size, 4);
    assertEqual(sim.theoryMeans, true);
    assertEqual(sim.theorySpread, true);
    sim.destroy();
    assertEqual(live.size, 0);
  });
});

suite('value-distribution widget', () => {
  const make = (ctx = {}) => WIDGET_COMPONENTS['value-distribution'].factory({ i18n: { t: (k) => k }, ...ctx });
  const mount = (params, ctx) => {
    const sim = make(ctx);
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params, {});
    return { sim, events };
  };

  test('value widget reports zero counts for every shown process on setup', () => {
    const { events } = mount({ processes: ['fill-a', 'fill-b'] });
    assertEqual(events[0].type, 'training-sim-progress');
    assertEqual(events[0].bubbles, true);
    assertDeepEqual(events[0].detail, { count: 0, perN: { 'fill-a': { 1: 0 }, 'fill-b': { 1: 0 } } });
  });

  test('value widget measures and reports per process', () => {
    const { sim, events } = mount({ processes: ['fill-a', 'fill-b'], seed: 1 });
    sim.measure('fill-a', 100);
    sim.measure('fill-b', 10);
    assertDeepEqual(events[events.length - 1].detail, { count: 10, perN: { 'fill-a': { 1: 100 }, 'fill-b': { 1: 10 } } });
  });

  test('selectable widget keeps values per process', () => {
    const { sim } = mount({ processes: ['fill-a', 'fill-b'], selectable: true, stats: ['count', 'sd'], seed: 3 });
    assertDeepEqual(sim.columns(), ['fill-a']);
    sim.measure('fill-a', 1000);
    sim.select('fill-b');
    assertDeepEqual(sim.columns(), ['fill-b']);
    sim.measure('fill-b', 1000);
    sim.select('fill-a');
    assertTrue(Math.abs(Number(sim.cell('fill-a', 'sd')) - 2) < 0.3, `sd A ${sim.cell('fill-a', 'sd')}`);
    sim.select('fill-b');
    assertTrue(Math.abs(Number(sim.cell('fill-b', 'sd')) - 5) < 0.5, `sd B ${sim.cell('fill-b', 'sd')}`);
    assertEqual(sim.countOf('fill-a'), 1000);
    assertEqual(sim.countOf('fill-b'), 1000);
  });

  test('value widget seeds per mount unless injected', () => {
    const run = (params) => {
      const { sim } = mount({ processes: ['fill-a'], stats: ['mean'], ...params });
      // Five readings: one rounded display value collides by chance too often.
      return Array.from({ length: 5 }, () => { sim.measure('fill-a', 1); return sim.cell('fill-a', 'mean'); }).join('|');
    };
    assertEqual(run({ seed: 42 }), run({ seed: 42 }), 'same injected seed, same values');
    assertTrue(run({ seed: 42 }) !== run({ seed: 43 }), 'different seeds differ');
    withCountedSeeds(() => assertTrue(run({}) !== run({}), 'every mount draws its own seed'));
  });

  test('value widget releases every chart it created', async () => {
    const live = new Set();
    const chartManager = {
      create: async () => { const c = {}; live.add(c); return c; },
      update: () => {},
      destroy: (c) => live.delete(c),
    };
    const containers = {};
    const root = {
      querySelector: (sel) => (containers[sel] || (containers[sel] = {})),
      dispatchEvent: () => {},
    };
    const sim = make({ chartManager });
    await sim.setup(root, { processes: ['fill-a', 'fill-b'], showMean: true, bands: [1] }, {});
    assertEqual(live.size, 2);
    sim.measure('fill-a', 10);
    sim.destroy();
    assertEqual(live.size, 0);
  });

  test('value widget stats follow params', () => {
    const { sim } = mount({ processes: ['waiting'], stats: ['count', 'min', 'max'], bands: [1] });
    assertDeepEqual(sim.rows().map((r) => r.key), ['count', 'min', 'max', 'within1']);
    const plain = mount({ processes: ['waiting'], stats: ['mean', 'belowMean'] }).sim;
    assertDeepEqual(plain.rows().map((r) => r.key), ['mean', 'belowMean']);
  });

  test('value widget labels the mean and band lines visibly', () => {
    const { sim } = mount({ processes: ['fill-a'], showMean: true, bands: [1], seed: 2 });
    sim.measure('fill-a', 100);
    const lines = sim.chartConfig('fill-a').refLines;
    assertDeepEqual(lines.map((l) => l.label), ['x̄', '−1 s', '+1 s']);
    assertTrue(lines.every((l) => l.showLabel === true), 'every reference line shows its label');
  });

  test('value widget shows shares as whole percent', () => {
    const { sim } = mount({ processes: ['fill-a'], stats: ['count'], bands: [1, 2], seed: 5 });
    assertEqual(sim.cell('fill-a', 'within1'), '–');
    sim.measure('fill-a', 1000);
    assertTrue(/^\d{1,3} %$/.test(sim.cell('fill-a', 'within1')), sim.cell('fill-a', 'within1'));
    assertEqual(sim.cell('fill-a', 'count'), '1000');
  });
});

/** Fake chart manager that tracks live charts. */
const trackingChartManager = () => {
  const live = new Set();
  return {
    live,
    create: async () => { const c = {}; live.add(c); return c; },
    update: () => {},
    destroy: (c) => live.delete(c),
  };
};

/** Fake widget root with lazily created chart containers. */
const fakeRoot = () => {
  const containers = {};
  return { querySelector: (sel) => (containers[sel] || (containers[sel] = {})), dispatchEvent: () => {} };
};

suite('sample-estimate widget', () => {
  const make = (ctx = {}) => WIDGET_COMPONENTS['sample-estimate'].factory({ i18n: { t: (k) => k }, ...ctx });
  const mount = (params, ctx) => {
    const sim = make(ctx);
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params, {});
    return { sim, events };
  };

  test('estimate widget shows population values before the first sample', () => {
    const { sim, events } = mount({ n: 10, showTruth: true });
    assertEqual(sim.cell('mu'), '500.00');
    assertEqual(sim.cell('sigma'), '2.00');
    assertEqual(sim.cell('mean'), '–');
    assertEqual(sim.cell('sd'), '–');
    assertEqual(events[0].type, 'training-sim-progress');
    assertDeepEqual(events[0].detail, { count: 0, perN: {} });
  });

  test('estimate widget draws samples of n', () => {
    const { sim, events } = mount({ n: 10, seed: 1 });
    sim.draw(5);
    assertEqual(sim.samplesDrawn, 5);
    assertEqual(sim.currentSample().length, 10);
    assertTrue(sim.cell('mean') !== '–', 'x̄ shown');
    assertTrue(sim.cell('sd') !== '–', 's shown');
    assertDeepEqual(events[events.length - 1].detail, { count: 5, perN: {} });
  });

  test('history keeps the last five, newest first', () => {
    const { sim } = mount({ n: 10, history: 5, seed: 2 });
    for (let i = 0; i < 7; i++) sim.draw(1);
    const rows = sim.historyRows();
    assertEqual(rows.length, 5);
    assertEqual(rows[0].mean, sim.cell('mean'), 'newest first');
    assertEqual(mount({ n: 10, seed: 2 }).sim.historyRows().length, 0, 'no history by default');
  });

  test('estimate chart carries the true curve', () => {
    const { sim } = mount({ n: 10, showTruth: true, seed: 3 });
    sim.draw(1);
    const cfg = sim.chartConfig();
    assertEqual(cfg.normalCurves.length, 1);
    assertEqual(cfg.normalCurves[0].mean, 500);
    assertEqual(cfg.normalCurves[0].stdDev, 2);
    assertEqual(cfg.bins[0].x0, 480);
    assertEqual(cfg.bins[cfg.bins.length - 1].x1, 520);
    assertEqual(cfg.bins.reduce((sum, b) => sum + b.count, 0), 10, 'bins hold the current sample');
    assertTrue(cfg.refLines.some((l) => l.label === 'μ' && l.value === 500), 'μ line');
    const plain = mount({ n: 10, seed: 3 }).sim;
    plain.draw(1);
    assertEqual(plain.chartConfig().normalCurves.length, 0);
  });

  test('estimate widget seeds per mount unless injected', () => {
    const run = (params) => {
      const { sim } = mount({ n: 10, ...params });
      // Five readings: one rounded display value collides by chance too often.
      return Array.from({ length: 5 }, () => { sim.draw(1); return sim.cell('mean'); }).join('|');
    };
    assertEqual(run({ seed: 42 }), run({ seed: 42 }), 'same injected seed, same values');
    assertTrue(run({ seed: 42 }) !== run({ seed: 43 }), 'different seeds differ');
    withCountedSeeds(() => assertTrue(run({}) !== run({}), 'every mount draws its own seed'));
  });

  test('estimate widget releases every chart it created', async () => {
    const chartManager = trackingChartManager();
    const sim = make({ chartManager });
    await sim.setup(fakeRoot(), { n: 10, showTruth: true }, {});
    assertEqual(chartManager.live.size, 1);
    sim.draw(1);
    sim.destroy();
    assertEqual(chartManager.live.size, 0);
  });
});

suite('variance-check widget', () => {
  const make = (ctx = {}) => WIDGET_COMPONENTS['variance-check'].factory({ i18n: { t: (k) => k }, ...ctx });
  const mount = (params, ctx) => {
    const sim = make(ctx);
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params, {});
    return { sim, events };
  };

  test('a single draw has its own button label', () => {
    const { sim } = mount({ seed: 1 });
    assertEqual(sim.drawLabel(1), 'training.course.variance.drawOne');
    assertEqual(sim.drawLabel(10), 'training.course.variance.draw');
  });

  test('variance widget averages share their samples', () => {
    const { sim, events } = mount({ n: 3, seed: 1 });
    assertEqual(sim.cell('avgByN'), '–');
    assertEqual(sim.cell('avgByNMinus1'), '–');
    assertEqual(sim.cell('sigma2'), '4.00');
    assertEqual(sim.cell('count'), '0');
    assertDeepEqual(events[0].detail, { count: 0, perN: {} });
    sim.draw(100);
    const avg = sim.averages();
    assertTrue(Math.abs(avg.byN / avg.byNMinus1 - 2 / 3) < 1e-9, `ratio ${avg.byN / avg.byNMinus1}`);
    assertEqual(sim.cell('count'), '100');
    assertEqual(sim.latest().length, 3);
    assertDeepEqual(events[events.length - 1].detail, { count: 100, perN: {} });
  });

  test('variance widget seeds per mount unless injected', () => {
    const run = (params) => {
      const { sim } = mount({ n: 3, ...params });
      // Five readings: one rounded display value collides by chance too often.
      return Array.from({ length: 5 }, () => { sim.draw(10); return sim.cell('avgByNMinus1'); }).join('|');
    };
    assertEqual(run({ seed: 42 }), run({ seed: 42 }), 'same injected seed, same values');
    assertTrue(run({ seed: 42 }) !== run({ seed: 43 }), 'different seeds differ');
    withCountedSeeds(() => assertTrue(run({}) !== run({}), 'every mount draws its own seed'));
  });

  test('variance widget creates no chart', async () => {
    const chartManager = trackingChartManager();
    const sim = make({ chartManager });
    await sim.setup(fakeRoot(), { n: 3 }, {});
    sim.draw(10);
    sim.destroy();
    assertEqual(chartManager.live.size, 0);
  });
});

suite('interval-coverage widget', () => {
  const make = (ctx = {}) => WIDGET_COMPONENTS['interval-coverage'].factory({ i18n: { t: (k) => k }, ...ctx });
  const mount = (params, ctx) => {
    const sim = make(ctx);
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params, {});
    return { sim, events };
  };
  const rate = (sim, key = 'rate') => parseFloat(sim.cell(key));

  test('offers no chart export (segments are coloured by CSS only)', () => {
    const { sim } = mount({ seed: 1 });
    assertEqual(sim.chartConfig().showModebar, false);
  });

  test('shows dashes before the first sample', () => {
    const { sim, events } = mount({ seed: 1 });
    assertEqual(sim.cell('rate'), '–');
    assertEqual(sim.cell('half'), '–');
    assertEqual(sim.cell('hits'), '0');
    assertEqual(sim.cell('drawn'), '0');
    assertEqual(events[0].type, 'training-sim-progress');
    assertDeepEqual(events[0].detail, { count: 0, perN: { 0.95: { 10: 0 } } });
  });

  test('draws and counts hits', () => {
    const { sim } = mount({ seed: 1 });
    sim.draw(1000);
    assertEqual(sim.cell('drawn'), '1000');
    assertTrue(/^\d+\.\d %$/.test(sim.cell('rate')), `rate format ${sim.cell('rate')}`);
    assertTrue(Math.abs(rate(sim) - 95) <= 2, `rate ${sim.cell('rate')}`);
    assertEqual(sim.cell('half'), '1.24 g');
    const cfg = sim.chartConfig();
    assertEqual(cfg.rows.length, 50);
    assertDeepEqual(cfg.xDomain, [494, 506]);
    assertEqual(cfg.reference.value, 500);
  });

  test('settings keep their own counts', () => {
    const { sim, events } = mount({ seed: 2, nChoices: [5, 10, 40] });
    sim.draw(100);
    sim.setN(40);
    assertEqual(sim.cell('drawn'), '0', 'a new setting starts empty');
    sim.draw(10);
    sim.setN(10);
    assertEqual(sim.cell('drawn'), '100');
    assertDeepEqual(events[events.length - 1].detail, { count: 110, perN: { 0.95: { 10: 100, 40: 10 } } });
  });

  test('higher level, wider interval', () => {
    const { sim } = mount({ seed: 3, levelChoices: [0.9, 0.95, 0.99] });
    const half = (level) => { sim.setLevel(level); sim.draw(1); return sim.halfWidth(); };
    const [h90, h95, h99] = [half(0.9), half(0.95), half(0.99)];
    assertTrue(h90 < h95 && h95 < h99, `${h90} < ${h95} < ${h99}`);
  });

  test('compare mode feeds both rows from the same samples', () => {
    const { sim } = mount({ seed: 1, sigma: 'unknown', compare: true, nChoices: [5] });
    sim.draw(1000);
    assertEqual(sim.cell('drawn'), '1000');
    assertTrue(Math.abs(rate(sim, 'rate-z') - 87.8) <= 3, `rate-z ${sim.cell('rate-z')}`);
    assertTrue(Math.abs(rate(sim, 'rate-t') - 95) <= 2, `rate-t ${sim.cell('rate-t')}`);
    const rows = sim.chartConfig().rows;
    assertTrue(rows.every((r) => r.segments.length === 2), 'two segments per row');
    assertDeepEqual(rows[0].segments.map((s) => s.kind), ['z', 't']);
    assertTrue(Math.abs(sim.halfWidth('t') / sim.halfWidth('z') - 2.776 / 1.960) < 1e-3, 'same s, factor ratio');
    assertDeepEqual(sim.chartConfig().legend.map((l) => l.kind), ['z', 't', 'miss']);
  });

  test('a single choice is the only option', () => {
    const { sim } = mount({ seed: 1 });
    assertDeepEqual(sim.nOptions(), [10]);
    assertDeepEqual(sim.levelOptions(), [0.95]);
    assertEqual(sim.drawLabel(1), 'training.course.interval.drawOne');
    assertEqual(sim.drawLabel(10), 'training.course.interval.draw');
  });

  test('interval widget seeds per mount unless injected', () => {
    const run = (params) => {
      const { sim } = mount(params);
      sim.draw(1);
      return sim.chartConfig().rows[0].segments[0].lo;
    };
    assertEqual(run({ seed: 42 }), run({ seed: 42 }), 'same injected seed, same values');
    assertTrue(run({ seed: 42 }) !== run({ seed: 43 }), 'different seeds differ');
    withCountedSeeds(() => assertTrue(run({}) !== run({}), 'every mount draws its own seed'));
  });

  test('interval widget releases every chart it created', async () => {
    const chartManager = trackingChartManager();
    const sim = make({ chartManager });
    await sim.setup(fakeRoot(), { seed: 1 }, {});
    assertEqual(chartManager.live.size, 1);
    sim.draw(1);
    sim.destroy();
    assertEqual(chartManager.live.size, 0);
  });
});

suite('null-distribution widget', () => {
  const make = (ctx = {}) => WIDGET_COMPONENTS['null-distribution'].factory({ i18n: { t: (k) => k }, ...ctx });
  const mount = (params, ctx) => {
    const sim = make(ctx);
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params, {});
    return { sim, events };
  };
  const share = (sim) => parseFloat(sim.cell('share'));
  const lit = (sim) => sim.chartConfig().bins.filter((b) => b.highlight);
  const THREE = [500.8, 501.2, 501.6];

  test('shows dashes before the first sample', () => {
    const { sim, events } = mount({ seed: 1, showP: true });
    assertEqual(sim.cell('drawn'), '0');
    assertEqual(sim.cell('far'), '0');
    assertEqual(sim.cell('share'), '–');
    assertEqual(sim.cell('p'), '0.011');
    assertEqual(sim.cell('decision'), 'training.course.nullDist.reject');
    assertEqual(events[0].type, 'training-sim-progress');
    assertDeepEqual(events[0].detail, { count: 0, choices: 1 });
  });

  test('draws and counts the far-out means', () => {
    const { sim } = mount({ seed: 1 });
    sim.draw(1000);
    assertEqual(sim.cell('drawn'), '1000');
    assertTrue(/^\d+\.\d %$/.test(sim.cell('share')), `share format ${sim.cell('share')}`);
    assertTrue(Math.abs(share(sim) - 1.14) <= 1.0, `share ${sim.cell('share')}`);
    const cfg = sim.chartConfig();
    assertEqual(cfg.bins.length, 40);
    const inRange = sim._means().filter((m) => m >= 496 && m < 504).length;
    assertEqual(cfg.bins.reduce((s, b) => s + b.count, 0), inRange);
    assertEqual(cfg.xMin, 496);
    assertEqual(cfg.xMax, 504);
    assertDeepEqual(cfg.refLines.map((r) => r.value), [501.6, 498.4]);
  });

  test('hides the chart legend like the sibling widgets', () => {
    // The histogram's legend names are fixed English ("Histogram", "X=…").
    const { sim } = mount({ seed: 1 });
    assertEqual(sim.chartConfig().showLegend, false);
  });

  test('tail bins start exactly at the observed mean', () => {
    const { sim } = mount({ seed: 1, observedChoices: THREE });
    assertEqual(lit(sim).length, 24);
    assertTrue(lit(sim).every((b) => b.x0 >= 501.6 - 1e-9 || b.x1 <= 498.4 + 1e-9), 'tails of 501.6');
    sim.setObserved(500.8);
    assertEqual(lit(sim).length, 32);
    assertTrue(lit(sim).every((b) => b.x0 >= 500.8 - 1e-9 || b.x1 <= 499.2 + 1e-9), 'tails of 500.8');
  });

  test('switching the observed mean keeps the samples', () => {
    const { sim, events } = mount({ seed: 1, observedChoices: THREE, showP: true });
    sim.draw(1000);
    sim.setObserved(500.8);
    assertEqual(sim.cell('drawn'), '1000');
    assertTrue(Math.abs(share(sim) - 20.6) <= 4, `share ${sim.cell('share')}`);
    assertEqual(sim.cell('p'), '0.206');
    assertEqual(sim.cell('decision'), 'training.course.nullDist.keep');
    assertDeepEqual(events[events.length - 1].detail, { count: 1000, choices: 2 });
    sim.setObserved(501.6);
    assertDeepEqual(events[events.length - 1].detail, { count: 1000, choices: 2 });
  });

  test('an observed mean outside the choices is ignored', () => {
    const { sim } = mount({ seed: 1 });
    sim.setObserved(500.8);
    assertEqual(sim.observed, 501.6);
    assertDeepEqual(sim.observedOptions(), [501.6]);
  });

  test('means exactly on the observed edges land in highlighted bins', () => {
    const { sim } = mount({ seed: 1 });
    sim._pushMeans([501.6, 498.4]);
    assertEqual(sim.cell('far'), '2');
    assertEqual(lit(sim).reduce((s, b) => s + b.count, 0), 2, 'both edge means are highlighted');
    assertEqual(sim.chartConfig().bins.reduce((s, b) => s + b.count, 0), 2);
  });

  test('values beyond the axis still count', () => {
    const { sim } = mount({ seed: 1 });
    sim._pushMeans([505, 495]);
    assertEqual(sim.cell('drawn'), '2');
    assertEqual(sim.cell('far'), '2');
    assertEqual(sim.chartConfig().bins.reduce((s, b) => s + b.count, 0), 0);
  });

  test('the share is labelled as an estimate of p only with showP', () => {
    assertEqual(mount({ seed: 1 }).sim.showP, false);
    assertEqual(mount({ seed: 1 }).sim.shareLabel(), 'training.course.nullDist.share');
    assertEqual(mount({ seed: 1, showP: true }).sim.shareLabel(), 'training.course.nullDist.shareApprox');
  });

  test('null widget seeds per mount unless injected', () => {
    const run = (params) => {
      const { sim } = mount(params);
      sim.draw(1);
      return sim._means()[0];
    };
    assertEqual(run({ seed: 42 }), run({ seed: 42 }), 'same injected seed, same values');
    assertTrue(run({ seed: 42 }) !== run({ seed: 43 }), 'different seeds differ');
    withCountedSeeds(() => assertTrue(run({}) !== run({}), 'every mount draws its own seed'));
  });

  test('null widget releases every chart it created', async () => {
    const chartManager = trackingChartManager();
    const sim = make({ chartManager });
    await sim.setup(fakeRoot(), { seed: 1 }, {});
    assertEqual(chartManager.live.size, 1);
    sim.draw(1);
    sim.destroy();
    assertEqual(chartManager.live.size, 0);
  });
});

suite('normal-tails widget', () => {
  const make = (ctx = {}) => WIDGET_COMPONENTS['normal-tails'].factory({ i18n: { t: (k) => k }, ...ctx });
  const mount = (params, ctx) => {
    const sim = make(ctx);
    sim.setup({}, params);
    return sim;
  };

  test('shades both tails beyond plus and minus z under the standard normal curve', () => {
    const config = mount({ z: 2.53 }).chartConfig();
    assertEqual(config.normalCurves.length, 1);
    const [curve] = config.normalCurves;
    assertEqual(curve.mean, 0);
    assertEqual(curve.stdDev, 1);
    assertDeepEqual(curve.shade.map((r) => [r.from, r.to, r.key]), [[-Infinity, -2.53, 'tail'], [2.53, Infinity, 'tail']]);
    assertDeepEqual(config.refLines.map((r) => r.value), [-2.53, 2.53]);
    assertEqual(config.xMin, -4);
    assertEqual(config.xMax, 4);
    assertTrue(config.bins.every((b) => b.count === 0), 'no bars, only the curve');
  });

  test('legend states the shaded share in the active language', () => {
    const t = (k, v) => `${k} ${JSON.stringify(v)}`;
    const de = mount({ z: 2.53 }, { i18n: { t, getLanguage: () => 'de' } });
    assertEqual(de.legend(), 'training.course.tails.legend {"z":"2,53","share":"1,1 %"}');
    const en = mount({ z: 2.53 }, { i18n: { t, getLanguage: () => 'en' } });
    assertEqual(en.legend(), 'training.course.tails.legend {"z":"2.53","share":"1.1 %"}');
  });

  test('falls back to z = 1.96 for a missing or invalid z', () => {
    assertDeepEqual(mount({}).chartConfig().refLines.map((r) => r.value), [-1.96, 1.96]);
    assertDeepEqual(mount({ z: -1 }).chartConfig().refLines.map((r) => r.value), [-1.96, 1.96]);
  });

  test('tails widget releases every chart it created', async () => {
    const chartManager = trackingChartManager();
    const sim = make({ chartManager });
    await sim.setup(fakeRoot(), { z: 2.53 });
    assertEqual(chartManager.live.size, 1);
    sim.destroy();
    assertEqual(chartManager.live.size, 0);
  });
});

suite('test-errors widget', () => {
  const make = (ctx = {}) => WIDGET_COMPONENTS['test-errors'].factory({ i18n: { t: (k) => k }, ...ctx });
  const mount = (params, api = { insightOpen: () => false }, ctx) => {
    const sim = make(ctx);
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e), setAttribute: () => {} }, params, api);
    return { sim, events };
  };
  const share = (sim) => parseFloat(sim.cell('share'));
  const curves = (sim) => sim.chartConfig().normalCurves || [];
  const shadeKeys = (sim) => [...new Set(curves(sim).flatMap((c) => (c.shade || []).map((r) => r.key)))].sort();
  const PREFIX = 'training.course.testErrors.';

  test('shows limits and dashes before the first check', () => {
    const { sim, events } = mount({ seed: 1 });
    assertEqual(sim.cell('limits'), '498.76 – 501.24 g');
    assertEqual(sim.cell('checks'), '0');
    assertEqual(sim.cell('alarms'), '0');
    assertEqual(sim.cell('share'), '–');
    assertEqual(sim.showExact, false);
    assertEqual(events[0].type, 'training-sim-progress');
    assertDeepEqual(events[0].detail, { count: 0, values: { drift: { 0: 0 }, n: { 10: 0 }, alpha: { 0.05: 0 } } });
  });

  test('seeded shares match theory', () => {
    const run = (params, expected, tol) => {
      const { sim } = mount({ seed: 1, ...params });
      for (let i = 0; i < 10; i++) sim.draw(1000);
      assertEqual(sim.cell('checks'), '10000');
      assertTrue(/^\d+\.\d %$/.test(sim.cell('share')), `share format ${sim.cell('share')}`);
      assertTrue(Math.abs(share(sim) - expected) <= tol, `share ${sim.cell('share')} vs ${expected}`);
    };
    run({ driftChoices: [1] }, 35.3, 1.5);
    run({ driftChoices: [1], nChoices: [43] }, 90.6, 1);
  });

  test('alarm limits are bin edges for every offered setting', () => {
    const { sim } = mount({ seed: 1, nChoices: [10, 20, 40, 43], alphaChoices: [0.01, 0.05, 0.1] });
    sim._pushMeans([500]);
    for (const n of [10, 20, 40, 43]) {
      for (const alpha of [0.01, 0.05, 0.1]) {
        sim.setN(n);
        sim.setAlpha(alpha);
        const { lower: L, upper: U } = sim.limits();
        const bins = sim.chartConfig().bins;
        const edges = bins.flatMap((b) => [b.x0, b.x1]);
        const tag = `n ${n}, α ${alpha}`;
        assertTrue(edges.some((e) => Math.abs(e - L) < 1e-9), `${tag}: L is an edge`);
        assertTrue(edges.some((e) => Math.abs(e - U) < 1e-9), `${tag}: U is an edge`);
        for (const b of bins) {
          const outside = b.x0 >= U - 1e-9 || b.x1 <= L + 1e-9;
          assertEqual(b.highlight === true, outside, `${tag}: bin ${b.x0}–${b.x1}`);
        }
      }
    }
  });

  test('switching back continues the setting', () => {
    const { sim, events } = mount({ seed: 1, driftChoices: [0.5, 1] });
    sim.draw(100);
    sim.setDrift(1);
    assertEqual(sim.cell('checks'), '0');
    assertEqual(sim.cell('share'), '–');
    sim.setDrift(0.5);
    assertEqual(sim.cell('checks'), '100');
    assertDeepEqual(events[events.length - 1].detail.values.drift, { 0.5: 100, 1: 0 });
    assertEqual(events[events.length - 1].detail.count, 100);
  });

  test('exact value is labelled by meaning and shown before checks', () => {
    const zero = mount({ seed: 1, showExact: true, driftChoices: [0] }).sim;
    assertEqual(zero.exactLabel(), `${PREFIX}exactAlpha`);
    assertEqual(zero.cell('exact'), '5.0 %');
    const one = mount({ seed: 1, showExact: true, driftChoices: [1] }).sim;
    assertEqual(one.exactLabel(), `${PREFIX}exactPower`);
    assertEqual(one.cell('exact'), '35.3 %');
    const strict = mount({ seed: 1, showExact: true, driftChoices: [1], alphaChoices: [0.01] }).sim;
    assertEqual(strict.cell('exact'), '16.0 %');
  });

  test('afterInsight theory follows the lesson api', () => {
    let open = false;
    const api = { insightOpen: () => open };
    const { sim } = mount({ seed: 1, showTheory: 'afterInsight', driftChoices: [1] }, api);
    assertEqual(sim.theory, false);
    assertEqual(curves(sim).length, 0);
    assertDeepEqual(sim.legends(), []);
    open = true;
    sim.draw(1);
    assertEqual(sim.theory, true);
    assertEqual(curves(sim).length, 2);
    assertDeepEqual(shadeKeys(sim), ['alpha', 'beta']);
    assertDeepEqual(sim.legends(), ['alpha', 'beta']);
    const again = mount({ seed: 1, showTheory: 'afterInsight', driftChoices: [1] }, api).sim;
    assertEqual(again.theory, true);
  });

  test('theory true at zero drift shows only the alpha area', () => {
    const { sim } = mount({ seed: 1, showTheory: true, driftChoices: [0] });
    assertEqual(curves(sim).length, 1);
    assertDeepEqual(shadeKeys(sim), ['alpha']);
    assertDeepEqual(sim.legends(), ['alpha']);
  });

  test('the chart hides its series legend, the widget legend explains the areas', () => {
    const { sim } = mount({ seed: 1, showTheory: true, driftChoices: [1] });
    assertEqual(sim.chartConfig().showLegend, false);
  });

  test('a setting outside the choices is ignored and single choices lock', () => {
    const { sim } = mount({ seed: 1 });
    sim.setDrift(1);
    sim.setN(43);
    sim.setAlpha(0.01);
    assertEqual(sim.drift, 0);
    assertEqual(sim.n, 10);
    assertEqual(sim.alpha, 0.05);
    assertDeepEqual(sim.options('drift'), [0]);
    assertEqual(sim.optionText('drift', 0.5), '+0.5 g');
    assertEqual(sim.optionText('alpha', 0.05), '5 %');
    assertEqual(sim.optionText('n', 10), '10');
  });

  test('errors widget seeds per mount unless injected', () => {
    const run = (params) => {
      const { sim } = mount(params);
      sim.draw(1);
      return sim._means()[0];
    };
    assertEqual(run({ seed: 42 }), run({ seed: 42 }), 'same injected seed, same values');
    assertTrue(run({ seed: 42 }) !== run({ seed: 43 }), 'different seeds differ');
    withCountedSeeds(() => assertTrue(run({}) !== run({}), 'every mount draws its own seed'));
  });

  test('errors widget releases every chart it created', async () => {
    const chartManager = trackingChartManager();
    const sim = make({ chartManager });
    await sim.setup(fakeRoot(), { seed: 1 }, { insightOpen: () => false });
    assertEqual(chartManager.live.size, 1);
    sim.draw(1);
    sim.destroy();
    assertEqual(chartManager.live.size, 0);
  });
});

suite('course widgets: number format', () => {
  const ctxIn = (lang) => ({ i18n: { t: (k) => k, getLanguage: () => lang } });
  const mount = (name, lang, params) => {
    const sim = WIDGET_COMPONENTS[name].factory(ctxIn(lang));
    sim.setup({ dispatchEvent: () => {} }, params, { addResult: () => {} });
    return sim;
  };

  test('German shows a decimal comma in every widget', () => {
    assertEqual(mount('sample-estimate', 'de', { seed: 1 }).cell('mu'), '500,00');
    assertEqual(mount('variance-check', 'de', { seed: 1 }).cell('sigma2'), '4,00');
    assertEqual(mount('sampling-distribution', 'de', { seed: 1, population: 'skewed' }).sigmaText().includes(','), true);
    const values = mount('value-distribution', 'de', { seed: 1, processes: ['fill-a'], stats: ['sd'] });
    values.measure('fill-a', 100);
    assertTrue(/^\d+,\d\d$/.test(values.cell('fill-a', 'sd')), `sd ${values.cell('fill-a', 'sd')}`);
    const interval = mount('interval-coverage', 'de', { seed: 1 });
    interval.draw(10);
    assertTrue(/^\d+,\d %$/.test(interval.cell('rate')), `rate ${interval.cell('rate')}`);
    assertEqual(interval.cell('half'), '1,24 g');
    const nullDist = mount('null-distribution', 'de', { seed: 1, showP: true });
    nullDist.draw(10);
    assertEqual(nullDist.cell('p'), '0,011');
    assertTrue(/^\d+,\d %$/.test(nullDist.cell('share')), `share ${nullDist.cell('share')}`);
    assertEqual(nullDist.observedText(501.6), '501,6 g');
  });

  test('German shows a decimal comma in the test-errors widget', () => {
    const sim = WIDGET_COMPONENTS['test-errors'].factory(ctxIn('de'));
    sim.setup({ dispatchEvent: () => {}, setAttribute: () => {} },
      { seed: 1, showExact: true, driftChoices: [1] }, { insightOpen: () => false });
    assertEqual(sim.cell('limits'), '498,76 – 501,24 g');
    assertEqual(sim.cell('exact'), '35,3 %');
    sim.draw(100);
    assertTrue(/^\d+,\d %$/.test(sim.cell('share')), `share ${sim.cell('share')}`);
    assertEqual(sim.optionText('drift', 0.5), '+0,5 g');
    assertEqual(sim.optionText('alpha', 0.01), '1 %');
    assertEqual(sim.optionText('alpha', 0.005), '0,5 %');
  });

  test('English keeps the decimal point', () => {
    assertEqual(mount('sample-estimate', 'en', { seed: 1 }).cell('mu'), '500.00');
    assertEqual(mount('null-distribution', 'en', { seed: 1 }).observedText(501.6), '501.6 g');
    assertEqual(mount('interval-coverage', 'en', { seed: 1, levelChoices: [0.9, 0.95, 0.99] }).levelText(0.95), '95 %');
  });
});

suite('correlation-plot widget', () => {
  const ALL = ['means', 'quadrants', 'quadrantCounts', 'deviations', 'rects', 'signColors', 'sums', 'sumsBar', 'unitSwitch', 'standardUnits', 'r'];
  const mount = (params, ctx = {}) => {
    const sim = WIDGET_COMPONENTS['correlation-plot'].factory({ i18n: { t: (k) => k }, ...ctx });
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params);
    return { sim, events, last: () => events[events.length - 1].detail };
  };
  const select = (sim, index) => sim.chartConfig().onCommand('selectPoint', { series: 0, index });

  test('drag rounds to whole units, the display does not', () => {
    const { sim } = mount({ layers: ['standardUnits'], presets: ['line-flat'], drag: true });
    const cfg = sim.chartConfig();
    assertEqual(cfg.xDec, null);
    assertEqual(cfg.yDec, null);
    assertEqual(cfg.xDragDec, 0);
    assertEqual(cfg.yDragDec, 0);
    sim.toggleStandard();
    assertEqual(sim.chartConfig().xDragDec, null);
  });

  test('WIDGETS and WIDGET_COMPONENTS both list correlation-plot', () => {
    assertTrue(WIDGETS.includes('correlation-plot'));
    assertEqual(WIDGET_COMPONENTS['correlation-plot'].component, 'trainingCorrelationPlot');
  });

  test('setup drops unknown layers and presets', () => {
    const { sim, last } = mount({ layers: ['means', 'bogus', 'r'], presets: ['cloud', 'nope', 'original'] });
    assertDeepEqual([...sim.layers], ['means', 'r']);
    assertDeepEqual([...sim.presetChoices], ['cloud', 'original']);
    assertEqual(sim.preset, 'cloud', 'the first preset is the start data');
    assertDeepEqual(last(), { count: 0, choices: 0, values: {} });
    const plain = mount({}).sim;
    assertDeepEqual([...plain.layers], []);
    assertEqual(plain.preset, 'original');
    assertEqual(plain.rAttr(), '0.9106');
  });

  test('setup bumps revision so root attributes bound before setup re-evaluate', () => {
    const sim = WIDGET_COMPONENTS['correlation-plot'].factory({ i18n: { t: (k) => k } });
    const before = sim.revision;
    sim.setup({ dispatchEvent: () => {} }, { layers: ['sums', 'r'] });
    assertTrue(sim.revision !== before, 'revision changed during setup');
    assertEqual(sim.rAttr(), '0.9106');
    assertEqual(sim.numeratorAttr(), '408.65');
    assertEqual(sim.preset, 'original');
    assertEqual(sim.unit, 'cm');
    assertEqual(sim.standardAttr(), '0');
    assertEqual(sim.selectedAttr(), '');
  });

  test('selectPoint records distinct choices and quadrants', () => {
    const { sim, last } = mount({ layers: ['means'] });
    for (const i of [0, 0, 16, 4]) select(sim, i);
    assertEqual(last().choices, 3);
    assertDeepEqual(last().values.quadrant, { bl: 1, tr: 1, tl: 1 });
    assertEqual(sim.selectedAttr(), '4');
  });

  test('prev and next step the selection with wrap-around and count as choices', () => {
    const { sim, last } = mount({});
    assertEqual(sim.selectedAttr(), '');
    sim.prevPoint();
    assertEqual(sim.selectedAttr(), '16', 'prev without selection starts at the last point');
    sim.nextPoint();
    assertEqual(sim.selectedAttr(), '0', 'next wraps to the first point');
    sim.nextPoint();
    assertEqual(last().choices, 3);
    assertDeepEqual(last().values.quadrant, { tr: 1, bl: 1 });
  });

  test('unit switch keeps r and selection, scales numerator ×10', () => {
    const { sim, last } = mount({ layers: ALL });
    select(sim, 3);
    const r = sim.rAttr();
    const cm = Number(sim.numeratorAttr());
    assertTrue(Math.abs(cm - 408.65) < 0.01, `numerator ${cm}`);
    sim.setUnit('mm');
    assertEqual(sim.unit, 'mm');
    assertEqual(sim.rAttr(), r);
    assertEqual(sim.selectedAttr(), '3');
    assertTrue(Math.abs(Number(sim.numeratorAttr()) - 10 * cm) < 0.1, `mm numerator ${sim.numeratorAttr()}`);
    assertDeepEqual(last().values.unit, { cm: 1, mm: 1 });
    const cfg = sim.chartConfig();
    assertEqual(cfg.xMin, 1500);
    assertEqual(cfg.xMax, 2000);
    assertEqual(cfg.xLabel, 'training.course.correlation.axis.xMm');
  });

  test('standard units show the means as exactly 0, never a signed zero', () => {
    for (const unit of ['cm', 'mm']) {
      const { sim } = mount({ layers: ALL }, { i18n: { t: (k) => k, getLanguage: () => 'de' } });
      sim.setUnit(unit);
      sim.toggleStandard();
      assertEqual(sim.cell('meanX'), '0,00', `meanX in ${unit}`);
      assertEqual(sim.cell('meanY'), '0,00', `meanY in ${unit}`);
      const labels = sim.chartConfig().refLines.map((l) => l.label);
      assertDeepEqual(labels, ['x̄ = 0,00', 'ȳ = 0,00'], `mean lines in ${unit}`);
    }
  });

  test('standard units disable movePoint role', () => {
    const { sim, last } = mount({ layers: ALL, drag: true });
    assertDeepEqual(sim.chartConfig().commandRoles, ['selectPoint', 'movePoint']);
    select(sim, 3);
    const r = sim.rAttr();
    sim.toggleStandard();
    assertEqual(sim.standardAttr(), '1');
    assertEqual(sim.selectedAttr(), '3', 'standard units keep the selection');
    const cfg = sim.chartConfig();
    assertDeepEqual(cfg.commandRoles, ['selectPoint']);
    assertDeepEqual([cfg.xMin, cfg.xMax, cfg.yMin, cfg.yMax], [-3.5, 3.5, -3.5, 3.5]);
    assertEqual(cfg.xLabel, 'training.course.correlation.axis.xStandard');
    assertEqual(sim.rAttr(), r);
    sim.setUnit('mm');
    assertEqual(sim.rAttr(), r, 'the unit no longer changes anything');
    assertEqual(sim.selectedAttr(), '3', 'the unit switch in standard units keeps the selection');
    assertDeepEqual(last().values.standardUnit, { cm: 1, mm: 1 });
    cfg.onCommand('movePoint', { series: 0, index: 0, x: 3, y: 3 });
    assertEqual(sim.rAttr(), r, 'no move while standard units are on');
    assertDeepEqual(mount({ layers: ALL }).sim.chartConfig().commandRoles, ['selectPoint'], 'no drag param, no movePoint');
  });

  test('movePoint updates the point and r; preset resets', () => {
    const { sim } = mount({ layers: ALL, drag: true, presets: ['original', 'cloud'] });
    sim.chartConfig().onCommand('movePoint', { series: 0, index: 0, x: 190, y: 37 });
    const moved = sim.rAttr();
    assertTrue(moved !== '0.9106', `r after move ${moved}`);
    assertEqual(sim.chartConfig().series[0].x[0], 190);
    sim.setUnit('mm');
    sim.chartConfig().onCommand('movePoint', { series: 0, index: 1, x: 1580, y: 38 });
    sim.setUnit('cm');
    assertEqual(sim.chartConfig().series[0].x[1], 158, 'a move in mm is stored in cm');
    sim.setPreset('cloud');
    assertEqual(sim.preset, 'cloud');
    sim.setPreset('original');
    assertEqual(sim.rAttr(), '0.9106');
  });

  test('original preset is not reported in values.preset', () => {
    const { sim, last } = mount({ presets: ['original', 'line-steep', 'cloud'] });
    sim.setPreset('original');
    assertEqual(last().values.preset, undefined);
    sim.setPreset('line-steep');
    sim.setPreset('bogus');
    assertDeepEqual(last().values.preset, { 'line-steep': 1 });
    assertEqual(sim.rAttr(), '1.0000');
  });

  test('toggles report means and show-all', () => {
    const step3 = mount({ layers: ['means'] });
    step3.sim.toggleMeans();
    assertDeepEqual(step3.last().values.means, { on: 1 });
    const step5 = mount({ layers: ['means', 'rects'] });
    assertEqual(step5.sim.meansShown, true, 'rectangles need the means: they start shown');
    step5.sim.toggleShowAll();
    assertDeepEqual(step5.last().values.showAll, { on: 1 });
    assertEqual(step5.last().values.means, undefined, 'only a toggle by the learner counts');
  });

  test('chart config draws the layers of the reference picture', () => {
    const { sim } = mount({ layers: ['means', 'quadrants', 'deviations', 'rects', 'signColors'] });
    let cfg = sim.chartConfig();
    assertEqual(cfg.showModebar, false);
    assertEqual(cfg.showLegend, false);
    assertEqual(cfg.xExact && cfg.yExact, true);
    assertDeepEqual([cfg.xMin, cfg.xMax, cfg.yMin, cfg.yMax], [150, 200, 35, 49]);
    assertEqual(cfg.refLines.length, 2, 'later layers start with the means shown');
    assertTrue(cfg.refLines.every((l) => l.dash === 'dash' && l.showLabel), 'dashed, labelled mean lines');
    assertEqual(cfg.refLines[0].label, 'x̄ = 175.53');
    const quadrants = cfg.shapes.filter((s) => String(s.key).startsWith('quadrant-'));
    assertEqual(quadrants.length, 4);
    const colors = cfg.series[0].colors;
    assertEqual(colors.filter((c) => c === 'var(--color-error)').length, 4, 'four red points');
    select(sim, 4);
    cfg = sim.chartConfig();
    const segments = cfg.shapes.filter((s) => s.kind === 'segment');
    assertEqual(segments.length, 2);
    assertTrue(segments.every((s) => s.arrow === 'end'));
    let rects = cfg.shapes.filter((s) => String(s.key).startsWith('rect-'));
    assertEqual(rects.length, 1);
    assertEqual(rects[0].label, 'training.course.correlation.rectLabel');
    sim.toggleShowAll();
    rects = sim.chartConfig().shapes.filter((s) => String(s.key).startsWith('rect-'));
    assertEqual(rects.length, 17);
    assertEqual(rects.filter((s) => s.label).length, 1, 'only the selected rectangle is labelled');
  });

  test('step 3 starts with hidden means until the toggle', () => {
    const { sim } = mount({ layers: ['means', 'quadrants', 'quadrantCounts'] });
    assertEqual(sim.chartConfig().refLines.length, 0);
    assertEqual(sim.cell('tr'), '–');
    sim.toggleMeans();
    assertEqual(sim.chartConfig().refLines.length, 2);
    const counts = ['tr', 'tl', 'bl', 'br'].map((q) => Number(sim.cell(q)));
    assertEqual(counts[0] + counts[2], 13);
    assertEqual(counts.reduce((a, b) => a + b, 0), 17);
  });

  test('table rows follow the layers', () => {
    const keys = (layers) => mount({ layers }).sim.rows().map((r) => r.key);
    assertDeepEqual(keys([]), ['n']);
    assertDeepEqual(keys(ALL), ['n', 'meanX', 'meanY', 'tr', 'tl', 'bl', 'br', 'dx', 'dy', 'product', 'positiveSum', 'negativeSum', 'numerator', 'r']);
  });

  test('correlation widget releases every chart it created', async () => {
    const live = new Set();
    const types = [];
    const chartManager = {
      create: async (el, type) => { const c = {}; types.push(type); live.add(c); return c; },
      update: () => {},
      destroy: (c) => live.delete(c),
    };
    const root = { querySelector: () => ({}), dispatchEvent: () => {} };
    const sim = WIDGET_COMPONENTS['correlation-plot'].factory({ i18n: { t: (k) => k }, chartManager });
    await sim.setup(root, { layers: ['sums', 'sumsBar'] });
    assertDeepEqual(types, ['scatter', 'bar']);
    sim.destroy();
    assertEqual(live.size, 0);
  });
});

suite('regression-plot widget', () => {
  const mount = (params, api) => {
    const sim = WIDGET_COMPONENTS['regression-plot'].factory({ i18n: { t: (k) => k } });
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params, api);
    return { sim, events, last: () => events[events.length - 1].detail };
  };
  const shapesOf = (sim, prefix) => sim.chartConfig().shapes.filter((s) => s.key && s.key.startsWith(prefix));
  const move = (sim, series, index, x, y) => sim.chartConfig().onCommand('movePoint', { series, index, x, y });

  test('WIDGETS and WIDGET_COMPONENTS both list regression-plot', () => {
    assertTrue(WIDGETS.includes('regression-plot'));
    assertEqual(WIDGET_COMPONENTS['regression-plot'].component, 'trainingRegressionPlot');
  });

  test('setup drops unknown options and presets', () => {
    const { sim, last } = mount({ line: 'free', residuals: true, bogus: true, presets: ['cloud', 'nope', 'original'] });
    assertTrue(sim.hasOpt('residuals'));
    assertTrue(!sim.hasOpt('bogus'));
    assertDeepEqual([...sim.presetChoices], ['cloud', 'original']);
    assertEqual(sim.preset, 'cloud');
    assertEqual(sim.lineMode, 'free');
    assertDeepEqual(last(), { count: 0, choices: 0, values: {} });
    assertEqual(mount({ line: 'weird' }).sim.lineMode, 'ls');
  });

  test('free line: handle steps change b and count choices', () => {
    const { sim, last } = mount({ line: 'free' });
    const b0 = Number(sim.bAttr());
    sim.stepHandle('right', 0.1);
    sim.stepHandle('right', 0.1);
    sim.stepHandle('left', -0.1);
    assertTrue(Number(sim.bAttr()) > b0);
    assertEqual(last().choices, 3);
  });

  test('handles clamp to the y range', () => {
    const { sim } = mount({ line: 'free', sse: true });
    for (let i = 0; i < 200; i++) sim.stepHandle('right', 0.1);
    assertEqual(sim.handles[1], 49);
    assertTrue(Number.isFinite(Number(sim.sseAttr())));
    move(sim, 1, 0, 170, 10);
    assertEqual(sim.handles[0], 35);
  });

  test('pivot slope clamps to the reachable span and passes the mean point', () => {
    const { sim } = mount({ line: 'pivot' });
    for (let i = 0; i < 200; i++) sim.stepSlope(0.01);
    const line = sim.currentLine();
    assertTrue(Math.abs(line.a + line.b * 192 - 49) < 1e-9, 'right handle at the top');
    assertTrue(Math.abs(line.a + line.b * 175.52941176470588 - 41.705882352941174) < 1e-9, 'through the mean');
  });

  test('suggestions give zero residual sum', () => {
    const { sim, last } = mount({ line: 'free', residualSum: true, suggestions: true });
    for (const i of [0, 1, 2]) {
      sim.showSuggestion(i);
      assertTrue(Math.abs(Number(sim.residualSumAttr())) <= 0.005, `suggestion ${i}`);
      const [l, r] = sim.handles;
      assertTrue(l >= 35 && r <= 49, `suggestion ${i} inside the y range`);
    }
    assertDeepEqual(Object.keys(last().values.suggestion).sort(), ['0', '1', '2']);
  });

  test('nearBest reported within 10 % of the minimum; side reports below and above', () => {
    const free = mount({ line: 'free', sse: true, bestSoFar: true });
    free.sim.stepHandle('left', 0.1);
    assertTrue(!free.last().values.nearBest, 'start line is far off');
    free.sim.showSuggestion(1);
    assertDeepEqual(free.last().values.nearBest, { yes: 1 });
    const pivot = mount({ line: 'pivot' });
    pivot.sim.stepSlope(0.01);
    assertDeepEqual(Object.keys(pivot.last().values.side), ['below']);
    for (let i = 0; i < 20; i++) pivot.sim.stepSlope(0.01);
    assertDeepEqual(Object.keys(pivot.last().values.side).sort(), ['above', 'below']);
  });

  test('ls line matches reference', () => {
    const { sim } = mount({ line: 'ls', predictAt: 185 });
    assertEqual(sim.bAttr(), '0.2709');
    assertEqual(sim.predictionAttr(), '44.27');
    assertEqual(sim.predictXAttr(), '185');
  });

  test('movePoint on handle series ignores x', () => {
    const { sim } = mount({ line: 'free' });
    move(sim, 1, 1, 160, 46);
    assertEqual(sim.handles[1], 46);
    const line = sim.currentLine();
    assertTrue(Math.abs(line.a + line.b * 192 - 46) < 1e-9);
  });

  test('points move only with drag', () => {
    const fixed = mount({ line: 'ls' });
    move(fixed.sim, 0, 0, 158, 47);
    assertEqual(fixed.sim.bAttr(), '0.2709');
    const free = mount({ line: 'ls', drag: true });
    move(free.sim, 0, 0, 158, 47);
    assertTrue(free.sim.bAttr() !== '0.2709');
  });

  test('preset recomputes prediction and resets best', () => {
    const { sim } = mount({ line: 'ls', predict: true, predictAt: 185, presets: ['original', 'outlier'] });
    sim.stepPredict(1);
    sim.setPreset('outlier');
    assertEqual(sim.predictXAttr(), '186');
    assertEqual(sim.predictionAttr(), (5.853914289435978 + 0.20183665494333725 * 186).toFixed(2));
    const free = mount({ line: 'free', bestSoFar: true, presets: ['original', 'cloud'] });
    free.sim.showSuggestion(1);
    assertTrue(Number.isFinite(free.sim.bestSse()));
    free.sim.setPreset('cloud');
    assertTrue(!Number.isFinite(free.sim.bestSse()), 'best resets with the data');
  });

  test('NaN line draws no line shape', () => {
    const { sim } = mount({ line: 'ls', drag: true, sse: true });
    for (let i = 0; i < 17; i++) move(sim, 0, i, 170, 40 + (i % 5));
    assertEqual(shapesOf(sim, 'line').length, 0);
    assertEqual(sim.cell('sse'), '–');
    assertEqual(sim.bAttr(), '');
  });

  test('pitfall values', () => {
    const { sim, last } = mount({ line: 'ls', predict: true, predictAt: 185, presets: ['original', 'outlier', 'u-shape'] });
    sim.setPreset('outlier');
    sim.setPreset('u-shape');
    for (let i = 0; i < 10; i++) sim.stepPredict(1);
    assertDeepEqual(Object.keys(last().values.pitfall).sort(), ['outlier', 'outside', 'u-shape']);
    assertEqual(sim.predictXAttr(), '195');
  });

  test('prediction counts distinct x as choices and clamps to the plot', () => {
    const { sim, last } = mount({ line: 'ls', predict: true, predictAt: 185 });
    sim.stepPredict(1);
    sim.stepPredict(-1);
    sim.stepPredict(-1);
    assertEqual(last().choices, 2);
    for (let i = 0; i < 100; i++) sim.stepPredict(-1);
    assertEqual(sim.predictXAttr(), '150');
  });

  test('residual colours follow the sign until squares are on', () => {
    const plain = mount({ line: 'ls', residuals: true });
    const segs = shapesOf(plain.sim, 'residual-');
    assertEqual(segs.length, 17);
    assertTrue(segs.some((s) => s.stroke === 'var(--color-success)') && segs.some((s) => s.stroke === 'var(--color-error)'));
    const sq = mount({ line: 'ls', residuals: true, squares: 'all' });
    assertTrue(shapesOf(sq.sim, 'residual-').every((s) => !/success|error/.test(s.stroke)));
    assertEqual(shapesOf(sq.sim, 'square-').length, 17);
  });

  test('squares: selected only until all are shown', () => {
    const { sim, last } = mount({ line: 'ls', squares: true });
    assertEqual(shapesOf(sim, 'square-').length, 0);
    sim.chartConfig().onCommand('selectPoint', { series: 0, index: 3 });
    assertEqual(shapesOf(sim, 'square-').length, 1);
    sim.toggleAllSquares();
    assertEqual(shapesOf(sim, 'square-').length, 17);
    assertDeepEqual(last().values.allSquares, { on: 1 });
  });

  test('square width uses the pixel ratio', () => {
    const { sim } = mount({ line: 'ls', squares: 'all' });
    sim.setPixelRatio(2);
    const sq = shapesOf(sim, 'square-')[0];
    assertTrue(Math.abs(Math.abs(sq.x1 - sq.x0) - 2 * Math.abs(sq.y1 - sq.y0)) < 1e-9);
  });

  test('means wait for the insight in the best-so-far step', () => {
    let open = false;
    const { sim } = mount({ line: 'free', means: true, bestSoFar: true }, { insightOpen: () => open });
    assertEqual(sim.chartConfig().refLines.length, 0);
    open = true;
    assertEqual(sim.chartConfig().refLines.length, 2);
    assertEqual(mount({ line: 'pivot', means: true }).sim.chartConfig().refLines.length, 2);
  });

  test('reverse reported per preset, not for original', () => {
    const { sim, last } = mount({ line: 'ls', reverseLine: true, presets: ['original', 'line-steep', 'cloud'] });
    sim.toggleReverse();
    assertTrue(!last().values.reverse);
    assertEqual(shapesOf(sim, 'reverse').length, 1);
    sim.setPreset('line-steep');
    sim.setPreset('cloud');
    assertDeepEqual(Object.keys(last().values.reverse).sort(), ['cloud', 'line-steep']);
  });

  test('a residual sum of zero shows without sign', () => {
    const { sim } = mount({ line: 'free', residualSum: true, suggestions: true });
    for (const i of [0, 1, 2]) {
      sim.showSuggestion(i);
      assertEqual(sim.cell('residualSum'), '0.00', `suggestion ${i}`);
      assertEqual(sim.residualSumAttr(), '0.00', `suggestion ${i} attribute`);
    }
  });

  test('dragged heights are not rounded to whole shoe sizes', () => {
    const { sim } = mount({ line: 'free' });
    assertTrue(sim.chartConfig().yDec !== 0, 'yDec 0 would snap a dragged handle to whole sizes');
    assertTrue(sim.chartConfig().xDec !== 0, 'xDec 0 would snap a dragged point to whole cm');
  });

  test('prediction and slope steppers carry a label with a help anchor', async () => {
    const html = await (await fetch(new URL('../../../js/pages/training/training.html', import.meta.url))).text();
    assertTrue(html.includes('data-help-key="training.course.regression.help.predictLabel"'), 'prediction stepper label');
    assertTrue(html.includes('data-help-key="training.course.regression.help.slopeLabel"'), 'slope stepper label');
  });

  test('line tries and prediction heights are recorded as values', () => {
    const free = mount({ line: 'free' });
    for (let i = 0; i < 8; i++) free.sim.stepHandle('left', 0.1);
    assertDeepEqual(Object.keys(free.last().values.lineTry).sort(), ['1', '2', '3', '4', '5'], 'tries counted up to five');
    const pred = mount({ line: 'ls', predict: true, predictAt: 185 });
    pred.sim.stepPredict(1);
    pred.sim.stepPredict(-1);
    pred.sim.stepPredict(-1);
    assertDeepEqual(Object.keys(pred.last().values.predictX).sort(), ['184', '186']);
  });

  test('curve config spans the reachable slopes and marks the current slope', () => {
    const { sim } = mount({ line: 'pivot', sseCurve: true });
    const lo = (35 - 41.705882352941174) / (192 - 175.52941176470588);
    const hi = (49 - 41.705882352941174) / (192 - 175.52941176470588);
    sim.stepSlope(0.05);
    const cfg = sim.curveConfig();
    const xs = cfg.series[0].x;
    assertTrue(Math.abs(xs[0] - lo) < 1e-9 && Math.abs(xs[xs.length - 1] - hi) < 1e-9, 'curve spans the pivot range');
    assertTrue(cfg.series[0].connectLine && cfg.series[0].connectLine.show, 'curve is a connected line');
    assertTrue(Math.abs(cfg.series[1].x[0] - 0.15) < 1e-9, 'marker at the current slope');
  });

  test('curve shows optimum line only after the insight', () => {
    let open = false;
    const { sim } = mount({ line: 'pivot', sseCurve: true }, { insightOpen: () => open });
    assertEqual(sim.curveConfig().refLines.length, 0);
    open = true;
    const ref = sim.curveConfig().refLines;
    assertEqual(ref.length, 1);
    assertTrue(Math.abs(ref[0].value - 0.27094383775351016) < 1e-9);
  });

  test('snapToLs sets slope b', () => {
    const { sim, last } = mount({ line: 'pivot', lsButton: true });
    sim.stepSlope(0.01);
    const side = { ...last().values.side };
    sim.snapToLs();
    assertEqual(sim.bAttr(), '0.2709');
    assertDeepEqual(last().values.side, side);
  });

  test('formula table values', () => {
    const { sim } = mount({ line: 'pivot', formulaTable: true });
    assertDeepEqual(sim.rows().map((r) => r.key), ['numerator', 'ssx', 'b', 'a', 'r', 'sx', 'sy']);
    assertEqual(sim.cell('numerator'), '408.65');
    assertEqual(sim.cell('b'), '0.2709');
    assertEqual(sim.cell('r'), '0.9106');
  });

  test('reverse line on line-steep coincides', () => {
    const { sim } = mount({ line: 'ls', reverseLine: true, presets: ['line-steep'] });
    sim.toggleReverse();
    const [line] = shapesOf(sim, 'line');
    const [rev] = shapesOf(sim, 'reverse');
    for (const k of ['x0', 'y0', 'x1', 'y1']) assertTrue(Math.abs(line[k] - rev[k]) < 1e-9, k);
  });
});
