/**
 * Stichprobenumfang: Migration '0→1.0' (domain/migrations.js) — jeder Stand
 * des alten `State.fromJSON`, fehlendes gegen gespeichertes `null` bei α und
 * Power, Effektangaben als Zahl oder `null`, Golden-Fixture und Altprojekt
 * ohne Reparatur.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { from0, from10, from11 } from '../../../js/modules/sample-size/domain/migrations.js';
import { State } from '../../../js/modules/sample-size/domain/model.js';
import { setModelName } from '../../../js/core/model.js';

setModelName(State, 'sample-size');

const CTX = { cycle: 'dmaic', confidenceLevel: 90, power: 90 };
const FIXTURES = new URL('../../fixtures/exports/', import.meta.url);
const plain = (v) => JSON.parse(JSON.stringify(v));
/** The groups version 1.0 knew. */
const EMPTY_10 = {
  varianceOne: { sigma0: null, sigmaAlt: null },
  varianceTwo: { ratio: null },
  mean: { delta: null, sigma: null },
};
/** The groups version 1.1 knew. */
const EMPTY_11 = {
  ...EMPTY_10,
  proportionOne: { p0: null, p1: null },
  proportionTwo: { p1: null, p2: null },
  rateOne: { rate0: null, rate1: null },
  rateTwo: { rate1: null, rate2: null },
};
const EMPTY = {
  ...EMPTY_11,
  paired: { delta: null, sigma: null },
  anova: { groups: null, delta: null, sigma: null },
  factorial: { factors: null, fraction: 0, terms: 'full', delta: null, sigma: null },
};

/** @param {URL} url @returns {Promise<any>} */
async function fetchJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/** Laden mit Reparatur; meldet die reparierten Felder. @param {object} j */
function repaired(j) {
  const fields = [];
  const m = State.fromJSON(plain(j), { repair: true, onRepair: (f) => fields.push(f), context: CTX });
  return { m, fields };
}

/** Zustände des Altprojekts aus den E2E-Fixtures. */
export const LEGACY_A = {
  category: 'mean', testType: 'two', direction: 'less', alpha: 0.01, power: 0.9,
  sigma0: '2', sigmaAlt: '', ratio: '', delta: '0.5', sigma: '0.8',
};
export const LEGACY_B = {
  category: 'variance', testType: 'one', direction: 'two-sided', alpha: null, power: null,
  sigma0: '1.5', sigmaAlt: '0', ratio: 'abc', delta: '', sigma: '',
};

