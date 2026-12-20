/**
 * Tests for core/css-color.js and the field kind color() in core/model.js.
 */
import { suite, test, assertEqual, assertThrows, assertTrue } from '../test-utils.js';
import { isCssColor } from '../../js/core/css-color.js';
import { color, checkValue, describeType, defaultOf } from '../../js/core/model.js';

suite('isCssColor — what chart settings accept as a colour', () => {
  test('hex, rgb(a), hsl(a), keywords, theme tokens and empty (theme default)', () => {
    for (const c of [
      '', '#abc', '#abcd', '#a1b2c3', '#A1B2C3D4',
      'rgb(1,2,3)', 'rgba(31,119,180,0.5)', 'rgba(31, 119, 180, .5)', 'rgb(10% 20% 30% / 0.4)',
      'hsl(120, 50%, 40%)', 'hsla(120deg 50% 40% / 50%)',
      'transparent', 'none', 'currentColor', 'red', 'RebeccaPurple',
      'var(--color-chart-1)', 'var(--color-error, #f00)', 'var(--pmap-input)',
    ]) assertTrue(isCssColor(c), `accepts ${JSON.stringify(c)}`);
  });

  test('rejects anything else', () => {
    for (const c of [
      'blau', '#12', '#12345', 'rgb(1,2)', 'rgb(a,b,c)', 'url(#pattern)', 'var(color)',
      'expression(alert(1))', '#abc; fill: red', ' red', 42, null,
    ]) assertTrue(!isCssColor(c), `rejects ${JSON.stringify(c)}`);
  });
});

suite('color() — field kind for colours', () => {
  test('is a text with format color: default empty, type string', () => {
    const s = color();
    assertEqual(s.kind, 'text');
    assertEqual(s.format, 'color');
    assertEqual(defaultOf(s), '');
    assertEqual(describeType(s), 'string');
    assertEqual(describeType(color({ nullable: true })), 'string|null');
  });

  test('accepts a colour, rejects other text with the allowed forms', () => {
    assertEqual(checkValue(color(), 'c', 'rgba(1,2,3,0.5)'), 'rgba(1,2,3,0.5)');
    assertThrows(() => checkValue(color(), 'titleColor', 'blau'), /titleColor[\s\S]*colour/);
  });

  test('nullable stays nullable', () => {
    assertEqual(checkValue(color({ nullable: true }), 'c', null), null);
  });
});
