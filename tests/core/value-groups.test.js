/**
 * Groups of numbers from dataset rows (core/value-groups.js).
 */
import { suite, test, assertDeepEqual } from '../test-utils.js';
import { buildGroups, drawn } from '../../js/core/value-groups.js';

const REF = (id) => ({ instanceId: id, sheetId: 's1', columnId: id });
const row = (value, group = null, group2 = null, group3 = null) => ({ value, group, group2, group3 });

/** Reader over a map column id → values; name "<id> col" or the given one. */
function reader(values, names = {}) {
  return {
    values: (ref) => values[ref.instanceId] ?? null,
    name: (ref) => (ref.instanceId in values ? (names[ref.instanceId] ?? `${ref.instanceId} col`) : null),
  };
}

suite('value-groups: without group columns', () => {
  const read = reader({ c1: [10, 12, 8, 15, 25], c2: [20, 22, 18, 25, 35] });

  test('one group per row', () => {
    const out = buildGroups([row(REF('c1'))], () => read);
    assertDeepEqual(out, { groups: [{ name: 'c1 col', values: [10, 12, 8, 15, 25] }], omitted: [] });
  });

  test('two rows give two groups', () => {
    const out = buildGroups([row(REF('c1')), row(REF('c2'))], () => read);
    assertDeepEqual(out.groups.map((g) => g.name), ['c1 col', 'c2 col']);
  });

  test('text, NaN and empty values are left out', () => {
    const out = buildGroups([row(REF('m'))], () => reader({ m: [1, NaN, 2, null, 'x', 3] }));
    assertDeepEqual(out.groups[0].values, [1, 2, 3]);
  });

  test('a single value is enough', () => {
    assertDeepEqual(buildGroups([row(REF('c4'))], () => reader({ c4: [5] })).groups[0].values, [5]);
  });

  test('rows without a value column do not count', () => {
    assertDeepEqual(buildGroups([], () => read), { groups: [], omitted: [] });
    assertDeepEqual(buildGroups([row(null, REF('c1'))], () => read), { groups: [], omitted: [] });
    assertDeepEqual(buildGroups([row(null), row(REF('c2'))], () => read).groups.map((g) => g.name), ['c2 col']);
  });
});

suite('value-groups: with group columns', () => {
  test('one group per level in order of first occurrence', () => {
    const out = buildGroups([row(REF('c1'), REF('g'))], () => reader({ c1: [10, 12, 8, 15, 25], g: ['G2', 'G1', 'G1', 'G2', 'G1'] }, { c1: 'C1' }));
    assertDeepEqual(out.groups, [{ name: 'C1 — G2', values: [10, 15] }, { name: 'C1 — G1', values: [12, 8, 25] }]);
  });

  test('lines with an empty level are left out', () => {
    const out = buildGroups([row(REF('c1'), REF('g'))], () => reader({ c1: [1, 2, 3, 4], g: ['A', null, 'A', 'B'] }, { c1: 'C' }));
    assertDeepEqual(out.groups, [{ name: 'C — A', values: [1, 3] }, { name: 'C — B', values: [4] }]);
  });

  test('several group columns: tuples joined by " | "', () => {
    const out = buildGroups([row(REF('c1'), REF('g1'), REF('g2'))], () => reader({
      c1: [1, 2, 3, 4], g1: ['A', 'A', 'B', 'B'], g2: ['X', 'Y', 'X', 'X'],
    }, { c1: 'C' }));
    assertDeepEqual(out.groups.map((g) => g.name), ['C — A | X', 'C — A | Y', 'C — B | X']);
  });

  test('the third slot alone counts as one group column', () => {
    const out = buildGroups([row(REF('c1'), null, null, REF('g'))], () => reader({ c1: [1, 2], g: ['A', 'B'] }, { c1: 'C' }));
    assertDeepEqual(out.groups.map((g) => g.name), ['C — A', 'C — B']);
  });

  test('the shortest column sets the length', () => {
    const out = buildGroups([row(REF('c1'), REF('g'))], () => reader({ c1: [1, 2, 3, 4, 5], g: ['A', 'A'] }, { c1: 'C' }));
    assertDeepEqual(out.groups, [{ name: 'C — A', values: [1, 2] }]);
  });
});

