/**
 * Helpers for tests around chart settings fields (`<Widget>.edits()`).
 */

/**
 * The content fields whose help text the module writes itself: all but chart settings,
 * which take theirs from the chart widget (`modules.shared.chartSettings`).
 * @param {{ schema: { fields: Record<string, any> } }} State module model class
 * @returns {string[]}
 */
export function fieldsWithOwnHelp(State) {
  return Object.entries(State.schema.fields)
    .filter(([, s]) => s.chartSettings !== true && s.value?.chartSettings !== true)
    .map(([name]) => name);
}
