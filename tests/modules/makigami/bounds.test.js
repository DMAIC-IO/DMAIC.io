/**
 * Makigami: `sanitizeUnits` (domain/duration.js, reached through parseDuration)
 * keeps exactly the units whose factorSeconds lies in the schema range
 * (domain/model.js, timeUnits). The domain check repeats the bound because it
 * also runs without a model; this keeps the two in step.
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { boundaryProbes } from '../../schema-bounds.js';
import { State } from '../../../js/modules/makigami/domain/model.js';
import { parseDuration } from '../../../js/modules/makigami/domain/duration.js';

suite('makigami — domain bounds match the schema', () => {
  test('timeUnits[].factorSeconds', () => {
    const spec = State.schema.fields.timeUnits.item.shape.factorSeconds;
    for (const { value, inRange, label } of boundaryProbes(spec)) {
      const r = parseDuration('1u', [{ id: 'unit-u', label: 'u', factorSeconds: value }]);
      assertEqual(r.valid ? 'kept' : r.error, inRange ? 'kept' : 'no-units', `${label} (${value})`);
    }
  });
});
