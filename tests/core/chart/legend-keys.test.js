/**
 * D.Mike — legend keys: stored legend settings matched to the current entries.
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { matchStoredKeys } from '../../../js/core/chart/legend-keys.js';

const e = (key, ...legacyKeys) => (legacyKeys.length ? { key, legacyKeys } : { key });
/** An entry with a module-given key. */
const k = (key, ...legacyKeys) => ({ key, keyed: true, legacyKeys });

suite('legend keys — matchStoredKeys', () => {
  test('an entry whose key is stored keeps it', () => {
    assertDeepEqual(matchStoredKeys([e('s:A'), e('s:B')], ['s:B', 's:A'], []), ['s:A', 's:B']);
  });

  test('without stored settings every entry keeps its own key', () => {
    assertDeepEqual(matchStoredKeys([e('s:A'), e('l:Y=')], [], []), ['s:A', 'l:Y=']);
  });

  test('a renamed entry takes over the one stored key of its kind no entry claims', () => {
    const got = matchStoredKeys([e('s:X'), e('s:B'), e('l:Limit')], ['s:A', 'l:Limit', 's:B'], []);
    assertDeepEqual(got, ['s:A', 's:B', 'l:Limit']);
  });

  test('kinds do not mix: a stale series key is not given to a new line', () => {
    const got = matchStoredKeys([e('s:B'), e('l:New')], ['s:A', 's:B'], []);
    assertDeepEqual(got, ['s:B', 'l:New']);
  });

  test('two renames at once are ambiguous: nothing is taken over', () => {
    const got = matchStoredKeys([e('s:X'), e('s:Y')], ['s:A', 's:B'], []);
    assertDeepEqual(got, ['s:X', 's:Y']);
  });

  test('a new entry next to a rename is ambiguous too', () => {
    const got = matchStoredKeys([e('s:X'), e('s:B'), e('s:C')], ['s:A', 's:B'], []);
    assertDeepEqual(got, ['s:X', 's:B', 's:C']);
  });

  test('a stored key only in legendHidden is no evidence for a rename', () => {
    const got = matchStoredKeys([e('s:X'), e('s:B')], [], ['s:A']);
    assertDeepEqual(got, ['s:X', 's:B']);
  });

  test('a stored key in both lists moves with the rename (hidden follows)', () => {
    const got = matchStoredKeys([e('s:X'), e('s:B')], ['s:A', 's:B'], ['s:A']);
    assertDeepEqual(got, ['s:A', 's:B']);
  });

  test('the legacy key of an entry counts as its stored key', () => {
    const got = matchStoredKeys([e('s:A'), e('l:Y=', 'l:Y=5')], ['l:Y=5', 's:A'], ['l:Y=5']);
    assertDeepEqual(got, ['s:A', 'l:Y=5']);
  });

  test('an old key of an unlabelled line whose value changed is taken over', () => {
    const got = matchStoredKeys([e('s:A'), e('l:Y=', 'l:Y=7')], ['l:Y=5', 's:A'], []);
    assertDeepEqual(got, ['s:A', 'l:Y=5']);
  });

  test('keys without a kind prefix are never taken over', () => {
    const got = matchStoredKeys([e('custom2')], ['custom1'], []);
    assertDeepEqual(got, ['custom2']);
  });

  test('a keyed entry matches its own key', () => {
    const got = matchStoredKeys([k('s:r1', 's:A'), e('s:B')], ['s:B', 's:r1', 's:A'], []);
    assertDeepEqual(got, ['s:r1', 's:B']);
  });

  test('a keyed entry matches its label key from an old project', () => {
    const got = matchStoredKeys([k('s:r1', 's:A'), e('s:B')], ['s:B', 's:A'], ['s:A']);
    assertDeepEqual(got, ['s:A', 's:B']);
  });

  test('a keyed entry takes the first of its legacy keys that is stored', () => {
    const got = matchStoredKeys([k('l:ucl', 'l:Y=', 'l:Y=3')], ['l:Y=3', 'l:Y='], []);
    assertDeepEqual(got, ['l:Y=']);
    assertDeepEqual(matchStoredKeys([k('l:ucl', 'l:Y=', 'l:Y=3')], ['l:Y=3'], []), ['l:Y=3']);
  });

  test('a keyed entry is not handed the one stale stored key of its kind', () => {
    const got = matchStoredKeys([k('s:r2', 's:New'), e('s:B')], ['s:Gone', 's:B'], []);
    assertDeepEqual(got, ['s:r2', 's:B']);
  });

  test('entries without a module key keep the takeover next to a keyed one', () => {
    const got = matchStoredKeys([k('s:r1', 's:A'), e('s:X'), e('s:B')], ['s:r1', 's:Old', 's:B'], []);
    assertDeepEqual(got, ['s:r1', 's:Old', 's:B']);
  });

  test('a legacy key that is another entry\'s own key is not taken', () => {
    const got = matchStoredKeys([k('s:r1', 's:B'), e('s:B')], ['s:B'], []);
    assertDeepEqual(got, ['s:r1', 's:B']);
  });
});
