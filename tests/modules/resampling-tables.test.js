/**
 * Resampling: the linkable result table (domain/tables.js) — keys, raw values
 * and the note while the inputs differ from those of the run.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import tables from '../../js/modules/resampling/domain/tables.js';
import { State } from '../../js/modules/resampling/domain/model.js';
import { buildJobs, computeInputsHash, readInputs, summarize } from '../../js/modules/resampling/domain/analyze.js';
import { runJobSync } from '../../js/engines/resampling-engine.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';
import { columnValues } from '../../js/core/source-columns.js';
import { derivedReader } from '../../js/core/derived.js';
import { setFields } from '../../js/core/model.js';
import { sheetSource } from '../helpers/sheet-source.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (key) => key;
const sheet = () => ({
  a: [9.98, 10.02, 10.05, 9.95, 10.01, 9.99, 10.03, 10.07, 9.96, 10.0, 10.04, 9.97],
  b: [10.1, 10.04, 10.12, 10.08, 10.15, 10.06, 10.11, 10.09, 10.13, 10.07, 10.1, 10.05],
  c: [10.2, 10.18, 10.25, 10.22, 10.19, 10.24, 10.21, 10.23, 10.2, 10.26, 10.22, 10.17],
});

const make = (mode, rest = {}) => {
  const m = new State();
  setFields(m, { mode, B: 1000, colRef1: ref('a'), colRef2: ref('b'), colRefsK: [ref('a'), ref('b'), ref('c')], ...rest });
  return m;
};
/** Compute like the run of the module, without its progress. */
const run = (m, src) => {
  const inputs = readInputs(m, (r) => columnValues(src, r));
  const snap = JSON.parse(JSON.stringify(m.toJSON()));
  const outcomes = buildJobs(snap, inputs).map(({ role, job }) => ({ role, result: runJobSync(job) }));
  const summary = summarize(snap, inputs, outcomes, computeInputsHash(m, inputs), ['a', 'b', 'c']);
  setFields(m, { result: JSON.parse(JSON.stringify(summary)) });
};
const build = (m, src) => {
  const d = tables.result({ model: m, d: derivedReader(m, src, t), src, t, params: {} });
  return d && checkTableDescriptor(d);
};
const keys = (d) => d.columns.map((c) => c.key);
const cell = (d, key) => d.rows[0][keys(d).indexOf(key)];

suite('resampling linkable tables', () => {
  const TEST = ['observed', 'p', 'method', 'permutations'];

  test('no result before the first run', () => {
    assertEqual(build(make('two'), sheetSource(sheet())), null);
  });

  test('two samples: raw values of the run, the note last and empty', () => {
    const src = sheetSource(sheet());
    const m = make('two');
    run(m, src);
    const d = build(m, src);
    const { boot, perm } = m.result;
    assertDeepEqual(keys(d), ['estimate', 'se', 'bias', 'bcaCiLow', 'bcaCiHigh', ...TEST, 'note']);
    assertDeepEqual(d.rows, [[boot.estimate, boot.se, boot.bias, boot.ci.bca[0], boot.ci.bca[1],
      perm.observed, perm.pValue, perm.exact ? 'exact' : 'monteCarlo', perm.permutations, null]]);
  });

  test('one sample with a target has a decision, several groups only estimate and test', () => {
    const src = sheetSource(sheet());
    const one = make('one', { target: '12' });
    run(one, src);
    assertDeepEqual(keys(build(one, src)), ['estimate', 'se', 'bias', 'bcaCiLow', 'bcaCiHigh', 'decision', 'note']);
    assertEqual(cell(build(one, src), 'decision'), 'decisionReject');
    const k = make('k');
    run(k, src);
    assertDeepEqual(keys(build(k, src)), ['estimate', ...TEST, 'note']);
  });

  test('the other interval method has its own columns and is no outdated result', () => {
    const src = sheetSource(sheet());
    const m = make('two');
    run(m, src);
    m.ciMethod = 'percentile';
    const d = build(m, src);
    assertDeepEqual([cell(d, 'percentileCiLow'), cell(d, 'percentileCiHigh')], [...m.result.boot.ci.percentile]);
    assertTrue(!keys(d).includes('bcaCiLow'), 'no BCa bounds');
    assertEqual(cell(d, 'note'), null);
  });

  test('changed settings or data fill the note and keep the numbers; a new run empties it', () => {
    const data = sheet();
    const src = sheetSource(data);
    const m = make('two');
    run(m, src);
    const before = build(m, src);
    m.seed = 7;
    const outdated = build(m, src);
    assertEqual(cell(outdated, 'note'), 'stale');
    assertDeepEqual(outdated.columns, before.columns);
    assertDeepEqual(outdated.rows[0].slice(0, -1), before.rows[0].slice(0, -1));
    run(m, src);
    assertEqual(cell(build(m, src), 'note'), null);
    data.a = [...data.a, 11];
    assertEqual(cell(build(m, src), 'note'), 'stale');
    run(m, src);
    assertEqual(cell(build(m, src), 'note'), null);
  });
});
