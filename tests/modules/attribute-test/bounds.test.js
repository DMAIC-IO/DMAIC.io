/**
 * Attributtest: `readP0` (domain/normalize.js, reached through normalizeSummary)
 * accepts exactly the schema range of p0 (domain/model.js). The domain check
 * repeats the bound because it also runs without a model; this keeps the two in step.
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { boundaryProbes } from '../../schema-bounds.js';
import { State } from '../../../js/modules/attribute-test/domain/model.js';
import { normalizeSummary } from '../../../js/modules/attribute-test/domain/normalize.js';

suite('attribute-test — domain bounds match the schema', () => {
  test('p0', () => {
    for (const { value, inRange, label } of boundaryProbes(State.schema.fields.p0)) {
      const state = { testKind: 'one', p0: value, summary: { x: 1, n: 2 } };
      const norm = normalizeSummary(state);
      assertEqual(norm.ok ? 'ok' : norm.error, inRange ? 'ok' : 'errP0Range', `${label} (${value})`);
    }
  });
});
