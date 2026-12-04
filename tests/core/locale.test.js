/** Tests for core/locale.js. */
import { suite, test, assertEqual } from '../test-utils.js';
import { localeOf } from '../../js/core/locale.js';

suite('core/locale', () => {
  test('German is de-DE, everything else en-US', () => {
    assertEqual(localeOf('de'), 'de-DE');
    assertEqual(localeOf('en'), 'en-US');
    assertEqual(localeOf(undefined), 'en-US');
  });
});
