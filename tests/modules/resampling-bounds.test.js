/**
 * Resampling: `validateInputs` (domain/analyze.js) accepts exactly the schema
 * range of trim, p, confidence, seed and B (domain/model.js). The domain check
 * repeats the bound because it also runs without a model; this keeps the two in step.
 */
import { suite, test, assertEqual } from '../test-utils.js';
import { boundaryProbes } from '../schema-bounds.js';
import { State } from '../../js/modules/resampling/domain/model.js';
import { readInputs, validateInputs } from '../../js/modules/resampling/domain/analyze.js';

const ref = (columnId) => ({ instanceId: 'ws', sheetId: 's1', columnId });
const VALUES = [9.98, 10.02, 10.05, 9.95, 10.01, 9.99, 10.03, 10.07, 9.96, 10.0, 10.04, 9.97];
const FIELDS = State.schema.fields;

/** A valid one-sample state as a plain copy (the model would refuse out-of-range values). */
function stateWith(patch) {
  const s = new State();
  s.mode = 'one';
  s.B = 1000;
  s.colRef1 = ref('a');
  return Object.assign(s.toJSON(), patch);
}

function checkParity(spec, errorKey, patchFor) {
  for (const { value, inRange, label } of boundaryProbes(spec)) {
    const s = stateWith(patchFor(value));
    assertEqual(validateInputs(s, readInputs(s, () => VALUES)), inRange ? null : errorKey, `${label} (${value})`);
  }
}

suite('resampling — domain bounds match the schema', () => {
  const sp = (over) => ({ trim: 0.1, p: 0.95, lsl: '', usl: '', ...over });
  test('trim', () => checkParity(FIELDS.statParams.shape.trim, 'errTrim',
    (v) => ({ statisticId: 'trimmedMean', statParams: sp({ trim: v }) })));
  test('p', () => checkParity(FIELDS.statParams.shape.p, 'errQuantileP',
    (v) => ({ statisticId: 'quantile', statParams: sp({ p: v }) })));
  test('confidence', () => checkParity(FIELDS.confidence, 'errConfidence', (v) => ({ confidence: v })));
  test('seed', () => checkParity(FIELDS.seed, 'errSeed', (v) => ({ seed: v })));
  test('B', () => checkParity(FIELDS.B, 'errB', (v) => ({ B: v })));
});
