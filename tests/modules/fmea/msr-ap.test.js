/**
 * FMEA-MSR: the Action Priority lookup (domain/ap-msr.js) against the full
 * reference table; sources and decisions are noted in the fixture.
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { msrActionPriority, MSR_ROWS } from '../../../js/modules/fmea/domain/ap-msr.js';

const fixture = await (await fetch(new URL('../../fixtures/fmea/fmea-msr-ap-table.fixtures.json', import.meta.url))).json();

/** All integers of a band label like '7-10' or '1'. */
function expand(label) {
  const [lo, hi = lo] = label.split('-').map(Number);
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

/** Every S/F/M assignment of the fixture rows, repeats included. */
const ASSIGNED = fixture.rows.flatMap((r) => expand(r.s).flatMap((s) => expand(r.f)
  .flatMap((f) => expand(r.m).map((m) => ({ s, f, m, ap: r.ap })))));

suite('FMEA-MSR AP: reference table', () => {
  test('the fixture covers all 1000 S/F/M combinations exactly once', () => {
    assertEqual(ASSIGNED.length, 1000);
    assertEqual(new Set(ASSIGNED.map((a) => `${a.s}-${a.f}-${a.m}`)).size, 1000);
  });
  test('msrActionPriority matches the fixture for all 1000 combinations', () => {
    const wrong = ASSIGNED.filter((a) => msrActionPriority(a.s, a.f, a.m) !== a.ap);
    assertEqual(wrong.length, 0, JSON.stringify(wrong.slice(0, 10)));
  });
  test('MSR_ROWS, the source of the displayed matrix, covers every combination once', () => {
    let n = 0;
    const span = ([lo, hi]) => hi - lo + 1;
    for (const row of MSR_ROWS) for (const c of row.cells) n += span(row.s) * span(row.f) * span(c.m);
    assertEqual(n, 1000);
  });
  test('cells the errata sheet settles: S 9, F 2-3 is L only at M 1', () => {
    assertEqual([2, 3].map((f) => [1, 2, 3].map((m) => msrActionPriority(9, f, m)).join('')).join(), 'LHH,LHH');
  });
});

suite('FMEA-MSR AP: input handling', () => {
  test('numeric strings count, anything else yields null', () => {
    assertEqual(msrActionPriority('10', ' 4 ', '1'), 'M');
    for (const bad of [0, 11, -1, 2.5, '', 'x', null, undefined, NaN]) {
      assertEqual(msrActionPriority(bad, 5, 5), null, `S=${bad}`);
      assertEqual(msrActionPriority(5, bad, 5), null, `F=${bad}`);
      assertEqual(msrActionPriority(5, 5, bad), null, `M=${bad}`);
    }
  });
});
