/**
 * D.Mike — Risk register: hand-over of the measures to the task list.
 *
 * Pure. `planTasks` compares the measures with the tasks that exist,
 * `taskStack` builds the stack from it. A task belongs to a risk by the marker
 * the register keeps (`handovers`), else by the same text; every task belongs
 * to one risk only. So a repeated hand-over adds no duplicate, not even after
 * undo in the register took the markers back.
 *
 * | Task                              | Measure   | Outcome     |
 * |-----------------------------------|-----------|-------------|
 * | none, or deleted in the list      | any       | `added`     |
 * | exists                            | unchanged | `unchanged` |
 * | text as handed over, not done     | changed   | `updated`   |
 * | edited in the list, or done       | changed   | `kept`      |
 */

/**
 * @typedef {import('./model.types.js').StateFields['risks'][number]} Risk
 * @typedef {import('./model.types.js').StateFields['handovers'][number]} Handover
 * @typedef {string|{ $from: string, path: string }} Ref
 * @typedef {{ op: 'module.add', id: string, module: string }
 *   | { op: 'instance.call', id?: string, module: string, instance: Ref, method: string, args: object[] }} Op
 * @typedef {{ id: string, text: string, status: string }} Task
 * @typedef {{ instanceId: string, entries: ReadonlyArray<Task> }} TaskList
 * @typedef {{ riskId: string, text: string, owner: string, outcome: 'added'|'updated'|'unchanged'|'kept',
 *   task: { instanceId: string, id: string }|null, mark: boolean }} PlannedTask
 *   `mark`: the marker is missing or outdated and has to be written
 */

/** @param {string} instanceId @param {string} entryId @returns {string} */
const keyOf = (instanceId, entryId) => JSON.stringify([instanceId, entryId]);

/**
 * The entry handed over for a risk: by its marker, else the first unclaimed one
 * that `matches`. Null when there is none.
 * @template {{ id: string }} E
 * @param {{ riskId: string, target: string, handovers: ReadonlyArray<Handover>,
 *   lists: ReadonlyArray<{ instanceId: string, entries: ReadonlyArray<E> }>,
 *   claimed: ReadonlySet<string>, matches: (entry: E) => boolean }} opts
 * @returns {{ instanceId: string, entry: E, marker: Handover|null }|null}
 */
export function findEntry({ riskId, target, handovers, lists, claimed, matches }) {
  const all = lists.flatMap(({ instanceId, entries }) => entries.map((entry) => ({ instanceId, entry })));
  const marker = handovers.find((h) => h.riskId === riskId && h.target === target);
  const marked = marker && all.find((x) => x.instanceId === marker.instanceId && x.entry.id === marker.entryId);
  if (marker && marked) return { ...marked, marker };
  const same = all.find((x) => !claimed.has(keyOf(x.instanceId, x.entry.id)) && matches(x.entry));
  return same ? { ...same, marker: null } : null;
}

/**
 * The entries of a target that a marker of an existing risk names.
 * @param {ReadonlyArray<Handover>} handovers @param {ReadonlyArray<Risk>} risks @param {string} target
 * @returns {Set<string>}
 */
export function claimedEntries(handovers, risks, target) {
  const ids = new Set(risks.map((r) => r.id));
  return new Set(handovers.filter((h) => h.target === target && ids.has(h.riskId)).map((h) => keyOf(h.instanceId, h.entryId)));
}

/** The open risks with a measure. @param {ReadonlyArray<Risk>} risks @returns {Risk[]} */
export const risksWithMeasure = (risks) => risks.filter((r) => r.status === 'open' && r.measure.trim() !== '');

/**
 * What a hand-over does for every open risk with a measure.
 * @param {{ risks: ReadonlyArray<Risk>, handovers: ReadonlyArray<Handover>, lists: ReadonlyArray<TaskList> }} opts
 * @returns {PlannedTask[]}
 */
export function planTasks({ risks, handovers, lists }) {
  const claimed = claimedEntries(handovers, risks, 'todo');
  return risksWithMeasure(risks).map((r) => {
    const text = r.measure.trim();
    const base = { riskId: r.id, text, owner: r.owner.trim() };
    const found = findEntry({ riskId: r.id, target: 'todo', handovers, lists, claimed, matches: (t) => t.text.trim() === text });
    if (!found) return { ...base, outcome: 'added', task: null, mark: true };
    const { instanceId, entry, marker } = found;
    claimed.add(keyOf(instanceId, entry.id));
    const task = { instanceId, id: entry.id };
    if (marker?.text === text) return { ...base, outcome: 'unchanged', task, mark: false };
    if (entry.text.trim() === text) return { ...base, outcome: 'unchanged', task, mark: true };
    const untouched = entry.text === marker?.text && entry.status !== 'done';
    return { ...base, outcome: untouched ? 'updated' : 'kept', task, mark: untouched };
  });
}

/**
 * The stack that carries a plan out, the markers included; empty when nothing
 * is to be written. New tasks go to `todoId`, or to a new task list.
 * @param {{ plan: ReadonlyArray<PlannedTask>, todoId: string|null, registerId: string }} opts
 * @returns {Op[]}
 */
export function taskStack({ plan, todoId, registerId }) {
  /** @type {Op[]} */
  const stack = [];
  /** @param {Ref} instance @param {string} method @param {object} args @param {string} [id] */
  const todo = (instance, method, args, id) => stack.push({ op: 'instance.call', ...(id ? { id } : {}), module: 'todo', instance, method, args: [args] });
  if (todoId === null && plan.some((p) => p.outcome === 'added')) stack.push({ op: 'module.add', id: 'list', module: 'todo' });
  plan.forEach((p, i) => {
    /** @type {Ref} */
    const instance = p.task?.instanceId ?? todoId ?? { $from: 'list', path: 'instanceId' };
    /** @type {Ref} */
    const itemId = p.task?.id ?? { $from: `task${i}`, path: 'value' };
    if (p.outcome === 'added') {
      todo(instance, 'addTodo', {}, `task${i}`);
      if (p.owner !== '') todo(instance, 'setTodoOwner', { itemId, owner: p.owner });
    }
    if (p.outcome === 'added' || p.outcome === 'updated') todo(instance, 'setTodoText', { itemId, text: p.text });
    if (p.mark) stack.push(markStep(registerId, { riskId: p.riskId, target: 'todo', instanceId: instance, entryId: itemId, text: p.text }));
  });
  return stack;
}

/**
 * The step that keeps the marker of a hand-over in the register.
 * @param {string} registerId @param {{ riskId: string, target: string, instanceId: Ref, entryId: Ref, text: string }} marker
 * @returns {Op}
 */
export const markStep = (registerId, marker) => ({
  op: 'instance.call', module: 'risk-register', instance: registerId, method: 'recordHandover', args: [marker],
});
