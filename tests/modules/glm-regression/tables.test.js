/**
 * GLM regression: the linkable tables (domain/tables.js) — keys, raw values,
 * no result without a fit.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tables from '../../../js/modules/glm-regression/domain/tables.js';
import { State } from '../../../js/modules/glm-regression/domain/model.js';
import { analyze } from '../../../js/modules/glm-regression/domain/analyze.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const CTX = { cycle: 'dmaic', confidenceLevel: 95, power: 80 };
const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const X1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const SRC = sheetSource({
  x1: X1,
  x2: [2, 1, 4, 3, 1, 5, 2, 6, 3, 7, 1, 4, 6, 2, 5, 3],
  bin: [0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1],
  count: [0, 1, 1, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7, 8, 9],
  constant: X1.map(() => 1),
});
const t = (key) => key;

const make = (xs, y, method = 'auto') => State.fromJSON(
  { _schema: { version: '1.0' }, colRefs: xs.map(ref), yRef: y ? ref(y) : null, method }, { context: CTX },
);
const build = (m, name) => {
  const d = tables[name]({ model: m, d: derivedReader(m, SRC, t), src: SRC, t, params: {} });
  return d && checkTableDescriptor(d);
};
const keys = (d) => d.columns.map((c) => c.key);

suite('glm-regression linkable tables', () => {
  const COMMON = ['term', 'coefficient', 'ciLow', 'ciHigh', 'se', 'z', 'p'];

  test('coefficients: raw values of the fit, odds ratio empty for the intercept', () => {
    const m = make(['x1'], 'bin', 'binomial');
    const d = build(m, 'coefficients');
    const { fit } = analyze(m, SRC);
    const o = fit.oddsRatios[1];
    assertDeepEqual(keys(d), [...COMMON, 'oddsRatio', 'oddsRatioCiLow', 'oddsRatioCiHigh']);
    assertDeepEqual(d.rows[0].slice(7), [null, null, null]);
    assertDeepEqual(d.rows[1], [fit.terms[1], fit.coefficients[1], fit.ciLower[1], fit.ciUpper[1],
      fit.stdErrors[1], fit.zValues[1], fit.pValues[1], o.or, o.lower, o.upper]);
  });

  test('coefficients: a rate ratio has its own keys, it must not land in the column of the odds ratio', () => {
    for (const method of ['poisson', 'negbin']) {
      const d = build(make(['x1'], 'count', method), 'coefficients');
      assertDeepEqual(keys(d), [...COMMON, 'rateRatio', 'rateRatioCiLow', 'rateRatioCiHigh'], method);
      assertTrue(typeof d.rows[1][7] === 'number', `${method}: ratio`);
    }
  });

  test('vif: one row per predictor, none with a single predictor', () => {
    const m = make(['x1', 'x2'], 'bin', 'binomial');
    const { fit } = analyze(m, SRC);
    const d = build(m, 'vif');
    assertDeepEqual(keys(d), ['term', 'vif']);
    assertDeepEqual(d.rows, [[fit.terms[1], fit._vifs[0]], [fit.terms[2], fit._vifs[1]]]);
    assertEqual(build(make(['x1'], 'bin', 'binomial'), 'vif'), null);
  });

  test('no input, a removed column or a refused response gives no result', () => {
    for (const name of ['coefficients', 'vif']) {
      assertEqual(build(make([], null), name), null, `${name}: no input`);
      assertEqual(build(make(['gone'], 'bin'), name), null, `${name}: removed column`);
      assertEqual(build(make(['x1'], 'constant', 'binomial'), name), null, `${name}: refused response`);
    }
  });
});
