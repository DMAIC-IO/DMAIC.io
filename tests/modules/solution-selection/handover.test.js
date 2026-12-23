import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { handoverStack } from '../../../js/modules/solution-selection/domain/handover.js';

suite('Solution selection — hand-over to the task list', () => {
  test('without a task list the stack adds one, then the task and its text', () => {
    assertDeepEqual(handoverStack({ todoId: null, text: 'T' }), [
      { op: 'module.add', id: 'list', module: 'todo' },
      { op: 'instance.call', id: 'task', module: 'todo', instance: { $from: 'list', path: 'instanceId' }, method: 'addTodo', args: [{}] },
      { op: 'instance.call', module: 'todo', instance: { $from: 'list', path: 'instanceId' }, method: 'updateTodo', args: [{ itemId: { $from: 'task', path: 'value' }, text: 'T' }] },
    ]);
  });

  test('an existing task list is used', () => {
    assertDeepEqual(handoverStack({ todoId: 'x', text: 'T' }), [
      { op: 'instance.call', id: 'task', module: 'todo', instance: 'x', method: 'addTodo', args: [{}] },
      { op: 'instance.call', module: 'todo', instance: 'x', method: 'updateTodo', args: [{ itemId: { $from: 'task', path: 'value' }, text: 'T' }] },
    ]);
  });
});
