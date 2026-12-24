/**
 * Flowchart scene: wrapping text to a width.
 */
import { suite, test, assert, assertDeepEqual } from '../../test-utils.js';
import { wrapText } from '../../../js/core/flowchart/scene-text.js';

/** One unit per UTF-16 code unit. */
const measure = (/** @type {string} */ s) => s.length;
const wrap = (/** @type {any} */ text, /** @type {number} */ w) => wrapText(text, w, 11, measure);

suite('Flowchart scene — wrapText', () => {
  test('breaks between words', () => assertDeepEqual(wrap('aa bb cc', 5), ['aa bb', 'cc']));
  test('breaks inside a word wider than the line', () => assertDeepEqual(wrap('abcdefg', 3), ['abc', 'def', 'g']));
  test('a long word starts on its own line and the rest goes on behind it', () => {
    assertDeepEqual(wrap('ab cdefgh i', 5), ['ab', 'cdefg', 'h i']);
  });
  test('prefers to break behind a hyphen or slash', () => {
    assertDeepEqual(wrap('Body-Seite x', 6), ['Body-', 'Seite', 'x']);
    assertDeepEqual(wrap('ab Rotor/Body', 9), ['ab Rotor/', 'Body']);
  });
  test('keeps typed line breaks', () => assertDeepEqual(wrap('a\nb\r\nc', 9), ['a', 'b', 'c']));
  test('empty or blank text has no lines', () => {
    for (const s of ['', '  \n ', null, undefined]) assertDeepEqual(wrap(s, 9), []);
  });
  test('never splits a surrogate pair', () => {
    const lines = wrap('😀😀😀', 3);
    assertDeepEqual(lines, ['😀', '😀', '😀']);
  });
  test('never splits an emoji of several code points or a letter with a combining accent', () => {
    const family = '👨‍👩‍👧‍👦';
    assertDeepEqual(wrap(family.repeat(3), 11), [family, family, family]);
    assertDeepEqual(wrap(family.repeat(2), 0), [family, family]);
    assertDeepEqual(wrap('👍🏽🇩🇪🇫🇷', 4), ['👍🏽', '🇩🇪', '🇫🇷']);
    assertDeepEqual(wrap('e\u0301e\u0301e\u0301', 3), ['e\u0301', 'e\u0301', 'e\u0301']);
  });
  test('makes progress when not even one character fits', () => {
    const lines = wrap('abc', 0);
    assert(lines.join('') === 'abc' && lines.length === 3, JSON.stringify(lines));
  });
});
