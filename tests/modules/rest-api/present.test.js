/**
 * REST API: status line of an answer (viewmodel/present.js).
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { statusText } from '../../../js/modules/rest-api/viewmodel/present.js';

const t = (/** @type {string} */ key) => key;

suite('rest-api statusText', () => {
  test('an HTTP answer shows code and reason', () => {
    assertEqual(statusText({ status: 200, statusText: 'OK' }, t), '200 OK');
    assertEqual(statusText({ status: 500, statusText: 'Internal Server Error' }, t), '500 Internal Server Error');
  });

  test('HTTP/2 has no reason phrase: only the code', () => {
    assertEqual(statusText({ status: 404, statusText: '' }, t), '404');
  });

  test('without an HTTP answer a text instead of "0 Error"', () => {
    assertEqual(statusText({ status: 0, statusText: 'Error' }, t), 'noResponseStatus');
  });
});
