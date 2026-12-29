/**
 * D.Mike — Project charter: verdict of the suitability questions.
 */

/**
 * Six Sigma fits only when all four questions are answered with yes; a single
 * no is enough against it.
 * @param {Record<string, string>} answers `'yes'`, `'no'` or `''` per question
 * @returns {'fit'|'unfit'|'open'}
 */
export function suitabilityVerdict(answers) {
  const values = Object.values(answers);
  if (values.includes('no')) return 'unfit';
  return values.every((v) => v === 'yes') ? 'fit' : 'open';
}
