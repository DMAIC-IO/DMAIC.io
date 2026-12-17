/**
 * D.Mike — Errors with a text for the user (core/user-error.js)
 *
 * The interface never shows `error.message`: it is written for API clients and the
 * console. A text meant for the user is marked as such, in the app language.
 */

/**
 * @param {string} text translated text for the user
 * @param {{ cause?: unknown, message?: string }} [opts] `message`: the precise
 *   text for API clients and the console, by default `text`
 * @returns {Error & { userText: string }}
 */
export function userError(text, { cause, message = text } = {}) {
  return Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { userText: text });
}

/** @param {any} error @returns {string|null} its text for the user, if it has one */
export const userTextOf = (error) => (typeof error?.userText === 'string' ? error.userText : null);
