/**
 * MSA type 5: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tables, { selections } from '../../../js/modules/msa-typ5/domain/tables.js';
import descriptor from '../../../js/modules/msa-typ5/module.js';
import { State } from '../../../js/modules/msa-typ5/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { storedSource } from '../../helpers/stored-source.js';

const t = (key) => key;
const EMPTY = storedSource({});
/** Evaluates a table like the core does, on a stand-in for the analysis. */
const build = (name, result, params = {}) => {
  const d = tables[name]({ model: new State(), d: () => result, src: EMPTY, t, params });
  return d && checkLinkable('msa-typ5', name, d);
};
/** Keys of a table, all of them set. */
const keys = (d) => d.columns.map((c) => c.key);

const kappa = (value) => ({ kappa: value, ci95: [value - 0.1, value + 0.1], z: 5, p: 0.001 });
/** Result with the appraisers `ids`; the first part is disputed. */
const result = ({ ruleSet = 'aiag', ids = ['A', 'B'] } = {}) => ({
  verdict: { ruleSet, criteria: [{ id: 'fleissKappa', value: 0.8, direction: 'min', limits: { good: 0.75, marginal: 0.4 }, level: 'good' }] },
  perAppraiser: Object.fromEntries(ids.map((id) => [id, {
    repeatability: { rate: 0.9 }, withinKappa: { kappa: 0.8, p: 0.01 },
    vsReference: { effectiveness: { rate: 0.95 }, biasRate: { value: 1 }, kappa: kappa(0.7), fleissKappa: kappa(0.6) },
  }])),
  betweenAppraisers: { pairwiseCohenKappa: { 'A|B': kappa(0.8) } },
  perPart: [
    { part: '1', reference: 'ok', byAppraiser: Object.fromEntries(ids.map((id) => [id, ['ok', 'nok']])), vsRefErrors: 1, mixedAppraisers: 2, isDisputed: true },
    { part: '2', reference: 'ok', byAppraiser: Object.fromEntries(ids.map((id) => [id, ['ok', 'ok']])), vsRefErrors: 0, mixedAppraisers: 0, isDisputed: false },
  ],
  disagreement: { A: { confusionPairs: [{ from: 'ok', to: 'nok', count: 1, parts: [1] }], mixed: 1, mixedParts: [1] } },
});

suite('msa-typ5 linkable tables', () => {
  test('the module offers the tables; no result, a refusal or a failure gives none', async () => {
    assertEqual((await descriptor.tables()).default, tables);
    assertDeepEqual(Object.keys(tables), ['criteria', 'appraisers', 'pairs', 'vsReference', 'parts', 'disagreements']);
    for (const name of Object.keys(tables)) {
      for (const r of [null, { invalid: { key: 'x' } }, { error: 'x' }]) assertEqual(build(name, r), null, name);
      assertEqual(tables[name]({ model: new State(), d: derivedReader(new State(), EMPTY, t), src: EMPTY, t, params: {} }), null, name);
    }
  });

  test('stable keys of the tables with fixed columns', () => {
    const r = result();
    assertDeepEqual(keys(build('criteria', r)), ['criterion', 'value', 'appraiser', 'direction', 'limitGood', 'limitMarginal', 'status']);
    assertDeepEqual(keys(build('appraisers', r)), ['appraiser', 'repeatability', 'effectiveness', 'missRate', 'falseAlarmRate', 'biasRate', 'withinKappa', 'p']);
    assertDeepEqual(keys(build('pairs', r)), ['pair', 'cohenKappa', 'ciLower', 'ciUpper', 'z', 'p', 'verdict']);
    assertDeepEqual(keys(build('disagreements', r)), ['appraiser', 'kind', 'count', 'parts']);
    assertDeepEqual(build('disagreements', r).rows, [['A', 'ok → nok', 1, '1'], ['A', 'table.mixedKind', 1, '1']]);
  });

  test('vsReference: the rule set changes the kappa, so it changes the key of its column', () => {
    const aiag = build('vsReference', result());
    const bosch = build('vsReference', result({ ruleSet: 'bosch' }));
    assertDeepEqual([keys(aiag)[1], aiag.rows[0][1]], ['cohenKappa', 0.7]);
    assertDeepEqual([keys(bosch)[1], bosch.rows[0][1]], ['fleissKappa', 0.6]);
    assertDeepEqual(keys(aiag).slice(2), keys(bosch).slice(2));
  });

  test('parts: the link keeps the filter; none left means no table', () => {
    assertEqual(build('parts', result(), { onlyDisputed: false }).rows.length, 2);
    assertDeepEqual(build('parts', result(), { onlyDisputed: true }).rows.map((r) => r[0]), ['1']);
    const settled = result();
    settled.perPart.shift();
    assertEqual(build('parts', settled, { onlyDisputed: true }), null);
  });

  test('parts: an appraiser named like another column keeps a key of its own', () => {
    const d = build('parts', result({ ids: ['A', 'part'] }), { onlyDisputed: false });
    assertDeepEqual(keys(d), ['part', 'reference', 'appraiser:A', 'appraiser:part', 'vsRefErrors', 'mixedAppraisers']);
  });

  test('selections: all parts, or the disputed ones', () => {
    assertDeepEqual(selections.parts({ model: new State(), d: () => null, src: EMPTY, t }), [
      { params: { onlyDisputed: false } }, { params: { onlyDisputed: true }, suffix: 'table.onlyDisputed' },
    ]);
  });
});
