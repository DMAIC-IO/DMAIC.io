/**
 * D.Mike — Solution selection: hand-over of the decision to the task list.
 *
 * Pure. Builds the stack that adds one task, and the task list first if the
 * project has none. It is added without a phase, so it lands in its default one.
 */

/**
 * @typedef {string|{ $from: string, path: string }} Ref
 * @typedef {{ op: 'module.add', id: string, module: 'todo' }
 *   | { op: 'instance.call', id?: string, module: 'todo', instance: Ref, method: string, args: object[] }} Op
 */

/**
 * @param {{ todoId: string|null, text: string }} opts id of the task list, null to add one; text of the task
 * @returns {Op[]}
 */
export function handoverStack({ todoId, text }) {
  const instance = todoId ?? { $from: 'list', path: 'instanceId' };
  return [
    ...(todoId === null ? [/** @type {Op} */ ({ op: 'module.add', id: 'list', module: 'todo' })] : []),
    { op: 'instance.call', id: 'task', module: 'todo', instance, method: 'addTodo', args: [{}] },
    { op: 'instance.call', module: 'todo', instance, method: 'updateTodo', args: [{ itemId: { $from: 'task', path: 'value' }, text }] },
  ];
}
