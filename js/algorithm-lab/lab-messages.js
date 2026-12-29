/**
 * Algorithm Lab — messages of the Validation and Try-It tabs.
 *
 * A message is kept as an i18n key with parameters, not as finished text, so it
 * follows a language switch. The raw `error.message` is for the console.
 */

/** @typedef {{ key: string, params?: Record<string, any> }} LabMessage */

/**
 * An error whose text for the user is an i18n key.
 * @param {string} message precise text for the console
 * @param {string} key i18n key of the text for the user
 * @param {Record<string, any>} [params] placeholder values; an object with
 *   `de`/`en` is resolved in the app language
 * @returns {Error & { labMessage: LabMessage }}
 */
export function labError(message, key, params) {
  return Object.assign(new Error(message), { labMessage: { key, params } });
}

/**
 * Text of a message in the current app language.
 * @param {LabMessage|null|undefined} msg
 * @param {{ t: (key: string, params?: object) => string }} i18n
 * @param {(value: any) => string} loc resolves `{ de, en }` values
 * @returns {string}
 */
export function messageText(msg, i18n, loc) {
  if (!msg) return '';
  const params = Object.fromEntries(Object.entries(msg.params ?? {}).map(([k, v]) => [k, loc(v)]));
  return i18n.t(msg.key, params);
}
