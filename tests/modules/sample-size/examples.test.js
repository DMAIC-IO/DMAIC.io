/**
 * Stichprobenumfang: Beispiele.
 *
 * Die Beispiele liegen in der Modulablage, laden ohne Reparatur, und
 * `derived.result` gleicht dem `read().result` der Altform für dasselbe
 * Beispiel (n über die Engine an der Altform festgehalten); Anteile und Raten
 * stehen gegen SciPy (Normal-, Binomial- und Poisson-Verteilung),
 * gepaart, ANOVA und Faktorplan ebenso (nichtzentrale t- und F-Verteilung).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertAlmostEqual } from '../../test-utils.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { State } from '../../../js/modules/sample-size/domain/model.js';

const BASE = '../../../js/modules/sample-size/resources/examples/';
const T = (k) => k;
const IDS = [
  'sample-size-varianz-1stichprobe', 'sample-size-varianz-2stichproben',
  'sample-size-mittelwert-1stichprobe', 'sample-size-mittelwert-2stichproben',
  'sample-size-anteil-1stichprobe', 'sample-size-anteil-2stichproben',
  'sample-size-rate-1stichprobe', 'sample-size-rate-2stichproben',
  'sample-size-gepaart', 'sample-size-anova', 'sample-size-faktorplan',
];

/** Das `read().result` je Beispiel. */
const RESULT = {
  'sample-size-varianz-1stichprobe': { nRequired: 23, totalN: 23, alpha: 0.05, power: 0.8, effectLabel: 'varianceRatio', effectValue: 1 / 2.25, algoId: 'chi-square-variance' },
  'sample-size-varianz-2stichproben': { nRequired: 68, totalN: 136, alpha: 0.05, power: 0.8, effectLabel: 'varianceRatio', effectValue: 2, algoId: 'f-test' },
  'sample-size-mittelwert-1stichprobe': { nRequired: 24, totalN: 24, alpha: 0.05, power: 0.8, effectLabel: 'cohensD', effectValue: 0.6, algoId: 'one-sample-t-test' },
  'sample-size-mittelwert-2stichproben': { nRequired: 42, totalN: 84, alpha: 0.05, power: 0.8, effectLabel: 'cohensD', effectValue: 0.625, algoId: 'two-sample-t-test' },
  'sample-size-anteil-1stichprobe': { nRequired: 793, totalN: 793, alpha: 0.05, power: 0.8, effectLabel: 'difference', effectValue: 0.01, algoId: 'one-proportion', exactPower: 0.71636 },
  'sample-size-anteil-2stichproben': { nRequired: 343, totalN: 686, alpha: 0.05, power: 0.8, effectLabel: 'difference', effectValue: 0.05, algoId: 'two-proportion' },
  'sample-size-rate-1stichprobe': { nRequired: 46, totalN: 46, alpha: 0.05, power: 0.8, effectLabel: 'difference', effectValue: -0.5, algoId: 'poisson-rate-one', exactPower: 0.81779 },
  'sample-size-rate-2stichproben': { nRequired: 114, totalN: 228, alpha: 0.05, power: 0.8, effectLabel: 'difference', effectValue: -0.3, algoId: 'poisson-rate-two' },
  'sample-size-gepaart': { nRequired: 18, totalN: 18, alpha: 0.05, power: 0.8, effectLabel: 'cohensDz', effectValue: 0.625, algoId: 'paired-t-test' },
  'sample-size-anova': { nRequired: 14, totalN: 56, alpha: 0.05, power: 0.8, effectLabel: 'cohensF', effectValue: 4 / 3 / Math.sqrt(8), algoId: 'one-way-anova' },
  'sample-size-faktorplan': { nRequired: 3, totalN: 24, alpha: 0.05, power: 0.8, effectLabel: 'effectRatio', effectValue: 4 / 3, algoId: 'doe-planner' },
};

async function fetchJson(relPath) {
  const res = await fetch(new URL(relPath, import.meta.url), { cache: 'no-cache' });
  assertTrue(res.ok, `could not fetch ${relPath}: HTTP ${res.status}`);
  return res.json();
}

suite('sample-size: Beispiele', () => {
  test('alle stehen in der Modulablage', async () => {
    const own = await fetchJson(`${BASE}examples.json`);
    assertDeepEqual(own.examples.map((e) => e.id), IDS);
    for (const e of own.examples) {
      assertEqual(e.type, 'project', e.id);
      assertEqual(e.file, `projects/${e.id}.json`, e.id);
      assertEqual('modules' in e, false, e.id);
      assertTrue(!!e.title.de && !!e.title.en, `Titel fehlt: ${e.id}`);
    }
  });

  for (const id of IDS) {
    test(`${id}: lädt ohne Reparatur, Ergebnis wie festgehalten`, async () => {
      const data = await fetchJson(`${BASE}projects/${id}.json`);
      assertEqual(data._schema?.version, /gepaart|anova|faktorplan/.test(id) ? '1.2' : /anteil|rate/.test(id) ? '1.1' : '1.0');
      const m = State.fromJSON(data);
      const got = evaluateDerived(m, null, ['result'], T).result;
      const exp = RESULT[id];
      for (const k of ['nRequired', 'totalN', 'alpha', 'power', 'effectLabel', 'algoId']) assertEqual(got[k], exp[k], `${id} ${k}`);
      assertAlmostEqual(got.effectValue, exp.effectValue, 1e-12);
      if (exp.exactPower === undefined) assertEqual(got.exactPower, null);
      else assertAlmostEqual(got.exactPower, exp.exactPower, 1e-5);
      assertEqual(got.fewEvents, false);
    });
  }
});
