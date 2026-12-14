/**
 * Regression, exp/log/power: bands, ln-scale note, residual labels and the
 * agent result's scale.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { runRegression } from '../../../js/engines/regression-engine.js';
import { bandsUnavailable, scatterConfig, residualsConfig, histogramConfig, ssItemsOf } from '../../../js/modules/regression/viewmodel/charts.js';
import { coefficientRows } from '../../../js/modules/regression/domain/tables.js';
import { scaleNoteKey } from '../../../js/modules/regression/viewmodel/present.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze, activeResultOf, anovaOf } from '../../../js/modules/regression/domain/analyze.js';
import { derivedReader } from '../../../js/core/derived.js';
import { setModelName } from '../../../js/core/model.js';
import { sheetSource } from '../../helpers/sheet-source.js';

setModelName(State, 'regression');

const X = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const Y = [2.1, 3.0, 4.4, 6.2, 9.5, 13.1, 19.8, 27.5, 41.0, 58.3];
const t = (k) => k;
const fit = (type) => runRegression(X, Y, type, 0.95);

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const resultOf = (m) => derivedReader(m, SRC, t)('result');
const SRC = sheetSource({ x1: X, x2: X.map((x) => x * 1.5 + 1), y: Y });
const make = (rest = {}) => State.fromJSON({ _schema: { version: '1.0' }, colRefs: [ref('x1')], yRef: ref('y'), ...rest });

suite('regression: exp/log/power bands and ln scale in the view', () => {
  test('single exp/log/power results have bands', () => {
    for (const type of ['exponential', 'logarithmic', 'power']) assertEqual(bandsUnavailable(fit(type)), null, type);
  });

  test('per-X exponential model has bands', () => {
    const m = make({ colRefs: [ref('x1'), ref('x2')], regType: 'exponential' });
    const a = analyze(m, SRC);
    for (const key of Object.keys(a.perX ?? {})) {
      assertEqual(bandsUnavailable(activeResultOf(a, key)), null, key);
    }
    assertTrue(Object.keys(a.perX ?? {}).length === 2, 'two single models');
  });

  test('scatter of an exponential fit draws CI and PI without NaN', () => {
    const cfg = scatterConfig(fit('exponential'), { showCI: true, showPI: true, t, lang: 'de' });
    const names = cfg.series.map((s) => s.name);
    assertTrue(names.includes('CI 95%') && names.includes('PI 95%'), names.join('|'));
    for (const s of cfg.series) assertTrue(s.y.every((v) => Number.isFinite(v)), `finite ${s.name}`);
  });

  test('logarithmic band skips curve points at x ≤ 0', () => {
    const r = runRegression([0.01, 0.5, 1, 2, 3], [1, 2, 3, 4, 4.5], 'logarithmic', 0.95);
    const cfg = scatterConfig(r, { showCI: true, showPI: false, t, lang: 'de' });
    for (const s of cfg.series) assertTrue(s.y.every((v) => Number.isFinite(v)), `finite ${s.name}`);
  });

  test('ln(a) counts as the intercept: ANOVA and SS items show only the slope', () => {
    for (const [type, slope] of [['exponential', 'b'], ['power', 'b'], ['logarithmic', 'ln(x)']]) {
      const r = fit(type);
      const a = anovaOf(r);
      assertDeepEqual(a.terms.map((row) => row.term), [slope], `${type} ANOVA terms`);
      assertTrue(Math.abs(a.terms[0].ss - r.SSR) < 1e-9 * Math.max(1, r.SSR), `${type} slope SS = SSR`);
      assertDeepEqual(ssItemsOf(r, t).map((it) => it.label), [slope, 'sourceResiduals'], `${type} SS items`);
      const { rows } = coefficientRows(r, true);
      assertTrue(rows[0].isIntercept === true, `${type} intercept first when sorted by p`);
    }
  });

  test('scale note key per type', () => {
    assertDeepEqual(['exponential', 'logarithmic', 'power'].map((type) => scaleNoteKey(fit(type))),
      ['scaleNoteY', 'scaleNoteX', 'scaleNoteXY']);
    const poly = activeResultOf(analyze(make(), SRC), null);
    assertEqual(scaleNoteKey(poly), null);
  });

  test('residual axes name the ln scale for ln y', () => {
    assertEqual(residualsConfig(fit('exponential'), t).yLabel, 'residuals (ln y)');
    assertEqual(residualsConfig(fit('exponential'), t).xLabel, 'fittedValues (ln y)');
    assertEqual(histogramConfig(fit('power'), t).xLabel, 'residuals (ln y)');
    assertEqual(residualsConfig(fit('logarithmic'), t).yLabel, 'residuals');
  });

  test('agent result reports the scale and ln(a)', () => {
    const exp = resultOf(make({ regType: 'exponential' }));
    assertDeepEqual(exp.scale, { y: 'ln', x: 'identity' });
    const pow = resultOf(make({ regType: 'power' }));
    assertDeepEqual(pow.coefficients.map((c) => c.term), ['ln(a)', 'b']);
    const poly = resultOf(make());
    assertDeepEqual(poly.scale, { y: 'identity', x: 'identity' });
  });
});
