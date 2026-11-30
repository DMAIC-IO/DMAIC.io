/**
 * Gates of the core tasks (ADR architecture/core-tasks): every core task
 * named in `js/core/core-task-names.js` carries a label in both languages.
 */

/**
 * @param {object} tree parsed i18n file
 * @param {string} path dotted key
 * @returns {unknown}
 */
const lookup = (tree, path) => path.split('.').reduce((node, key) => (node && typeof node === 'object' ? node[key] : undefined), tree);

/**
 * Check that each core task has `common.coreTasks.<name>.label` in de and en.
 * @param {readonly string[]} names core task names
 * @param {object} de parsed i18n/de.json
 * @param {object} en parsed i18n/en.json
 * @returns {string[]} one message per gap, empty when complete
 */
export function checkCoreTaskTexts(names, de, en) {
  const errors = [];
  for (const name of names) {
    const key = `common.coreTasks.${name}.label`;
    for (const [lang, tree] of [['de', de], ['en', en]]) {
      const text = lookup(tree, key);
      if (typeof text !== 'string' || text.trim() === '') errors.push(`core-task: ${name}: missing ${key} (${lang})`);
    }
  }
  return errors;
}
