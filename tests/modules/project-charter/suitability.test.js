/**
 * Tests for modules/project-charter/domain/suitability.js — verdict of the four
 * suitability questions.
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { suitabilityVerdict } from '../../../js/modules/project-charter/domain/suitability.js';

const answers = (significant, processBased, repeated, solutionUnknown) => ({ significant, processBased, repeated, solutionUnknown });

suite('project-charter suitability', () => {
  test('four times yes fits', () => {
    assertEqual(suitabilityVerdict(answers('yes', 'yes', 'yes', 'yes')), 'fit');
  });
  test('a single no is enough against it, even with open questions', () => {
    assertEqual(suitabilityVerdict(answers('yes', 'yes', 'yes', 'no')), 'unfit');
    assertEqual(suitabilityVerdict(answers('no', '', '', '')), 'unfit');
  });
  test('open while a question has no answer and none is no', () => {
    assertEqual(suitabilityVerdict(answers('', '', '', '')), 'open');
    assertEqual(suitabilityVerdict(answers('yes', 'yes', 'yes', '')), 'open');
  });
});