suite('sample-size: Migration 0→1.0', () => {
  test('leerer Stand: Vorgaben, α/Power fehlen (Kontext greift)', () => {
    assertDeepEqual(from0({}), { category: 'variance', testType: 'one', direction: 'two-sided', effect: EMPTY_10 });
    const { m, fields } = repaired({});
    assertDeepEqual(fields, []);
    assertEqual(m.alpha, 0.1);
    assertEqual(m.power, 0.9);
  });

  test('unbekannte Kategorie, Richtung, Testtyp → Vorgabe; two-sample-t → two', () => {
    const o = from0({ category: 'x', direction: 'sideways', testType: 'paired' });
    assertEqual(o.category, 'variance');
    assertEqual(o.direction, 'two-sided');
    assertEqual(o.testType, 'one');
    assertEqual(from0({ testType: 'two-sample-t' }).testType, 'two');
    for (const d of ['greater', 'less']) assertEqual(from0({ direction: d }).direction, d);
  });

  test('α/Power: null, Nicht-Zahl oder außerhalb → 0,05 bzw. 0,8; im Bereich bleibt', () => {
    for (const bad of [null, '0.1', NaN, 0.9, 0]) assertEqual(from0({ alpha: bad }).alpha, 0.05, String(bad));
    for (const bad of [null, 'x', 0.3, 1]) assertEqual(from0({ power: bad }).power, 0.8, String(bad));
    assertEqual(from0({ alpha: 0.0001, power: 0.9999 }).alpha, 0.0001);
    assertEqual(from0({ alpha: 0.0001, power: 0.9999 }).power, 0.9999);
  });

  test('Effektangaben: Text und Zahl → Zahl; leer, unlesbar, ≤ 0 → null', () => {
    const o = from0({ sigma0: '1.5', sigmaAlt: 2, ratio: 'abc', delta: '0', sigma: '-1' });
    assertDeepEqual(o.effect, {
      varianceOne: { sigma0: 1.5, sigmaAlt: 2 },
      varianceTwo: { ratio: null },
      mean: { delta: null, sigma: null },
    });
    assertEqual(from0({ delta: '2,5' }).effect.mean.delta, 2.5);
    assertEqual(from0({ delta: '' }).effect.mean.delta, null);
    assertEqual(from0({ delta: '1.5abc' }).effect.mean.delta, null);
  });

  test('Fremdschlüssel entfallen', () => {
    const o = from0({ foo: 1, result: { nRequired: 3 } });
    assertEqual('foo' in o, false);
    assertEqual('result' in o, false);
  });

  test('Altprojekt (a) und (b) ohne Reparatur', () => {
    const a = repaired(LEGACY_A);
    assertDeepEqual(a.fields, []);
    assertDeepEqual(plain(a.m.effect), { ...EMPTY, varianceOne: { sigma0: 2, sigmaAlt: null }, mean: { delta: 0.5, sigma: 0.8 } });
    assertEqual(a.m.alpha, 0.01);
    assertEqual(a.m.power, 0.9);
    const b = repaired(LEGACY_B);
    assertDeepEqual(b.fields, []);
    assertEqual(b.m.alpha, 0.05);
    assertEqual(b.m.power, 0.8);
    assertDeepEqual(plain(b.m.effect), { ...EMPTY, varianceOne: { sigma0: 1.5, sigmaAlt: null } });
  });

  test('Golden-Fixture v0.3.0: zwei Stichproben, ohne Reparatur', async () => {
    const doc = await fetchJSON(new URL('v0.3.0_single_project.json', FIXTURES));
    const { m, fields } = repaired(doc.moduleStates['inst-ssize']);
    assertDeepEqual(fields, []);
    assertEqual(m.category, 'mean');
    assertEqual(m.testType, 'two');
    assertEqual(m.power, 0.9);
    assertDeepEqual(plain(m.effect), {
      ...EMPTY, varianceOne: { sigma0: 1, sigmaAlt: 1 }, varianceTwo: { ratio: 1 }, mean: { delta: 0.5, sigma: 1 },
    });
    assertEqual(m.toJSON()._schema.version, '1.2');
  });

  test('1.0→1.1: a stored 1.0 state loads without repair, the new groups are empty', () => {
    const old = {
      _schema: { name: 'sample-size', version: '1.0' }, category: 'mean', testType: 'one', direction: 'less', alpha: 0.05, power: 0.8,
      effect: { ...EMPTY_10, mean: { delta: 0.3, sigma: 0.5 } }, powerCurveEdits: {},
    };
    assertDeepEqual(from10(plain(old)), { ...old, effect: { ...EMPTY_11, mean: { delta: 0.3, sigma: 0.5 } } });
    assertDeepEqual(from10({ alpha: 0.05 }), { alpha: 0.05 });
    const { m, fields } = repaired(old);
    assertDeepEqual(fields, []);
    assertDeepEqual(plain(m.effect), { ...EMPTY, mean: { delta: 0.3, sigma: 0.5 } });
  });

  test('1.1→1.2: a stored 1.1 state loads without repair, the design groups are empty', () => {
    const old = {
      _schema: { name: 'sample-size', version: '1.1' }, category: 'rate', testType: 'two', direction: 'less', alpha: 0.05, power: 0.8,
      effect: { ...EMPTY_11, rateTwo: { rate1: 0.5, rate2: 0.8 } }, powerCurveEdits: {},
    };
    assertDeepEqual(from11(plain(old)), { ...old, effect: { ...EMPTY, rateTwo: { rate1: 0.5, rate2: 0.8 } } });
    assertDeepEqual(from11({ alpha: 0.05 }), { alpha: 0.05 });
    const { m, fields } = repaired(old);
    assertDeepEqual(fields, []);
    assertDeepEqual(plain(m.effect), { ...EMPTY, rateTwo: { rate1: 0.5, rate2: 0.8 } });
  });
});
