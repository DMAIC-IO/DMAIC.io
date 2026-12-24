/**
 * Stichprobenumfang: Model (domain/model.js) — Schema, Kontextvorgaben,
 * Grenzen, `activeParams`, `result`, `hasContent`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../../test-utils.js';
import { State, ALPHA_RANGE, POWER_RANGE } from '../../../js/modules/sample-size/domain/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { setFields } from '../../../js/core/model.js';

const CTX = { cycle: 'dmaic', confidenceLevel: 95, power: 80 };
const plain = (v) => JSON.parse(JSON.stringify(v));
/** Übersetzer-Stub. */
const T = (k) => `«${k}»`;
const EMPTY = {
  varianceOne: { sigma0: null, sigmaAlt: null },
  varianceTwo: { ratio: null },
  mean: { delta: null, sigma: null },
  proportionOne: { p0: null, p1: null },
  proportionTwo: { p1: null, p2: null },
  rateOne: { rate0: null, rate1: null },
  rateTwo: { rate1: null, rate2: null },
  paired: { delta: null, sigma: null },
  anova: { groups: null, delta: null, sigma: null },
  factorial: { factors: null, fraction: 0, terms: 'full', delta: null, sigma: null },
};

suite('sample-size: Model — Schema und Vorgaben', () => {
  test('Vorgaben: Varianz, 1-Stichprobe, zweiseitig, α/Power aus dem Kontext, keine Effektangaben', () => {
    const m = new State(CTX);
    assertEqual(m.category, 'variance');
    assertEqual(m.testType, 'one');
    assertEqual(m.direction, 'two-sided');
    assertEqual(m.alpha, 0.05);
    assertEqual(m.power, 0.8);
    assertDeepEqual(plain(m.effect), EMPTY);
    assertDeepEqual(plain(m.powerCurveEdits), {});
  });

  test('Kontextvorgaben: Konfidenz 90 → α 0,1, Teststärke 90 → 0,9', () => {
    const m = new State({ ...CTX, confidenceLevel: 90, power: 90 });
    assertEqual(m.alpha, 0.1);
    assertEqual(m.power, 0.9);
  });

  test('Kontextvorgaben werden auf den Bereich geklemmt', () => {
    assertEqual(new State({ ...CTX, confidenceLevel: 40 }).alpha, 0.5);
    assertEqual(new State({ ...CTX, confidenceLevel: 99.999 }).alpha, 0.0001);
    assertEqual(new State({ ...CTX, power: 30 }).power, 0.5);
    assertEqual(new State({ ...CTX, power: 99.999 }).power, 0.9999);
  });

  test('Grenzen α und Power: Literal gleich ALPHA_RANGE/POWER_RANGE', () => {
    const f = State.schema.fields;
    assertEqual(f.alpha.min, ALPHA_RANGE.min);
    assertEqual(f.alpha.max, ALPHA_RANGE.max);
    assertEqual(f.power.min, POWER_RANGE.min);
    assertEqual(f.power.max, POWER_RANGE.max);
  });

  test('α und Power außerhalb des Bereichs werden abgelehnt', () => {
    const m = new State(CTX);
    for (const v of [0, 0.00001, 0.9]) assertThrows(() => setFields(m, { alpha: v }), /alpha/);
    for (const v of [0.3, 1, 1.5]) assertThrows(() => setFields(m, { power: v }), /power/);
    setFields(m, { alpha: 0.0001, power: 0.9999 });
    assertEqual(m.alpha, 0.0001);
    assertEqual(m.power, 0.9999);
  });

  test('Effektangaben: größer als 0 oder leer; 0 und Negatives abgelehnt', () => {
    const m = new State(CTX);
    for (const v of [0, -1]) {
      assertThrows(() => setFields(m, { effect: { ...EMPTY, mean: { delta: v, sigma: 1 } } }), /delta/);
    }
    setFields(m, { effect: { ...EMPTY, mean: { delta: 0.5, sigma: 1 } } });
    assertEqual(m.effect.mean.delta, 0.5);
    assertThrows(() => setFields(m, { effect: { mean: { delta: 1, sigma: 1 } } }), /varianceOne/);
  });
});

