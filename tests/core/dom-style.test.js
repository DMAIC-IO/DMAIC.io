/**
 * D.Mike — core/dom.js: the s() inline-CSS serializer. DOM-free half of
 * core/dom.test.js (h(), svg() and the templates need a document).
 */
import { suite, test, assertEqual } from '../test-utils.js';
import { s } from '../../js/core/dom.js';

suite('dom: s() inline-CSS serializer', () => {
  test('camelCase → dash-case', () => {
    assertEqual(s({ strokeWidth: 2 }), 'stroke-width:2', 'one prop');
  });
  test('multiple props joined with semicolons', () => {
    assertEqual(s({ fill: 'red', strokeWidth: 1 }), 'fill:red;stroke-width:1', 'joined');
  });
  test('skips null and undefined values', () => {
    assertEqual(s({ fill: 'red', stroke: null, opacity: undefined }), 'fill:red', 'skips nullish');
  });
  test('keeps already-dashed keys', () => {
    assertEqual(s({ 'stroke-dasharray': '6 4' }), 'stroke-dasharray:6 4', 'dashed key kept');
  });
  test('empty object → empty string', () => {
    assertEqual(s({}), '', 'empty');
  });
});
