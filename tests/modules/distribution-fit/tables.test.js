/**
 * Distribution fit: the linkable ranking table (domain/tables.js) — keys, raw
 * values, no result without a fit.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tables from '../../../js/modules/distribution-fit/domain/tables.js';
import { State } from '../../../js/modules/distribution-fit/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({
  errors: [3, 5, 2, 4, 6, 3, 1, 4, 5, 2, 7, 3, 4, 0, 5, 3, 2, 6, 4, 3, 8, 2, 4, 5, 3, 1, 4, 9, 3, 5],
  few: [1, 2, 3],
  constant: [2, 2, 2, 2, 2, 2],
});
const t = (key) => key;

const make = (column, dataType = 'auto') => State.fromJSON({ _schema: { version: '1.0' }, columnRef: column ? ref(column) : null, dataType });
const reader = (m) => derivedReader(m, SRC, t);
const build = (m) => {
  const d = tables.ranking({ model: m, d: reader(m), src: SRC, t, params: {} });
  return d && checkLinkable('distribution-fit', 'ranking', d);
};

suite('distribution-fit linkable tables', () => {
  test('ranking: keys and the raw numbers of the result, best fit first', () => {
    const m = make('errors');
    const d = build(m);
    const { results } = reader(m)('result');
    assertDeepEqual(d.columns.map((c) => c.key), ['rank', 'distribution', 'params', 'test', 'statistic', 'p', 'fit']);
    assertEqual(d.rows.length, results.length);
    results.forEach((r, i) => {
      const disc = r.type === 'disc';
      assertDeepEqual([d.rows[i][0], d.rows[i][1], ...d.rows[i].slice(3, 6)],
        [i + 1, r.name, disc ? 'symChi2' : 'symKs', (disc ? r.chi2?.chi2 : r.ks?.D) ?? null, r.score ?? null]);
    });
    assertTrue(['fitGood', 'fitModerate', 'fitPoor', 'fitUntestable'].includes(d.rows[0][6]), 'fit as text');
  });

  test('ranking: parameters unrounded', () => {
    const poisson = build(make('errors', 'discrete')).rows.find((r) => r[1] === 'Poisson');
    assertEqual(poisson[2], 'λ=3.8666666666666667');
  });

  test('no column, a removed one, too few values or no spread gives no result', () => {
    for (const column of [null, 'gone', 'few', 'constant']) assertEqual(build(make(column)), null, String(column));
  });
});
