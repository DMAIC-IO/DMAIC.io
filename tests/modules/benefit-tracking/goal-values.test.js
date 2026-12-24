/** Benefit tracking: numbers and intervals from the free texts of a charter goal. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { parseInterval, parseValue } from '../../../js/modules/benefit-tracking/domain/goal-values.js';

suite('Benefit tracking — numbers in goal texts', () => {
  test('one number, with or without a unit', () => {
    for (const [text, value] of /** @type {Array<[string, number]>} */ ([
      ['33', 33], [' 7,4 % ', 7.4], ['7.4%', 7.4], ['38 min', 38], ['-2,5 °C', -2.5], ['−2', -2], ['1.234,5 €', 1234.5], ['0', 0],
    ])) assertEqual(parseValue(text), value, text);
  });

  test('more than one number, none or a comparison is not guessed at', () => {
    for (const text of ['', 'low', '33 to 35', '40 000', '3 of 100', '< 5', 'about 33', '1,2,3', '1.2.3']) assertEqual(parseValue(text), null, text);
  });

  test('a target may start with a comparison', () => {
    for (const text of ['< 5 %', '≤5', '>= 5', '5']) assertEqual(parseValue(text, { comparison: true }), 5, text);
  });

  test('the usual ways to write an interval', () => {
    for (const text of ['[31; 36]', '31; 36', '(31;36)', '31–36', '31 - 36', '31-36', '31 bis 36', '31 to 36', '31 min bis 36 min', '[31, 36]', '31 … 36', '[36; 31]', '31 % – 36 %']) {
      assertDeepEqual(parseInterval(text), [31, 36], text);
    }
    assertDeepEqual(parseInterval('[2,4; 2,8]'), [2.4, 2.8]);
    assertDeepEqual(parseInterval('[2,4, 2,8] %'), null, 'a unit after the bracket');
    assertDeepEqual(parseInterval('[2.4, 2.8]'), [2.4, 2.8]);
    assertDeepEqual(parseInterval('-3 - -1'), [-3, -1]);
    assertDeepEqual(parseInterval('33 ± 2 min'), [31, 35]);
    assertDeepEqual(parseInterval('33 +/- 2'), [31, 35]);
  });

  test('no interval: one number, an ambiguous comma, a leading text, three numbers', () => {
    for (const text of ['', '33', '31,36', '95 % CI 31–36', '31; 33; 36', '31 36', '± 2', '33 ± -2']) assertEqual(parseInterval(text), null, text);
  });
});
