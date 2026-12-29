/**
 * D.Mike — Survey builder: stakeholders as recipients (domain/stakeholders.js)
 *
 * Which people of the stakeholder analyses are on offer and what is taken
 * over of them: name, category (as the group) and role (as the note).
 * Influence, interest, attitude and notes are assessments of people and stay
 * in the analysis. No DOM, no i18n.
 */

/**
 * @typedef {{ instanceId: string, label: string,
 *   stakeholders: ReadonlyArray<{ id: string, name: string, role: string, category: string }> }} StakeholderSource
 * @typedef {{ key: string, name: string, group: string, note: string, source: string, known: boolean }} StakeholderOption
 *   `source` is empty with a single analysis; `known`: the name is in the recipient list already
 * @typedef {{ name: string, organisation: string, group: string, email: string, note: string }} NewRecipient
 */

/** Names are the same person regardless of case and outer blanks. @param {string} name @returns {string} */
const sameName = (name) => name.trim().toLowerCase();

/**
 * The stakeholders on offer; those without a name are left out.
 * @param {StakeholderSource[]} sources
 * @param {string[]} recipientNames names already in the recipient list
 * @param {(category: string) => string|null} categoryLabel label of a known category, else `null`; an unknown one is taken as it is
 * @returns {StakeholderOption[]}
 */
export function stakeholderOptions(sources, recipientNames, categoryLabel) {
  const known = new Set(recipientNames.map(sameName));
  return sources.flatMap((s) => s.stakeholders
    .filter((p) => p.name.trim() !== '')
    .map((p) => ({
      key: `${s.instanceId}:${p.id}`,
      name: p.name.trim(),
      group: categoryLabel(p.category) ?? p.category.trim(),
      note: p.role.trim(),
      source: sources.length > 1 ? s.label : '',
      known: known.has(sameName(p.name)),
    })));
}

/**
 * The keys ticked at first: everyone not in the list yet, a repeated name once.
 * @param {StakeholderOption[]} options @returns {string[]}
 */
export function preselected(options) {
  const seen = new Set();
  return options.filter((o) => {
    const name = sameName(o.name);
    if (o.known || seen.has(name)) return false;
    seen.add(name);
    return true;
  }).map((o) => o.key);
}

/**
 * The chosen options as arguments of the command `importRecipients`.
 * @param {StakeholderOption[]} options @param {string[]} keys @returns {NewRecipient[]}
 */
export function asRecipients(options, keys) {
  return options.filter((o) => keys.includes(o.key))
    .map(({ name, group, note }) => ({ name, organisation: '', group, email: '', note }));
}