suite('sample-size: proportions and rates', () => {
  test('proportions lie strictly between 0 and 1, rates above 0', () => {
    const m = new State(CTX);
    for (const v of [0, 1, -0.1, 1.5]) {
      assertThrows(() => setFields(m, { effect: { ...EMPTY, proportionOne: { p0: v, p1: 0.5 } } }), /p0/);
      assertThrows(() => setFields(m, { effect: { ...EMPTY, proportionTwo: { p1: 0.5, p2: v } } }), /p2/);
    }
    for (const v of [0, -1]) assertThrows(() => setFields(m, { effect: { ...EMPTY, rateTwo: { rate1: 1, rate2: v } } }), /rate2/);
    setFields(m, { effect: { ...EMPTY, proportionOne: { p0: 0.001, p1: 0.999 }, rateOne: { rate0: 12, rate1: 0.01 } } });
    assertEqual(m.effect.proportionOne.p1, 0.999);
    assertEqual(m.effect.rateOne.rate0, 12);
  });
});

suite('sample-size: paired t, ANOVA and factorial designs', () => {
  test('groups, factors and fraction are whole numbers within their range', () => {
    const m = new State(CTX);
    const set = (group, over) => setFields(m, { effect: { ...EMPTY, [group]: { ...EMPTY[group], ...over } } });
    for (const v of [1, 101, 2.5]) assertThrows(() => set('anova', { groups: v }), /groups/);
    for (const v of [1, 16, 3.5]) assertThrows(() => set('factorial', { factors: v }), /factors/);
    for (const v of [-1, 12, 0.5, null]) assertThrows(() => set('factorial', { fraction: v }), /fraction/);
    assertThrows(() => set('factorial', { terms: 'two-way' }), /terms/);
    for (const g of ['paired', 'anova', 'factorial']) {
      for (const k of ['delta', 'sigma']) for (const v of [0, -1]) assertThrows(() => set(g, { [k]: v }), new RegExp(k));
    }
    set('anova', { groups: 100 });
    assertEqual(m.effect.anova.groups, 100);
    set('factorial', { factors: 15, fraction: 11, terms: 'main' });
    assertEqual(m.effect.factorial.fraction, 11);
  });

  test('activeParams: no test type, and no direction for F tests', () => {
    const m = new State(CTX);
    const active = () => evaluateDerived(m, null, ['activeParams'], T).activeParams;
    setFields(m, { category: 'paired' });
    assertDeepEqual(active(), ['category', 'direction', 'alpha', 'power', 'effect.paired.delta', 'effect.paired.sigma']);
    setFields(m, { category: 'anova', testType: 'two' });
    assertDeepEqual(active(), ['category', 'alpha', 'power', 'effect.anova.groups', 'effect.anova.delta', 'effect.anova.sigma']);
    setFields(m, { category: 'factorial' });
    assertDeepEqual(active(), ['category', 'alpha', 'power',
      ...['factors', 'fraction', 'terms', 'delta', 'sigma'].map((k) => `effect.factorial.${k}`)]);
  });

  test('hasContent: preset fraction and model alone do not count, numbers do', () => {
    const at = (group, over) => {
      const m = new State(CTX);
      setFields(m, { effect: { ...EMPTY, [group]: { ...EMPTY[group], ...over } } });
      return m.hasContent();
    };
    assertEqual(at('factorial', { fraction: 2, terms: 'main' }), false);
    for (const [g, k] of [['paired', 'delta'], ['anova', 'groups'], ['factorial', 'factors'], ['factorial', 'sigma']]) assertTrue(at(g, { [k]: 3 }), `${g}.${k}`);
  });
});

