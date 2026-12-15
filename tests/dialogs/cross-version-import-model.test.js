import { suite, test, assertEqual, assertTrue } from '../test-utils.js';
import { Model } from '../../js/dialogs/cross-version-import/cross-version-import-model.js';

const SOURCE = { versionMM: '1.2', label: 'v1.2', projectCount: 3 };

suite('cross-version-import Model', () => {
  test('apply stores the source', () => {
    const m = new Model().apply({ source: SOURCE });
    assertEqual(m.source, SOURCE);
  });
  test('validate is false without source', () => {
    assertTrue(!new Model().validate(), 'empty → invalid');
    assertTrue(new Model().apply({ source: SOURCE }).validate(), 'with source → valid');
  });
  test('result returns source.versionMM', () => {
    assertEqual(new Model().apply({ source: SOURCE }).result(), '1.2');
  });
});
