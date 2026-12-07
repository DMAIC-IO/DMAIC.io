/**
 * D.Mike — boundary probes of a numeric schema field.
 *
 * Parity tests use them where a domain check repeats a schema bound (domain
 * functions also run without a model, e.g. from the algorithm lab): the check
 * must accept exactly the schema range. Not a test file itself.
 */

/**
 * Values on and just beyond each bound of a `number()` spec.
 * @param {{ min?: number, max?: number, exclusiveMin?: number, exclusiveMax?: number, integer?: boolean }} spec
 * @returns {{ value: number, inRange: boolean, label: string }[]}
 */
export function boundaryProbes(spec) {
  const delta = (b) => (spec.integer ? 1 : Math.max(Math.abs(b) * 1e-9, 1e-12));
  const out = [];
  if (spec.min !== undefined) {
    out.push({ value: spec.min, inRange: true, label: `min ${spec.min}` });
    out.push({ value: spec.min - delta(spec.min), inRange: false, label: `below min ${spec.min}` });
  }
  if (spec.exclusiveMin !== undefined) {
    out.push({ value: spec.exclusiveMin, inRange: false, label: `exclusiveMin ${spec.exclusiveMin}` });
    out.push({ value: spec.exclusiveMin + delta(spec.exclusiveMin), inRange: true, label: `above exclusiveMin ${spec.exclusiveMin}` });
  }
  if (spec.max !== undefined) {
    out.push({ value: spec.max, inRange: true, label: `max ${spec.max}` });
    out.push({ value: spec.max + delta(spec.max), inRange: false, label: `above max ${spec.max}` });
  }
  if (spec.exclusiveMax !== undefined) {
    out.push({ value: spec.exclusiveMax, inRange: false, label: `exclusiveMax ${spec.exclusiveMax}` });
    out.push({ value: spec.exclusiveMax - delta(spec.exclusiveMax), inRange: true, label: `below exclusiveMax ${spec.exclusiveMax}` });
  }
  if (out.length === 0) throw new Error('boundaryProbes: the spec has no numeric bound');
  return out;
}