suite('sample-size: Model — Ableitungen', () => {
  test('activeParams je Variante', () => {
    const m = new State(CTX);
    const base = ['category', 'testType', 'direction', 'alpha', 'power'];
    assertDeepEqual(evaluateDerived(m, null, ['activeParams'], T).activeParams,
      [...base, 'effect.varianceOne.sigma0', 'effect.varianceOne.sigmaAlt']);
    setFields(m, { testType: 'two' });
    assertDeepEqual(evaluateDerived(m, null, ['activeParams'], T).activeParams, [...base, 'effect.varianceTwo.ratio']);
    setFields(m, { category: 'mean' });
    assertDeepEqual(evaluateDerived(m, null, ['activeParams'], T).activeParams,
      [...base, 'effect.mean.delta', 'effect.mean.sigma']);
    setFields(m, { category: 'proportion' });
    assertDeepEqual(evaluateDerived(m, null, ['activeParams'], T).activeParams,
      [...base, 'effect.proportionTwo.p1', 'effect.proportionTwo.p2']);
    setFields(m, { category: 'rate', testType: 'one' });
    assertDeepEqual(evaluateDerived(m, null, ['activeParams'], T).activeParams,
      [...base, 'effect.rateOne.rate0', 'effect.rateOne.rate1']);
  });

  test('result: Form der Altform, Name der Effektgröße übersetzt; null ohne Angaben', () => {
    const m = new State(CTX);
    assertEqual(evaluateDerived(m, null, ['result'], T).result, null);
    setFields(m, { category: 'mean', testType: 'two', effect: { ...EMPTY, mean: { delta: 0.5, sigma: 0.8 } } });
    assertDeepEqual(evaluateDerived(m, null, ['result'], T).result, {
      nRequired: 42, totalN: 84, alpha: 0.05, power: 0.8,
      effectLabel: '«cohensD»', effectValue: 0.625, algoId: 'two-sample-t-test',
      exactPower: null, fewEvents: false,
    });
    setFields(m, { category: 'proportion', testType: 'one', direction: 'greater', effect: { ...EMPTY, proportionOne: { p0: 0.01, p1: 0.02 } } });
    const r = evaluateDerived(m, null, ['result'], T).result;
    assertEqual(r.nRequired, 793);
    assertEqual(r.effectLabel, '«difference»');
    assertEqual(Math.round(r.exactPower * 1000), 716);
  });

  test('hasContent: nur Effektangaben zählen', () => {
    const m = new State(CTX);
    assertTrue(!m.hasContent());
    setFields(m, { category: 'mean', testType: 'two', direction: 'less', alpha: 0.1, power: 0.9 });
    assertTrue(!m.hasContent());
    for (const [g, k] of [['varianceOne', 'sigma0'], ['varianceOne', 'sigmaAlt'], ['varianceTwo', 'ratio'], ['mean', 'delta'], ['mean', 'sigma']]) {
      const n = new State(CTX);
      const effect = plain(EMPTY);
      effect[g][k] = 1;
      setFields(n, { effect });
      assertTrue(n.hasContent(), `${g}.${k}`);
    }
  });
});

suite('sample-size: effect in the form of 2.11.0, as an API client writes it', () => {
  /** The defaults of 2.11.0: three variants. */
  const OLD = { varianceOne: { sigma0: null, sigmaAlt: null }, varianceTwo: { ratio: null }, mean: { delta: null, sigma: null } };

  test('is accepted, the later variants get their defaults', () => {
    const m = new State(CTX);
    setFields(m, { effect: plain(OLD) });
    assertDeepEqual(plain(m.effect), EMPTY);
    assertEqual(m.hasContent(), false);
  });
  test('gives the same result as the complete form', () => {
    const mean = { delta: 1, sigma: 2 };
    const [old, full] = [{ ...OLD, mean }, { ...EMPTY, mean }].map((effect) => {
      const m = new State(CTX);
      setFields(m, { category: 'mean', effect: plain(effect) });
      return plain(evaluateDerived(m, null, ['result'], T).result);
    });
    assertTrue(old.nRequired > 0);
    assertDeepEqual(old, full);
  });
  test('the variants of 2.11.0 stay required', () => {
    const { mean: _mean, ...bare } = OLD;
    assertThrows(() => setFields(new State(CTX), { effect: plain(bare) }), /missing key "mean" of effect/);
  });
});
