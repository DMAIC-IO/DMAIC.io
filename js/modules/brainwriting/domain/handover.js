/**
 * D.Mike — Brainwriting: hand-over of the selected ideas. Pure.
 *
 * In the solution selection an idea becomes a solution, in the morphological
 * box an option; all ideas of one brainwriting share one parameter there. The
 * target keeps the origin of every entry, so an idea goes over only once and
 * can go again after its entry was deleted or undone.
 */
import { isWritten } from './rotation.js';

/** Most solutions a solution selection takes. */
export const MAX_SOLUTIONS = 12;

/**
 * @typedef {import('./rotation.js').Idea} Idea
 * @typedef {'solution-selection'|'morphological-box'} Target
 * @typedef {{ added: number, free: number|null, actions: object[] }} HandoverPlan
 *   `added` new ideas, `free` places in the target (null without a limit); without a new idea or
 *   with too few places `actions` is empty
 */

/** @param {ReadonlyArray<Idea>} ideas @returns {Idea[]} the selected ideas with a text, in the order of entry */
export const selectedIdeas = (ideas) => ideas.filter((i) => i.selected && isWritten(i));

/**
 * An idea as a solution: the first line is the name, the others are the note.
 * @param {Idea} idea @param {string} instanceId id of the brainwriting
 */
function solutionOf(idea, instanceId) {
  const [name, ...rest] = idea.text.trim().split(/\r?\n/);
  return { name: name.trim(), note: rest.join('\n').trim(), origin: { instanceId, conceptId: idea.id } };
}

/** @param {Idea} idea @param {string} instanceId id of the brainwriting */
const optionOf = (idea, instanceId) => ({ label: idea.text.trim().replace(/\s+/g, ' '), origin: { instanceId, ideaId: idea.id } });

/**
 * The stack that adds the ideas the target does not have yet, and the target
 * first if the project has none. A new one gets no phase, so it lands in its default one.
 * @param {{ target: Target, targetId: string|null, read: any, instanceId: string, question: string, ideas: ReadonlyArray<Idea> }} opts
 *   `targetId` null to add the target; `read` its content, null without one; `instanceId` of the
 *   brainwriting; `ideas` the selected ones
 * @returns {HandoverPlan}
 */
export function handoverPlan({ target, targetId, read, instanceId, question, ideas }) {
  const toSolutions = target === 'solution-selection';
  /** @type {any[]} */
  const alternatives = read?.alternatives ?? [];
  /** @type {any[]} */
  const parameters = read?.parameters ?? [];
  const entries = toSolutions ? alternatives : parameters.flatMap((p) => p.options);
  const known = new Set(entries.filter((e) => e.origin?.instanceId === instanceId).map((e) => e.origin.conceptId ?? e.origin.ideaId));
  const fresh = ideas.filter((i) => !known.has(i.id));
  const free = toSolutions ? MAX_SOLUTIONS - alternatives.length : null;
  if (fresh.length === 0 || (free !== null && fresh.length > free)) return { added: fresh.length, free, actions: [] };
  const parameter = parameters.find((p) => p.options.some((/** @type {any} */ o) => o.origin?.instanceId === instanceId));
  const call = toSolutions
    ? { method: 'importConcepts', args: [{ concepts: fresh.map((i) => solutionOf(i, instanceId)) }] }
    : {
      method: 'importOptions',
      args: [{ parameterId: parameter?.id ?? null, name: question.trim(), options: fresh.map((i) => optionOf(i, instanceId)) }],
    };
  return {
    added: fresh.length,
    free,
    actions: [
      ...(targetId === null ? [{ op: 'module.add', id: 'target', module: target }] : []),
      { op: 'instance.call', module: target, instance: targetId ?? { $from: 'target', path: 'instanceId' }, ...call },
    ],
  };
}
