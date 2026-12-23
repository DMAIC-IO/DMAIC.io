/**
 * Survey builder: which stakeholders are offered as recipients and what is
 * taken over of them (domain/stakeholders.js).
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { stakeholderOptions, preselected, asRecipients } from '../../../js/modules/survey-builder/domain/stakeholders.js';

const LABELS = { intern: 'Intern', kunde: 'Kunde' };
const label = (c) => LABELS[c] ?? null;
const person = (id, name, over = {}) => ({
  id, name, role: 'Einkauf', power: 5, interest: 2, support: 'critic', category: 'kunde', notes: 'schwierig', ...over,
});
const source = (instanceId, stakeholders) => ({ instanceId, label: `Analyse ${instanceId}`, stakeholders });

suite('survey-builder stakeholders', () => {
  test('name, translated category and role are taken over, no assessment', () => {
    const options = stakeholderOptions([source('a', [person('1', ' Anna ')])], [], label);
    assertDeepEqual(asRecipients(options, ['a:1']), [{ name: 'Anna', organisation: '', group: 'Kunde', email: '', note: 'Einkauf' }]);
    const text = JSON.stringify(options);
    assertEqual(text.includes('schwierig') || text.includes('critic'), false);
  });

  test('a category outside the known values is taken as it is', () => {
    const options = stakeholderOptions([source('a', [person('1', 'Anna', { category: 'Sponsor' }), person('2', 'Bernd', { category: '' })])], [], label);
    assertDeepEqual(options.map((o) => o.group), ['Sponsor', '']);
  });

  test('stakeholders without a name are left out', () => {
    assertDeepEqual(stakeholderOptions([source('a', [person('1', '  '), person('2', 'Bernd')])], [], label).map((o) => o.key), ['a:2']);
  });

  test('the source is named only with several analyses', () => {
    const one = source('a', [person('1', 'Anna')]);
    assertDeepEqual(stakeholderOptions([one], [], label).map((o) => o.source), ['']);
    assertDeepEqual(stakeholderOptions([one, source('b', [person('1', 'Bernd')])], [], label).map((o) => o.source), ['Analyse a', 'Analyse b']);
  });

  test('someone already in the list is marked and not preselected, a repeated name only once', () => {
    const options = stakeholderOptions([
      source('a', [person('1', 'Anna'), person('2', 'Bernd')]),
      source('b', [person('1', 'bernd '), person('2', 'Clara')]),
    ], ['anna ', ''], label);
    assertDeepEqual(options.map((o) => o.known), [true, false, false, false]);
    assertDeepEqual(preselected(options), ['a:2', 'b:2']);
  });
});
