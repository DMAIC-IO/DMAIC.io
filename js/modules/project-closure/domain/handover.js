/**
 * D.Mike — Project closure: hand-over of the open topics to the task list. Pure.
 *
 * `planTasks` compares the topics with the tasks that exist, `taskStack` builds
 * the stack from it. A task belongs to a topic by the marker the closure keeps
 * (`handovers`), else by the same text; every task belongs to one topic only.
 * So a repeated hand-over adds no duplicate, not even after undo in the closure
 * took the markers back.
 *
 * | Task in the list            | Topic since then | Outcome     |
 * |-----------------------------|------------------|-------------|
 * | none, or deleted there      | any              | `added`     |
 * | exists                      | the same         | `unchanged` |
 * | as handed over, not done    | changed          | `updated`   |
 * | edited there, or done       | changed          | `kept`      |
 */
import { isWritten } from './checklist.js';

/**
 * @typedef {import('./checklist.js').Topic} Topic
 * @typedef {import('./model.types.js').StateFields['handovers'][number]} Handover
 * @typedef {string|{ $from: string, path: string }} Ref
 * @typedef {{ op: 'module.add', id: string, module: string }
 *   | { op: 'instance.call', id?: string, module: string, instance: Ref, method: string, args: object[] }} Op
 * @typedef {{ id: string, text: string, owner: string, due: string, status: string }} Task
 * @typedef {{ instanceId: string, items: ReadonlyArray<Task> }} TaskList
 * @typedef {{ text: string, person: string, due: string }} Content
 * @typedef {{ topicId: string, content: Content, outcome: 'added'|'updated'|'unchanged'|'kept',
 *   task: { instanceId: string, id: string }|null, mark: boolean }} PlannedTask
 *   `mark`: the marker is missing or outdated and has to be written
 */

/** @param {string} instanceId @param {string} itemId @returns {string} */
const keyOf = (instanceId, itemId) => JSON.stringify([instanceId, itemId]);
/** @param {Content} a @param {Content} b @returns {boolean} */
const same = (a, b) => a.text === b.text && a.person === b.person && a.due === b.due;
/** @param {Task} t @returns {Content} */
const contentOf = (t) => ({ text: t.text, person: t.owner, due: t.due });

/**
 * What a hand-over does for every topic with a text.
 * @param {{ topics: ReadonlyArray<Topic>, handovers: ReadonlyArray<Handover>, lists: ReadonlyArray<TaskList> }} opts
 * @returns {PlannedTask[]}
 */
export function planTasks({ topics, handovers, lists }) {
  const all = lists.flatMap(({ instanceId, items }) => items.map((task) => ({ instanceId, task })));
  // The marker of a deleted topic claims nothing.
  const claimed = new Set(handovers.filter((h) => topics.some((x) => x.id === h.topicId)).map((h) => keyOf(h.instanceId, h.itemId)));
  return topics.filter(isWritten).map((topic) => {
    const content = { text: topic.text.trim(), person: topic.person.trim(), due: topic.due };
    const base = { topicId: topic.id, content };
    const marker = handovers.find((h) => h.topicId === topic.id);
    const marked = marker && all.find((x) => x.instanceId === marker.instanceId && x.task.id === marker.itemId);
    const found = marked ?? all.find((x) => !claimed.has(keyOf(x.instanceId, x.task.id)) && x.task.text.trim() === content.text);
    if (!found) return { ...base, outcome: /** @type {const} */ ('added'), task: null, mark: true };
    claimed.add(keyOf(found.instanceId, found.task.id));
    const task = { instanceId: found.instanceId, id: found.task.id };
    if (!marker || !marked) return { ...base, outcome: /** @type {const} */ ('unchanged'), task, mark: true };
    if (same(marker, content)) return { ...base, outcome: /** @type {const} */ ('unchanged'), task, mark: false };
    const now = contentOf(found.task);
    if (same(now, content)) return { ...base, outcome: /** @type {const} */ ('unchanged'), task, mark: true };
    const untouched = same(now, marker) && found.task.status !== 'done';
    return { ...base, outcome: /** @type {'updated'|'kept'} */ (untouched ? 'updated' : 'kept'), task, mark: untouched };
  });
}

/**
 * The stack that carries a plan out, the markers included; empty when nothing
 * is to be written. New tasks go to `todoId`, or to a new task list.
 * @param {{ plan: ReadonlyArray<PlannedTask>, todoId: string|null, selfId: string }} opts
 * @returns {Op[]}
 */
export function taskStack({ plan, todoId, selfId }) {
  /** @type {Op[]} */
  const stack = [];
  if (todoId === null && plan.some((p) => p.outcome === 'added')) stack.push({ op: 'module.add', id: 'list', module: 'todo' });
  plan.forEach(({ topicId, content, outcome, task, mark }, i) => {
    /** @type {Ref} */
    const instance = task?.instanceId ?? todoId ?? { $from: 'list', path: 'instanceId' };
    /** @type {Ref} */
    const itemId = task?.id ?? { $from: `task${i}`, path: 'value' };
    /** @param {string} method @param {object} args @param {string} [id] */
    const todo = (method, args, id) => stack.push({ op: 'instance.call', ...(id ? { id } : {}), module: 'todo', instance, method, args: [args] });
    if (outcome === 'added') todo('addTodo', {}, `task${i}`);
    if (outcome === 'added' || outcome === 'updated') {
      todo('setTodoText', { itemId, text: content.text });
      if (outcome === 'updated' || content.person !== '') todo('setTodoOwner', { itemId, owner: content.person });
      if (outcome === 'updated' || content.due !== '') todo('setTodoDue', { itemId, isoDate: content.due });
    }
    if (mark) stack.push({ op: 'instance.call', module: 'project-closure', instance: selfId, method: 'recordHandover', args: [{ topicId, instanceId: instance, itemId, ...content }] });
  });
  return stack;
}
