/** Risk register: the barriers written in the project charters. */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { barrierText } from '../../../js/modules/risk-register/domain/barriers.js';

suite('Risk register — barriers of the charter', () => {
  test('takes the text, trimmed', () => {
    assertDeepEqual(barrierText('pc-1', 'Charter', { barriers: ' No budget \n' }), { instanceId: 'pc-1', title: 'Charter', text: 'No budget' });
  });

  test('a charter without the text, or in an unknown form, gives nothing', () => {
    for (const read of [{ barriers: ' ' }, { barriers: null }, { barriers: 7 }, {}, null]) {
      assertDeepEqual(barrierText('pc-1', '', read), null);
    }
  });
});
