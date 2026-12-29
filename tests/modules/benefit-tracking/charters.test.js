/** Benefit tracking: the benefit texts of the project charters. */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { charterText } from '../../../js/modules/benefit-tracking/domain/charters.js';

suite('Benefit tracking — texts of the charter', () => {
  test('takes both texts, trimmed', () => {
    assertDeepEqual(charterText('pc-1', 'Charter', { benefit: { hardSavings: ' 40 000 € ', softSavings: '' } }),
      { instanceId: 'pc-1', title: 'Charter', hard: '40 000 €', soft: '' });
  });

  test('a charter without either text, or in an unknown form, gives nothing', () => {
    for (const read of [{ benefit: { hardSavings: ' ', softSavings: '' } }, { benefit: null }, {}, null, { benefit: { hardSavings: 7 } }]) {
      assertDeepEqual(charterText('pc-1', '', read), null);
    }
  });
});
