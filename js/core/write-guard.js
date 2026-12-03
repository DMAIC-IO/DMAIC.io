/**
 * D.Mike — Write guard (core/write-guard.js)
 *
 * Read-only mode of a closed project, for data in memory. `createModule` sets
 * a guard on the live model; `core/model.js` asks it before content changes,
 * whichever way the change was triggered. View fields stay writable. Storage
 * is guarded by the StateManager, the controls by `core/readonly-lock.js`.
 *
 * No DOM; the guard supplies the translated reason.
 */

/** @typedef {() => string|null} WriteGuard reason why content is read-only now, else `null` */

/**
 * The refusal of a write in a closed project. `code` is the agent contract's
 * error code, `commonKey` the i18n key for the surface.
 * @param {string} [reason] translated reason
 * @returns {Error & { code: string, commonKey: string }}
 */
export function readOnlyError(reason = 'the project is completed and read-only') {
  return Object.assign(new Error(reason), { code: 'project_completed', commonKey: 'app.projectReadOnly' });
}

/** @param {unknown} err @returns {boolean} */
export const isReadOnlyError = (err) => /** @type {any} */ (err)?.code === 'project_completed';

/**
 * Set the guard of a model. Not enumerable: neither in `Object.keys` nor in `toJSON`.
 * @param {object} model @param {WriteGuard|null} guard
 * @returns {void}
 */
export function setWriteGuard(model, guard) {
  Object.defineProperty(model, '_guard', { value: guard, writable: true, configurable: true, enumerable: false });
}

/**
 * @param {any} model
 * @returns {string|null} why the model's content is read-only now, else `null`
 */
export function readOnlyReason(model) {
  return model?._guard?.() ?? null;
}

/**
 * @param {any} model
 * @returns {void}
 * @throws {Error} `readOnlyError` while the model's content is read-only
 */
export function requireWritable(model) {
  const reason = readOnlyReason(model);
  if (reason !== null) throw readOnlyError(reason);
}

/**
 * Show refusals that reach Alpine from an event handler as a notice instead of
 * an uncaught error; everything else is reported as Alpine does by default.
 * @param {{ setErrorHandler: (fn: Function) => void }} Alpine
 * @param {(message: string, type: string) => void} notify
 * @returns {void}
 */
export function reportReadOnlyErrors(Alpine, notify) {
  let last = -Infinity;
  Alpine.setErrorHandler((/** @type {any} */ err, /** @type {Element} */ el, /** @type {string|undefined} */ expression) => {
    if (isReadOnlyError(err)) {
      // A key held down must not stack notices.
      if (performance.now() - last > 3000) notify(err.message, 'info');
      last = performance.now();
      return;
    }
    const error = Object.assign(err ?? { message: 'No error message given.' }, { el, expression });
    console.warn(`Alpine Expression Error: ${error.message}\n\n${expression ? `Expression: "${expression}"\n\n` : ''}`, el);
    setTimeout(() => { throw error; }, 0);
  });
}
