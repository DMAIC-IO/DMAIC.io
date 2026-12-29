/**
 * Tests for modules/control-plan/domain/rows.js — `rowStatus` for all four
 * states with a hand-made signal log: unlinked, missing, noData, ok; open
 * entries in index order, acknowledged entries newest date first, then by
 * index descending.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { rowStatus, pickSignalLog, brokenRules } from '../../../js/modules/control-plan/domain/rows.js';

/** @param {Partial<{ chartInstanceId: string|null }>} [p] */
const row = (p = {}) => ({ id: 'r1', chartInstanceId: 'c1', ...p });
const INFO = { instanceId: 'c1', moduleId: 'control-chart', phase: 'control', title: 'I-MR' };

/** @param {number} index @param {Partial<{ comment: string, date: string, user: string }>} [p] */
function entry(index, p = {}) {
  const comment = p.comment ?? '';
  return {
    index, rules: [1], comment, date: p.date ?? '', user: p.user ?? '', excluded: false,
    acknowledged: comment.trim() !== '',
  };
}

suite('control-plan rowStatus', () => {
  test('unlinked: no chart linked, whatever the read says', () => {
    const s = rowStatus(row({ chartInstanceId: null }), { result: {}, signalLog: [entry(3)] }, INFO);
    assertDeepEqual(s, { state: 'unlinked', open: [], acknowledged: [] });
  });

  test('missing: linked instance is not in the list', () => {
    assertDeepEqual(rowStatus(row(), null, undefined), { state: 'missing', open: [], acknowledged: [] });
    assertDeepEqual(rowStatus(row(), { result: {}, signalLog: [entry(1)] }, undefined),
      { state: 'missing', open: [], acknowledged: [] });
  });

  test('noData: no read, no result or no signal log', () => {
    for (const read of [null, undefined, { result: null, signalLog: [] }, { result: {} }, { signalLog: [entry(2)] }]) {
      assertDeepEqual(rowStatus(row(), read, INFO), { state: 'noData', open: [], acknowledged: [] }, JSON.stringify(read));
    }
  });

  test('ok without signals: empty lists', () => {
    assertDeepEqual(rowStatus(row(), { result: {}, signalLog: [] }, INFO), { state: 'ok', open: [], acknowledged: [] });
  });

  test('ok: open in index order, acknowledged newest date first then index descending', () => {
    const log = [
      entry(2),
      entry(4, { comment: 'Tool changed', date: '2026-12-01', user: 'Anna' }),
      entry(5, { comment: '   ' }),
      entry(7, { comment: 'Material lot', date: '2026-12-10', user: 'Ben' }),
      entry(9, { comment: 'Same day', date: '2026-12-10', user: 'Ben' }),
      entry(11, { comment: 'Undated' }),
    ];
    const s = rowStatus(row(), { result: {}, signalLog: log }, INFO);
    assertEqual(s.state, 'ok');
    assertDeepEqual(s.open.map((e) => e.index), [2, 5]);
    assertDeepEqual(s.acknowledged.map((e) => e.index), [9, 7, 4, 11]);
    assertEqual(s.acknowledged[0], log[4], 'entries are passed through, not copied');
  });

  test('the read is not changed', () => {
    const log = [entry(1, { comment: 'a', date: '2026-01-01' }), entry(2, { comment: 'b', date: '2026-02-01' })];
    rowStatus(row(), { result: {}, signalLog: log }, INFO);
    assertDeepEqual(log.map((e) => e.index), [1, 2]);
  });
});

suite('control-plan pickSignalLog', () => {
  test('keeps the worksheet row of an entry when it is text, drops anything else', () => {
    const base = { index: 1, rules: [1], comment: '', date: '', user: '', excluded: false, acknowledged: false };
    assertEqual(pickSignalLog([{ ...base, row: 'row-1' }])[0].row, 'row-1');
    assertEqual('row' in pickSignalLog([{ ...base, row: null }])[0], false);
    assertEqual('row' in pickSignalLog([{ ...base, row: 3 }])[0], false);
  });

  test('keeps the text of the check; brokenRules prefers rule numbers', () => {
    const base = { index: 1, rules: [], comment: '', date: '', user: '', excluded: false, acknowledged: false };
    const [e] = pickSignalLog([{ ...base, signal: 'T² above the limit' }]);
    assertEqual(e.signal, 'T² above the limit');
    assertEqual('signal' in pickSignalLog([{ ...base, signal: 3 }])[0], false);
    assertEqual(brokenRules(e), 'T² above the limit');
    assertEqual(brokenRules({ ...base, rules: [1, 5] }), '1, 5');
    assertEqual(brokenRules(base), '');
  });
});
