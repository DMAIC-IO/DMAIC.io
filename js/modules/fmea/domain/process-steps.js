/**
 * D.Mike — FMEA: process steps of another module as structure elements.
 *
 * Reads the steps from the `read()` form of a SIPOC or a process map and
 * plans which of them the structure still lacks. Pure: no DOM, no i18n, no
 * services; the steps are copied once, nothing links back to the source.
 */
import { structureRows, subtreeIds } from './structure.js';

/** The modules that have process steps. */
export const STEP_SOURCES = Object.freeze(['sipoc', 'process-map']);

/**
 * A process step with its substeps.
 * @typedef {{ name: string, substeps?: string[] }} ProcessStep
 */

/** One line without surrounding or repeated spaces. @param {unknown} v @returns {string} */
const clean = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
/** What makes two names equal. @param {string} name @returns {string} */
const nameKey = (name) => clean(name).toLowerCase();
/** @param {unknown} v @returns {any[]} */
const asList = (v) => (Array.isArray(v) ? v : []);

/**
 * The steps of a SIPOC (column Process) or of a process map (steps with their
 * substeps; rework loops are no process steps). Entries without a name are
 * left out; the substeps of a step without a name become steps.
 * @param {string} moduleId one of `STEP_SOURCES`
 * @param {any} read `read()` of the instance
 * @returns {ProcessStep[]}
 */
export function stepsFrom(moduleId, read) {
  if (moduleId === 'sipoc') return asList(read?.columns?.process).map(clean).filter(Boolean).map((name) => ({ name }));
  return asList(read?.steps).flatMap((step) => {
    const name = clean(step?.title);
    const substeps = asList(step?.substeps).map((s) => clean(s?.title)).filter(Boolean);
    return name ? [{ name, substeps }] : substeps.map((s) => ({ name: s }));
  });
}

/**
 * The elements with the missing steps added: a new step at the end of the top
 * level, a new substep at the end below its step. A step is there already if
 * any element has its name, a substep if an element below its step has it.
 * Existing elements stay as they are.
 * @param {ReadonlyArray<any>} elements @param {ReadonlyArray<ProcessStep>} steps
 * @param {(taken: ReadonlyArray<any>) => string} newId a free id for one more element
 * @returns {{ elements: any[], added: string[] }} `added`: ids of the new elements
 */
export function withSteps(elements, steps, newId) {
  const out = [...elements];
  /** @type {string[]} */
  const added = [];
  const add = (/** @type {string} */ name, /** @type {string} */ parentId) => {
    const id = newId(out);
    out.push({ id, name: clean(name), parentId, functions: [] });
    added.push(id);
    return id;
  };
  // Only elements from before and steps count, not substeps added on the way:
  // a step may be named like a substep of the step before it.
  /** @type {Map<string, string>} */
  const known = new Map();
  for (const { element } of structureRows(elements).sort((a, b) => a.level - b.level)) {
    if (!known.has(nameKey(element.name))) known.set(nameKey(element.name), element.id);
  }
  for (const { name, substeps = [] } of steps) {
    const id = known.get(nameKey(name)) ?? add(name, '');
    known.set(nameKey(name), id);
    const below = subtreeIds(out, id);
    const names = new Set(out.filter((e) => e.id !== id && below.has(e.id)).map((e) => nameKey(e.name)));
    for (const sub of substeps) {
      if (names.has(nameKey(sub))) continue;
      names.add(nameKey(sub));
      add(sub, id);
    }
  }
  return { elements: out, added };
}