suite('value-groups: drawn', () => {
  test('leaves out hidden groups', () => {
    assertDeepEqual(drawn([{ name: 'a', values: [], visible: false }, { name: 'b', values: [1] }]).map((x) => x.name), ['b']);
  });
});

suite('value-groups: series without values', () => {
  test('a series without numbers is left out by name and keeps its place', () => {
    const read = reader({ c1: ['x', null, NaN], c2: [1, 2] }, { c1: 'C1', c2: 'C2' });
    assertDeepEqual(buildGroups([row(REF('c1')), row(REF('c2'))], () => read), {
      groups: [{ name: 'C1', values: [], visible: false }, { name: 'C2', values: [1, 2] }],
      omitted: ['C1'],
    });
  });

  test('a group column without values leaves out only its series', () => {
    const read = reader({ c1: [1, 2], c2: [3], g: [null, null] });
    assertDeepEqual(buildGroups([row(REF('c1'), REF('g')), row(REF('c2'))], () => read), { groups: [{ name: 'c2 col', values: [3] }], omitted: ['c1 col'] });
    assertDeepEqual(buildGroups([row(REF('c1'), REF('gone'))], () => read), { groups: [], omitted: ['c1 col'] });
  });

  test('a deleted value column is named "?"', () => {
    assertDeepEqual(buildGroups([row(REF('gone'))], () => reader({})).omitted, ['?']);
  });
});

suite('value-groups: stable group keys', () => {
  const keyed = (id, value, group = null, group2 = null) => ({ id, value, group, group2, group3: null });

  test('a row with an id gives its group the row id as key, also an empty one', () => {
    const out = buildGroups([keyed('r1', REF('c1')), keyed('r2', REF('none'))], () => reader({ c1: [1, 2], none: [] }));
    assertDeepEqual(out.groups, [{ key: 'r1', name: 'c1 col', values: [1, 2] }, { key: 'r2', name: 'none col', values: [], visible: false }]);
  });

  test('a group split keys each group by row id and level values', () => {
    const out = buildGroups([keyed('r1', REF('c1'), REF('g'), REF('h'))], () => reader({ c1: [1, 2, 3], g: ['A', 'B', 'A'], h: ['X', 'X', 'Y'] }));
    assertDeepEqual(out.groups.map((g) => g.key), ['r1|A|X', 'r1|B|X', 'r1|A|Y']);
  });

  test('the same column in two rows gives two keys', () => {
    const out = buildGroups([keyed('r1', REF('c1')), keyed('r2', REF('c1'))], () => reader({ c1: [1, 2, 3] }));
    assertDeepEqual(out.groups.map((g) => g.key), ['r1', 'r2']);
  });

  test('a renamed level gets a new key, the other levels keep theirs', () => {
    const before = buildGroups([keyed('r1', REF('c1'), REF('g'))], () => reader({ c1: [1, 2, 3], g: ['A', 'B', 'C'] }));
    const after = buildGroups([keyed('r1', REF('c1'), REF('g'))], () => reader({ c1: [1, 2, 3], g: ['A', 'X', 'C'] }));
    assertDeepEqual(before.groups.map((g) => g.key), ['r1|A', 'r1|B', 'r1|C']);
    assertDeepEqual(after.groups.map((g) => g.key), ['r1|A', 'r1|X', 'r1|C']);
  });

  test('rows without an id give no key', () => {
    const out = buildGroups([row(REF('c1')), row(REF('c1'), REF('g'))], () => reader({ c1: [1, 2], g: ['A', 'B'] }));
    assertDeepEqual(out.groups.map((g) => 'key' in g), [false, false, false]);
  });
});
