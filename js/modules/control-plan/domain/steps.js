/**
 * D.Mike — Control plan: the reaction steps of a row as text.
 *
 * Pure functions for the table export and for the choices where "no" of a
 * check leads. No DOM, no i18n; the caller passes the words.
 */

/**
 * A missing `kind` is an action, a missing `noTo` the end.
 * @typedef {{ id: string, text: string, responsible: string, kind?: string, noTo?: string|null }} Step
 */

/**
 * The reaction plan as one text, a line per step: `1. text (responsible)`, a
 * check marked and with the step "no" leads to.
 * @param {ReadonlyArray<Step>} steps
 * @param {{ check: string, no: string, end: string, step: (n: number) => string }} labels
 * @returns {string}
 */
export function stepsText(steps, labels) {
  return steps.map((s, i) => {
    const who = s.responsible ? ` (${s.responsible})` : '';
    if (s.kind !== 'check') return `${i + 1}. ${s.text}${who}`;
    const target = (s.noTo ?? null) === null ? labels.end : labels.step(steps.findIndex((o) => o.id === s.noTo) + 1);
    return `${i + 1}. ${labels.check}: ${s.text}${who} – ${labels.no}: ${target}`;
  }).join('\n');
}

/**
 * The steps "no" of `step` can lead to, by number and text.
 * @param {ReadonlyArray<Step>} steps the steps of the row
 * @param {Step} step
 * @returns {Array<{ id: string, label: string, selected: boolean }>}
 */
export function targetOptions(steps, step) {
  return steps
    .map((s, i) => ({ id: s.id, label: `${i + 1}. ${s.text}`.trim(), selected: s.id === step.noTo }))
    .filter((o) => o.id !== step.id);
}
